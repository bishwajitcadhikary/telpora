# Phase 01: Core Schema, User Auth, Scoped Tokens & Device Login

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 00](./phase-00-workspace-foundation.md)
- **Required Reading:**
  - [ADR-0004](../adr/0004-workspace-and-plan-tenancy.md)
  - [Spec: Database Schema](../specs/database-schema.md) (Sections 1–3, 6)
  - [Spec: Security & Policies](../specs/security-and-policies.md) (Sections 1–2)
  - [Spec: CLI & Inspector](../specs/cli-and-inspector.md) (Sections 1–2)
  - Skills: `database-and-models`, `auth-and-authorization`, `validation-and-input`, `telpora-frontend-base-ui`, `telpora-saas-security`

## Goal
Deliver the self-service SaaS account system (signup, email verification, password reset), personal workspace auto-provisioning, payment-ready plans, multiple scoped API tokens, and `telpora login` browser device-flow authentication.

## Deliverables
- [x] **Migrations (`server/database/migrations/`):**
  - Alter `users` (`role`, `suspended_at`, `suspension_reason`, nullable `password`).
  - Create `plans`, `workspaces`, `workspace_members`, `api_tokens`, `device_codes`, `app_settings`, `audit_logs` (password resets use `laravel-rust`'s `cache` table).
- [x] **Models, Policies & Factories (`server/src/models/`):**
  - `user.rs`, `plan.rs` (including `EffectiveLimits` resolution with `limit_overrides`), `workspace.rs`, `workspace_member.rs`, `api_token.rs`, `device_code.rs`, `app_setting.rs`, `audit_log.rs`.
- [x] **Seeders (`server/database/seeders/`):**
  - Seed `free` (default), `pro`, and `custom` plans + default `app_settings` + dev admin user seeder.
- [x] **Auth Handlers & Inertia Pages (`server` — all lowercase):**
  - Signup (auto-creates personal `Workspace` + `owner` membership on default `free` plan), login, logout, email verification, forgot/reset password, rate-limited.
  - Lowercase `kebab-case` pages: `pages/auth/login.tsx`, `register.tsx`, `forgot-password.tsx`, `reset-password.tsx`, `verify-email.tsx`, `device-authorize.tsx`.
  - Layouts: `layouts/auth-layout.tsx`, `layouts/app-layout.tsx`.
  - Dashboard stub: `pages/dashboard/index.tsx` showing user, personal workspace, and plan limits.
- [x] **Scoped API Tokens (`server`):**
  - Resource handler `src/http/handlers/api_tokens.rs` (`index`, `store`, `destroy`) generating `tlp_live_...` tokens, displaying plaintext once via flash prop, storing SHA-256 hash.
  - Page: `pages/tokens/index.tsx` (create with name, scopes, expiry, allowed subdomains; revoke; view last used IP/time).
- [x] **Device-Flow API & CLI Auth (`server` + `client`):**
  - `POST /api/v1/auth/device/code`, `POST /api/v1/auth/device/poll`, `GET /api/v1/whoami`.
  - CLI commands: `telpora login`, `telpora logout`, `telpora whoami`, `telpora token set|show`, reading/writing `~/.config/telpora/config.toml` (`0600` permissions on Unix).

## Acceptance Criteria
- New user signup creates both `User` and personal `Workspace` atomically, sends verification email (visible in Mailpit), and redirects to dashboard.
- Revoked or expired tokens fail `GET /api/v1/whoami` with `401`.
- Running `telpora login` opens/prints the verification URL + short code, approves in browser, stores the scoped token locally, and `telpora whoami` displays user + plan info.
- No secrets (`password`, `token_hash`, `remember_token`) ever serialize into Inertia props or JSON.

## Verification Gate
- Feature tests (`#[laravel::test]`) for registration, verification, password reset, token CRUD/revocation, cross-workspace `404` isolation, and full device-flow approve/deny/expire cycle.
- CLI config persistence unit tests + full Universal Phase Gate.
