use std::collections::HashSet;
use std::sync::{LazyLock, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use laravel::crypt;
use laravel::model::update;
use rand::Rng;
use subtle::ConstantTimeEq;
use totp_rs::{Algorithm, Secret, TOTP};

use crate::actions::tokens;
use crate::models::User;

const RECOVERY_CODE_COUNT: usize = 8;

static MEMORY_USED_TOTP: LazyLock<Mutex<HashSet<(i64, u64)>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

pub struct TotpProvisioning {
    pub secret_base32: String,
    pub otpauth_url: String,
}

pub fn begin_provisioning(user: &User) -> laravel::Result<TotpProvisioning> {
    let secret = Secret::generate_secret();
    let secret_base32 = secret.to_encoded().to_string();
    let totp = build_totp(&secret_base32, &user.email)?;
    let otpauth_url = totp.get_url();

    Ok(TotpProvisioning {
        secret_base32,
        otpauth_url,
    })
}

pub async fn confirm_enrollment(
    mut user: User,
    secret_base32: &str,
    code: &str,
) -> laravel::Result<Result<Vec<String>, String>> {
    let totp = build_totp(secret_base32, &user.email)?;
    if !verify_totp_code_with_replay_guard(user.id, &totp, code).await {
        return Ok(Err("Invalid 6-digit authenticator code.".to_owned()));
    }

    let (plain_codes, hashed_json) = generate_recovery_codes();
    let encrypted_secret = crypt::encrypt_string(secret_base32)?;
    let encrypted_codes = crypt::encrypt_string(&hashed_json)?;
    update!(user {
        totp_secret: Some(encrypted_secret),
        totp_confirmed_at: Some(laravel::now()),
        recovery_codes: Some(encrypted_codes),
    })
    .await?;

    Ok(Ok(plain_codes))
}

pub async fn regenerate_recovery_codes(mut user: User) -> laravel::Result<Vec<String>> {
    let (plain_codes, hashed_json) = generate_recovery_codes();
    let encrypted_codes = crypt::encrypt_string(&hashed_json)?;
    update!(user {
        recovery_codes: Some(encrypted_codes),
    })
    .await?;
    Ok(plain_codes)
}

pub async fn disable_two_factor(mut user: User) -> laravel::Result<()> {
    update!(user {
        totp_secret: None,
        totp_confirmed_at: None,
        recovery_codes: None,
    })
    .await?;
    Ok(())
}

/// Verifies either a 6-digit TOTP code (with replay guard) OR a single-use recovery code.
pub async fn verify_challenge(mut user: User, code: &str) -> laravel::Result<bool> {
    let trimmed = code.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }

    if let Some(ref encrypted_secret) = user.totp_secret
        && trimmed.len() == 6
        && trimmed.chars().all(|c| c.is_ascii_digit())
    {
        let secret_base32 = crypt::decrypt_string(encrypted_secret)?;
        let totp = build_totp(&secret_base32, &user.email)?;
        if verify_totp_code_with_replay_guard(user.id, &totp, trimmed).await {
            return Ok(true);
        }
    }

    // Check single-use recovery codes.
    let normalized_recovery = trimmed.to_ascii_uppercase();
    if let Some(ref encrypted_json) = user.recovery_codes
        && let Ok(raw_json) = crypt::decrypt_string(encrypted_json)
        && let Ok(mut hashes) = serde_json::from_str::<Vec<String>>(&raw_json)
        && let Some(pos) = hashes
            .iter()
            .position(|stored| tokens::constant_time_hash_matches(&normalized_recovery, stored))
    {
        hashes.remove(pos);
        let updated_json = serde_json::to_string(&hashes).unwrap_or_else(|_| "[]".to_owned());
        let encrypted_updated = crypt::encrypt_string(&updated_json)?;
        update!(user {
            recovery_codes: Some(encrypted_updated),
        })
        .await?;
        return Ok(true);
    }

    Ok(false)
}

fn build_totp(secret_base32: &str, email: &str) -> laravel::Result<TOTP> {
    let bytes = Secret::Encoded(secret_base32.to_owned())
        .to_bytes()
        .map_err(|e| laravel::Error::msg(format!("invalid TOTP secret: {e}")))?;
    TOTP::new(
        Algorithm::SHA1,
        6,
        1,
        30,
        bytes,
        Some("Telpora".to_owned()),
        email.to_owned(),
    )
    .map_err(|e| laravel::Error::msg(format!("failed constructing TOTP: {e}")))
}

async fn verify_totp_code_with_replay_guard(user_id: i64, totp: &TOTP, code: &str) -> bool {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();

    // Check current step and +/- 1 skew step using constant-time equality to prevent timing leaks.
    let current_step = now / 30;
    let matched_step = [current_step, current_step.saturating_sub(1), current_step + 1]
        .into_iter()
        .find(|&step| {
            let expected = totp.generate(step * 30);
            expected.len() == code.len() && bool::from(expected.as_bytes().ct_eq(code.as_bytes()))
        });

    let Some(step) = matched_step else {
        return false;
    };

    if let Ok(redis_url) = std::env::var("REDIS_URL")
        && !redis_url.trim().is_empty()
        && let Ok(client) = redis::Client::open(redis_url.trim())
        && let Ok(mut conn) = client.get_multiplexed_async_connection().await
    {
        let key = format!("telpora:totp_used:{user_id}:{step}");
        let set_result: Result<Option<String>, _> = redis::cmd("SET")
            .arg(&key)
            .arg("1")
            .arg("NX")
            .arg("EX")
            .arg(90_u64)
            .query_async(&mut conn)
            .await;
        if let Ok(opt) = set_result {
            return opt.is_some();
        }
    }

    let mut used = MEMORY_USED_TOTP.lock().expect("totp replay lock");
    if used.len() > 10_000 {
        used.retain(|(_, s)| *s + 4 >= current_step);
    }
    used.insert((user_id, step))
}

fn generate_recovery_codes() -> (Vec<String>, String) {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::rng();
    let mut plain = Vec::with_capacity(RECOVERY_CODE_COUNT);
    let mut hashes = Vec::with_capacity(RECOVERY_CODE_COUNT);

    for _ in 0..RECOVERY_CODE_COUNT {
        let part1: String = (0..4)
            .map(|_| ALPHABET[rng.random_range(0..ALPHABET.len())] as char)
            .collect();
        let part2: String = (0..4)
            .map(|_| ALPHABET[rng.random_range(0..ALPHABET.len())] as char)
            .collect();
        let code = format!("{part1}-{part2}");
        hashes.push(tokens::hash_secret(&code));
        plain.push(code);
    }

    let json = serde_json::to_string(&hashes).unwrap_or_else(|_| "[]".to_owned());
    (plain, json)
}
