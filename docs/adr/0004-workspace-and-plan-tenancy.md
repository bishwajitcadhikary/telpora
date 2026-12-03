# ADR-0004: Workspace-Ready Multi-Tenancy and Payment-Ready Plan Engine

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Telpora launches with self-service user signup and a Super-Admin portal, without payment gateway integration yet, and plans to support Team collaboration and paid billing in subsequent iterations. Retrofitting multi-tenant ownership (`user_id` -> `workspace_id`) or retrofitting plan quotas after launch requires invasive migrations and rewrites across every policy and handler.

## Decision
1. **Workspace-First Ownership From Day 1:**
   - Every user registration automatically creates a **personal `Workspace`** (`is_personal = true`) with a `WorkspaceMember` record (`role = owner`).
   - All tenant resources (`api_tokens`, `reserved_subdomains`, `custom_domains`, `reserved_tcp_ports`, `tunnel_sessions`, `workspace_usage_monthly`, `webhook_inbox_deliveries`, `alert_channels`) reference `workspace_id` — never loose per-resource `user_id` ownership.
   - Solo users experience zero workspace friction until Team creation, invitations, switcher UI, and RBAC (`owner`, `admin`, `member`) are enabled in Phase 10.
2. **Payment-Ready Plan & Quota Engine:**
   - Every workspace references a `plan_id` (`free`, `pro`, `custom`) plus an optional `limit_overrides` JSONB column for admin customization.
   - Effective limits are resolved via one canonical helper (`Workspace::effective_limits(&plan)`) consulted by both Control Plane handlers and Edge handshake validation.
   - `plans` includes nullable billing hook fields (`external_price_id`) and zero direct payment-provider coupling so Stripe/Paddle can drop in later by updating `workspace.plan_id` on webhook events.
3. **Account-Required Access & Free-Tier Anti-Phishing Interstitial:**
   - Anonymous tunnels are disallowed; every CLI session authenticates with a scoped `api_token`.
   - Workspaces on plans with `skip_interstitial = false` show a one-click browser warning banner on tunnel HTML requests (bypassable via `X-Telpora-Skip-Warning` header for API/automation traffic or upgrading to Pro).

## Consequences
- Team workspaces and Stripe/Paddle billing require zero schema rewrites or foreign-key migrations.
- Cross-tenant isolation is uniformly enforced via `workspace_id` scoping and `#[policy]` checks (returning `404` on unauthorized resource lookups to prevent enumeration).
