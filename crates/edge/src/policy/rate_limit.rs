use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const ATOMIC_INCR_EXPIRE_LUA: &str = r#"
local count = redis.call('INCR', KEYS[1])
if count == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return count
"#;

#[derive(Default)]
pub struct RateLimiter {
    memory: Mutex<HashMap<(String, u64), u32>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns `Ok(())` when within `limit_rpm`, or `Err(retry_after_seconds)` when exceeded.
    pub async fn check(&self, redis: Option<&redis::Client>, session_id: &str, limit_rpm: u32) -> Result<(), u64> {
        if limit_rpm == 0 {
            return Ok(());
        }

        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let window = now / 60;
        let retry_after = (60 - (now % 60)).max(1);

        if let Some(client) = redis
            && let Ok(mut conn) = client.get_multiplexed_async_connection().await
        {
            let key = format!("telpora:ratelimit:tunnel:{session_id}:{window}");
            if let Ok(count) = redis::Script::new(ATOMIC_INCR_EXPIRE_LUA)
                .key(&key)
                .arg(65_u64)
                .invoke_async::<u32>(&mut conn)
                .await
            {
                return if count <= limit_rpm { Ok(()) } else { Err(retry_after) };
            }
        }

        let mut map = self.memory.lock().expect("rate limiter lock");
        if map.len() > 4096 {
            map.retain(|(_, w), _| *w >= window);
        }
        let counter = map.entry((session_id.to_owned(), window)).or_insert(0);
        *counter = counter.saturating_add(1);
        if *counter <= limit_rpm {
            Ok(())
        } else {
            Err(retry_after)
        }
    }
}

pub fn effective_rpm(plan_rpm: Option<u32>, tunnel_rpm: Option<u32>) -> Option<u32> {
    match (plan_rpm.filter(|&v| v > 0), tunnel_rpm.filter(|&v| v > 0)) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }
}

pub fn effective_max_payload(plan_max: Option<u64>, tunnel_max: Option<u64>) -> Option<u64> {
    match (plan_max.filter(|&v| v > 0), tunnel_max.filter(|&v| v > 0)) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_cli_overrides_to_plan_limits() {
        assert_eq!(effective_rpm(Some(60), Some(120)), Some(60));
        assert_eq!(effective_rpm(Some(60), Some(30)), Some(30));
        assert_eq!(effective_rpm(None, Some(45)), Some(45));
        assert_eq!(effective_max_payload(Some(1_000), Some(5_000)), Some(1_000));
        assert_eq!(effective_max_payload(Some(1_000), Some(500)), Some(500));
    }
}
