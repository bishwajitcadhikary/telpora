# Phase 06: Edge Security & Traffic Policies

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 03](./phase-03-quotas-subdomains-interstitial.md)
- **Required Reading:**
  - [Spec: Security & Policies](../specs/security-and-policies.md) (Sections 3–4)
  - [Spec: Internal Edge API](../specs/internal-edge-api.md) (Sections 2–3)
  - [Spec: CLI & Inspector](../specs/cli-and-inspector.md) (Section 1)
  - Skills: `telpora-protocol-and-edge`, `telpora-saas-security`

## Goal
Enforce all tunnel traffic security policies directly at `telpora-edge` before requests ever reach the developer's machine: CIDR/preset IP filtering, rate limiting & payload caps, Webhook HMAC verification, Basic/Bearer Auth, and Real Email OTP / Magic Link authentication.

## Deliverables
- [x] **Migrations & Provider IP Presets (`server`):**
  - Create `edge_otp_challenges` and `ip_preset_lists` tables + models.
  - Scheduled job `src/jobs/sync_ip_presets.rs` fetching official Stripe & GitHub webhook IP CIDR feeds, validating CIDRs, saving to PostgreSQL, and caching in `telpora:ip_preset:{slug}` in Redis.
- [x] **Edge OTP Control Plane Endpoints & Mail (`server`):**
  - `POST /internal/v1/edge-otp/send` and `POST /internal/v1/edge-otp/verify` (6-digit numeric OTP + signed magic link, 10m TTL, max 5 attempts, per-email rate limit).
  - Mailable `src/mail/edge_otp_code.rs` delivering clean HTML + plaintext OTP & magic link email.
- [x] **Ordered Edge Policy Pipeline (`crates/edge/src/policy/`):**
  1. `ip_filter.rs` — Trusted-proxy `X-Forwarded-For` parsing, `deny_cidrs` -> `allow_cidrs` + cached `allow_presets` (`403`).
  2. `rate_limit.rs` — Redis-backed sliding/fixed window per-tunnel rate limiter (`429` + `Retry-After`) and body size guard (`413`).
  3. `hmac.rs` — Constant-time signature verification for `stripe`, `github`, `slack`, `shopify`, `paddle` (`401` on invalid or stale timestamp).
  4. `auth.rs` — Constant-time `Basic` and `Bearer` authentication (`401`).
  5. `email_otp.rs` — `/__telpora_auth` login form, `@domain`/exact allowlist check, OTP & magic link verification, HMAC-signed HttpOnly session cookie scoped to `(tunnel_session_id, host)` with open-redirect protection.
- [x] **CLI Flags (`client`):**
  - Wire `--basic-auth`, `--bearer-token`, `--email-auth`, `--allow-ip`, `--deny-ip`, `--allow-preset`, `--verify-webhook`, `--rate-limit`, `--max-body` into `TunnelSpec.policy` and display active policies in the CLI connection banner.

## Acceptance Criteria
- Requests failing IP filter, rate limit, payload cap, HMAC signature, Basic/Bearer, or Email OTP are blocked at `telpora-edge` — zero Yamux stream opens on the client.
- Email OTP truly proves email ownership (unlike Expose's unverified prompt), expires after 10 minutes, locks out after 5 bad guesses, and refuses open redirect targets (`//evil.com`).

## Verification Gate
- Comprehensive policy unit & integration tests (CIDR edge cases, IPv4/IPv6, Stripe/GitHub/Slack/Shopify/Paddle HMAC test vectors, OTP brute-force lockout, open-redirect rejection, 429/413 checks).
- Universal Phase Gate.
