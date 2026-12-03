use laravel::auth::{Access, policy};
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::User;

#[model(table = "passkeys")]
pub struct Passkey {
    pub id: i64,
    pub user_id: i64,
    pub name: String,
    #[serde(skip)]
    pub credential_id: Vec<u8>,
    #[serde(skip)]
    pub public_key_cbor: Vec<u8>,
    pub sign_count: i64,
    pub transports: serde_json::Value,
    pub last_used_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct PasskeyPolicy;

#[policy]
impl PasskeyPolicy {
    pub async fn update(user: &User, passkey: &Passkey) -> Access {
        if user.is_admin() || passkey.user_id == user.id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }

    pub async fn delete(user: &User, passkey: &Passkey) -> Access {
        Self::update(user, passkey).await
    }
}

#[factory(Passkey)]
pub struct PasskeyFactory;

impl PasskeyFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Passkey> {
        let suffix: u32 = fake.unique().number(10_000..=999_999);
        create!(Passkey {
            user_id: 0_i64,
            name: format!("Passkey {suffix}"),
            credential_id: format!("cred-{suffix}").into_bytes(),
            public_key_cbor: b"{}".to_vec(),
            sign_count: 0_i64,
            transports: serde_json::json!(["internal"]),
            last_used_at: None,
        })
    }
}
