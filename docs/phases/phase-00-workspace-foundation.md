# Phase 00: Workspace & Frontend Foundation

- **Status:** `[x] Done`
- **Prerequisites:** None
- **Required Reading:**
  - [ADR-0001](../adr/0001-hybrid-cargo-workspace.md)
  - [ADR-0003](../adr/0003-split-domain-and-caddy-tls.md)
  - [ADR-0005](../adr/0005-frontend-base-ui-and-lowercase.md)
  - Skills: `telpora-phase-execution`, `telpora-frontend-base-ui`, `writing-laravel-rust-apps`

## Goal
Establish the multi-crate Rust Cargo workspace, local infrastructure (`PostgreSQL`, `Redis`, `Mailpit`, `Caddy`), `server` config modules, and the **Base UI + shadcn/ui** frontend setup with strict lowercase filenames.

## Deliverables
- [x] Create workspace root `Cargo.toml` with members `["crates/protocol", "crates/edge", "server", "client"]` and shared workspace dependencies/edition (`2024`).
- [x] Verify `server/Cargo.toml` retains `[lib] name = "app"` and compiles cleanly as a workspace member.
- [x] Scaffold `crates/protocol` (`telpora-protocol`) and `crates/edge` (`telpora-edge`, exposing both `lib.rs` and `main.rs` stubs).
- [x] Scaffold `client` (`telpora-cli`) with `clap` root CLI (`telpora --version`, `telpora --help`).
- [x] Add `deploy/docker-compose.yml` (PostgreSQL 17, Redis 7, Mailpit) and `deploy/caddyfile.local`.
- [x] Add `server/src/config/telpora.rs` reading `TELPORA_APP_HOST`, `TELPORA_TUNNEL_DOMAIN`, `TELPORA_EMBEDDED_EDGE`, `TELPORA_EDGE_ADDR`, `TELPORA_EDGE_SECRET` (registered in `server/src/config/mod.rs` and documented in `server/.env.example`).
- [x] Configure shadcn/ui backed by **Base UI** (`@base-ui/react`, `lucide-react`, `class-variance-authority`, `clsx`, `tailwind-merge`) in `server/`. Ensure zero `@radix-ui/*` dependencies.
- [x] Set up Tailwind v4 `@theme` design tokens in `server/resources/css/app.css` and lowercase `kebab-case` Base UI components (`resources/js/components/ui/button.tsx`, `input.tsx`, `card.tsx`, `badge.tsx`, `dialog.tsx`, `dropdown-menu.tsx`, `toast.tsx`) + `resources/js/lib/cn.ts`.
- [x] Ensure existing starter page files under `server/resources/js/` comply with strict lowercase naming and update Inertia page resolver in `server/resources/js/app.tsx`.

## Acceptance Criteria
- `cargo check --workspace` and `cargo test --workspace` succeed cleanly.
- `server` renders the welcome/landing page with Base UI styled components and zero console or TypeScript errors.
- `check-filenames.sh` reports zero uppercase filename violations.

## Verification Gate
```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
(cd server && npm run types:check && npm run check && npm run build)
.agents/skills/telpora-phase-execution/scripts/check-filenames.sh
```
