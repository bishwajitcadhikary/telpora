# Phase 02: Multiplexed Tunnel Engine (HTTP, WS, SSE & Reconnect)

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 01](./phase-01-auth-workspaces-tokens.md)
- **Required Reading:**
  - [ADR-0001](../adr/0001-hybrid-cargo-workspace.md)
  - [ADR-0002](../adr/0002-wss-yamux-multiplexed-protocol.md)
  - [ADR-0003](../adr/0003-split-domain-and-caddy-tls.md)
  - [Spec: Wire Protocol](../specs/wire-protocol.md)
  - [Spec: Internal Edge API](../specs/internal-edge-api.md)
  - Skills: `telpora-protocol-and-edge`, `telpora-cli-and-inspector`

## Goal
Build the core Rust tunnel engine (`telpora-protocol` + `telpora-edge` + `telpora-cli`) so `telpora share http://localhost:3000` establishes a single WSS + Yamux tunnel carrying concurrent HTTP, full-duplex WebSockets, and unbuffered SSE streams with grace-hold auto-reconnect.

## Deliverables
- [x] **`crates/protocol` (`telpora-protocol`):**
  - Implement `ControlRequest`, `ControlEvent`, `TunnelSpec`, `StreamOpenHeader`, `StreamKind`, `RejectCode`, `DisconnectCode`, length-prefixed JSON control codec, and `postcard` binary stream header codec.
  - Define `TunnelTransport` abstraction + WebSocket-to-`AsyncRead`/`AsyncWrite` adapter for `yamux`.
- [x] **Migrations & Internal Control Plane API (`server`):**
  - Migration + model/policy/factory for `tunnel_sessions`.
  - Implement `ControlPlaneClient` in-process adapter + HTTP endpoints `POST /internal/v1/sessions/authenticate`, `POST /internal/v1/sessions/{id}/disconnect`, `POST /internal/v1/usage/flush`.
  - Spawn embedded `telpora-edge` inside `server` when `TELPORA_EMBEDDED_EDGE=true`.
- [x] **`crates/edge` (`telpora-edge`):**
  - WSS upgrade endpoint (`/_telpora/control`) authenticating `Authorization: Bearer <token>`, establishing Yamux server session, reading `ControlRequest::Hello`, sending `ControlEvent::Welcome`.
  - Session Hub (`hub.rs`) registering routes in memory + Redis (`telpora:route:http:{host}`, `telpora:edge:node:{id}`), enforcing heartbeat timeout and 45s `GraceHold` on unexpected disconnect with atomic `resume_token` reclaim.
  - Streaming HTTP/1.1 + WebSocket (`101`) + SSE proxy (`ingress.rs`) with zero per-request WS handshakes, injecting standard `X-Forwarded-*` and `X-Telpora-Request-Id` headers.
  - Support both split-domain (`TELPORA_APP_HOST` vs `*.TELPORA_TUNNEL_DOMAIN`) and single-domain local dev.
- [x] **`client` (`telpora-cli`):**
  - Implement `telpora share <target>` (`--subdomain`, `--region`, `--qr`, `--prevent-cors`).
  - Persistent WSS + Yamux client loop with heartbeat, exponential backoff auto-reconnect using `resume_token`, local Hyper HTTP/WS/SSE forwarder, styled terminal output + terminal QR code.
- [x] **User Portal (`server`):**
  - Add `pages/tunnels/index.tsx` showing the workspace's active & recent tunnel sessions.

## Acceptance Criteria
- A single WSS connection simultaneously proxies 50 concurrent HTTP requests, a live bidirectional WebSocket echo connection, and a streaming SSE response without buffering or stalling.
- Dropping the network socket holds the subdomain for 45s and auto-reconnect reclaims the identical public URL seamlessly.
- `Ctrl+C` sends `GracefulClose` and immediately releases the subdomain and marks `tunnel_sessions.disconnected_at`.

## Verification Gate
- Protocol codec unit & property tests in `telpora-protocol`.
- Real localhost end-to-end integration tests in `telpora-edge`: concurrent HTTP, large streaming body, SSE chunks, full-duplex WebSocket, and forced drop + grace-hold resume.
- Universal Phase Gate.
