pub mod docker;
pub mod herd;
pub mod services;
pub mod vite;

use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DetectedTarget {
    Herd(herd::DetectedHerdSite),
    Docker(docker::DetectedDockerPort),
}

impl DetectedTarget {
    pub fn target_url(&self) -> String {
        match self {
            Self::Herd(site) => site.target_url.clone(),
            Self::Docker(port) => format!("http://127.0.0.1:{}", port.host_port),
        }
    }

    pub fn summary(&self) -> String {
        match self {
            Self::Herd(site) => format!(
                "Laravel Herd/Valet site `{}` (TLS cert: {})",
                site.host,
                if site.has_tls_cert { "present" } else { "none" }
            ),
            Self::Docker(port) => format!(
                "Docker Compose service `{}` on 127.0.0.1:{}",
                port.service, port.host_port
            ),
        }
    }
}

pub fn detect_cwd_target(cwd: &Path) -> Option<DetectedTarget> {
    if let Some(site) = herd::detect_herd_or_valet(cwd) {
        return Some(DetectedTarget::Herd(site));
    }
    if let Some(port) = docker::detect_docker_compose_ports(cwd).into_iter().next() {
        return Some(DetectedTarget::Docker(port));
    }
    None
}
