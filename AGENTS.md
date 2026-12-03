# Telpora Workspace Guidelines

Telpora is a Rust tunneling SaaS platform organized as a clean `apps/` + `crates/` + `infra/` monorepo:

- **`apps/console`** (`telpora-console`, `[lib] name = "app"`): Control Plane + Inertia v3 SaaS & Admin Portal + Bearer `/api/v1/*` API + optional Embedded Edge.
- **`apps/edge`** (`telpora-edged`, bin `telpora-edge`): Standalone Edge Router daemon.
- **`apps/cli`** (`telpora-cli`, bin `telpora`): Thin `clap` CLI embedding `apps/inspector/dist`.
- **`apps/desktop`** (`@telpora/desktop` + `telpora-desktop`): Cross-platform Tauri v2 Desktop App (Menu Bar Tray + 9-View Workbench + bundled `telpora` sidecar).
- **`apps/inspector`** (`@telpora/inspector`): Preact + Tailwind CSS v4 Local Web Inspector SPA embedded into `telpora-cli`.
- **`crates/protocol`** (`telpora-protocol`): Pure wire framing, Yamux multiplexing, and policy types (zero internal deps).
- **`crates/edge`** (`telpora-edge`): Reusable edge proxy, Redis state/PubSub, policy pipeline, and Caddy On-Demand TLS library.
- **`crates/client`** (`telpora-client`): Shared client engine (`TunnelManager`, forwarder, breakpoints, mocks, diff, 6 exporters, 9+ TOML decoders, service discovery, `CliInstaller`, `ControlPlaneApi`).
- **`infra/`** & **`scripts/`**: Dockerfiles, Caddy configs, distribution scripts, sidecar builder, and convention checks (`Makefile` shortcuts).

## Authoritative Engineering Docs (Spec-First Workflow)
- **Roadmap & Phase Tracker:** `docs/roadmap.md`
- **Architecture Decision Records:** `docs/adr/0001-*.md` – `0005-*.md` (never reverse an accepted ADR without user approval)
- **Technical Contracts:** `docs/specs/` (`database-schema.md`, `wire-protocol.md`, `internal-edge-api.md`, `security-and-policies.md`, `cli-and-inspector.md`)
- **Phase Execution Specs:** `docs/phases/phase-00-*.md` – `phase-12-*.md`

## Non-Negotiable Workspace Invariants
1. **Strict Lowercase Filenames Everywhere (`kebab-case` frontend/docs, `snake_case` Rust/SQL):**
   - Frontend (`apps/console/resources/{js,css}/`, `apps/desktop/src/`, `apps/inspector/src/`) and docs/scripts MUST use **`kebab-case`**.
   - Rust (`*.rs`) and PostgreSQL migrations/tables MUST use **`snake_case`**.
   - Only tool-mandated uppercase exceptions are allowed (`Cargo.toml`, `Cargo.lock`, `AGENTS.md`, `CLAUDE.md`, `SKILL.md`, `LICENSE.md`, `README.md`, `Dockerfile`, `Makefile`). Verify with `./scripts/check-conventions.sh`.
2. **Base UI Only (No Radix) & High-Craft UI Workflow:**
   - Both `apps/console` and `apps/desktop` use **shadcn/ui backed by Base UI (`@base-ui/react`)** + Tailwind CSS v4. Never install or import `@radix-ui/*`.
   - Before designing or building any Telpora UI, consult **`thinkui` MCP** and apply **`design-taste-frontend`** + **`telpora-frontend-base-ui`**.
3. **Crate Dependency Boundaries:**
   - `crates/protocol`: zero internal dependencies.
   - `crates/edge`: depends only on `telpora-protocol`; communicates with Control Plane strictly via `ControlPlaneClient` trait.
   - `crates/client`: depends only on `telpora-protocol`.
   - `apps/console`: keeps `[lib] name = "app"` (per `apps/console/AGENTS.md`).
4. **Laravel for Rust Conventions (`apps/console/`):** Always follow `apps/console/AGENTS.md` and read the merged `laravel-rust` skills in `.agents/skills/`.
5. **Security Defaults:**
   - All tenant resources scope to `workspace_id` with explicit `#[policy]` checks; return `404` (not `403`) on unauthorized cross-tenant access.
   - Annotate secrets/hashes (`password`, `remember_token`, `totp_secret`, `recovery_codes`, `token_hash`, `config_encrypted`) with `#[serde(skip)]`.
   - Never pass API tokens in WebSocket query strings; use `Authorization: Bearer <token>`.
6. **Brand Assets:** The official Telpora logo files live in `docs/brand/` (see `docs/brand/README.md` for usage rules and colors). Always use those assets for the logo — never redraw or recolor it. The in-app mark is the `TelporaMark` component in `packages/ui/src/components/ui/app-shell.tsx`.
