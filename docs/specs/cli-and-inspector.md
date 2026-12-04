# Technical Spec: CLI UX, Configuration & Local Web Inspector

> Authoritative contract for `client` (`telpora-cli`) and its embedded Preact Local Web Inspector (`client/inspector/`).

## 1. CLI Command Surface (`clap`)

| Command | Description |
| --- | --- |
| `telpora login` | Browser device-flow login; saves API token + default workspace into `~/.config/telpora/config.toml`. |
| `telpora logout` | Clears local stored credentials. |
| `telpora whoami` | Shows authenticated user, workspace, active plan, and token scopes/expiry. |
| `telpora token set <token>` / `show` | Manually set or inspect masked API token (also supports `TELPORA_TOKEN` env var for CI). |
| `telpora share <target>` | Share a local HTTP URL (`http://localhost:3000`, `myapp.test`, `:8080`) OR a local directory/file (`./dist`, `./report.pdf`). |
| `telpora share-cwd` | Auto-detect local dev site in current directory (Laravel Herd/Valet, Vite HMR, Docker Compose) and share it. |
| `telpora share-tcp <target>` | Share a local TCP port (`127.0.0.1:5432` or `5432`), optionally requesting a reserved static port (`--port`). |
| `telpora up [--config telpora.toml]` | Launch and supervise all HTTP/TCP tunnels defined in `telpora.toml`. |
| `telpora regions` | List available regions with measured RTT latency. |
| `telpora decoders list \| validate` | List built-in & custom TOML webhook decoders; validate user TOML files. |
| `telpora update [--check]` | Check for or apply verified binary updates from GitHub Releases. |

### Key `telpora share` Flags
- Routing: `--subdomain <name>`, `--domain <custom-domain>`, `--region <slug|auto>`, `--route /api=http://127.0.0.1:8000` (repeatable)
- Headers & CORS: `--host-header <rewrite|custom>`, `--request-header "K: V"`, `--response-header "K: V"`, `--prevent-cors`
- Edge Security: `--basic-auth user:pass`, `--bearer-token <tok>`, `--email-auth <patterns>`, `--allow-ip <cidr>`, `--deny-ip <cidr>`, `--allow-preset <stripe,github>`, `--verify-webhook <provider:secret>`, `--rate-limit <rpm>`, `--max-body <size>`
- Static Files: `--spa` (fallback unknown routes to `index.html`), `--dir-listing`
- Developer UX: `--qr` (terminal QR code), `--no-vite`, `--no-inspector`, `--inspector-port <port>`, `--no-inbox-replay`, `--json` (machine-readable output for scripts/CI)

### Exit Codes
- `0`: Clean shutdown (`SIGINT`/`SIGTERM`).
- `1`: General runtime/network error.
- `2`: Invalid CLI arguments or invalid `telpora.toml`.
- `3`: Authentication/authorization failure (invalid token, expired, suspended).
- `4`: Quota/plan/subdomain/version rejection from server.

---

## 2. Configuration Files

### Global Config (`~/.config/telpora/config.toml`)
```toml
control_url = "https://telpora.frolax.agency"
default_region = "auto"
auth_token = "tlp_live_..."
default_domain = ""
inspector_port = 4040
max_logged_requests = 250

[skip_body_log]
extensions = [".js.map", ".css.map", ".woff2"]
max_size = "2MB"
```

### Project Config (`telpora.toml`)
```toml
version = 1
region = "auto"

[tunnels.web]
kind = "http"
target = "http://127.0.0.1:3000"
subdomain = "my-app"
host_header = "rewrite"
replay_inbox = true

[[tunnels.web.routes]]
prefix = "/api"
target = "http://127.0.0.1:8000"

[tunnels.web.headers]
request_set = { "X-Env" = "tunnel" }
response_set = { "X-Frame-Options" = "SAMEORIGIN" }

[tunnels.web.policy]
email_auth = ["@mycompany.com"]
allow_presets = ["stripe"]
rate_limit_rpm = 120

[tunnels.db]
kind = "tcp"
target = "127.0.0.1:5432"
port = 51000
```

---

## 3. Declarative TOML Webhook Decoder Spec
Built-in decoders live in `client/src/decoders/builtin/*.toml` (embedded at compile time) and user decoders live in `~/.config/telpora/decoders/*.toml`.

```toml
id = "stripe"
title = "Stripe"
badge_color = "#635bff"

[match]
headers_present = ["stripe-signature"]
user_agent_prefix = "Stripe/"

[extract]
event_label_json_path = "$.type"
id_json_path = "$.id"

[[extract.summary_fields]]
label = "Object"
json_path = "$.data.object.object"

[[extract.summary_fields]]
label = "Amount"
json_path = "$.data.object.amount"
```

Built-in decoders shipped in Phase 8: `stripe`, `github`, `paddle`, `shopify`, `slack`, `twilio`, `linear`, `clerk`, `resend`.

---

## 4. Embedded Local Web Inspector (`127.0.0.1:4040`)
- Served by an embedded Axum server inside `telpora-cli` (auto-incrementing port if `4040` is occupied).
- Static frontend built from `client/inspector/` (Preact + TypeScript + Tailwind v4, **all lowercase filenames**, target ~100 KB gzipped) and embedded via `rust-embed`.

### Local Inspector API (`/api/*`)
- `GET /api/tunnels` — Active local tunnels, public URLs, connection status, countdown, bytes/requests.
- `GET /api/entries?q=&method=&status=&kind=&tunnel=` — Search & filter ring buffer (`http`, `ws`, `sse`).
- `GET /api/entries/{id}` — Full request/response headers, body, decoded webhook summary, WS frames list, or SSE events list.
- `POST /api/entries/{id}/replay` — Replay exact captured HTTP request to local target, storing link to `parent_entry_id` for side-by-side response diffing.
- `POST /api/entries/replay-modified` — Send edited method/path/headers/body to local target.
- `GET /api/entries/{id}/export?format=curl|httpie|fetch|har` — Generate export payload.
- `DELETE /api/entries` — Clear local buffer.
- `GET /api/ws` — Live WebSocket feed pushing new entries, response completions, WS frames, and SSE events in real time.

---

## 5. Local Dev Auto-Detection (`client/src/detect/`)
- **Laravel Herd / Valet:** Reads `~/.config/valet/config.json` and `~/Library/Application Support/Herd/config/valet/config.json` to resolve `.test` TLD, parked paths, and local HTTPS certs.
- **Cross-Platform Vite HMR:** Watches `<cwd>/public/hot` (using `notify` crate — works on macOS, Linux, and Windows). When detected, opens an automatic paired HTTP tunnel for the Vite origin, rewrites `public/hot` to the public tunnel URL, and guarantees restoration of the original `public/hot` content on exit (`SIGINT`/`SIGTERM`/Drop guard).
- **Docker Compose:** Parses `compose.yaml` / `docker-compose.yml` to suggest or auto-pick exposed localhost ports when no explicit target is passed.
