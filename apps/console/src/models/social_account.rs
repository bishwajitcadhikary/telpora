use laravel::auth::{Access, policy};
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::User;

#[model(table = "social_accounts")]
pub struct SocialAccount {
    pub id: i64,
    pub user_id: i64,
    pub provider: String,
    pub provider_user_id: String,
    pub email: Option<String>,
    pub avatar_url: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

pub struct SocialAccountPolicy;

#[policy]
impl SocialAccountPolicy {
    pub async fn delete(user: &User, account: &SocialAccount) -> Access {
        if user.is_admin() || account.user_id == user.id {
            Access::allow()
        } else {
            Access::deny_as_not_found()
        }
    }
}

#[factory(SocialAccount)]
pub struct SocialAccountFactory;

impl SocialAccountFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<SocialAccount> {
        let suffix: u32 = fake.unique().number(10_000..=999_999);
        create!(SocialAccount {
            user_id: 0_i64,
            provider: "github".to_owned(),
            provider_user_id: format!("gh-{suffix}"),
            email: Some(format!("user{suffix}@example.com")),
            avatar_url: None,
        })
    }
}
