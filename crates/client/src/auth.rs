use std::process::ExitCode;
use std::time::Duration;

use reqwest::StatusCode;
use serde::Deserialize;
use serde_json::json;

use crate::config::{GlobalConfig, mask_token};

pub const EXIT_OK: u8 = 0;
pub const EXIT_RUNTIME_ERROR: u8 = 1;
pub const EXIT_AUTH_ERROR: u8 = 3;

#[derive(Debug, Deserialize)]
struct DevicePollResponse {
    access_token: Option<String>,
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct WhoamiResponse {
    user: WhoamiUser,
    workspace: WhoamiWorkspace,
    plan: WhoamiPlan,
    token: WhoamiToken,
}

#[derive(Debug, Deserialize)]
struct WhoamiUser {
    name: String,
    email: String,
    role: String,
    email_verified: bool,
}

#[derive(Debug, Deserialize)]
struct WhoamiWorkspace {
    name: String,
    slug: String,
}

#[derive(Debug, Deserialize)]
struct WhoamiPlan {
    name: String,
    slug: String,
}

#[derive(Debug, Deserialize)]
struct WhoamiToken {
    name: String,
    prefix: String,
    scopes: Vec<String>,
}

#[derive(Debug, Clone, serde::Serialize, Deserialize)]
pub struct DeviceCodeSession {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub verification_uri_complete: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, serde::Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum DeviceFlowPollState {
    Pending,
    Approved { access_token: String },
    Denied,
    Expired,
    Error { message: String },
}

pub async fn start_device_flow(control_url: &str, client_name: &str) -> Result<DeviceCodeSession, String> {
    let client = reqwest::Client::new();
    let base = control_url.trim_end_matches('/');
    let resp = client
        .post(format!("{base}/api/v1/auth/device/code"))
        .json(&json!({ "client_name": client_name }))
        .send()
        .await
        .map_err(|e| format!("Failed reaching {base}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Device login initiation failed (HTTP {})", resp.status()));
    }
    resp.json::<DeviceCodeSession>()
        .await
        .map_err(|e| format!("Invalid device login response: {e}"))
}

pub async fn poll_device_flow_once(control_url: &str, device_code: &str) -> DeviceFlowPollState {
    let client = reqwest::Client::new();
    let base = control_url.trim_end_matches('/');
    let resp = match client
        .post(format!("{base}/api/v1/auth/device/poll"))
        .json(&json!({ "device_code": device_code }))
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return DeviceFlowPollState::Error { message: e.to_string() },
    };

    let status = resp.status();
    let body: DevicePollResponse = match resp.json().await {
        Ok(b) => b,
        Err(_) => return DeviceFlowPollState::Pending,
    };

    if status == StatusCode::OK
        && let Some(token) = body.access_token
    {
        return DeviceFlowPollState::Approved { access_token: token };
    }
    match body.error.as_deref() {
        Some("authorization_pending") | None if status == StatusCode::ACCEPTED => DeviceFlowPollState::Pending,
        Some("access_denied") => DeviceFlowPollState::Denied,
        Some("expired_token") => DeviceFlowPollState::Expired,
        Some(other) => DeviceFlowPollState::Error {
            message: other.to_owned(),
        },
        None => DeviceFlowPollState::Pending,
    }
}

pub async fn login(control_url_override: Option<&str>, client_name: Option<&str>) -> ExitCode {
    let mut config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    let control_url = config.resolved_control_url(control_url_override);
    let label = client_name
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("telpora-cli ({})", std::env::consts::OS));

    let device = match start_device_flow(&control_url, &label).await {
        Ok(session) => session,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    println!();
    println!("  Open this URL in your browser to authorize Telpora CLI:");
    println!("  {}", device.verification_uri_complete);
    println!();
    println!("  Verification URL : {}", device.verification_uri);
    println!("  Verification Code: {}", device.user_code);
    println!("  Expires in       : {}s", device.expires_in);
    println!();
    println!("Waiting for approval...");

    let poll_interval = Duration::from_secs(device.interval.max(1));
    let deadline = tokio::time::Instant::now() + Duration::from_secs(device.expires_in);

    loop {
        if tokio::time::Instant::now() >= deadline {
            eprintln!("error: device login timed out before approval.");
            return ExitCode::from(EXIT_AUTH_ERROR);
        }

        tokio::time::sleep(poll_interval).await;

        match poll_device_flow_once(&control_url, &device.device_code).await {
            DeviceFlowPollState::Pending => continue,
            DeviceFlowPollState::Approved { access_token } => {
                config.control_url = control_url;
                let in_keychain = match config.store_token(&access_token) {
                    Ok(kc) => kc,
                    Err(err) => {
                        eprintln!("error: failed to save credentials: {err}");
                        return ExitCode::from(EXIT_RUNTIME_ERROR);
                    }
                };
                if in_keychain {
                    println!("Authenticated. Credentials saved securely (OS Keychain + 0600 config).");
                } else {
                    println!("Authenticated. Credentials saved atomically with mode 0600.");
                }
                return ExitCode::from(EXIT_OK);
            }
            DeviceFlowPollState::Denied => {
                eprintln!("error: device login denied.");
                return ExitCode::from(EXIT_AUTH_ERROR);
            }
            DeviceFlowPollState::Expired => {
                eprintln!("error: device login code expired.");
                return ExitCode::from(EXIT_AUTH_ERROR);
            }
            DeviceFlowPollState::Error { message } => {
                eprintln!("warning: poll request failed ({message}), retrying...");
                continue;
            }
        }
    }
}

pub fn logout() -> ExitCode {
    let mut config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    if let Err(err) = config.clear_token() {
        eprintln!("error: failed to update config: {err}");
        return ExitCode::from(EXIT_RUNTIME_ERROR);
    }

    println!("Logged out. Local API token cleared.");
    ExitCode::from(EXIT_OK)
}

pub async fn whoami(control_url_override: Option<&str>) -> ExitCode {
    let config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    let Some(token) = config.resolved_token() else {
        eprintln!("error: not authenticated. Run `telpora login` or `telpora token set <token>`.");
        return ExitCode::from(EXIT_AUTH_ERROR);
    };

    let control_url = config.resolved_control_url(control_url_override);
    let client = reqwest::Client::new();

    let resp = match client
        .get(format!("{control_url}/api/v1/whoami"))
        .bearer_auth(&token)
        .send()
        .await
    {
        Ok(resp) => resp,
        Err(err) => {
            eprintln!("error: failed to reach {control_url}: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    if resp.status() == StatusCode::UNAUTHORIZED {
        eprintln!("error: token is invalid, expired, or revoked.");
        return ExitCode::from(EXIT_AUTH_ERROR);
    }

    if !resp.status().is_success() {
        eprintln!("error: server returned HTTP {}", resp.status());
        return ExitCode::from(EXIT_RUNTIME_ERROR);
    }

    let info: WhoamiResponse = match resp.json().await {
        Ok(parsed) => parsed,
        Err(err) => {
            eprintln!("error: invalid whoami payload: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    println!(
        "User      : {} <{}> ({})",
        info.user.name, info.user.email, info.user.role
    );
    println!("Verified  : {}", if info.user.email_verified { "yes" } else { "no" });
    println!("Workspace : {} ({})", info.workspace.name, info.workspace.slug);
    println!("Plan      : {} ({})", info.plan.name, info.plan.slug);
    println!(
        "Token     : {} ({}…) [{}]",
        info.token.name,
        info.token.prefix,
        info.token.scopes.join(", ")
    );

    ExitCode::from(EXIT_OK)
}

pub fn token_set(raw_token: &str) -> ExitCode {
    let trimmed = raw_token.trim();
    if trimmed.is_empty() {
        eprintln!("error: token cannot be empty.");
        return ExitCode::from(2);
    }

    let mut config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    if let Err(err) = config.store_token(trimmed) {
        eprintln!("error: failed to save token: {err}");
        return ExitCode::from(EXIT_RUNTIME_ERROR);
    }

    println!("Saved token {}", mask_token(trimmed));
    ExitCode::from(EXIT_OK)
}

pub fn token_show() -> ExitCode {
    let config = match GlobalConfig::load() {
        Ok(cfg) => cfg,
        Err(err) => {
            eprintln!("error: {err}");
            return ExitCode::from(EXIT_RUNTIME_ERROR);
        }
    };

    match config.resolved_token() {
        Some(token) => {
            println!("Active token: {}", mask_token(&token));
            ExitCode::from(EXIT_OK)
        }
        None => {
            println!("No API token configured. Run `telpora login` or `telpora token set <token>`.");
            ExitCode::from(EXIT_AUTH_ERROR)
        }
    }
}
