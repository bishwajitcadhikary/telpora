use laravel::http::header::CONTENT_TYPE;
use laravel::prelude::*;
use serde_json::json;

const LLMS_TXT: &str = r#"# Telpora

> Multiplexed Rust tunneling platform for local HTTP, WebSockets, SSE, Static Folders, Raw TCP, and MCP servers with per-tunnel traffic inspection, live breakpoints, local mocks, and offline webhook inbox.

## Documentation & Website
- Website: `/`
- Product Overview: `/features`
- Download (macOS, Windows, Linux, Homebrew): `/download`
- Plans & Quotas: `/pricing`
- Comparisons (ngrok, Cloudflare Tunnel, Expose, Tailscale Funnel): `/compare`
- Documentation Hub: `/docs`
- Quickstart: `/docs/getting-started/quickstart`
- CLI Reference: `/docs/reference/cli`
- REST API Reference: `/docs/reference/api`
- MCP & AI Agent Guide: `/docs/ai/mcp-server`
- Self-Hosting Deployment Guide: `/docs/self-hosting/deployment`
- Security & Edge Policy Pipeline: `/security`
- Live System & Edge Status: `/status`

## AI & MCP Integration
- Local MCP Server (stdio or Streamable HTTP): `telpora mcp` (`--read-only`, `--http 127.0.0.1:4041`)
- Expose Local Stdio MCP Server over HTTPS: `telpora mcp-expose --bearer <secret> -- <command> [args...]`
- Install MCP Config into AI Clients: `telpora ai install-mcp [antigravity|cursor|claude-code|claude-desktop|windsurf|vscode]`
- Install Agent Skill (`SKILL.md`): `telpora ai install-skill --global`

## REST API (Bearer Token: `Authorization: Bearer <token>`)
- `GET /api/v1/whoami` — Authenticated user, workspace, plan, limits, token scopes
- `GET /api/v1/usage` — Workspace resource usage and bandwidth quotas
- `GET /api/v1/announcements` — Active announcements and client version advisories
- `GET /api/v1/regions` — Healthy edge regions with ping endpoints
- `GET /api/v1/tunnels` / `DELETE /api/v1/tunnels/{id}` — Active cloud tunnels
- `GET /api/v1/subdomains`, `POST /api/v1/subdomains`, `PATCH /api/v1/subdomains/{id}/inbox`
- `GET /api/v1/domains`, `POST /api/v1/domains`, `POST /api/v1/domains/{id}/verify`
- `GET /api/v1/tcp-ports`, `POST /api/v1/tcp-ports`
- `GET /api/v1/webhook-inbox`, `POST /api/v1/webhook-inbox/{id}/replay`, `POST /api/v1/webhook-inbox/replay-all`
- `GET /api/v1/tokens`, `POST /api/v1/tokens` (scopes: `tunnel:http`, `tunnel:tcp`, `inbox:read`, `inbox:replay`, `mcp:read`, `mcp:write`)
- `GET /api/v1/alerts`, `POST /api/v1/alerts`, `POST /api/v1/alerts/{id}/test`
"#;

pub async fn llms_txt() -> Response {
    (
        StatusCode::OK,
        [(CONTENT_TYPE, "text/markdown; charset=utf-8")],
        LLMS_TXT,
    )
        .into_response()
}

pub async fn agent_card() -> Response {
    (
        StatusCode::OK,
        Json(json!({
            "name": "Telpora",
            "description": "Multiplexed Rust tunneling, per-tunnel traffic inspection, live breakpoints, local mocks, and offline webhook inbox.",
            "version": env!("CARGO_PKG_VERSION"),
            "capabilities": {
                "streaming": true,
                "mcp": {
                    "local_command": "telpora mcp",
                    "expose_stdio_command": "telpora mcp-expose",
                    "transports": ["stdio", "streamable-http"]
                }
            },
            "authentication": {
                "schemes": ["bearer", "oauth-device-flow"],
                "device_code_url": "/api/v1/auth/device/code",
                "scopes": ["tunnel:http", "tunnel:tcp", "inbox:read", "inbox:replay", "mcp:read", "mcp:write"]
            },
            "documentation": {
                "docs_url": "/docs",
                "cli_reference": "/docs/reference/cli",
                "api_reference": "/docs/reference/api",
                "mcp_guide": "/docs/ai/mcp-server",
                "llms_txt": "/llms.txt",
                "llms_full_txt": "/llms-full.txt"
            }
        })),
    )
        .into_response()
}
