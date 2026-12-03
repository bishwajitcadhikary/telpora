# Telpora Production Deployment Runbook

## 1. Architecture Modes

### Mode A: Single-Node (Embedded Edge)
Ideal for self-hosted teams or staging environments.
- Set `TELPORA_EMBEDDED_EDGE=true` on `telpora-server`.
- Control Plane listens on `:8000`, embedded `telpora-edge` listens on `:8080`.
- Caddy terminates TLS on `:443` using `deploy/caddyfile` and verifies custom domains against `http://127.0.0.1:8000/internal/can-issue-certificate`.

### Mode B: Multi-Region Standalone Edge
Ideal for global SaaS production deployments.
- Deploy `telpora-server` (`TELPORA_EMBEDDED_EDGE=false`) with PostgreSQL 16 and Redis 7.
- Deploy regional `telpora-edge` nodes (`deploy/edge.dockerfile`) with:
  - `TELPORA_EDGE_NODE_ID=edge-us-east-1` (unique per instance)
  - `TELPORA_EDGE_REGION=us-east`
  - `TELPORA_CONTROL_URL=https://app.telpora.dev`
  - `TELPORA_EDGE_SECRET=<shared-secret>` (must match Control Plane)
  - `TELPORA_TUNNEL_DOMAIN=us-east.telpora.site`
  - `REDIS_URL=redis://...` (shared Redis for `telpora:edge:node:*`, atomic route locks `telpora:route:http:{host}`, and `telpora:cmd:edge:*` Pub/Sub)
- CLI users automatically discover healthy regions via `GET /api/v1/regions` and pick the lowest-RTT edge with `--region=auto` (or inspect with `telpora regions`).

## 2. Graceful Zero-Downtime Edge Draining
- Send `SIGTERM` to `telpora-edge`.
- `telpora-edge` broadcasts `ControlEvent::ForceDisconnect { code: EdgeDraining, reconnect_allowed: true }` to all active CLI sessions, deletes its `telpora:edge:node:{node_id}` key from Redis, and exits cleanly.
- Connected `telpora-cli` clients immediately reconnect to another healthy edge node with exponential backoff and zero manual intervention.

## 3. Database Migrations & Rollback Checklist
1. Take a pre-deploy PostgreSQL snapshot (`pg_dump --format=custom $DATABASE_URL > backup.dump`).
2. Run migrations before shifting traffic: `telpora-server migrate`.
3. Verify `/api/version` and `/_telpora/health` return `200 OK`.
4. Ensure background queue worker (`telpora-server queue:work`) and scheduler (`telpora-server schedule:run` every minute) are active for DNS verification, webhook inbox pruning, IP preset sync, and alert delivery.

## 4. Required Production Secrets
- `APP_KEY` — 32-byte base64 key for session/TOTP/alert channel encryption.
- `TELPORA_EDGE_SECRET` — shared internal secret for `/internal/v1/*` and `/internal/can-issue-certificate`.
- `TELPORA_INTERSTITIAL_SECRET` — HMAC signing key for free-tier interstitial bypass cookies.
- `DATABASE_URL` & `REDIS_URL`.
- Optional OAuth: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
