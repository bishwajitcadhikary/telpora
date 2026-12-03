use laravel::event::Event;

#[derive(Event)]
pub struct ExampleEvent {
    pub id: u64,
}

#[derive(Event, Debug, Clone)]
pub struct DomainDnsFailed {
    pub workspace_id: i64,
    pub custom_domain_id: i64,
    pub domain: String,
    pub reason: String,
}
