<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lockup-on-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/brand/lockup-on-light.png" />
    <img alt="Telpora" src="docs/brand/lockup-on-dark.png" height="44" />
  </picture>
</p>

<p align="center">
  <strong>Fast, self-hostable Rust tunneling platform with a native Desktop Workbench, live traffic inspector, offline webhook inbox, and built-in MCP server for AI coding agents.</strong>
</p>

<p align="center">
  <a href="https://github.com/bishwajitcadhikary/telpora/releases"><img src="https://img.shields.io/github/v/release/bishwajitcadhikary/telpora?include_prereleases&label=release&style=flat-square" alt="Release" /></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-FSL--1.1--Apache--2.0-84cc16?style=flat-square" alt="License: FSL-1.1-Apache-2.0" /></a>
  <a href="https://telpora.frolax.agency"><img src="https://img.shields.io/badge/cloud-telpora.frolax.agency-18181b?style=flat-square" alt="Telpora Cloud" /></a>
</p>

---

## Highlights

- **HTTP, WebSocket, SSE, TCP & Static Folder Tunnels** — Expose local ports, Laravel Herd/Valet `.test` sites, Vite HMR apps, databases (`postgres`, `redis`, `ssh`), or static directories over a single multiplexed WSS + Yamux connection.
- **Native Desktop Workbench + CLI Sync** — Cross-platform Tauri v2 Desktop app (macOS, Windows, Linux) and `telpora` CLI share a single background service (`telporad`), keeping active tunnels, traffic, breakpoints, and mocks synchronized in real time.
- **Live Traffic Inspector, Breakpoints & Mocks** — Inspect headers and bodies, decode 14+ webhook & AI protocols (Stripe, GitHub, Shopify, Slack, OpenAI, Anthropic, Gemini, MCP, A2A), pause/mutate live requests mid-flight, diff two requests, replay with edits, or export as cURL / HTTPie / Fetch / HAR / Pest / Reqwest / redacted **Copy for AI**.
- **Multi-Stack Studio (`telpora.toml`)** — Define and launch entire microservice stacks together from `telpora.toml` with per-tunnel security policies, path routing, and header injection.
- **Offline Webhook Inbox** — Capture incoming webhooks at the edge while your laptop is asleep or offline, then replay them into localhost on reconnect.
- **Edge Security Policies** — Basic Auth, Bearer Token, Email OTP, IP/CIDR allow/deny lists, provider IP presets, HMAC webhook signature verification, rate limiting, and custom domains with On-Demand TLS.
- **AI & MCP Native (`telpora mcp`)** — Built-in local MCP server (stdio & Streamable HTTP) with 20 tools, 5 resources, 4 workflow prompts, 1-click setup for Antigravity, Claude Code, Claude Desktop, Cursor, Windsurf, and VS Code, plus `telpora mcp-expose` to publish any local stdio MCP server over HTTPS.

---

## Quick Start

### 1. Install Desktop App or CLI

Download the latest alpha installers (macOS `.dmg`, Windows `.msi`/`.exe`, Linux `.AppImage`/`.deb`) or standalone CLI binaries from [**GitHub Releases**](https://github.com/bishwajitcadhikary/telpora/releases).

### 2. Sign In & Share a Local App

```bash
# Authenticate via browser Device Flow
telpora login

# Inside a Valet/Herd/Docker project or static folder (auto-detects!)
telpora share

# Or pass a port, URL, domain, or folder explicitly
telpora share 3000 --subdomain myapp
telpora share https://myapp.test --qr
telpora share ./dist --spa

# Expose a raw TCP service (Postgres, Redis, SSH)
telpora share-tcp 5432

# Run in the background (syncs live with Telpora Desktop)
telpora share 3000 -d
telpora ls
telpora stop --all
```

### 3. Connect Your AI Coding Agent (MCP)

```bash
# Auto-configure Antigravity, Cursor, Claude Code, Claude Desktop, Windsurf, or VS Code
telpora mcp install cursor
telpora ai install-skill

# Or expose a local stdio MCP server over HTTPS with Bearer auth
telpora mcp-expose --bearer my-secret -- node dist/mcp-server.js
```

---

## Self-Hosting (Docker Compose)

Telpora Console and Edge publish multi-arch (`linux/amd64`, `linux/arm64`) images to GHCR:

- `ghcr.io/bishwajitcadhikary/telpora-console`
- `ghcr.io/bishwajitcadhikary/telpora-edge`

See [`infra/docker/docker-compose.prod.yml`](infra/docker/docker-compose.prod.yml) and [`infra/runbook.md`](infra/runbook.md) for full production deployment instructions with Caddy On-Demand TLS, PostgreSQL, and Redis.

---

## Monorepo Architecture

| Package / App | Path | Description |
| --- | --- | --- |
| **Control Plane & SaaS Portal** | `apps/console` | Rust + Inertia v3 + React 19 + Tailwind CSS v4 + Base UI |
| **Standalone Edge Router** | `apps/edge` | High-throughput WSS/Yamux edge daemon (`telpora-edge`) |
| **CLI** | `apps/cli` | Thin `clap` CLI (`telpora`) with embedded Local Web Inspector |
| **Desktop App** | `apps/desktop` | Tauri v2 Workbench + Menu Bar Tray + bundled CLI sidecar |
| **Local Web Inspector** | `apps/inspector` | Embedded Preact + Tailwind SPA served on `127.0.0.1:4040` |
| **Wire Protocol** | `crates/protocol` | Pure binary framing, Yamux multiplexing, and policy types |
| **Edge Library** | `crates/edge` | Reusable HTTP/WS/SSE/TCP proxy, policy pipeline & Redis Pub/Sub |
| **Client Engine** | `crates/client` | Shared daemon (`telporad`), forwarder, inspector, MCP server & AI copilot |
| **Shared UI Kit** | `packages/ui` | Unified Base UI (`@base-ui/react`) + Tailwind v4 components |

---

## Local Development

```bash
# Run full convention, lint, typecheck, and test suite
make check
make test

# Start Telpora Desktop in dev mode (with Vite HMR + bundled sidecar)
make dev-desktop
```

---

## License

Telpora is licensed under the [**Functional Source License, Version 1.1, Apache 2.0 Future License (`FSL-1.1-Apache-2.0`)**](LICENSE.md).

You are free to use, modify, and self-host Telpora for personal and internal organizational use. Offering Telpora as a competing commercial or managed SaaS service requires a separate commercial license. Each version automatically converts to Apache 2.0 two years after release.
