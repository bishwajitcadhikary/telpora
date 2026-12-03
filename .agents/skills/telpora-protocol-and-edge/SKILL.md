---
name: telpora-protocol-and-edge
description: >-
  Guides development of crates/protocol (telpora-protocol) and crates/edge (telpora-edge):
  WSS + Yamux multiplexing, streaming HTTP/WS/SSE/TCP proxying, embedded vs standalone edge
  modes, Redis keyspace & Pub/Sub, ordered edge policy pipeline, offline webhook capture, and
  Caddy On-Demand TLS. Use when touching crates/protocol/, crates/edge/, or server internal edge hooks.
---

# Telpora Wire Protocol & Edge Gateway Guide

Always read [ADR-0001](../../../docs/adr/0001-hybrid-cargo-workspace.md), [ADR-0002](../../../docs/adr/0002-wss-yamux-multiplexed-protocol.md), [Spec: Wire Protocol](../../../docs/specs/wire-protocol.md), [Spec: Internal Edge API](../../../docs/specs/internal-edge-api.md), and [Spec: Security & Policies](../../../docs/specs/security-and-policies.md) before modifying protocol or edge code.

## 1. Crate Boundary Rules
- `crates/protocol` has ZERO database, Redis, or web-framework dependencies. All breaking framing changes bump `PROTOCOL_VERSION`.
- `crates/edge` NEVER imports `server` (`app`) models directly. Every Control Plane call goes through `ControlPlaneClient` (in-process adapter in embedded mode; signed `/internal/v1/*` HTTP client in standalone mode).

## 2. WSS + Yamux Multiplexing Invariants
- Never open a new WebSocket connection per visitor HTTP/TCP request. One WSS connection carries one `yamux::Connection` per CLI session:
  - Client opens Stream 0 for length-prefixed JSON `ControlRequest`/`ControlEvent` messages.
  - Edge opens Streams 1..N for visitor traffic, each prefixed with `postcard`-encoded `StreamOpenHeader`.
- Stream HTTP bodies, SSE chunks, WebSocket frames, and TCP sockets **without** buffering entire bodies in memory — the ONLY exception is when Edge Webhook HMAC Verification or Offline Webhook Inbox Capture is enabled for that tunnel, where reads MUST enforce `max_payload_bytes` strictly.
- For TCP tunnels (`crates/edge/src/tcp.rs`), EVERY accepted `TcpStream` MUST spawn an independent Yamux `StreamKind::Tcp` stream with `tokio::io::copy_bidirectional` (never share mutable connection state across peers).

## 3. Reconnect & Grace-Period Hold
- On unexpected WSS disconnect (no `GracefulClose`, no `ForceDisconnect { reconnect_allowed: false }`), transition routes in memory + Redis to `GraceHold` for `grace_hold_seconds` (default 45s) keyed by `(workspace_id, resume_token)`.
- On `GracefulClose` or grace timer expiry, atomically delete Redis route locks (`telpora:route:*`), close any bound `TcpListener`, and call `report_session_closed`.

## 4. Exact Edge Policy Pipeline Order
Always evaluate incoming HTTP/WS visitor requests in this exact order before opening a Yamux stream:
1. Host/route lookup (live tunnel vs `GraceHold` vs Offline Webhook Inbox)
2. IP Allowlist/Denylist (CIDR + cached Redis presets `stripe`, `github`) — only trust `X-Forwarded-For` from configured proxy CIDRs
3. Payload size cap (`413`) & Redis rate limiter (`429` + `Retry-After`)
4. Free-tier anti-phishing interstitial (`!skip_interstitial`, HTML browser GET only, `X-Telpora-Skip-Warning` or signed cookie bypass)
5. Edge Webhook HMAC Verification (`401`, constant-time compare, ±5m replay check)
6. Edge Auth Gate (Basic / Bearer constant-time, or Real Email OTP `/__telpora_auth` with open-redirect guard)
7. Header rewriting & Yamux stream forwarding

## 5. Caddy On-Demand TLS Safety
- `/internal/can-issue-certificate` MUST reject external unauthenticated requests (loopback or `X-Telpora-Internal-Secret` only).
- Return `200 OK` exclusively for infrastructure hosts, DNS-verified custom domains, or active Redis tunnel hosts; return `404` otherwise to prevent Let's Encrypt rate-limit abuse.

## 6. Verification
```sh
cargo test -p telpora-protocol -p telpora-edge
cargo clippy -p telpora-protocol -p telpora-edge --all-targets -- -D warnings
```
