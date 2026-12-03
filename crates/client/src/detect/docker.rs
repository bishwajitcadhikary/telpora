use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedDockerPort {
    pub service: String,
    pub host_port: u16,
}

const COMPOSE_FILES: &[&str] = &[
    "compose.yaml",
    "compose.yml",
    "docker-compose.yml",
    "docker-compose.yaml",
];

pub fn detect_docker_compose_ports(cwd: &Path) -> Vec<DetectedDockerPort> {
    for name in COMPOSE_FILES {
        let path = cwd.join(name);
        if path.is_file()
            && let Ok(content) = std::fs::read_to_string(&path)
        {
            let ports = parse_compose_ports(&content);
            if !ports.is_empty() {
                return ports;
            }
        }
    }
    Vec::new()
}

pub fn parse_compose_ports(yaml: &str) -> Vec<DetectedDockerPort> {
    let mut results = Vec::new();
    let mut in_services = false;
    let mut services_indent: usize = 0;
    let mut current_service: Option<(String, usize)> = None;
    let mut in_ports = false;
    let mut ports_indent: usize = 0;

    for raw_line in yaml.lines() {
        let line = raw_line.split('#').next().unwrap_or("");
        if line.trim().is_empty() {
            continue;
        }
        let indent = line.chars().take_while(|c| *c == ' ').count();
        let trimmed = line.trim();

        if trimmed == "services:" {
            in_services = true;
            services_indent = indent;
            current_service = None;
            in_ports = false;
            continue;
        }

        if !in_services {
            continue;
        }

        if indent <= services_indent {
            in_services = false;
            in_ports = false;
            current_service = None;
            continue;
        }

        if in_ports && indent <= ports_indent {
            in_ports = false;
        }

        if let Some((_, svc_indent)) = &current_service
            && indent <= *svc_indent
        {
            current_service = None;
            in_ports = false;
        }

        if current_service.is_none()
            && let Some(svc_name) = trimmed.strip_suffix(':')
            && !svc_name.is_empty()
            && !svc_name.contains(' ')
        {
            current_service = Some((svc_name.to_owned(), indent));
            continue;
        }

        if current_service.is_some() && trimmed == "ports:" {
            in_ports = true;
            ports_indent = indent;
            continue;
        }

        if in_ports && let Some((ref svc_name, _)) = current_service {
            if let Some(rest) = trimmed.strip_prefix('-') {
                let item = rest.trim().trim_matches('"').trim_matches('\'');
                if let Some(port) = extract_short_syntax_host_port(item) {
                    results.push(DetectedDockerPort {
                        service: svc_name.clone(),
                        host_port: port,
                    });
                } else if let Some(pub_val) = item.strip_prefix("published:")
                    && let Ok(port) = pub_val.trim().trim_matches('"').trim_matches('\'').parse::<u16>()
                {
                    results.push(DetectedDockerPort {
                        service: svc_name.clone(),
                        host_port: port,
                    });
                }
            } else if let Some(pub_val) = trimmed.strip_prefix("published:")
                && let Ok(port) = pub_val.trim().trim_matches('"').trim_matches('\'').parse::<u16>()
            {
                results.push(DetectedDockerPort {
                    service: svc_name.clone(),
                    host_port: port,
                });
            }
        }
    }

    results
}

fn extract_short_syntax_host_port(spec: &str) -> Option<u16> {
    let without_proto = spec.split('/').next()?;
    let parts: Vec<&str> = without_proto.split(':').collect();
    match parts.as_slice() {
        // "8080:80"
        [host_port, _container] => host_port.parse::<u16>().ok(),
        // "127.0.0.1:3000:3000" or "0.0.0.0:8000:80"
        [bind_ip, host_port, _container] if *bind_ip == "127.0.0.1" || *bind_ip == "0.0.0.0" || bind_ip.is_empty() => {
            host_port.parse::<u16>().ok()
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_short_and_long_docker_compose_ports() {
        let yaml = r#"
services:
  web:
    image: nginx
    ports:
      - "8080:80"
      - "127.0.0.1:3000:3000/tcp"
  vite:
    image: node:22
    ports:
      - target: 5173
        published: 5173
        protocol: tcp
"#;
        let ports = parse_compose_ports(yaml);
        assert_eq!(
            ports,
            vec![
                DetectedDockerPort {
                    service: "web".to_owned(),
                    host_port: 8080,
                },
                DetectedDockerPort {
                    service: "web".to_owned(),
                    host_port: 3000,
                },
                DetectedDockerPort {
                    service: "vite".to_owned(),
                    host_port: 5173,
                },
            ]
        );
    }
}
