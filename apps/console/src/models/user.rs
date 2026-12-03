use laravel::auth::{Authenticatable, MustVerifyEmail, RememberToken};
use laravel::hash::PasswordHash;
use laravel::mail::Address;
use laravel::model::{Faker, HasMany, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

use crate::models::{ApiToken, Workspace, WorkspaceMember};

#[model]
#[derive(Authenticatable, MustVerifyEmail)]
pub struct User {
    pub id: i64,
    pub name: String,
    pub email: String,
    pub email_verified_at: Option<Timestamp>,
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    #[default]
    pub role: String,
    pub suspended_at: Option<Timestamp>,
    pub suspension_reason: Option<String>,
    #[serde(skip)]
    pub totp_secret: Option<String>,
    pub totp_confirmed_at: Option<Timestamp>,
    #[serde(skip)]
    pub recovery_codes: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    #[has_many(foreign_key = "owner_id")]
    pub owned_workspaces: HasMany<Workspace>,
    #[has_many]
    pub workspace_memberships: HasMany<WorkspaceMember>,
    #[has_many]
    pub api_tokens: HasMany<ApiToken>,
}

impl User {
    pub fn is_admin(&self) -> bool {
        matches!(self.role.as_str(), "admin" | "super_admin")
    }

    pub fn is_super_admin(&self) -> bool {
        self.role == "super_admin"
    }

    pub fn is_suspended(&self) -> bool {
        self.suspended_at.is_some()
    }

    pub fn has_two_factor_enabled(&self) -> bool {
        self.totp_secret.is_some() && self.totp_confirmed_at.is_some()
    }
}

impl From<&User> for Address {
    fn from(user: &User) -> Self {
        Address::new(&user.email)
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email().to_lowercase(),
            email_verified_at: laravel::now(),
            password: "password",
            role: "user",
        })
    }

    pub fn unverified(self) -> Self {
        self.state(|user, _| user.email_verified_at(None::<Timestamp>))
    }

    pub fn admin(self) -> Self {
        self.state(|user, _| user.role("admin"))
    }

    pub fn super_admin(self) -> Self {
        self.state(|user, _| user.role("super_admin"))
    }

    pub fn suspended(self, reason: &'static str) -> Self {
        self.state(move |user, _| {
            user.suspended_at(Some(laravel::now()))
                .suspension_reason(Some(reason.to_owned()))
        })
    }
}
