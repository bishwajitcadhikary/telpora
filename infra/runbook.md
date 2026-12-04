# Telpora Production Deployment Runbook

## 1. Architecture Modes

### Mode A: Single-Node (Embedded Edge)
Ideal for self-hosted teams or staging environments.
- Set `TELPORA_EMBEDDED_EDGE=true` on `telpora-console`.
- Control Plane listens on `:8000`, embedded `telpora-edge` listens on `:8080`.
- Caddy (`infra/caddy/caddyfile`) or Nginx terminates TLS on `:443`, using DNS-01 for `*.${TELPORA_TUNNEL_DOMAIN}` and On-Demand TLS strictly for verified custom domains via `http://127.0.0.1:8000/internal/can-issue-certificate`.

### Mode B: Multi-Region Standalone Edge (Recommended Production)
Ideal for SaaS deployments (`infra/docker/docker-compose.prod.yml`):
- Deploy `telpora-console` (`infra/docker/console.dockerfile`, `TELPORA_EMBEDDED_EDGE=false`) with PostgreSQL 17 and Redis 7.
- Deploy background `worker` (`telpora-console queue:work`) and `scheduler` (`telpora-console schedule:work`).
- Deploy regional `telpora-edge` nodes (`infra/docker/edge.dockerfile`) with:
  - `TELPORA_EDGE_NODE_ID=edge-us-east-1` (unique per instance)
  - `TELPORA_EDGE_REGION=us-east`
  - `TELPORA_CONTROL_URL=http://console:8000` (or `https://telpora.frolax.agency`)
  - `TELPORA_EDGE_SECRET=<shared-secret>` (must match Control Plane)
  - `TELPORA_INTERSTITIAL_SECRET=<separate-hmac-secret>` (must differ from `TELPORA_EDGE_SECRET`)
  - `TELPORA_TUNNEL_DOMAIN=telpora.qzz.io`
  - `TELPORA_TRUSTED_PROXIES=127.0.0.1,10.0.0.0/8,172.16.0.0/12`
  - `REDIS_URL=redis://...` (shared Redis for `telpora:edge:node:*`, atomic route locks `telpora:route:http:{host}`, atomic rate-limit Lua scripts, and `telpora:cmd:edge:*` Pub/Sub)
  - `LOG_FORMAT=json` for structured JSON log ingestion.

## 2. Transactional Email Configuration (SMTP, Resend, or AWS SES)
`telpora-console` ships with `smtp` (via `lettre` + `rustls`), `resend`, and `ses` mailers compiled in. Configure any one in `.env`:
- **Option A — Standard SMTP (`MAIL_MAILER=smtp`):**
  ```env
  MAIL_MAILER=smtp
  MAIL_HOST=smtp.example.com
  MAIL_PORT=587
  MAIL_USERNAME=postmaster@example.com
  MAIL_PASSWORD=your-smtp-password
  MAIL_ENCRYPTION=starttls   # starttls | tls | none
  MAIL_FROM_ADDRESS=noreply@frolax.agency
  MAIL_FROM_NAME="Telpora"
  TELPORA_SUPPORT_EMAIL=support@frolax.agency
  ```
- **Option B — Resend:**
  ```env
  MAIL_MAILER=resend
  RESEND_API_KEY=re_xxxxxxxxx
  MAIL_FROM_ADDRESS=noreply@frolax.agency
  MAIL_FROM_NAME="Telpora"
  ```
- **Option C — AWS SES:**
  ```env
  MAIL_MAILER=ses
  AWS_ACCESS_KEY_ID=AKIA...
  AWS_SECRET_ACCESS_KEY=...
  AWS_DEFAULT_REGION=us-east-1
  MAIL_FROM_ADDRESS=noreply@frolax.agency
  MAIL_FROM_NAME="Telpora"
  ```

## 3. Health Checks, Readiness & Prometheus Metrics
- Control Plane readiness (checks Postgres + Redis): `GET /readyz` (`200 OK` or `503 Service Unavailable`).
- Control Plane Prometheus metrics: `GET /metrics` with header `X-Telpora-Internal-Secret: $TELPORA_EDGE_SECRET`.
- Edge readiness (returns `503` immediately while draining): `GET /_telpora/ready`.
- Edge Prometheus metrics: `GET /_telpora/metrics` with header `X-Telpora-Internal-Secret: $TELPORA_EDGE_SECRET`.

## 4. Graceful Zero-Downtime Edge Draining
- Send `SIGTERM` to `telpora-edge`.
- `/_telpora/ready` flips immediately to `503`, `telpora-edge` broadcasts `ControlEvent::ForceDisconnect { code: EdgeDraining, reconnect_allowed: true }` to all active CLI/daemon sessions, drains grace holds, deletes its `telpora:edge:node:{node_id}` key from Redis, and exits cleanly.
- Connected `telporad` / `telpora` clients automatically re-probe `/api/v1/regions` and reconnect cleanly inside seconds.

## 5. Database Backups & Migrations Checklist
1. Take a pre-deploy compressed backup:
   `COMPOSE_FILE=/path/to/docker-compose.yaml ./scripts/backup-postgres.sh`
2. Run migrations before shifting traffic:
   `docker compose run --rm console migrate --force`
3. Verify `GET /readyz` and `GET /_telpora/ready` return `200 OK`.
4. Confirm scheduled maintenance (`tunnels:reap-stale`, `auth:prune-expired`, `inbox:prune`, `domains:verify-all`, `edge:sync-ip-presets`) is active in `scheduler` logs.
