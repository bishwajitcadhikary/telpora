# Phase 07: Advanced CLI Modes & Local Dev Auto-Detection

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 04](./phase-04-concurrent-tcp-ports.md), [Phase 06](./phase-06-edge-security-policies.md)
- **Required Reading:**
  - [Spec: CLI & Inspector](../specs/cli-and-inspector.md) (Sections 1, 2, 5)
  - [Spec: Wire Protocol](../specs/wire-protocol.md) (Section 2)
  - Skills: `telpora-cli-and-inspector`, `telpora-protocol-and-edge`

## Goal
Deliver the complete developer-productivity CLI suite: `telpora.toml` multi-tunnel orchestration (`telpora up`), path-based routing & header rewriting, built-in static directory/file sharing, cross-platform local dev auto-detection (Herd/Valet, Vite HMR, Docker Compose), and `telpora update`.

## Deliverables
- [x] **Declarative `telpora.toml` & `telpora up` (`client/src/config.rs`):**
  - Schema parsing & clear validation errors (exit code `2`) for multi-tunnel HTTP + TCP projects.
  - Multiplex all configured tunnels over a single WSS + Yamux session (using distinct `tunnel_key` values) with unified reconnect & live status table.
- [x] **Path-Based Routing & Header Rewriting (`edge` + `client`):**
  - Longest-prefix path matching (`--route /api=http://127.0.0.1:8000` or `[[tunnels.<k>.routes]]`) routing streams to distinct local targets under one public subdomain.
  - Support `--host-header <rewrite|custom>`, `--request-header "K: V"`, `--response-header "K: V"`, and `--prevent-cors` (handling `OPTIONS` preflight + CORS headers cleanly).
- [x] **Built-In Static Directory & File Sharing (`client/src/static_server.rs`):**
  - When `telpora share <target>` detects an existing local directory or file (`./dist`, `./report.pdf`), spawn an embedded ephemeral local Axum static server (`tower-http::services::ServeDir` / `ServeFile`) supporting Range requests, ETag, `--spa` fallback to `index.html`, and optional `--dir-listing`.
- [x] **Cross-Platform Local Dev Auto-Detection (`client/src/detect/`):**
  - `telpora share-cwd` auto-detects:
    - Laravel Herd / Valet config (`tld`, parked paths, local TLS cert status).
    - `compose.yaml` / `docker-compose.yml` exposed localhost ports.
    - **Cross-platform Vite HMR (`vite.rs`):** Watch `<cwd>/public/hot` via `notify` crate, open a paired Vite tunnel automatically, rewrite `public/hot`, and **guarantee restoration** of original `public/hot` on exit (`SIGINT`/`SIGTERM`/Drop guard) on macOS, Linux, AND Windows.
- [x] **CLI Self-Updater (`client/src/updater.rs`):**
  - `telpora update [--check]` fetching release manifest from GitHub Releases (or `/api/v1/client/latest`), verifying SHA-256 checksum, and atomically replacing the binary.

## Acceptance Criteria
- `telpora up` launches an HTTP app + `/api` path route + TCP Postgres tunnel simultaneously from one `telpora.toml`.
- `telpora share ./dist --spa` serves a static SPA immediately with zero external web server.
- Stopping `telpora share-cwd` in a Vite project always restores `public/hot` to its original local URL even on `Ctrl+C`.

## Verification Gate
- Unit tests for `telpora.toml` parsing, longest-prefix path matching, header rewrites, static Range/SPA responses, Herd/Docker detectors, Vite `public/hot` Drop-guard restoration, and checksum verifier.
- Universal Phase Gate.
