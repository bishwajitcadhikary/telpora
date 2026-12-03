# Telpora — Master Engineering Roadmap

> Master index linking all Architecture Decision Records (ADRs), Technical Specifications, and Phase Execution Epics. **Never work from memory alone**: before starting any phase, open its phase doc and the specs listed under its *Required Reading*.

---

## 1. Architecture Decision Records (`docs/adr/`)
- [0001-hybrid-cargo-workspace.md](./adr/0001-hybrid-cargo-workspace.md) — Cargo workspace (`protocol`, `edge`, `server`, `client`); embedded + standalone edge.
- [0002-wss-yamux-multiplexed-protocol.md](./adr/0002-wss-yamux-multiplexed-protocol.md) — Telpora-native binary multiplexed WSS + Yamux tunnel protocol.
- [0003-split-domain-and-caddy-tls.md](./adr/0003-split-domain-and-caddy-tls.md) — Split Control Plane / Tunnel domains + Caddy On-Demand TLS.
- [0004-workspace-and-plan-tenancy.md](./adr/0004-workspace-and-plan-tenancy.md) — Workspace-ready multi-tenancy + payment-ready Plan & Quota engine.
- [0005-frontend-base-ui-and-lowercase.md](./adr/0005-frontend-base-ui-and-lowercase.md) — Base UI shadcn/ui (Portal), Preact SPA (Inspector), strict lowercase filenames.

## 2. Authoritative Technical Specifications (`docs/specs/`)
- [database-schema.md](./specs/database-schema.md) — All PostgreSQL tables, indexes, constraints, and ownership invariants.
- [wire-protocol.md](./specs/wire-protocol.md) — WSS + Yamux control frames, binary stream headers, and grace-hold reconnect state machine.
- [internal-edge-api.md](./specs/internal-edge-api.md) — `ControlPlaneClient` trait, `/internal/v1/*` API, Redis keyspace/PubSub, Reverb channels, Caddy ask endpoint.
- [security-and-policies.md](./specs/security-and-policies.md) — Auth methods, scoped tokens, edge policy pipeline order, Email OTP, CIDR presets, HMAC, interstitial, RBAC & impersonation.
- [cli-and-inspector.md](./specs/cli-and-inspector.md) — CLI commands/flags/exit codes, `telpora.toml`, dev detection, TOML webhook decoders, Local Web Inspector API & Preact SPA.

---

## 3. Phase Execution Tracker (`docs/phases/`)

| Phase | Epic | Depends On | Status |
| --- | --- | --- | --- |
| 00 | [Workspace & Frontend Foundation](./phases/phase-00-workspace-foundation.md) | — | `[x] Done` |
| 01 | [Core Schema, User Auth, Scoped Tokens & Device Login](./phases/phase-01-auth-workspaces-tokens.md) | 00 | `[x] Done` |
| 02 | [Multiplexed Tunnel Engine (HTTP, WS, SSE & Reconnect)](./phases/phase-02-multiplexed-tunnel-engine.md) | 01 | `[x] Done` |
| 03 | [Quota Engine, Reserved Subdomains & Interstitial](./phases/phase-03-quotas-subdomains-interstitial.md) | 02 | `[x] Done` |
| 04 | [Concurrent TCP Port Sharing & Static TCP Ports](./phases/phase-04-concurrent-tcp-ports.md) | 03 | `[x] Done` |
| 05 | [Custom Domains, DNS Verification & Caddy On-Demand TLS](./phases/phase-05-custom-domains-caddy-tls.md) | 03 | `[x] Done` |
| 06 | [Edge Security & Traffic Policies](./phases/phase-06-edge-security-policies.md) | 03 | `[x] Done` |
| 07 | [Advanced CLI Modes & Local Dev Auto-Detection](./phases/phase-07-cli-modes-and-dev-detection.md) | 04, 06 | `[x] Done` |
| 08 | [Embedded Local Web Inspector & TOML Webhook Decoders](./phases/phase-08-local-inspector-and-decoders.md) | 07 | `[x] Done` |
| 09 | [Cloud Webhook Inbox (Offline Capture & Auto-Replay)](./phases/phase-09-cloud-webhook-inbox.md) | 03, 06 | `[x] Done` |
| 10 | [Auth Hardening (OAuth, 2FA, Passkeys) & Team Workspaces](./phases/phase-10-auth-hardening-and-teams.md) | 01 | `[x] Done` |
| 11 | [Super-Admin Panel, Real-Time Monitor, Impersonation & Alerts](./phases/phase-11-super-admin-realtime-alerts.md) | 03, 05, 10 | `[x] Done` |
| 12 | [Multi-Region Edge, Packaging, CI/CD & Release Polish](./phases/phase-12-multi-region-packaging-release.md) | 04–11 | `[x] Done` |

---

## 4. Universal Phase Gate (Definition of Done)
Every phase MUST pass all checks below before marking it `[x] Done` and advancing:
1. `cargo fmt --all -- --check`
2. `cargo clippy --workspace --all-targets -- -D warnings`
3. `cargo test --workspace`
4. `cd server && npm run types:check && npm run check && npm run build`
5. `cd client/inspector && npm run types:check && npm run build` *(Phase 08+)*
6. `.agents/skills/telpora-phase-execution/scripts/check-filenames.sh` (strict lowercase filename audit)
7. Zero `@radix-ui/*` packages in `server/package.json` or imports.
8. Phase-specific smoke test executed and verified.
