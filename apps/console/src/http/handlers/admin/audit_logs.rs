use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::models::{AuditLog, User};

#[derive(Debug, Serialize)]
pub struct AuditLogRow {
    pub id: i64,
    pub actor_user_id: Option<i64>,
    pub actor_email: Option<String>,
    pub impersonator_user_id: Option<i64>,
    pub impersonator_email: Option<String>,
    pub workspace_id: Option<i64>,
    pub action: String,
    pub target_type: Option<String>,
    pub target_id: Option<String>,
    pub metadata: serde_json::Value,
    pub ip_address: Option<String>,
    pub created_at: String,
}

#[laravel::query]
pub struct AuditLogQuery {
    pub q: Option<String>,
    pub page: Option<i64>,
}

pub async fn index(
    Authenticated(_admin): Authenticated<User>,
    Query(query): Query<AuditLogQuery>,
) -> laravel::Result<Page> {
    let search = query.q.unwrap_or_default().trim().to_ascii_lowercase();
    let page = query.page.unwrap_or(1).max(1);
    let per_page: usize = 50;

    let all_logs = AuditLog::query()
        .order_by(AuditLog::created_at.desc())
        .order_by(AuditLog::id.desc())
        .limit(500)
        .get()
        .await?;

    let mut filtered = Vec::new();
    for log in all_logs {
        let matches = search.is_empty()
            || log.action.to_ascii_lowercase().contains(&search)
            || log
                .target_type
                .as_deref()
                .unwrap_or("")
                .to_ascii_lowercase()
                .contains(&search)
            || log
                .target_id
                .as_deref()
                .unwrap_or("")
                .to_ascii_lowercase()
                .contains(&search);
        if matches {
            filtered.push(log);
        }
    }

    let total = filtered.len();
    let start = ((page as usize).saturating_sub(1)).saturating_mul(per_page);
    let page_slice = filtered.into_iter().skip(start).take(per_page);

    let mut rows = Vec::new();
    for log in page_slice {
        let actor_email = if let Some(uid) = log.actor_user_id {
            User::find(uid).await?.map(|u| u.email)
        } else {
            None
        };
        let impersonator_email = if let Some(uid) = log.impersonator_user_id {
            User::find(uid).await?.map(|u| u.email)
        } else {
            None
        };
        rows.push(AuditLogRow {
            id: log.id,
            actor_user_id: log.actor_user_id,
            actor_email,
            impersonator_user_id: log.impersonator_user_id,
            impersonator_email,
            workspace_id: log.workspace_id,
            action: log.action,
            target_type: log.target_type,
            target_id: log.target_id,
            metadata: log.metadata,
            ip_address: log.ip_address,
            created_at: log.created_at.to_string(),
        });
    }

    let total_pages = total.div_ceil(per_page).max(1);

    Ok(inertia::render(
        "admin/audit-logs/index",
        props! {
            logs => rows,
            search => search,
            page => page,
            totalPages => total_pages,
            total => total,
        },
    ))
}
