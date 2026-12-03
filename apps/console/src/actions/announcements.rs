use crate::models::{Announcement, AppSetting};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HandshakeAnnouncementOutcome {
    Allowed { motd: Option<String> },
    ClientVersionTooOld { min_version: String, message: String },
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches('v').split(['-', '+']).next()?;
    let mut parts = cleaned.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_version_older(client_version: &str, min_version: &str) -> bool {
    match (parse_semver(client_version), parse_semver(min_version)) {
        (Some(c), Some(m)) => c < m,
        _ => false,
    }
}

pub async fn evaluate_for_handshake(
    plan_id: i64,
    client_version: &str,
) -> laravel::Result<HandshakeAnnouncementOutcome> {
    let now_ts: laravel::time::Timestamp = laravel::now().into();
    let active = Announcement::query()
        .filter(Announcement::is_active.eq(true))
        .order_by(Announcement::created_at.desc())
        .get()
        .await?;

    let mut matched_motd: Option<String> = None;

    for ann in active {
        if let Some(target) = ann.target_plan_id
            && target != plan_id
        {
            continue;
        }
        if let Some(starts_at) = ann.starts_at
            && now_ts < starts_at
        {
            continue;
        }
        if let Some(ends_at) = ann.ends_at
            && now_ts > ends_at
        {
            continue;
        }

        if let Some(ref min_ver) = ann.min_client_version
            && !min_ver.trim().is_empty()
            && is_version_older(client_version, min_ver)
        {
            if ann.block_below_min_version {
                return Ok(HandshakeAnnouncementOutcome::ClientVersionTooOld {
                    min_version: min_ver.trim().to_owned(),
                    message: format!(
                        "Telpora CLI v{client_version} is below the minimum required version v{}. Run `telpora update` to upgrade.",
                        min_ver.trim()
                    ),
                });
            }
            if matched_motd.is_none() {
                matched_motd = Some(format!(
                    "{}: {} (Upgrade recommended: run `telpora update` for v{}+)",
                    ann.title,
                    ann.message,
                    min_ver.trim()
                ));
            }
            continue;
        }

        if matched_motd.is_none() && !ann.message.trim().is_empty() {
            matched_motd = Some(format!("{}: {}", ann.title, ann.message));
        }
    }

    if matched_motd.is_none()
        && let Some(setting) = AppSetting::find("default_motd".to_owned()).await?
        && let Some(text) = setting.value.as_str()
        && !text.trim().is_empty()
    {
        matched_motd = Some(text.trim().to_owned());
    }

    Ok(HandshakeAnnouncementOutcome::Allowed { motd: matched_motd })
}
