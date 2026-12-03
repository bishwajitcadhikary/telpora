use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use telpora_protocol::control::{PathRouteSpec, TunnelSpec};
use telpora_protocol::policy::TcpPolicyConfig;

use crate::config::ProjectConfig;
use crate::static_server::{StaticServerHandle, StaticServerOptions, start_static_server};
use crate::tunnel::build_edge_policy;
use crate::tunnel::forwarder::{HostHeaderMode, LocalTarget, TunnelRouteTable, TunnelRoutingMap, parse_header_pair};

pub struct CompiledStack {
    pub specs: Vec<TunnelSpec>,
    pub routing: TunnelRoutingMap,
    pub static_servers: Vec<StaticServerHandle>,
}

/// Compiles a validated `ProjectConfig` (`telpora.toml`) into protocol `TunnelSpec`s,
/// local forwarding `TunnelRoutingMap`, and any embedded `StaticServerHandle`s.
pub async fn compile_project_stack(project: &ProjectConfig, no_inbox_replay: bool) -> Result<CompiledStack, String> {
    compile_project_stack_with_base_dir(project, no_inbox_replay, None).await
}

pub async fn compile_project_stack_with_base_dir(
    project: &ProjectConfig,
    no_inbox_replay: bool,
    base_dir: Option<&Path>,
) -> Result<CompiledStack, String> {
    project.validate().map_err(|e| e.to_string())?;

    let mut static_servers: Vec<StaticServerHandle> = Vec::new();
    let mut specs = Vec::with_capacity(project.tunnels.len());
    let mut routing = TunnelRoutingMap::new();

    for (key, tunnel_cfg) in &project.tunnels {
        if tunnel_cfg.kind.trim().eq_ignore_ascii_case("tcp") {
            let local_target =
                Arc::new(LocalTarget::parse(&tunnel_cfg.target, false).map_err(|e| format!("tunnels.{key}: {e}"))?);
            specs.push(TunnelSpec::Tcp {
                tunnel_key: key.clone(),
                requested_port: tunnel_cfg.port,
                local_target: local_target.connect_addr(),
                policy: TcpPolicyConfig {
                    allow_cidrs: tunnel_cfg.policy.allow_cidrs.clone(),
                    deny_cidrs: tunnel_cfg.policy.deny_cidrs.clone(),
                },
            });
            routing.insert(key.clone(), TunnelRouteTable::single(local_target));
            continue;
        }

        let resolved_static_dir = {
            let raw = Path::new(&tunnel_cfg.target);
            if raw.is_absolute() {
                raw.to_path_buf()
            } else if let Some(base) = base_dir {
                base.join(raw)
            } else {
                raw.to_path_buf()
            }
        };

        let effective_target = if resolved_static_dir.is_dir() {
            let handle = start_static_server(StaticServerOptions {
                root: resolved_static_dir,
                spa: tunnel_cfg.spa,
                dir_listing: tunnel_cfg.dir_listing,
            })
            .await
            .map_err(|e| format!("tunnels.{key}: failed starting static server: {e}"))?;
            let url = handle.local_url();
            static_servers.push(handle);
            url
        } else {
            tunnel_cfg.target.clone()
        };

        let mut req_headers = Vec::new();
        for (hk, hv) in &tunnel_cfg.headers.request_set {
            req_headers.push(parse_header_pair(&format!("{hk}: {hv}")).map_err(|e| format!("tunnels.{key}: {e}"))?);
        }
        let mut resp_headers = Vec::new();
        for (hk, hv) in &tunnel_cfg.headers.response_set {
            resp_headers.push(parse_header_pair(&format!("{hk}: {hv}")).map_err(|e| format!("tunnels.{key}: {e}"))?);
        }

        let host_header = HostHeaderMode::parse(tunnel_cfg.host_header.as_deref());
        let default_target = Arc::new(
            LocalTarget::parse_with_options(
                &effective_target,
                host_header.clone(),
                req_headers.clone(),
                resp_headers.clone(),
                tunnel_cfg.prevent_cors,
            )
            .map_err(|e| format!("tunnels.{key}: {e}"))?,
        );

        let mut path_routes = Vec::new();
        let mut route_targets = HashMap::new();
        for (idx, route) in tunnel_cfg.routes.iter().enumerate() {
            let route_id = format!("{key}-r{idx}");
            let route_target = Arc::new(
                LocalTarget::parse_with_options(
                    &route.target,
                    host_header.clone(),
                    req_headers.clone(),
                    resp_headers.clone(),
                    tunnel_cfg.prevent_cors,
                )
                .map_err(|e| format!("tunnels.{key}.routes[{idx}]: {e}"))?,
            );
            path_routes.push(PathRouteSpec {
                id: route_id.clone(),
                prefix: route.prefix.trim().to_owned(),
                target: route_target.connect_addr(),
            });
            route_targets.insert(route_id, route_target);
        }

        let policy = build_edge_policy(
            tunnel_cfg.policy.allow_cidrs.clone(),
            tunnel_cfg.policy.deny_cidrs.clone(),
            tunnel_cfg.policy.allow_presets.clone(),
            tunnel_cfg.policy.basic_auth.clone(),
            tunnel_cfg.policy.bearer_token.clone(),
            tunnel_cfg.policy.email_auth.clone(),
            tunnel_cfg.policy.verify_webhook.clone(),
            tunnel_cfg.policy.rate_limit_rpm,
            tunnel_cfg.policy.max_payload_bytes,
        )
        .map_err(|e| format!("tunnels.{key}: {e}"))?;

        specs.push(TunnelSpec::Http {
            tunnel_key: key.clone(),
            subdomain: tunnel_cfg.subdomain.clone(),
            custom_domain: tunnel_cfg.domain.clone(),
            local_target: default_target.connect_addr(),
            path_routes,
            policy,
            replay_inbox: tunnel_cfg.replay_inbox && !no_inbox_replay,
        });
        routing.insert(
            key.clone(),
            TunnelRouteTable {
                scope_key: format!("stack:{key}"),
                default_target,
                path_routes: route_targets,
            },
        );
    }

    Ok(CompiledStack {
        specs,
        routing,
        static_servers,
    })
}
