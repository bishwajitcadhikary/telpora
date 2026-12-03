# Technical Spec: Security, Authentication & Edge Policy Pipeline

> Authoritative security invariants for Control Plane (`server`) and Edge Gateway (`crates/edge`).

## 1. Control Plane Security Invariants
- **Strict Tenant Isolation:** Every workspace-scoped resource query filters by `workspace_id` AND runs an explicit `#[policy]` check. Cross-tenant unauthorized lookups **return `404 Not Found`** (never `403`) to prevent resource ID enumeration.
- **No Secret Leakage:** `User::password`, `User::remember_token`, `User::totp_secret`, `User::recovery_codes`, `ApiToken::token_hash`, and `AlertChannel::config_encrypted` are always `#[serde(skip)]` and never passed to Inertia props.
- **Scoped API Token Format:**
  - Raw format: `tlp_live_<32_random_base62_chars>` (190+ bits of entropy).
  - Displayed **once** at creation; only `token_prefix` (`tlp_live_xxxx`) and `SHA-256(raw_token)` are stored in PostgreSQL.
  - Constant-time hash comparison; revoked or expired tokens rejected immediately.
  - Supported scopes: `tunnel:http`, `tunnel:tcp`, `inbox:read`, `inbox:replay`.
- **Rate Limiting (`laravel-rust`):**
  - Login, password reset, email verification, 2FA challenge, and device-code creation endpoints are strictly rate-limited by IP + email.
- **Admin Role & Impersonation Rules:**
  - Admin routes require authenticated user with `role IN ('admin', 'super_admin')` and `suspended_at IS NULL`.
  - **Impersonation:** Stores `impersonator_user_id` in session; prevents impersonating another `super_admin` or nesting impersonation; writes immutable `audit_logs` records on start, every mutating action while impersonating, and stop; blocks destructive account deletion / password change while impersonating.
- **Split-Domain Cookie Isolation:**
  - Session cookies are scoped strictly to `TELPORA_APP_HOST` (`HttpOnly`, `SameSite=Lax`, `Secure` in prod) — never set as wildcard `.domain` cookies.

---

## 2. Authentication Methods
1. **Email + Password:** Argon2/Bcrypt via `laravel-rust`, mandatory email verification before creating tunnels, signed password reset links.
2. **Device-Flow CLI Login:**
   - CLI calls `POST /api/v1/auth/device/code` -> gets `device_code` (opaque 32B secret), `user_code` (`XXXX-XXXX`), `verification_uri`, `expires_in: 600`, `interval: 5`.
   - User opens browser, signs in if needed, picks workspace & approves.
   - Server mints a scoped `ApiToken`, encrypts it temporarily on `device_codes`, returns it on the next poll, and wipes the encrypted column immediately (`consumed_at = now()`).
3. **Social OAuth (GitHub & Google):**
   - PKCE + CSRF state parameter verified in session.
   - Links to existing verified email only when OAuth provider returns a verified email; otherwise creates a new account + personal workspace.
4. **2FA (TOTP + Recovery Codes):**
   - RFC 6238 SHA-1 6-digit TOTP with ±1 step window and replay tracking in Redis (prevent reusing a code in the same 30s window).
   - 8 single-use recovery codes (stored hashed inside encrypted JSON).
5. **Passkeys / WebAuthn:**
   - `webauthn-rs` bound to `TELPORA_APP_HOST` RP ID; stores challenge in session with 5-minute TTL; validates & increments `sign_count`.

---

## 3. Edge Policy Pipeline (Exact Evaluation Order)
Every incoming HTTP/WS request on `telpora-edge` passes through these stages **in order**, short-circuiting immediately before opening a Yamux stream to the developer's machine:

1. **Host & Route Lookup:** Resolve active tunnel (or `GraceHold` / offline Cloud Webhook Inbox check).
2. **IP Allowlist / Denylist (CIDR + Presets):**
   - Extract real client IP from `X-Forwarded-For` (trusting only configured Caddy proxy CIDRs).
   - Evaluate explicit `deny_cidrs` first, then `allow_cidrs` + cached `allow_presets` (`stripe`, `github`). Reject with `403 Forbidden`.
3. **Payload Size & Rate Limiting:**
   - Reject `Content-Length` or streamed body exceeding `min(plan.max_payload_bytes, tunnel.max_payload_bytes)` with `413 Payload Too Large`.
   - Enforce Redis rate limit `min(plan.requests_per_minute, tunnel.requests_per_minute)` -> `429 Too Many Requests` with `Retry-After`.
4. **Anti-Phishing Interstitial (Free Tier Only):**
   - Applies ONLY when `!grant.skip_interstitial` AND request is a browser HTML navigation (`GET`, `Accept` contains `text/html`) AND missing `X-Telpora-Skip-Warning` header AND missing valid signed `__telpora_interstitial_ok` cookie for that host.
   - Serves a clean Telpora warning page (`200 OK` or `403`) with tunnel host info + "Continue to Site" POST setting an HMAC-signed 24h cookie for that specific host.
5. **Edge Webhook HMAC Signature Verification (if configured):**
   - Buffers body up to `max_payload_bytes` (only when HMAC is enabled on this tunnel), verifies signature using constant-time comparison:
     - `stripe`: `Stripe-Signature` (`t=...,v1=...`, ±5m timestamp replay tolerance)
     - `github`: `X-Hub-Signature-256` (`sha256=<hex>`)
     - `slack`: `X-Slack-Request-Timestamp` + `X-Slack-Signature` (`v0=<hex>`, ±5m tolerance)
     - `shopify`: `X-Shopify-Hmac-Sha256` (base64)
     - `paddle`: `Paddle-Signature` (`ts=...;h1=...`)
   - Rejects invalid signatures with `401 Unauthorized`.
6. **Edge Auth Gate (if configured — Basic Auth, Bearer Token, or Email OTP):**
   - **Basic Auth:** Constant-time check against `Authorization: Basic ...`; `401` with `WWW-Authenticate: Basic realm="Telpora"`.
   - **Bearer Token:** Constant-time check against `Authorization: Bearer ...`; `401`.
   - **Email OTP / Magic Link (`/__telpora_auth`):**
     - Checks HMAC-signed HttpOnly cookie `__telpora_edge_auth` scoped to `(tunnel_session_id, host)`.
     - If absent/expired, serves Telpora email login form.
     - On POST email: validates email matches tunnel allowlist (exact email or `@domain`), calls Control Plane `edge-otp/send`, shows 6-digit code entry screen (user can enter code OR click emailed magic link).
     - On verify: sets signed HttpOnly cookie (default 7 days or tunnel lifetime) and redirects to original path (validated relative path only — preventing open redirects!).
7. **Header Rewriting & Forward to Yamux Stream:**
   - Strips internal bypass headers if configured, applies tunnel `request_headers` mutations, injects `X-Forwarded-For`, `X-Forwarded-Host`, `X-Forwarded-Proto`, `X-Telpora-Request-Id`, opens Yamux stream, and applies `response_headers` on return.

---

## 4. Provider IP Preset Refresh
- Scheduled `laravel-rust` job runs daily (and on demand from Admin) to fetch official IP JSON feeds for `stripe` and `github`, validate every CIDR string, store in `ip_preset_lists`, and publish into `telpora:ip_preset:{slug}` in Redis.
