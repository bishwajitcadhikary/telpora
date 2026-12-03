# Phase 05: Custom Domains, DNS Verification & Caddy On-Demand TLS

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 03](./phase-03-quotas-subdomains-interstitial.md)
- **Required Reading:**
  - [ADR-0003](../adr/0003-split-domain-and-caddy-tls.md)
  - [Spec: Database Schema](../specs/database-schema.md) (Section 4)
  - [Spec: Internal Edge API](../specs/internal-edge-api.md) (Section 2)
  - Skills: `queues-and-workflows`, `telpora-saas-security`, `telpora-frontend-base-ui`

## Goal
Allow workspaces to bring their own domains, verify DNS automatically via queued jobs, provision HTTPS automatically via Caddy On-Demand TLS, and customize offline/404 pages per domain.

## Deliverables
- [x] **Migrations, Model & Portal (`server`):**
  - Create `custom_domains` table + `CustomDomain` model, policy, and factory; link `reserved_subdomains.custom_domain_id`.
  - Resource handler `src/http/handlers/custom_domains.rs` (`index`, `store`, `update`, `destroy`) + sub-resource `src/http/handlers/custom_domain_verifications.rs` (`store`) enforcing `plan.max_custom_domains` and FQDN validation.
  - Lowercase Inertia page: `pages/domains/index.tsx` showing required CNAME & `_telpora-verify.<domain>` TXT record copy blocks, live verification status badge, manual re-verify button, and custom 404/offline HTML editor (`%%subdomain%%` placeholder, safely sanitized/scoped).
- [x] **Automated DNS Verification Job & Scheduler (`server`):**
  - `src/jobs/verify_domain_dns.rs` using `hickory-resolver` (behind a testable DNS lookup trait) verifying TXT token + CNAME target, transitioning `dns_status` (`pending` -> `verified` | `failed`) and dispatching `DomainDnsFailed` event when a previously verified domain breaks.
  - Register periodic re-verification schedule in `server/src/console/mod.rs`.
- [x] **Caddy On-Demand TLS Ask Endpoint (`server` + `edge` + `deploy`):**
  - Implement `GET /internal/can-issue-certificate?domain=<host>` gated to loopback OR `X-Telpora-Internal-Secret`.
  - Permit only: `TELPORA_APP_HOST`, `TELPORA_TUNNEL_DOMAIN`, verified `custom_domains` (and subdomains thereof with live tunnels), or active tunnel hosts in Redis; return `404` for everything else.
  - Write production `deploy/caddyfile` wiring `on_demand_tls { ask ... }` and split-domain upstreams.
- [x] **Edge Custom Domain Routing & 404 (`edge` + `client`):**
  - Support `--domain <custom-domain>` in `telpora share` (rejecting unverified or unowned domains with `CustomDomainUnverified`).
  - Render domain's custom `error_page_html` (with `%%subdomain%%` substitution) when offline.

## Acceptance Criteria
- Unverified custom domains cannot establish tunnels and receive `404` from `/internal/can-issue-certificate`.
- External non-loopback requests to `/internal/can-issue-certificate` without the internal secret are rejected (`403`/`404`).
- Verified custom domain routes `https://demo.mybrand.com` through the tunnel and displays custom 404 HTML when offline.

## Verification Gate
- Unit/feature tests with mocked DNS resolver covering pending -> verified, TXT mismatch -> failed, Caddy ask endpoint authorization matrix, and custom 404 rendering.
- Universal Phase Gate.
