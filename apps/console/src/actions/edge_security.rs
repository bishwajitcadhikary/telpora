use std::net::IpAddr;

use laravel::model::{create, update};
use laravel::str::Uuid;
use laravel::time::ToSpan;
use rand::Rng;

use crate::actions::tokens;
use crate::mail::edge_otp_code::EdgeOtpCodeEmail;
use crate::models::{EdgeOtpChallenge, IpPresetList};

pub const OTP_TTL_MINUTES: i64 = 10;
pub const OTP_MAX_ATTEMPTS: i16 = 5;
const MAX_CHALLENGES_PER_WINDOW: u64 = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OtpError {
    InvalidInput(String),
    RateLimited(String),
    InvalidOrExpired(String),
    LockedOut(String),
}

impl OtpError {
    pub fn message(&self) -> &str {
        match self {
            Self::InvalidInput(m) | Self::RateLimited(m) | Self::InvalidOrExpired(m) | Self::LockedOut(m) => m,
        }
    }
}

pub async fn send_otp_challenge(
    tunnel_session_id: &str,
    host: &str,
    email: &str,
    scheme: &str,
    redirect_path: &str,
) -> laravel::Result<Result<(), OtpError>> {
    let Ok(session_uuid) = Uuid::parse_str(tunnel_session_id) else {
        return Ok(Err(OtpError::InvalidInput("Invalid tunnel session ID.".to_owned())));
    };

    let normalized_email = email.trim().to_ascii_lowercase();
    if !normalized_email.contains('@') || normalized_email.len() > 254 {
        return Ok(Err(OtpError::InvalidInput("Invalid email address.".to_owned())));
    }

    let window_start: laravel::time::Timestamp = (laravel::now() - OTP_TTL_MINUTES.minutes()).into();
    let recent_count = EdgeOtpChallenge::query()
        .filter(
            EdgeOtpChallenge::tunnel_session_id.eq(session_uuid)
                & EdgeOtpChallenge::email.eq(&normalized_email)
                & EdgeOtpChallenge::created_at.ge(window_start),
        )
        .count()
        .await?;

    if recent_count >= MAX_CHALLENGES_PER_WINDOW {
        return Ok(Err(OtpError::RateLimited(
            "Too many verification emails requested. Please wait a few minutes.".to_owned(),
        )));
    }

    let code = generate_six_digit_code();
    let magic_token = generate_magic_token();
    let code_hash = tokens::hash_secret(&code);
    let magic_token_hash = tokens::hash_secret(&magic_token);
    let expires_at = laravel::now() + OTP_TTL_MINUTES.minutes();

    create!(EdgeOtpChallenge {
        id: laravel::str::uuid(),
        tunnel_session_id: session_uuid,
        email: &normalized_email,
        code_hash,
        magic_token_hash,
        attempts: 0_i16,
        expires_at,
        verified_at: None,
        created_at: laravel::now(),
    })
    .await?;

    let normalized_scheme = if scheme.eq_ignore_ascii_case("http") {
        "http"
    } else {
        "https"
    };
    let safe_redirect = if redirect_path.starts_with('/')
        && !redirect_path.starts_with("//")
        && !redirect_path.contains('\\')
        && !redirect_path.contains('\r')
        && !redirect_path.contains('\n')
    {
        redirect_path
    } else {
        "/"
    };
    let encoded_redirect = percent_encode_query_value(safe_redirect);
    let magic_url =
        format!("{normalized_scheme}://{host}/__telpora_auth/magic?token={magic_token}&redirect={encoded_redirect}");

    laravel::mail::to(&normalized_email)
        .queue(EdgeOtpCodeEmail {
            host: host.to_owned(),
            code,
            magic_url,
        })
        .await?;

    Ok(Ok(()))
}

pub async fn verify_otp_challenge(
    tunnel_session_id: &str,
    email: Option<&str>,
    code: Option<&str>,
    magic_token: Option<&str>,
) -> laravel::Result<Result<String, OtpError>> {
    let Ok(session_uuid) = Uuid::parse_str(tunnel_session_id) else {
        return Ok(Err(OtpError::InvalidInput("Invalid tunnel session ID.".to_owned())));
    };

    let now_ts: laravel::time::Timestamp = laravel::now().into();

    if let Some(raw_token) = magic_token.map(str::trim).filter(|s| !s.is_empty()) {
        let token_hash = tokens::hash_secret(raw_token);
        let Some(mut challenge) = EdgeOtpChallenge::query()
            .filter(
                EdgeOtpChallenge::tunnel_session_id.eq(session_uuid)
                    & EdgeOtpChallenge::magic_token_hash.eq(&token_hash),
            )
            .first()
            .await?
        else {
            return Ok(Err(OtpError::InvalidOrExpired(
                "Magic link is invalid or has expired.".to_owned(),
            )));
        };

        if challenge.attempts >= OTP_MAX_ATTEMPTS {
            return Ok(Err(OtpError::LockedOut(
                "Too many failed attempts. Request a new verification code.".to_owned(),
            )));
        }

        if challenge.verified_at.is_some() || challenge.expires_at <= now_ts {
            return Ok(Err(OtpError::InvalidOrExpired(
                "Magic link has already been used or expired.".to_owned(),
            )));
        }

        if !tokens::constant_time_hash_matches(raw_token, &challenge.magic_token_hash) {
            return Ok(Err(OtpError::InvalidOrExpired("Magic link is invalid.".to_owned())));
        }

        let verified_email = challenge.email.clone();
        update!(challenge {
            verified_at: Some(laravel::now()),
        })
        .await?;
        return Ok(Ok(verified_email));
    }

    let Some(raw_email) = email.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(Err(OtpError::InvalidInput("Email is required.".to_owned())));
    };
    let Some(raw_code) = code.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(Err(OtpError::InvalidInput(
            "6-digit verification code is required.".to_owned(),
        )));
    };

    let normalized_email = raw_email.to_ascii_lowercase();
    let Some(mut challenge) = EdgeOtpChallenge::query()
        .filter(
            EdgeOtpChallenge::tunnel_session_id.eq(session_uuid)
                & EdgeOtpChallenge::email.eq(&normalized_email)
                & EdgeOtpChallenge::verified_at.is_null(),
        )
        .order_by(EdgeOtpChallenge::created_at.desc())
        .first()
        .await?
    else {
        return Ok(Err(OtpError::InvalidOrExpired(
            "No active verification code found. Request a new code.".to_owned(),
        )));
    };

    if challenge.expires_at <= now_ts {
        return Ok(Err(OtpError::InvalidOrExpired(
            "Verification code has expired. Request a new code.".to_owned(),
        )));
    }

    if challenge.attempts >= OTP_MAX_ATTEMPTS {
        return Ok(Err(OtpError::LockedOut(
            "Too many failed attempts. Request a new verification code.".to_owned(),
        )));
    }

    if !tokens::constant_time_hash_matches(raw_code, &challenge.code_hash) {
        let next_attempts = challenge.attempts.saturating_add(1);
        update!(challenge {
            attempts: next_attempts,
        })
        .await?;

        if next_attempts >= OTP_MAX_ATTEMPTS {
            return Ok(Err(OtpError::LockedOut(
                "Too many failed attempts. Request a new verification code.".to_owned(),
            )));
        }

        return Ok(Err(OtpError::InvalidOrExpired(
            "Incorrect verification code.".to_owned(),
        )));
    }

    let verified_email = challenge.email.clone();
    update!(challenge {
        verified_at: Some(laravel::now()),
    })
    .await?;

    Ok(Ok(verified_email))
}

pub fn validate_cidr(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if let Some((addr_str, prefix_str)) = trimmed.split_once('/') {
        let addr: IpAddr = addr_str.trim().parse().ok()?;
        let prefix: u8 = prefix_str.trim().parse().ok()?;
        let max_prefix = match addr {
            IpAddr::V4(_) => 32,
            IpAddr::V6(_) => 128,
        };
        if prefix <= max_prefix {
            Some(format!("{addr}/{prefix}"))
        } else {
            None
        }
    } else {
        let addr: IpAddr = trimmed.parse().ok()?;
        let suffix = match addr {
            IpAddr::V4(_) => 32,
            IpAddr::V6(_) => 128,
        };
        Some(format!("{addr}/{suffix}"))
    }
}

pub async fn upsert_ip_preset(slug: &str, raw_cidrs: &[String], source_url: &str) -> laravel::Result<IpPresetList> {
    let mut valid_cidrs: Vec<String> = raw_cidrs.iter().filter_map(|c| validate_cidr(c)).collect();
    valid_cidrs.sort();
    valid_cidrs.dedup();
    let cidrs_json = serde_json::json!(valid_cidrs);

    let record = if let Some(mut existing) = IpPresetList::find(slug.to_owned()).await? {
        update!(existing {
            cidrs: cidrs_json,
            source_url: source_url.to_owned(),
            synced_at: laravel::now(),
        })
        .await?;
        existing
    } else {
        create!(IpPresetList {
            slug: slug.to_owned(),
            cidrs: cidrs_json,
            source_url: source_url.to_owned(),
            synced_at: laravel::now(),
        })
        .await?
    };

    cache_ip_preset_in_redis(slug, &valid_cidrs).await;
    Ok(record)
}

pub async fn lookup_ip_preset(slug: &str) -> laravel::Result<Vec<String>> {
    let normalized = slug.trim().to_ascii_lowercase();
    if let Some(cached) = read_ip_preset_from_redis(&normalized).await {
        return Ok(cached);
    }

    let Some(record) = IpPresetList::find(normalized.clone()).await? else {
        return Ok(Vec::new());
    };
    let cidrs = record.cidr_vec();
    cache_ip_preset_in_redis(&normalized, &cidrs).await;
    Ok(cidrs)
}

const IP_PRESET_REDIS_TTL_SECS: u64 = 86_400;

async fn cache_ip_preset_in_redis(slug: &str, cidrs: &[String]) {
    let Ok(redis_url) = std::env::var("REDIS_URL") else {
        return;
    };
    let redis_url = redis_url.trim();
    if redis_url.is_empty() {
        return;
    }

    let Ok(client) = redis::Client::open(redis_url) else {
        return;
    };
    let Ok(mut conn) = client.get_multiplexed_async_connection().await else {
        return;
    };
    let Ok(payload) = serde_json::to_string(cidrs) else {
        return;
    };
    let key = format!("telpora:ip_preset:{slug}");
    let _: Result<(), _> = redis::cmd("SET")
        .arg(&key)
        .arg(&payload)
        .arg("EX")
        .arg(IP_PRESET_REDIS_TTL_SECS)
        .query_async(&mut conn)
        .await;
}

async fn read_ip_preset_from_redis(slug: &str) -> Option<Vec<String>> {
    let redis_url = std::env::var("REDIS_URL").ok()?;
    let redis_url = redis_url.trim();
    if redis_url.is_empty() {
        return None;
    }

    let client = redis::Client::open(redis_url).ok()?;
    let mut conn = client.get_multiplexed_async_connection().await.ok()?;
    let key = format!("telpora:ip_preset:{slug}");
    let raw: Option<String> = redis::cmd("GET").arg(&key).query_async(&mut conn).await.ok()?;
    raw.and_then(|json| serde_json::from_str::<Vec<String>>(&json).ok())
}

fn generate_six_digit_code() -> String {
    let num: u32 = rand::rng().random_range(0..1_000_000);
    format!("{num:06}")
}

fn generate_magic_token() -> String {
    let mut bytes = [0_u8; 32];
    rand::rng().fill(&mut bytes);
    hex::encode(bytes)
}

fn percent_encode_query_value(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for byte in raw.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(byte as char),
            _ => {
                use std::fmt::Write as _;
                let _ = write!(&mut out, "%{byte:02X}");
            }
        }
    }
    out
}
