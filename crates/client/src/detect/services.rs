use std::collections::HashSet;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::net::TcpStream;

use crate::detect::{docker, herd};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DiscoveredService {
    pub id: String,
    pub name: String,
    pub source: String,   // "herd", "docker", "vite", "port"
    pub protocol: String, // "http" or "tcp"
    pub target: String,   // e.g. "http://127.0.0.1:3000" or "127.0.0.1:5432"
    pub suggested_subdomain: Option<String>,
    pub detail: String,
}

const COMMON_DEV_PORTS: &[(u16, &str, &str)] = &[
    (3000, "http", "Node / Next.js / Rails (:3000)"),
    (3001, "http", "Dev Server (:3001)"),
    (4000, "http", "Phoenix / GraphQL (:4000)"),
    (4321, "http", "Astro (:4321)"),
    (5000, "http", "Flask / API (:5000)"),
    (5173, "http", "Vite Dev Server (:5173)"),
    (5174, "http", "Vite Dev Server (:5174)"),
    (8000, "http", "Laravel / Python (:8000)"),
    (8080, "http", "HTTP Service (:8080)"),
    (8787, "http", "Cloudflare Worker (:8787)"),
    (5432, "tcp", "PostgreSQL (:5432)"),
    (3306, "tcp", "MySQL (:3306)"),
    (6379, "tcp", "Redis (:6379)"),
];

pub async fn discover_local_services(extra_dirs: &[PathBuf]) -> Vec<DiscoveredService> {
    let mut found = Vec::new();
    let mut seen_targets = HashSet::new();

    // 1. Scan Laravel Herd / Valet parked & linked sites + extra_dirs.
    for site in scan_herd_and_valet_sites(extra_dirs) {
        if seen_targets.insert(site.target.clone()) {
            found.push(site);
        }
    }

    // 2. Scan running Docker containers (`docker ps`) off the Tokio worker threads with a 2s cap.
    let docker_services = tokio::time::timeout(
        Duration::from_secs(2),
        tokio::task::spawn_blocking(scan_running_docker_containers),
    )
    .await
    .ok()
    .and_then(|r| r.ok())
    .unwrap_or_default();
    for svc in docker_services {
        if seen_targets.insert(svc.target.clone()) {
            found.push(svc);
        }
    }

    // 3. Scan extra directories for docker-compose.yml ports.
    for dir in extra_dirs {
        for p in docker::detect_docker_compose_ports(dir) {
            let target = format!("http://127.0.0.1:{}", p.host_port);
            if seen_targets.insert(target.clone()) {
                found.push(DiscoveredService {
                    id: format!("compose-{}-{}", p.service, p.host_port),
                    name: p.service.clone(),
                    source: "docker".into(),
                    protocol: "http".into(),
                    target,
                    suggested_subdomain: Some(sanitize_subdomain(&p.service)),
                    detail: format!("Docker Compose ({}:{})", p.service, p.host_port),
                });
            }
        }
    }

    // 4. Concurrently probe common localhost dev ports over both IPv4 and IPv6 loopback (fast 80ms timeout).
    let mut handles = Vec::new();
    for &(port, proto, label) in COMMON_DEV_PORTS {
        handles.push(tokio::spawn(async move {
            let v4: SocketAddr = ([127, 0, 0, 1], port).into();
            let v6: SocketAddr = ([0, 0, 0, 0, 0, 0, 0, 1], port).into();
            let open_v4 = tokio::time::timeout(Duration::from_millis(80), TcpStream::connect(v4))
                .await
                .is_ok_and(|r| r.is_ok());
            let open_v6 = if open_v4 {
                false
            } else {
                tokio::time::timeout(Duration::from_millis(80), TcpStream::connect(v6))
                    .await
                    .is_ok_and(|r| r.is_ok())
            };
            (open_v4 || open_v6, open_v6, port, proto, label)
        }));
    }

    for handle in handles {
        if let Ok((true, ipv6_only, port, proto, label)) = handle.await {
            let host = if ipv6_only { "[::1]" } else { "127.0.0.1" };
            let target = if proto == "http" {
                format!("http://{host}:{port}")
            } else {
                format!("{host}:{port}")
            };
            if seen_targets.insert(target.clone()) {
                let source = if port == 5173 || port == 5174 { "vite" } else { "port" };
                found.push(DiscoveredService {
                    id: format!("port-{port}"),
                    name: format!("localhost:{port}"),
                    source: source.into(),
                    protocol: proto.into(),
                    target,
                    suggested_subdomain: Some(format!("dev-{port}")),
                    detail: label.into(),
                });
            }
        }
    }

    found
}

fn scan_herd_and_valet_sites(extra_dirs: &[PathBuf]) -> Vec<DiscoveredService> {
    let mut results = Vec::new();
    let mut seen_hosts = HashSet::new();

    for dir in extra_dirs {
        if let Some(site) = herd::detect_herd_or_valet(dir)
            && seen_hosts.insert(site.host.clone())
        {
            results.push(DiscoveredService {
                id: format!("herd-{}", site.host),
                name: site.host.clone(),
                source: "herd".into(),
                protocol: "http".into(),
                target: site.target_url.clone(),
                suggested_subdomain: Some(sanitize_subdomain(site.host.split('.').next().unwrap_or(&site.host))),
                detail: format!("Herd / Valet{}", if site.has_tls_cert { " (HTTPS)" } else { "" }),
            });
        }
    }

    if let Some(home) = dirs::home_dir() {
        let valet_roots = [
            home.join("Library/Application Support/Herd/config/valet"),
            home.join(".config/herd/config/valet"),
            home.join(".config/valet"),
            home.join(".valet"),
        ];

        for root in valet_roots {
            if !root.is_dir() {
                continue;
            }
            let config_path = root.join("config.json");
            let certs_dir = root.join("Certificates");
            let sites_dir = root.join("Sites");

            let (tld, mut scan_dirs) = herd::read_valet_config(&config_path)
                .unwrap_or_else(|| (herd::read_valet_tld(&config_path), Vec::new()));

            // Always include the linked `Sites/` directory first so linked sites take priority.
            if sites_dir.is_dir() && !scan_dirs.iter().any(|p| p == &sites_dir) {
                scan_dirs.insert(0, sites_dir.clone());
            }

            let canonical_sites = std::fs::canonicalize(&sites_dir).unwrap_or_else(|_| sites_dir.clone());
            let mut visited_dirs = HashSet::new();

            for dir in scan_dirs {
                let canonical_dir = std::fs::canonicalize(&dir).unwrap_or_else(|_| dir.clone());
                if !visited_dirs.insert(canonical_dir.clone()) {
                    continue;
                }
                let is_linked_dir = canonical_dir == canonical_sites;
                let Ok(entries) = std::fs::read_dir(&dir) else {
                    continue;
                };

                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with('.') {
                        continue;
                    }
                    // Parked paths contain project folders (or symlinks to folders); skip plain files.
                    let entry_path = entry.path();
                    if !is_linked_dir && !entry_path.is_dir() {
                        continue;
                    }

                    let site_slug = name.to_ascii_lowercase();
                    let host = format!("{site_slug}.{tld}");
                    if !seen_hosts.insert(host.clone()) {
                        continue;
                    }

                    let has_tls_cert = certs_dir.join(format!("{host}.crt")).is_file();
                    let scheme = if has_tls_cert { "https" } else { "http" };
                    let kind_label = if is_linked_dir { "linked" } else { "parked" };
                    let proto_label = if has_tls_cert { "HTTPS" } else { "HTTP" };

                    results.push(DiscoveredService {
                        id: format!("herd-{host}"),
                        name: host.clone(),
                        source: "herd".into(),
                        protocol: "http".into(),
                        target: format!("{scheme}://{host}"),
                        suggested_subdomain: Some(sanitize_subdomain(&site_slug)),
                        detail: format!("Valet / Herd · {proto_label} ({kind_label})"),
                    });
                }
            }
        }
    }

    results.sort_by(|a, b| a.name.cmp(&b.name));
    results
}

fn scan_running_docker_containers() -> Vec<DiscoveredService> {
    let Ok(output) = Command::new("docker")
        .args(["ps", "--format", "{{.Names}}|{{.Ports}}"])
        .output()
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut services = Vec::new();
    for line in stdout.lines() {
        let Some((name, ports)) = line.split_once('|') else {
            continue;
        };
        for segment in ports.split(',') {
            if let Some((left, right)) = segment.trim().split_once("->")
                && let Some(host_port_str) = left.rsplit(':').next()
                && let Ok(port) = host_port_str.parse::<u16>()
            {
                let is_tcp_db = matches!(port, 5432 | 3306 | 6379 | 27017)
                    || right.contains("5432")
                    || right.contains("3306")
                    || right.contains("6379");
                let protocol = if is_tcp_db { "tcp" } else { "http" };
                let target = if protocol == "http" {
                    format!("http://127.0.0.1:{port}")
                } else {
                    format!("127.0.0.1:{port}")
                };
                services.push(DiscoveredService {
                    id: format!("docker-{name}-{port}"),
                    name: name.trim().to_owned(),
                    source: "docker".into(),
                    protocol: protocol.into(),
                    target,
                    suggested_subdomain: Some(sanitize_subdomain(name.trim())),
                    detail: format!("Docker container (:{port})"),
                });
            }
        }
    }
    services
}

fn sanitize_subdomain(raw: &str) -> String {
    let cleaned: String = raw
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' })
        .collect();
    cleaned.trim_matches('-').to_owned()
}
