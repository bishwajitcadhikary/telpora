use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

#[model(table = "announcements")]
pub struct Announcement {
    pub id: i64,
    pub title: String,
    pub message: String,
    pub target_plan_id: Option<i64>,
    pub min_client_version: Option<String>,
    pub block_below_min_version: bool,
    pub is_active: bool,
    pub starts_at: Option<Timestamp>,
    pub ends_at: Option<Timestamp>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[factory(Announcement)]
pub struct AnnouncementFactory;

impl AnnouncementFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Announcement> {
        let suffix: u32 = fake.unique().number(1000..=99999);
        create!(Announcement {
            title: format!("Announcement {suffix}"),
            message: "Scheduled maintenance window tonight at 02:00 UTC.",
            block_below_min_version: false,
            is_active: true,
        })
    }
}
