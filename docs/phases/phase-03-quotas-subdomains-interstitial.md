# Phase 03: Quota Engine, Reserved Subdomains & Anti-Phishing Interstitial

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 02](./phase-02-multiplexed-tunnel-engine.md)
- **Required Reading:**
  - [ADR-0004](../adr/0004-workspace-and-plan-tenancy.md)
  - [Spec: Database Schema](../specs/database-schema.md) (Sections 2, 4, 5)
  - [Spec: Security & Policies](../specs/security-and-policies.md) (Section 3)
  - Skills: `telpora-saas-security`, `telpora-protocol-and-edge`, `telpora-frontend-base-ui`

## Goal
Enforce SaaS plan quotas end-to-end, enable workspace reserved subdomains with global blocklists, track monthly bandwidth usage, and protect domain reputation with the Free-tier anti-phishing interstitial.

## Deliverables
- [x] **Migrations & Models (`server`):**
  - Create `reserved_subdomains` and `workspace_usage_monthly` tables + models, policies, and factories.
- [x] **Reserved Subdomains (`server` + `edge`):**
  - Resource handler `src/http/handlers/reserved_subdomains.rs` (`index`, `store`, `destroy`) enforcing `max_reserved_subdomains`, DNS label validation, global blocked/reserved subdomain patterns (`app_settings`), and uniqueness.
  - Lowercase Inertia page: `pages/subdomains/index.tsx`.
  - Edge handshake verifies subdomain ownership (rejecting subdomains reserved by another workspace with `SubdomainReserved` and rejecting custom subdomains on plans where `!allow_custom_subdomains` with `CustomSubdomainForbidden`).
- [x] **Plan Quota Enforcement (`server` + `edge`):**
  - Enforce `max_concurrent_tunnels` via Redis + DB on handshake (`PlanLimitExceeded`).
  - Enforce `max_session_minutes` timer on Edge: send countdown warnings (`SessionWarning`), disconnect with `ForceDisconnect { code: SessionTimeout, reconnect_allowed: false }`, and set `workspace.cooldown_ends_at` when `cooldown_minutes > 0`.
  - Reject new handshakes while `cooldown_ends_at > now()` (`CooldownActive` with `retry_after_seconds`).
  - Periodically flush byte/request deltas from Edge to `workspace_usage_monthly`; reject or disconnect workspaces exceeding `monthly_bandwidth_bytes` (`BandwidthQuotaExceeded`).
  - Display live plan quota meters (tunnels, subdomains, bandwidth) on `pages/dashboard/index.tsx`.
- [x] **Anti-Phishing Interstitial & Branded 404 (`edge`):**
  - Serve clean HTML anti-phishing interstitial on Free-tier browser HTML requests (`!skip_interstitial`), with POST confirmation setting an HMAC-signed 24h HttpOnly cookie scoped to that host.
  - Automatically bypass interstitial for non-HTML API/webhook requests, `X-Telpora-Skip-Warning` header, or plans with `skip_interstitial = true`.
  - Serve a clean branded Telpora `404` page when no tunnel is active on a subdomain.

## Acceptance Criteria
- Free-tier workspace cannot exceed concurrent tunnels, cannot claim another workspace's reserved subdomain, gets timed out + cooled down after `max_session_minutes`, and shows the interstitial to browsers while letting `curl`/webhooks pass directly.
- Pro-tier workspace skips the interstitial and uses custom/reserved subdomains without timeout.

## Verification Gate
- Feature tests covering every quota limit, cooldown enforcement, subdomain collision/blocklist rules, and interstitial cookie/header bypass logic.
- Universal Phase Gate.
