use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::MAX_CONTROL_FRAME_BYTES;
use crate::error::ProtocolError;
use crate::policy::{EdgePolicyConfig, TcpPolicyConfig};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PathRouteSpec {
    pub id: String,
    pub prefix: String,
    pub target: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[allow(clippy::large_enum_variant)]
pub enum TunnelSpec {
    Http {
        tunnel_key: String,
        subdomain: Option<String>,
        custom_domain: Option<String>,
        local_target: String,
        #[serde(default)]
        path_routes: Vec<PathRouteSpec>,
        #[serde(default)]
        policy: EdgePolicyConfig,
        #[serde(default = "default_true")]
        replay_inbox: bool,
    },
    Tcp {
        tunnel_key: String,
        requested_port: Option<u16>,
        local_target: String,
        #[serde(default)]
        policy: TcpPolicyConfig,
    },
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ControlRequest {
    Hello {
        protocol_version: u16,
        client_version: String,
        resume_token: Option<String>,
        tunnels: Vec<TunnelSpec>,
    },
    Ping {
        ts_millis: u64,
    },
    GracefulClose {
        reason: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AssignedTunnel {
    Http {
        tunnel_key: String,
        subdomain: String,
        domain: String,
        public_url: String,
        local_target: String,
    },
    Tcp {
        tunnel_key: String,
        port: u16,
        public_addr: String,
        local_target: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateNotice {
    pub latest_version: String,
    pub message: String,
    pub required: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RejectCode {
    InvalidToken,
    TokenExpired,
    TokenRevoked,
    InsufficientScope,
    AccountSuspended,
    EmailUnverified,
    CooldownActive,
    PlanLimitExceeded,
    BandwidthQuotaExceeded,
    CustomSubdomainForbidden,
    TcpForbidden,
    SubdomainTaken,
    SubdomainReserved,
    SubdomainBlocked,
    CustomDomainUnverified,
    StaticPortNotOwned,
    NoFreeTcpPort,
    ClientVersionTooOld,
    ProtocolMismatch,
    InternalError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DisconnectCode {
    SessionTimeout,
    AdminForceDisconnect,
    BandwidthQuotaExceeded,
    AccountSuspended,
    EdgeDraining,
    HeartbeatTimeout,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ControlEvent {
    Welcome {
        session_id: String,
        edge_node_id: String,
        region: String,
        resume_token: String,
        grace_hold_seconds: u32,
        tunnels: Vec<AssignedTunnel>,
        max_session_seconds: Option<u64>,
        motd: Option<String>,
        update_notice: Option<UpdateNotice>,
    },
    Rejected {
        code: RejectCode,
        message: String,
        retry_after_seconds: Option<u64>,
        upgrade_url: Option<String>,
    },
    Pong {
        ts_millis: u64,
    },
    InboxReplayStarting {
        tunnel_key: String,
        queued_count: u32,
    },
    SessionWarning {
        message: String,
        seconds_remaining: Option<u64>,
    },
    ForceDisconnect {
        code: DisconnectCode,
        message: String,
        reconnect_allowed: bool,
    },
}

pub async fn write_control_frame<W, T>(writer: &mut W, message: &T) -> Result<(), ProtocolError>
where
    W: AsyncWrite + Unpin,
    T: Serialize,
{
    let payload = serde_json::to_vec(message)?;
    if payload.len() > MAX_CONTROL_FRAME_BYTES {
        return Err(ProtocolError::FrameTooLarge {
            size: payload.len(),
            max: MAX_CONTROL_FRAME_BYTES,
        });
    }

    let len = (payload.len() as u32).to_be_bytes();
    writer.write_all(&len).await?;
    writer.write_all(&payload).await?;
    writer.flush().await?;
    Ok(())
}

pub async fn read_control_frame<R, T>(reader: &mut R) -> Result<T, ProtocolError>
where
    R: AsyncRead + Unpin,
    T: DeserializeOwned,
{
    let mut len_buf = [0u8; 4];
    reader.read_exact(&mut len_buf).await?;
    let size = u32::from_be_bytes(len_buf) as usize;
    if size > MAX_CONTROL_FRAME_BYTES {
        return Err(ProtocolError::FrameTooLarge {
            size,
            max: MAX_CONTROL_FRAME_BYTES,
        });
    }

    let mut payload = vec![0u8; size];
    reader.read_exact(&mut payload).await?;
    Ok(serde_json::from_slice(&payload)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PROTOCOL_VERSION;

    #[tokio::test]
    async fn round_trips_control_request_and_event() {
        let req = ControlRequest::Hello {
            protocol_version: PROTOCOL_VERSION,
            client_version: "0.1.0".to_owned(),
            resume_token: Some("res_123".to_owned()),
            tunnels: vec![TunnelSpec::Http {
                tunnel_key: "web".to_owned(),
                subdomain: Some("demo".to_owned()),
                custom_domain: None,
                local_target: "http://127.0.0.1:3000".to_owned(),
                path_routes: vec![],
                policy: EdgePolicyConfig::default(),
                replay_inbox: true,
            }],
        };

        let mut buf = Vec::new();
        write_control_frame(&mut buf, &req).await.expect("write");
        let decoded: ControlRequest = read_control_frame(&mut buf.as_slice()).await.expect("read");
        assert_eq!(decoded, req);

        let evt = ControlEvent::Welcome {
            session_id: "sess-1".to_owned(),
            edge_node_id: "local-1".to_owned(),
            region: "default".to_owned(),
            resume_token: "res_456".to_owned(),
            grace_hold_seconds: 45,
            tunnels: vec![AssignedTunnel::Http {
                tunnel_key: "web".to_owned(),
                subdomain: "demo".to_owned(),
                domain: "telpora.localhost".to_owned(),
                public_url: "http://demo.telpora.localhost:8080".to_owned(),
                local_target: "http://127.0.0.1:3000".to_owned(),
            }],
            max_session_seconds: Some(3600),
            motd: Some("Welcome to Telpora.".to_owned()),
            update_notice: None,
        };

        let mut evt_buf = Vec::new();
        write_control_frame(&mut evt_buf, &evt).await.expect("write evt");
        let decoded_evt: ControlEvent = read_control_frame(&mut evt_buf.as_slice()).await.expect("read evt");
        assert_eq!(decoded_evt, evt);
    }

    #[tokio::test]
    async fn rejects_oversized_control_frame_on_read() {
        let len = ((MAX_CONTROL_FRAME_BYTES + 1) as u32).to_be_bytes();
        let err = read_control_frame::<_, ControlRequest>(&mut len.as_slice())
            .await
            .expect_err("oversized frame should fail");
        assert!(matches!(err, ProtocolError::FrameTooLarge { .. }));
    }
}
