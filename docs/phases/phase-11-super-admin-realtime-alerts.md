# Phase 11: Super-Admin Panel, Real-Time Monitor, Impersonation & Alerts

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 03](./phase-03-quotas-subdomains-interstitial.md), [Phase 05](./phase-05-custom-domains-caddy-tls.md), [Phase 10](./phase-10-auth-hardening-and-teams.md)
- **Required Reading:**
  - [Spec: Database Schema](../specs/database-schema.md) (Section 6)
  - [Spec: Internal Edge API](../specs/internal-edge-api.md) (Sections 3–4)
  - [Spec: Security & Policies](../specs/security-and-policies.md) (Section 1)
  - Skills: `queues-and-workflows`, `telpora-saas-security`, `telpora-frontend-base-ui`

## Goal
Build the full role-gated Super-Admin portal (with live WebSocket tunnel monitoring, force-disconnect, user impersonation, immutable audit logs, plan/override management, and targeted CLI announcements/version gating) plus user-facing Alerts & Outbound Webhooks.

## Deliverables
- [ ] **Migrations & Models (`server`):**
  - Create `alert_channels` and `announcements` tables + models, policies, and factories.
- [ ] **Super-Admin Middleware, Layout & Pages (`server` — all lowercase under `pages/admin/`):**
  - `RequireAdmin` middleware (`user.is_admin() && !user.is_suspended()`), `layouts/admin-layout.tsx`.
  - **Live Active Tunnels (`pages/admin/tunnels/index.tsx`):** Subscribes to `private-admin.tunnels` Reverb channel for live connect/update/disconnect events across all edge nodes; **Force Disconnect** button publishing `ForceDisconnect` over `telpora:cmd:edge:{node_id}` Redis Pub/Sub.
  - **Users & Workspaces (`pages/admin/users/`, `pages/admin/workspaces/`):** Search, inspect resources/usage, suspend/unsuspend users (auto-publishes `SuspendWorkspace` to disconnect active tunnels immediately), assign plans, and edit `limit_overrides` JSONB with schema validation.
  - **Plans & Global Settings (`pages/admin/plans/`, `pages/admin/settings/index.tsx`):** Plan CRUD, global blocked/reserved subdomain patterns, registration open/closed toggle, default grace hold & TCP port range.
  - **Targeted CLI Announcements (`pages/admin/announcements/index.tsx`):** Manage active MOTD banners (global or per-plan) and `min_client_version` + `block_below_min_version`, evaluated during edge session handshake.
  - **User Impersonation (`src/http/handlers/admin/impersonations.rs`):** Start/stop impersonation with prominent banner in `app-layout.tsx`, blocking nested/super-admin impersonation and destructive password/account deletion while impersonating.
  - **Immutable Audit Log (`pages/admin/audit-logs/index.tsx`):** Searchable, paginated audit trail recording actor, impersonator, action, target, metadata, IP, and timestamp.
- [ ] **User Alerts & Outbound Webhooks (`server`):**
  - Resource handler `src/http/handlers/alert_channels.rs` + test-ping sub-resource; User Portal `pages/alerts/index.tsx` supporting `email`, `slack`, `discord`, and custom HMAC-signed `webhook`.
  - Event listeners & queued `src/jobs/dispatch_alert.rs` (exponential retry backoff) wired to `tunnel.disconnected` (unexpected), `quota.warning_80`, `quota.exceeded`, and `domain.dns_failed`.

## Acceptance Criteria
- Clicking Force Disconnect in the Admin UI kills the live CLI tunnel within < 1s via Redis Pub/Sub, logs an immutable `audit_logs` entry, and updates the live table over WebSockets without page reload.
- Admin impersonation visibly banners the UI, tags all audit events with `impersonator_user_id`, and leaves cleanly back to Admin.
- Raising `min_client_version` with `block_below_min_version = true` rejects outdated CLI clients with `ClientVersionTooOld` and an actionable `telpora update` message.
- Alert channels reliably fire and record delivery errors for Email, Slack, Discord, and signed Webhook endpoints.

## Verification Gate
- Feature tests for Admin RBAC (non-admin gets `404`/`403`), impersonation guards & audit logging, Redis Pub/Sub force-disconnect integration test, MOTD/version enforcement tests, and faked alert delivery tests.
- Universal Phase Gate.
