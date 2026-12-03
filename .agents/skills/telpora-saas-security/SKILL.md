---
name: telpora-saas-security
description: >-
  Guides Telpora's SaaS multi-tenancy, authorization policies, payment-ready plan quota resolution,
  scoped API tokens, Device Flow, OAuth/2FA/Passkeys, Super-Admin RBAC, User Impersonation, and
  immutable Audit Logging. Use when building or reviewing auth, workspace, quota, token, or admin
  features in server/.
---

# Telpora SaaS Security & Multi-Tenancy Guide

Consult [ADR-0004](../../../docs/adr/0004-workspace-and-plan-tenancy.md), [Spec: Database Schema](../../../docs/specs/database-schema.md), [Spec: Security & Policies](../../../docs/specs/security-and-policies.md), and `server/.agents/skills/auth-and-authorization/SKILL.md`.

## 1. Workspace Isolation & Policy Rules
- Every tenant resource (`api_tokens`, `reserved_subdomains`, `custom_domains`, `reserved_tcp_ports`, `tunnel_sessions`, `webhook_inbox_deliveries`, `alert_channels`) belongs to `workspace_id`.
- Always resolve the active workspace from validated session membership (`WorkspaceMember` lookup), never trust a client-supplied `workspace_id` form field blindly.
- Return **`404 Not Found`** (not `403`) when a user queries a resource belonging to a workspace they are not a member of.
- Enforce RBAC roles cleanly inside `#[policy]` blocks kept beside each model (`src/models/<model>.rs`):
  - `owner`: full workspace control including workspace deletion & ownership transfer.
  - `admin`: manage members, tokens, domains, subdomains, TCP ports, inbox, alerts.
  - `member`: manage own tokens, open tunnels, view workspace tunnels & inbox; cannot alter team members or delete shared domains.

## 2. Payment-Ready Quota Resolution
- Resolve effective workspace limits exclusively through one shared function (`Workspace::effective_limits(&plan)` merging `plan` defaults with non-null fields in `workspace.limit_overrides`).
- Never hardcode plan slugs (`if plan.slug == "pro"`) in handlers or edge code—always check explicit capability/limit fields (`limits.allow_tcp`, `limits.skip_interstitial`, `limits.max_concurrent_tunnels`). This keeps future Stripe/Paddle integration completely decoupled.

## 3. Token, Auth & Secret Handling
- Raw API tokens (`tlp_live_<32_base62>`) are shown **once** in a flash prop or single-consume device poll response, then wiped; persist only `token_prefix` + `SHA-256(raw_token)`.
- Compare all token hashes, internal edge secrets, OTP codes, and HMAC digests in constant time (`subtle::ConstantTimeEq`).
- Ensure every sensitive column (`password`, `remember_token`, `totp_secret`, `recovery_codes`, `token_hash`, `config_encrypted`) carries `#[serde(skip)]`.
- Rate-limit all auth endpoints (login, register, forgot/reset password, verify email, 2FA challenge, device code creation, edge OTP send/verify).

## 4. Super-Admin, Impersonation & Audit Logging
- Gate `/admin/*` behind `RequireAdmin` middleware (`user.role` is `admin` or `super_admin` AND `user.suspended_at.is_none()`).
- **Impersonation invariants:**
  - Disallow impersonating a `super_admin` or starting impersonation while already impersonating.
  - Block password changes, 2FA changes, passkey edits, and account deletion while impersonating.
  - Record immutable `audit_logs` rows with both `actor_user_id` and `impersonator_user_id` on impersonation start, stop, and any admin mutation (plan override, user suspension, force-disconnect, global setting change).

## 5. Split-Domain Cookie Hygiene
- Scope session cookies strictly to `TELPORA_APP_HOST` (`HttpOnly`, `SameSite=Lax`, `Secure` when HTTPS). Never set wildcard cookies spanning `TELPORA_TUNNEL_DOMAIN`.
