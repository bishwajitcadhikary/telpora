# Phase 04: Concurrent TCP Port Sharing & Static TCP Ports

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 03](./phase-03-quotas-subdomains-interstitial.md)
- **Required Reading:**
  - [ADR-0002](../adr/0002-wss-yamux-multiplexed-protocol.md)
  - [Spec: Wire Protocol](../specs/wire-protocol.md) (Sections 2–3)
  - [Spec: Database Schema](../specs/database-schema.md) (Section 4)
  - [Spec: CLI & Inspector](../specs/cli-and-inspector.md) (Section 1)
  - Skills: `telpora-protocol-and-edge`, `telpora-cli-and-inspector`

## Goal
Implement full concurrent TCP tunneling (fixing legacy Expose's single-connection overwrite limitation) plus workspace-reservable static TCP ports for persistent SSH, PostgreSQL, and Redis tunnels.

## Deliverables
- [x] **Migrations, Model & Portal (`server`):**
  - Create `reserved_tcp_ports` table + `ReservedTcpPort` model, policy, and factory.
  - Resource handler `src/http/handlers/reserved_tcp_ports.rs` (`index`, `store`, `destroy`) allocating free ports from the configured port pool (`app_settings.tcp_port_range`) within `plan.max_static_tcp_ports`.
  - Lowercase `kebab-case` Inertia page: `pages/tcp-ports/index.tsx`.
  - Update `sessions/authenticate` to enforce `plan.allow_tcp`, token scope `tunnel:tcp`, and static port ownership (`StaticPortNotOwned`).
- [x] **Concurrent TCP Listener Pool (`crates/edge/src/tcp.rs`):**
  - Bind a `tokio::net::TcpListener` on either the workspace's reserved static port or an ephemeral free port (locking `telpora:route:tcp:{region}:{port}` in Redis).
  - For **each** incoming TCP socket, spawn a task opening a dedicated Yamux `StreamKind::Tcp` stream and running `tokio::io::copy_bidirectional` with byte accounting toward workspace bandwidth.
  - Support optional CIDR IP allowlist/denylist (`TcpPolicyConfig`) on accepted TCP peer addresses before opening the Yamux stream.
  - Gracefully close listener and release port lock on tunnel disconnect (or hold during grace window for static/ephemeral resume).
- [x] **CLI (`client`):**
  - Implement `telpora share-tcp <local-host:port>` (`--port <reserved-port>`, `--region`, `--allow-ip`, `--deny-ip`) displaying `tcp://<edge-host>:<assigned-port>` and live connection counts.

## Acceptance Criteria
- 25+ concurrent TCP clients (e.g., echo/PostgreSQL-like concurrent streams) operate simultaneously over one `telpora share-tcp` session with zero cross-talk or connection drops.
- Workspace without `allow_tcp` or token lacking `tunnel:tcp` scope is cleanly rejected.
- Reserved static port always binds to the exact same port across reconnects and cannot be claimed by other workspaces.

## Verification Gate
- Concurrency integration test with 25 parallel TCP streams verifying payload integrity and byte counters.
- Feature tests for static port allocation, quota enforcement, and authorization.
- Universal Phase Gate.
