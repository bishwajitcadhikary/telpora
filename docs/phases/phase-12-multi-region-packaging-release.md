# Phase 12: Multi-Region Edge, Packaging, CI/CD & Release Polish

- **Status:** `[x] Done`
- **Prerequisites:** Phases 04–11 complete
- **Required Reading:**
  - [ADR-0001](../adr/0001-hybrid-cargo-workspace.md)
  - [ADR-0003](../adr/0003-split-domain-and-caddy-tls.md)
  - [Spec: Internal Edge API](../specs/internal-edge-api.md) (Sections 1, 3, 5)
  - Skills: `telpora-protocol-and-edge`, `telpora-cli-and-inspector`

## Goal
Finalize standalone multi-region edge operations (`--region=auto`), production containers, Caddy deployment configs, automated cross-platform CLI releases, and full end-to-end verification.

## Deliverables
- [ ] **Multi-Region Standalone Edge & Region Discovery (`edge` + `server` + `client`):**
  - Polish `crates/edge/src/main.rs` standalone binary with graceful `SIGTERM` drain (`ControlEvent::ForceDisconnect { code: EdgeDraining, reconnect_allowed: true }`) and Redis health heartbeats (`telpora:edge:node:{id}`).
  - Implement `GET /api/v1/regions` returning healthy regions & edge ping URLs.
  - Implement `telpora regions` and `--region=auto` concurrent RTT probing in `telpora-cli`.
  - Verify cross-region subdomain collision protection via Redis atomic locks (`telpora:route:http:{host}`).
- [ ] **Production Packaging (`deploy/`):**
  - Multi-stage `deploy/server.dockerfile` (builds `server` Rust binary + Vite assets) and `deploy/edge.dockerfile` (minimal runtime for standalone `telpora-edge`).
  - Finalize `deploy/caddyfile` (production split-domain + On-Demand TLS ask + trusted proxy headers) and `deploy/runbook.md` (single-node & multi-region deployment guide, PostgreSQL/Redis backup & migration checklist).
- [ ] **Cross-Platform CLI Release CI (`.github/workflows/`):**
  - CI workflow running fmt, clippy, workspace tests, frontend typecheck/check/build, inspector build, and `check-filenames.sh` on every PR.
  - Release workflow cross-compiling `telpora-cli` (with embedded Preact inspector) for `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl`, `aarch64-unknown-linux-musl`, and `x86_64-pc-windows-msvc`, publishing `SHA256SUMS.txt` compatible with `telpora update`, Homebrew formula template, and `install.sh` script.
- [ ] **End-to-End Release Verification Matrix:**
  - Full smoke run testing: signup -> `telpora login` -> split-domain HTTP/WS/SSE -> concurrent TCP -> custom domain Caddy ask -> Edge OTP/IP/HMAC -> `telpora up` -> Local Inspector + TOML decoders -> Cloud Webhook Inbox offline replay -> Team workspace -> Admin real-time monitor & force-disconnect -> multi-region standalone edge drain.

## Acceptance Criteria
- Running `server` (`TELPORA_EMBEDDED_EDGE=false`) + 2 standalone `telpora-edge` nodes against shared Postgres/Redis enforces global subdomain uniqueness, routes `--region=auto`, and delivers Admin force-disconnect to the exact owning node.
- Release workflow builds reproducible CLI binaries with valid SHA-256 checksums verified by `telpora update`.

## Verification Gate
- Multi-node standalone edge integration test + full CI pipeline green + Universal Phase Gate.
