# Technical Spec: Internal Edge API, Redis Keyspace & Broadcasting

> Contract between `server` (`laravel-rust` Control Plane) and `crates/edge` (`telpora-edge`), supporting both **embedded mode** (in-process trait implementation) and **standalone multi-region mode** (authenticated HTTP + Redis).

## 1. `ControlPlaneClient` Trait Boundary
`crates/edge` communicates with the control plane strictly through an async trait:
- `authenticate_session(req) -> Result<SessionGrant, RejectPayload>`
- `report_session_closed(session_id, stats, reason)`
- `report_usage_batch(Vec<SessionUsageDelta>)`
- `capture_offline_webhook(OfflineWebhookPayload) -> Result<Uuid, CaptureError>`
- `create_edge_otp_challenge(tunnel_session_id, email) -> Result<(), OtpError>`
- `verify_edge_otp_challenge(tunnel_session_id, email_or_token, code) -> Result<String, OtpError>`
- `check_certificate_allowed(domain) -> Result<bool, Error>`

In **embedded mode**, `server` injects a direct in-process implementation calling `app::actions::*`.
In **standalone mode**, `edge` uses an HTTP client calling `/internal/v1/*` with header `X-Telpora-Internal-Secret: <TELPORA_EDGE_SECRET>` (constant-time verified, never exposed publicly through Caddy).

---

## 2. Internal Control Plane HTTP Endpoints (`/internal/v1/*`)

| Method & Path | Purpose |
| --- | --- |
| `POST /internal/v1/sessions/authenticate` | Validates Bearer API token, user suspension, email verification, cooldown, plan limits, subdomain/domain/TCP port ownership, blocked patterns, min client version & MOTD; creates `tunnel_sessions` row(s); returns `SessionGrant` (effective limits, resolved routes, `skip_interstitial`, `inbox_enabled`). |
| `POST /internal/v1/sessions/{id}/disconnect` | Marks `tunnel_sessions.disconnected_at`, flushes final `bytes_in`/`bytes_out`/`request_count`, sets `cooldown_ends_at` if disconnected for `SessionTimeout`, broadcasts tunnel disconnect event & checks user alerts. |
| `POST /internal/v1/usage/flush` | Batch-increments `tunnel_sessions` & `workspace_usage_monthly` every 30s; triggers `quota.warning_80` / `quota.exceeded` alerts and returns any workspace IDs that just exceeded quota so Edge can disconnect them. |
| `POST /internal/v1/inbox/capture` | Persists an offline incoming webhook into `webhook_inbox_deliveries` if workspace plan & subdomain allow it. |
| `POST /internal/v1/edge-otp/send` | Creates `edge_otp_challenges` row and dispatches transactional email via `laravel-rust` queue. |
| `POST /internal/v1/edge-otp/verify` | Verifies 6-digit OTP or signed magic link token (max 5 attempts, 10m TTL) and returns verified email. |
| `GET /internal/can-issue-certificate?domain=<host>` | Caddy On-Demand TLS ask endpoint. Gated to loopback (`127.0.0.1` / `::1`) OR `X-Telpora-Internal-Secret`. Returns `200 OK` only for infra hosts, verified `custom_domains`, or live tunnels in Redis; `404` otherwise. |

---

## 3. Redis Keyspace & Pub/Sub Channels

| Key / Channel | Type | TTL | Purpose |
| --- | --- | --- | --- |
| `telpora:edge:node:{node_id}` | Hash | 30s (renewed every 10s) | Edge node health, region, public host, active tunnel count. |
| `telpora:route:http:{host}` | JSON String | 60s (heartbeat) | Live route owner (`edge_node_id`, `session_id`, `workspace_id`, `state`: `active\|grace_hold`). Prevents cross-region subdomain collisions! |
| `telpora:route:tcp:{region}:{port}` | JSON String | 60s (heartbeat) | Live TCP port lock (`edge_node_id`, `session_id`, `workspace_id`). |
| `telpora:workspace:{id}:active_count` | Set of `session_id` | Reconciled | Fast concurrent tunnel counter across all regions. |
| `telpora:ratelimit:tunnel:{session_id}:{window}` | Integer | 60s | Sliding/fixed-window per-tunnel request counter. |
| `telpora:ip_preset:{slug}` | JSON String | 24h | Cached provider CIDR list (`stripe`, `github`) synced by scheduler. |
| `telpora:cmd:edge:{node_id}` | Pub/Sub Channel | — | Control commands from Admin/Control Plane to a specific edge node (`ForceDisconnect { session_id, reason }`, `ReloadSettings`). |
| `telpora:cmd:edge:all` | Pub/Sub Channel | — | Broadcast commands to all edge nodes (`SuspendWorkspace { workspace_id }`, `ReloadBlockedSubdomains`). |

---

## 4. WebSocket Broadcasting Channels (Reverb -> Inertia UI)
Configured in `server/src/routes/channels.rs`:
- `private-admin.tunnels` (authorized only for `user.is_admin()`):
  - `tunnel.connected` (`TunnelSummary`)
  - `tunnel.updated` (periodic bytes/request delta)
  - `tunnel.disconnected` (`session_id`, `reason`)
- `private-workspace.{workspace_id}` (authorized for active members of `workspace_id`):
  - `tunnel.connected` / `tunnel.disconnected`
  - `inbox.delivery_received` / `inbox.delivery_replayed`
  - `domain.status_updated`

---

## 5. Public Client Discovery API (`/api/v1/*`)
- `POST /api/v1/auth/device/code` — Initiate CLI device-flow login.
- `POST /api/v1/auth/device/poll` — Poll for user approval & receive freshly minted API token once.
- `GET /api/v1/whoami` — Validate Bearer token, return user/workspace/plan summary & token scopes.
- `GET /api/v1/regions` — Return healthy edge regions (from `telpora:edge:node:*`) + ping endpoints for CLI `--region=auto`.
- `GET /api/v1/client/latest` — Return latest CLI release metadata / min required version (optional mirror of GitHub Releases).
