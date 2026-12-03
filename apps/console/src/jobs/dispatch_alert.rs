use laravel::queue::{Queueable, job};
use serde::{Deserialize, Serialize};

use crate::actions::alerts;
use crate::models::AlertChannel;

#[derive(Debug, Clone, Serialize, Deserialize, Queueable)]
pub struct DispatchAlert {
    pub alert_channel_id: i64,
    pub event: String,
    pub summary: String,
    pub payload_json: String,
}

#[job(
    tries = 5,
    backoff = [
        std::time::Duration::from_secs(10),
        std::time::Duration::from_secs(30),
        std::time::Duration::from_secs(120),
        std::time::Duration::from_secs(600),
    ]
)]
impl DispatchAlert {
    pub async fn handle(self) -> laravel::Result<()> {
        let Some(channel) = AlertChannel::find(self.alert_channel_id).await? else {
            return Ok(());
        };
        if !channel.is_enabled {
            return Ok(());
        }

        match alerts::deliver_alert(channel, &self.event, &self.summary, &self.payload_json).await? {
            Ok(()) => Ok(()),
            Err(err) => Err(laravel::Error::msg(err)),
        }
    }
}
