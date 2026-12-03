# Phase 10: Auth Hardening (OAuth, 2FA, Passkeys) & Team Workspaces

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 01](./phase-01-auth-workspaces-tokens.md)
- **Required Reading:**
  - [ADR-0004](../adr/0004-workspace-and-plan-tenancy.md)
  - [Spec: Database Schema](../specs/database-schema.md) (Sections 1–2)
  - [Spec: Security & Policies](../specs/security-and-policies.md) (Sections 1–2)
  - Skills: `auth-and-authorization`, `telpora-saas-security`, `telpora-frontend-base-ui`

## Goal
Complete enterprise-grade SaaS authentication (GitHub/Google OAuth, TOTP 2FA with recovery codes, WebAuthn Passkeys) and unlock multi-user Team Workspaces with email invitations and RBAC on top of Phase 01's workspace-ready schema.

## Deliverables
- [ ] **Migrations & Models (`server`):**
  - Add `totp_secret`, `totp_confirmed_at`, `recovery_codes` to `users`.
  - Create `social_accounts`, `passkeys`, and `workspace_invitations` tables + models, policies, and factories.
- [ ] **Social OAuth (`GitHub` & `Google`):**
  - Config module `src/config/oauth.rs` (`GITHUB_CLIENT_ID/SECRET`, `GOOGLE_CLIENT_ID/SECRET`).
  - Redirect/callback handlers with PKCE + CSRF state check; account linking/unlinking in `pages/settings/security.tsx`; login/register buttons in `pages/auth/login.tsx` and `register.tsx`.
- [ ] **Two-Factor Authentication (TOTP + Recovery Codes):**
  - QR provisioning, confirmation check (`totp-rs` + Redis replay guard), 8 single-use hashed recovery codes, regenerate/disable flows, and `pages/auth/two-factor-challenge.tsx`.
- [ ] **Passkeys / WebAuthn:**
  - `webauthn-rs` registration & authentication ceremonies bound to `TELPORA_APP_HOST`, passwordless sign-in button on login page, and passkey rename/revoke table in `pages/settings/security.tsx`.
- [ ] **Team Workspaces & RBAC:**
  - Workspace switcher in `layouts/app-layout.tsx` storing active `workspace_id` in session (validated on every request via membership middleware).
  - Create Team workspace, invite members via signed email (`src/mail/workspace_invitation.rs`), accept/decline page (`pages/teams/invitation.tsx`), member role updates (`owner`, `admin`, `member`), and removal (`pages/teams/settings.tsx`).
  - Update all resource `#[policy]` structs to enforce `owner` / `admin` / `member` permissions cleanly (`404` on non-member workspace access).

## Acceptance Criteria
- Users can sign up/in with GitHub or Google, enroll TOTP 2FA + passkeys, and log in passwordlessly via WebAuthn.
- Team Owners/Admins can invite members, share reserved subdomains/domains/inbox/tokens within the team workspace, while `member` role is blocked from destructive workspace settings or billing/plan changes.
- Non-members attempting to access any Team resource ID receive `404`.

## Verification Gate
- Feature tests for OAuth callback (faked HTTP), TOTP challenge + replay rejection + recovery code consumption, WebAuthn challenge validation, and full RBAC matrix across Owner/Admin/Member/Outsider.
- Universal Phase Gate.
