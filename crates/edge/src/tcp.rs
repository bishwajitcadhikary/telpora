use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::sync::atomic::Ordering;

use telpora_protocol::frame::{StreamKind, StreamOpenHeader, write_stream_header};
use telpora_protocol::policy::TcpPolicyConfig;
use tokio::net::TcpListener;
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

use crate::hub::ActiveSession;

pub struct TcpListenerHandle {
    pub port: u16,
    session_tx: watch::Sender<Option<ActiveSession>>,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

impl TcpListenerHandle {
    pub fn set_session(&self, session: Option<ActiveSession>) {
        let _ = self.session_tx.send(session);
    }

    pub fn shutdown(&mut self) {
        let _ = self.session_tx.send(None);
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
    }
}

impl Drop for TcpListenerHandle {
    fn drop(&mut self) {
        self.shutdown();
    }
}

pub async fn spawn_tcp_listener(
    bind_host: &str,
    port: u16,
    tunnel_key: String,
    session: ActiveSession,
    policy: TcpPolicyConfig,
) -> Result<TcpListenerHandle, std::io::Error> {
    let listener = TcpListener::bind((bind_host, port)).await?;
    let bound_port = listener.local_addr()?.port();

    let (session_tx, session_rx) = watch::channel(Some(session));
    let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();

    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut shutdown_rx => {
                    break;
                }
                accepted = listener.accept() => {
                    let Ok((mut socket, peer_addr)) = accepted else {
                        break;
                    };

                    let peer_ip = normalize_ip(peer_addr.ip());
                    if !evaluate_tcp_policy(&policy, peer_ip) {
                        drop(socket);
                        continue;
                    }

                    let Some(active_session) = session_rx.borrow().clone() else {
                        drop(socket);
                        continue;
                    };

                    let key = tunnel_key.clone();
                    tokio::spawn(async move {
                        let Ok(mut mux_stream) = active_session.mux.open_stream().await else {
                            return;
                        };

                        let header = StreamOpenHeader {
                            stream_id: *Uuid::new_v4().as_bytes(),
                            tunnel_key: key,
                            kind: StreamKind::Tcp {
                                remote_ip: peer_ip.to_string(),
                                remote_port: peer_addr.port(),
                            },
                        };

                        if write_stream_header(&mut mux_stream, &header).await.is_err() {
                            return;
                        }

                        if let Ok((from_peer, from_mux)) =
                            tokio::io::copy_bidirectional(&mut socket, &mut mux_stream).await
                        {
                            active_session.request_count.fetch_add(1, Ordering::Relaxed);
                            active_session.bytes_in.fetch_add(from_peer, Ordering::Relaxed);
                            active_session.bytes_out.fetch_add(from_mux, Ordering::Relaxed);
                        }
                    });
                }
            }
        }
    });

    Ok(TcpListenerHandle {
        port: bound_port,
        session_tx,
        shutdown_tx: Some(shutdown_tx),
    })
}

pub fn evaluate_tcp_policy(policy: &TcpPolicyConfig, ip: IpAddr) -> bool {
    let ip = normalize_ip(ip);

    if policy.deny_cidrs.iter().any(|cidr| cidr_matches(cidr, ip)) {
        return false;
    }

    if !policy.allow_cidrs.is_empty() {
        return policy.allow_cidrs.iter().any(|cidr| cidr_matches(cidr, ip));
    }

    true
}

pub fn cidr_matches(spec: &str, ip: IpAddr) -> bool {
    let trimmed = spec.trim();
    if trimmed.is_empty() {
        return false;
    }

    let ip = normalize_ip(ip);
    if let Some((addr_str, prefix_str)) = trimmed.split_once('/') {
        let Ok(net_addr) = addr_str.trim().parse::<IpAddr>() else {
            return false;
        };
        let Ok(prefix_len) = prefix_str.trim().parse::<u8>() else {
            return false;
        };

        match (normalize_ip(net_addr), ip) {
            (IpAddr::V4(net), IpAddr::V4(target)) => ipv4_cidr_matches(net, target, prefix_len),
            (IpAddr::V6(net), IpAddr::V6(target)) => ipv6_cidr_matches(net, target, prefix_len),
            _ => false,
        }
    } else {
        trimmed
            .parse::<IpAddr>()
            .map(normalize_ip)
            .is_ok_and(|exact| exact == ip)
    }
}

fn normalize_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        IpAddr::V4(v4) => IpAddr::V4(v4),
    }
}

fn ipv4_cidr_matches(net: Ipv4Addr, target: Ipv4Addr, prefix_len: u8) -> bool {
    if prefix_len > 32 {
        return false;
    }
    if prefix_len == 0 {
        return true;
    }
    let mask = u32::MAX << (32 - prefix_len);
    (u32::from(net) & mask) == (u32::from(target) & mask)
}

fn ipv6_cidr_matches(net: Ipv6Addr, target: Ipv6Addr, prefix_len: u8) -> bool {
    if prefix_len > 128 {
        return false;
    }
    if prefix_len == 0 {
        return true;
    }
    let mask = u128::MAX << (128 - prefix_len);
    (u128::from(net) & mask) == (u128::from(target) & mask)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_ipv4_and_ipv6_cidrs_with_deny_precedence() {
        let policy = TcpPolicyConfig {
            allow_cidrs: vec!["10.0.0.0/8".to_owned(), "2001:db8::/32".to_owned()],
            deny_cidrs: vec!["10.1.2.3".to_owned()],
        };

        assert!(evaluate_tcp_policy(&policy, "10.0.0.42".parse().unwrap()));
        assert!(!evaluate_tcp_policy(&policy, "10.1.2.3".parse().unwrap()));
        assert!(!evaluate_tcp_policy(&policy, "192.168.1.1".parse().unwrap()));
        assert!(evaluate_tcp_policy(&policy, "2001:db8::1".parse().unwrap()));
    }
}
