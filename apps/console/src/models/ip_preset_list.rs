use laravel::model::model;
use laravel::time::Timestamp;
use serde_json::Value;

#[model(table = "ip_preset_lists")]
pub struct IpPresetList {
    #[key]
    pub slug: String,
    pub cidrs: Value,
    pub source_url: String,
    pub synced_at: Timestamp,
}

impl IpPresetList {
    pub fn cidr_vec(&self) -> Vec<String> {
        self.cidrs
            .as_array()
            .map(|items| items.iter().filter_map(|v| v.as_str().map(ToOwned::to_owned)).collect())
            .unwrap_or_default()
    }
}
