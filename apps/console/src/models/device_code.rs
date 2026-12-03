use laravel::model::{BelongsTo, Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{User, Workspace};

#[model]
pub struct DeviceCode {
    pub id: i64,
    #[serde(skip)]
    pub device_code_hash: String,
    pub user_code: String,
    pub client_name: String,
    pub workspace_id: Option<i64>,
    pub user_id: Option<i64>,
    #[serde(skip)]
    pub issued_token_plain_encrypted: Option<String>,
    pub approved_at: Option<Timestamp>,
    pub denied_at: Option<Timestamp>,
    pub consumed_at: Option<Timestamp>,
    pub expires_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[belongs_to]
    pub workspace: BelongsTo<Option<Workspace>>,
    #[belongs_to]
    pub user: BelongsTo<Option<User>>,
}

impl DeviceCode {
    pub fn is_expired(&self) -> bool {
        self.expires_at <= laravel::now().into()
    }

    pub fn is_approved(&self) -> bool {
        self.approved_at.is_some()
    }

    pub fn is_denied(&self) -> bool {
        self.denied_at.is_some()
    }

    pub fn is_consumed(&self) -> bool {
        self.consumed_at.is_some()
    }
}

#[factory(DeviceCode)]
pub struct DeviceCodeFactory;

impl DeviceCodeFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<DeviceCode> {
        let code = format!("{:04}-{:04}", fake.unique().number::<u16>(1000..=9999), 4242);
        create!(DeviceCode {
            device_code_hash: format!("{:064x}", fake.unique().number::<u64>(1..=u64::MAX)),
            user_code: code,
            client_name: "telpora-cli (macos)",
            expires_at: laravel::now() + laravel::time::ToSpan::minutes(10),
        })
    }
}
