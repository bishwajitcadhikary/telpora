# ADR-0001: Hybrid Cargo Workspace Architecture

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Telpora has two fundamentally different workload profiles:
1. **SaaS Control Plane:** Web UI (Inertia + React), REST APIs, user accounts, workspaces, plans, auth, queues, mail, notifications, and Super-Admin panel — built on `laravel-rust`.
2. **Tunnel Data Plane (Edge Gateway):** Long-lived multiplexed WebSocket/Yamux connections, high-throughput streaming HTTP/WS/SSE/TCP proxying, and per-request edge security enforcement.

Running everything in a single monolithic crate prevents future multi-region edge scaling, while forcing separate deployments from day one adds friction for local development and single-node self-hosting.

## Decision
Structure `/Users/bishwajit/Frolax/telpora` as a single **Rust Cargo Workspace** with four members:

1. `crates/protocol` (`telpora-protocol`) — Pure wire protocol, control RPC messages, policy DTOs, and protocol versioning. Zero DB or HTTP framework dependencies.
2. `crates/edge` (`telpora-edge`) — Tunnel gateway crate exposing **both**:
   - A library API (`telpora_edge::serve(...)`) embedded inside `server` when `TELPORA_EMBEDDED_EDGE=true` (single-node dev & small deployments).
   - A standalone binary (`src/main.rs`) for horizontally scaled, multi-region edge deployments (`us-east`, `eu-central`, `ap-southeast`) communicating with `server` over Redis + the signed Internal Edge API.
3. `server` (`app`) — Existing `laravel-rust` control plane. **Must retain `[lib] name = "app"`** per `server/AGENTS.md` so framework discovery and `#[laravel::test]` integration tests work unchanged.
4. `client` (`telpora-cli`) — Zero-dependency static Rust CLI binary with an embedded Preact Local Web Inspector (`client/inspector/` via `rust-embed`).

## Dependency Direction (Strictly Enforced)
- `telpora-protocol` depends on nothing internal.
- `telpora-edge` depends on `telpora-protocol`.
- `telpora-cli` depends on `telpora-protocol`.
- `server` (`app`) depends on `telpora-protocol` and `telpora-edge` (for embedded mode).
- `telpora-edge` **never** imports `server` (`app`) models directly; it interacts through a narrow `ControlPlaneClient` trait (implemented in-process for embedded mode and via signed HTTP/Redis for standalone mode).

## Consequences
- Local development and single-VPS deployment run smoothly with one server binary + PostgreSQL + Redis.
- Multi-region edge scaling requires zero architecture changes — flip `TELPORA_EMBEDDED_EDGE=false` and deploy `telpora-edge` binaries per region.
- Clear crate boundaries stop agents from leaking SaaS database queries into hot-path proxy code.
