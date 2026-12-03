---
name: telpora-cli-and-inspector
description: >-
  Guides development of client/ (telpora-cli) and client/inspector/ (embedded Preact Local Web
  Inspector): clap UX, config.toml & telpora.toml, WSS+Yamux client reconnect, static file server,
  cross-platform Herd/Valet/Vite/Docker auto-detection, declarative TOML webhook decoders,
  rust-embed packaging, and self-updater. Use when working in client/.
---

# Telpora CLI & Embedded Inspector Guide

Read [Spec: CLI & Inspector](../../../docs/specs/cli-and-inspector.md) and [Spec: Wire Protocol](../../../docs/specs/wire-protocol.md) before modifying `client/`.

## 1. CLI UX & Exit Code Discipline
- Maintain deterministic exit codes: `0` clean exit, `1` runtime/network error, `2` invalid CLI args or `telpora.toml`, `3` auth/token failure, `4` server quota/subdomain/version rejection.
- Support `--json` mode on core commands so scripts and CI pipelines can parse output reliably.
- Store `~/.config/telpora/config.toml` with restrictive file permissions (`0600` on Unix) because it holds the API token. Always allow `TELPORA_TOKEN` env var to override config file token.
- Send the API token strictly in `Authorization: Bearer <token>` on WebSocket and HTTP requests—never in URL query strings.

## 2. Resilience & Cross-Platform Safety
- **Auto-Reconnect:** Use exponential backoff (`1s..15s` + jitter) carrying `resume_token` from `ServerWelcome`. Stop reconnecting immediately on `ForceDisconnect { reconnect_allowed: false }` or auth rejection.
- **Cross-Platform Vite HMR (`detect/vite.rs`):** Never rely on Unix-only child process hacks (unlike legacy Expose). Use `notify` to watch `<cwd>/public/hot`, spin up a multiplexed tunnel in-process over the same CLI runtime, and register both a `Drop` guard and `tokio::signal` handler (`SIGINT`/`SIGTERM`) to **always** restore original `public/hot` content on exit.
- **Static Server (`static_server.rs`):** Detect local directory/file arguments cleanly, bind `127.0.0.1:0`, support `Range`/`ETag`/`--spa`, and never expose parent paths (`..` traversal blocked by `tower-http`).

## 3. Declarative TOML Webhook Decoders (`decoders/`)
- Built-in decoders (`stripe`, `github`, `paddle`, `shopify`, `slack`, `twilio`, `linear`, `clerk`, `resend`) are embedded via `include_str!` from `client/src/decoders/builtin/*.toml`.
- User decoders load from `~/.config/telpora/decoders/*.toml`; bad user TOML files must log a clear warning (or fail `telpora decoders validate` with exit code `2`) without crashing the tunnel.

## 4. Embedded Local Web Inspector (`inspector/` + `client/inspector/`)
- Bound memory strictly: enforce `max_logged_requests`, `skip_body_log` filters (status, content-type, extension, max size), and skip non-UTF-8 binary payload bodies by default.
- Capture HTTP entries, WebSocket frames, and SSE events non-blockingly (drop/truncate inspection events rather than stalling live tunnel proxy streams!).
- Link replayed entries to `parent_entry_id` so the Preact UI can render side-by-side response diffs.
- Embed `client/inspector/dist` via `rust-embed` so `telpora-cli` stays a single self-contained binary.

## 5. Self-Updater (`updater.rs`)
- Always verify the downloaded archive's SHA-256 against `SHA256SUMS.txt` before replacing the executable; perform atomic swap/rename and never leave a half-written binary on failure.

## 6. Verification
```sh
(cd client/inspector && npm run types:check && npm run build) # Phase 08+
cargo test -p telpora-cli
cargo clippy -p telpora-cli --all-targets -- -D warnings
```
