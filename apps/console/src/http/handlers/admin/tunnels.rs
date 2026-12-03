use laravel::auth::Authenticated;
use laravel::inertia::{self, Page, props};
use laravel::model::update;
use laravel::prelude::*;
use serde::Serialize;

use crate::actions::{audit, edge_commands};
use crate::models::{TunnelSession, User, Workspace};

#[derive(Debug, Serialize)]
pub struct AdminTunnelRow {
    pub id: String,
    pub workspace_id: i64,
    pub workspace_name: String,
    pub edge_node_id: String,
    pub region: String,
    pub protocol: String,
    pub subdomain: Option<String>,
    pub tcp_port: Option<i32>,
    pub local_target: String,
    pub client_version: String,
    pub client_ip: String,
    pub bytes_in: i64,
    pub bytes_out: i64,
    pub request_count: i64,
    pub connected_at: String,
}

#[laravel::input]
#[validate(authenticated)]
pub struct ForceDisconnectInput {
    #[validate(max_length(240))]
    pub reason: Option<String>,
}

pub async fn index(Authenticated(_admin): Authenticated<User>) -> laravel::Result<Page> {
    let active = TunnelSession::query()
        .filter(TunnelSession::disconnected_at.is_null())
        .order_by(TunnelSession::connected_at.desc())
        .limit(200)
        .get()
        .await?;

    let mut rows = Vec::with_capacity(active.len());
    for s in active {
        let ws_name = Workspace::find(s.workspace_id)
            .await?
            .map_or_else(|| format!("Workspace #{}", s.workspace_id), |w| w.name);
        rows.push(AdminTunnelRow {
            id: s.id.to_string(),
            workspace_id: s.workspace_id,
            workspace_name: ws_name,
            edge_node_id: s.edge_node_id,
            region: s.region,
            protocol: s.protocol,
            subdomain: s.subdomain,
            tcp_port: s.tcp_port,
            local_target: s.local_target,
            client_version: s.client_version,
            client_ip: s.client_ip,
            bytes_in: s.bytes_in,
            bytes_out: s.bytes_out,
            request_count: s.request_count,
            connected_at: s.connected_at.to_string(),
        });
    }

    Ok(inertia::render(
        "admin/tunnels/index",
        props! {
            tunnels => rows,
        },
    ))
}

pub async fn force_disconnect(
    Authenticated(admin): Authenticated<User>,
    session: Session,
    mut tunnel_session: TunnelSession,
    Valid(input): Valid<ForceDisconnectInput>,
) -> laravel::Result<Redirect> {
    let reason = input
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Disconnected by administrator.")
        .to_owned();

    let session_id = tunnel_session.id.to_string();
    let edge_node_id = tunnel_session.edge_node_id.clone();
    let workspace_id = tunnel_session.workspace_id;

    edge_commands::publish_force_disconnect(&edge_node_id, &session_id, &reason).await?;

    if tunnel_session.disconnected_at.is_none() {
        update!(tunnel_session {
            disconnected_at: Some(laravel::now()),
            disconnect_reason: Some("admin_force_disconnect".to_owned()),
        })
        .await?;
    }

    let impersonator = session.get::<i64>("impersonator_user_id");
    audit::record(
        Some(admin.id),
        impersonator,
        Some(workspace_id),
        "admin.tunnel.force_disconnect",
        Some("tunnel_session"),
        Some(session_id.clone()),
        serde_json::json!({
            "edge_node_id": edge_node_id,
            "reason": reason,
        }),
        None,
    )
    .await?;

    Ok(Redirect::to("/admin/tunnels").with("status", format!("Force-disconnected tunnel {session_id}.")))
}
