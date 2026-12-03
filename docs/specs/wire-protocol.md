# Technical Spec: Telpora Wire Protocol (`telpora-protocol`)

> Authoritative wire contract shared by `crates/protocol`, `crates/edge`, and `client`. All breaking changes bump `PROTOCOL_VERSION`.

## 1. Transport Layer
1. Client opens a TLS WebSocket connection to:
   - `wss://<edge-host>/_telpora/control` (or `ws://` in local dev)
   - Required HTTP upgrade headers:
     - `Authorization: Bearer <api_token>` (never put secrets in query strings!)
     - `X-Telpora-Protocol: 1`
     - `X-Telpora-Client-Version: <semver>`
2. Once upgraded, binary WebSocket frames are wrapped in a `tokio::io::AsyncRead + AsyncWrite` stream adapter feeding **`yamux::Connection`** (`Mode::Client` on CLI, `Mode::Server` on Edge):
   - Max frame size: 64 KiB per Yamux chunk; window size: 1 MiB per stream (tunable).
   - Keepalive: application-level control heartbeats every `15s`; idle dead-peer timeout `45s`.

---

## 2. Control Stream (First Client-Opened Yamux Stream)
Immediately after Yamux session establishment, the CLI opens **one persistent Control Stream** and sends length-prefixed JSON control frames (`u32` big-endian length + UTF-8 JSON payload, max 256 KiB per frame).

### Client -> Edge (`ControlRequest`)
```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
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
```

### `TunnelSpec`
```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TunnelSpec {
    Http {
        tunnel_key: String,          // client-side identifier (for telpora.toml multi-tunnel)
        subdomain: Option<String>,
        custom_domain: Option<String>,
        local_target: String,        // display/audit metadata only
        path_routes: Vec<PathRouteSpec>,
        policy: EdgePolicyConfig,
        replay_inbox: bool,          // auto-replay queued Cloud Webhook Inbox deliveries
    },
    Tcp {
        tunnel_key: String,
        requested_port: Option<u16>, // must be a reserved static port if set
        local_target: String,
        policy: TcpPolicyConfig,     // optional CIDR IP allowlist/denylist
    },
}
```

### Edge -> Client (`ControlEvent`)
```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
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
```

### Canonical `RejectCode` & `DisconnectCode`
- `InvalidToken`, `TokenExpired`, `TokenRevoked`, `InsufficientScope`
- `AccountSuspended`, `EmailUnverified`, `CooldownActive`
- `PlanLimitExceeded`, `BandwidthQuotaExceeded`, `CustomSubdomainForbidden`, `TcpForbidden`
- `SubdomainTaken`, `SubdomainReserved`, `SubdomainBlocked`, `CustomDomainUnverified`
- `StaticPortNotOwned`, `NoFreeTcpPort`
- `ClientVersionTooOld`
- `SessionTimeout`, `AdminForceDisconnect`, `EdgeDraining`

---

## 3. Data Streams (Edge-Opened Yamux Streams)
For every incoming visitor HTTP request, WebSocket upgrade, or TCP connection, `telpora-edge` opens a **new Yamux stream** toward the client.

The first bytes on every data stream are a compact length-prefixed binary header (`u32` big-endian length + `postcard`-encoded `StreamOpenHeader`):

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamOpenHeader {
    pub stream_id: [u8; 16],       // UUID v4 / request_id
    pub tunnel_key: String,        // routes stream to right local target / path route
    pub kind: StreamKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum StreamKind {
    Http {
        remote_ip: String,
        matched_route_id: Option<String>,
        is_inbox_replay: bool,
        inbox_delivery_id: Option<String>,
    },
    WebSocket {
        remote_ip: String,
        matched_route_id: Option<String>,
    },
    Tcp {
        remote_ip: String,
        remote_port: u16,
    },
}
```

### Data Stream Byte Flow
1. **`StreamKind::Http`:** After `StreamOpenHeader`, `edge` streams valid HTTP/1.1 request bytes (headers + streaming body) directly into the Yamux stream, and reads raw HTTP/1.1 response bytes (status + headers + streaming/chunked/SSE body) back until stream EOF.
2. **`StreamKind::WebSocket`:** Identical initial HTTP/1.1 `Upgrade: websocket` request + `101 Switching Protocols` response; afterward, raw bidirectional WebSocket frames stream transparently until either side closes.
3. **`StreamKind::Tcp`:** After `StreamOpenHeader`, raw TCP bytes flow bidirectionally (`copy_bidirectional`) with full concurrent stream independence.

---

## 4. Reconnect & Grace-Period Subdomain Hold State Machine
1. Client sends `Hello { resume_token: None, ... }` -> Edge assigns `session_id` + random `resume_token`, binds routes, replies `Welcome`.
2. If the WSS socket drops unexpectedly (not `GracefulClose` and not `ForceDisconnect { reconnect_allowed: false }`):
   - Edge keeps route reservation in `GraceHold` state for `grace_hold_seconds` (default `45s`).
   - Incoming requests during `GraceHold` return `503 Service Temporarily Unavailable` (or enter Cloud Webhook Inbox if enabled).
3. Client reconnects with exponential backoff (`1s, 2s, 4s, 8s, 15s` capped with jitter) sending `Hello { resume_token: Some(tok), ... }`.
4. If valid & within grace window, Edge atomically transfers active routes to the new Yamux session, clears `GraceHold`, and continues seamlessly.
5. If `GracefulClose` was sent or grace timer expires, Edge releases routes immediately and marks `tunnel_sessions.disconnected_at`.
