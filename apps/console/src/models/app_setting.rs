use laravel::model::model;
use laravel::time::Timestamp;

#[model(table = "app_settings")]
pub struct AppSetting {
    #[key]
    pub key: String,
    pub value: serde_json::Value,
    pub updated_by_user_id: Option<i64>,
    pub updated_at: Timestamp,
}
