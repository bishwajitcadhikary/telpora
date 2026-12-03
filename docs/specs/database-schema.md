# Technical Spec: PostgreSQL Database Schema

> Single source of truth for all database tables, columns, constraints, and indexes managed via forward-only `laravel-rust` migrations under `server/database/migrations/`.

## Design Invariants
- **Forward-only migrations:** Never edit a shipped migration; add a new migration file.
- **Framework tables:** Use `laravel::cache::tables!()`, `laravel::queue::tables!()`, `laravel::session::table!()`, and `laravel::workflow::tables!()` where applicable.
- **Workspace ownership:** Every tenant-scoped resource owns a non-null `workspace_id` foreign key (`CASCADE` on workspace delete) so single-user and multi-user Team workspaces share one schema.
- **No secrets in plain text:** Passwords use `PasswordHash`, API tokens and device/OTP/invitation tokens store SHA-256 hex digests, and TOTP secrets / alert channel configs use `laravel-rust` app encryption.

---

## 1. Identity & Authentication

### `users` (extends starter migration)
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `BIGSERIAL` | PK |
| `name` | `VARCHAR(255)` | NOT NULL |
| `email` | `VARCHAR(255)` | UNIQUE, NOT NULL (stored lowercase) |
| `email_verified_at` | `TIMESTAMPTZ` | NULL |
| `password` | `VARCHAR(255)` | NULL (nullable for OAuth-only users; `#[serde(skip)]`) |
| `remember_token` | `VARCHAR(100)` | NULL (`#[serde(skip)]`) |
| `role` | `VARCHAR(32)` | NOT NULL, DEFAULT `'user'` (`user`, `admin`, `super_admin`) |
| `suspended_at` | `TIMESTAMPTZ` | NULL |
| `suspension_reason` | `TEXT` | NULL |
| `totp_secret` | `TEXT` | NULL (encrypted, `#[serde(skip)]`) |
| `totp_confirmed_at` | `TIMESTAMPTZ` | NULL |
| `recovery_codes` | `TEXT` | NULL (encrypted JSON array of hashed codes, `#[serde(skip)]`) |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | NOT NULL |

### Password Resets (`cache` store)
- Managed natively by `laravel-rust`'s `Passwords<User>` via the `cache` table (`0001_01_01_000001_create_cache_table.rs`) using HMAC-signed, `APP_KEY`-keyed single-use reset tokens (60-minute TTL).

### `social_accounts`
- `id` (`BIGSERIAL` PK)
- `user_id` (`BIGINT` FK -> `users.id` CASCADE)
- `provider` (`VARCHAR(32)` NOT NULL: `github`, `google`)
- `provider_user_id` (`VARCHAR(255)` NOT NULL)
- `email` (`VARCHAR(255)` NULL)
- `avatar_url` (`TEXT` NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique:** `(provider, provider_user_id)` | **Index:** `(user_id)`

### `passkeys`
- `id` (`BIGSERIAL` PK)
- `user_id` (`BIGINT` FK -> `users.id` CASCADE)
- `name` (`VARCHAR(120)` NOT NULL)
- `credential_id` (`BYTEA` UNIQUE NOT NULL)
- `public_key_cbor` (`BYTEA` NOT NULL)
- `sign_count` (`BIGINT` NOT NULL DEFAULT 0)
- `transports` (`JSONB` NOT NULL DEFAULT `'[]'`)
- `last_used_at` (`TIMESTAMPTZ` NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

---

## 2. Workspaces & Payment-Ready Plans

### `plans`
| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `BIGSERIAL` | PK |
| `slug` | `VARCHAR(64)` | UNIQUE NOT NULL (`free`, `pro`, `custom`) |
| `name` | `VARCHAR(120)` | NOT NULL |
| `description` | `TEXT` | NULL |
| `is_default` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `max_concurrent_tunnels` | `INTEGER` | NOT NULL DEFAULT 2 (`0` = unlimited) |
| `max_reserved_subdomains` | `INTEGER` | NOT NULL DEFAULT 1 |
| `max_custom_domains` | `INTEGER` | NOT NULL DEFAULT 0 |
| `max_static_tcp_ports` | `INTEGER` | NOT NULL DEFAULT 0 |
| `monthly_bandwidth_bytes` | `BIGINT` | NOT NULL DEFAULT 1073741824 (1 GiB; `0` = unlimited) |
| `max_session_minutes` | `INTEGER` | NOT NULL DEFAULT 60 (`0` = unlimited) |
| `cooldown_minutes` | `INTEGER` | NOT NULL DEFAULT 15 (`0` = none) |
| `requests_per_minute` | `INTEGER` | NOT NULL DEFAULT 120 (`0` = unlimited) |
| `max_payload_bytes` | `BIGINT` | NOT NULL DEFAULT 10485760 (10 MiB) |
| `allow_custom_subdomains` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `allow_tcp` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `allow_webhook_inbox` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `inbox_retention_hours` | `INTEGER` | NOT NULL DEFAULT 24 |
| `skip_interstitial` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `external_price_id` | `VARCHAR(255)` | NULL (future Stripe/Paddle price ID hook) |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | NOT NULL |

### `workspaces`
- `id` (`BIGSERIAL` PK)
- `name` (`VARCHAR(120)` NOT NULL)
- `slug` (`VARCHAR(120)` UNIQUE NOT NULL)
- `owner_id` (`BIGINT` FK -> `users.id` RESTRICT)
- `is_personal` (`BOOLEAN` NOT NULL DEFAULT FALSE)
- `plan_id` (`BIGINT` FK -> `plans.id` RESTRICT)
- `limit_overrides` (`JSONB` NULL — partial JSON matching `PlanLimits` keys for admin overrides)
- `cooldown_ends_at` (`TIMESTAMPTZ` NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

### `workspace_members`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `user_id` (`BIGINT` FK -> `users.id` CASCADE)
- `role` (`VARCHAR(32)` NOT NULL: `owner`, `admin`, `member`)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique:** `(workspace_id, user_id)`

### `workspace_invitations`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `invited_by_user_id` (`BIGINT` FK -> `users.id` SET NULL)
- `email` (`VARCHAR(255)` NOT NULL)
- `role` (`VARCHAR(32)` NOT NULL: `admin`, `member`)
- `token_hash` (`VARCHAR(64)` UNIQUE NOT NULL)
- `expires_at` (`TIMESTAMPTZ` NOT NULL)
- `accepted_at` (`TIMESTAMPTZ` NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

---

## 3. Tokens & Device Auth

### `api_tokens`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `user_id` (`BIGINT` FK -> `users.id` CASCADE)
- `name` (`VARCHAR(120)` NOT NULL)
- `token_prefix` (`VARCHAR(24)` NOT NULL — e.g. `tlp_live_9f2a`)
- `token_hash` (`VARCHAR(64)` UNIQUE NOT NULL — SHA-256 of raw token)
- `scopes` (`JSONB` NOT NULL — e.g. `["tunnel:http", "tunnel:tcp", "inbox:read"]`)
- `allowed_subdomains` (`JSONB` NULL — optional list of allowed subdomain patterns)
- `expires_at` (`TIMESTAMPTZ` NULL)
- `last_used_at` (`TIMESTAMPTZ` NULL)
- `last_used_ip` (`VARCHAR(45)` NULL)
- `revoked_at` (`TIMESTAMPTZ` NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Indexes:** `(workspace_id, revoked_at)`, `(token_hash)`

### `device_codes`
- `id` (`BIGSERIAL` PK)
- `device_code_hash` (`VARCHAR(64)` UNIQUE NOT NULL)
- `user_code` (`VARCHAR(16)` UNIQUE NOT NULL — e.g. `ABCD-EFGH`)
- `client_name` (`VARCHAR(120)` NOT NULL — hostname/OS summary)
- `workspace_id` (`BIGINT` NULL FK -> `workspaces.id` CASCADE)
- `user_id` (`BIGINT` NULL FK -> `users.id` CASCADE)
- `issued_token_plain_encrypted` (`TEXT` NULL — short-lived encrypted token retrieved once on poll, then wiped)
- `approved_at` (`TIMESTAMPTZ` NULL)
- `denied_at` (`TIMESTAMPTZ` NULL)
- `consumed_at` (`TIMESTAMPTZ` NULL)
- `expires_at` (`TIMESTAMPTZ` NOT NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

---

## 4. Routing, Domains & TCP Ports

### `custom_domains`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `domain` (`VARCHAR(255)` UNIQUE NOT NULL — stored lowercase, validated FQDN)
- `verification_token` (`VARCHAR(64)` NOT NULL)
- `dns_status` (`VARCHAR(32)` NOT NULL DEFAULT `'pending'` — `pending`, `verified`, `failed`)
- `dns_failure_reason` (`TEXT` NULL)
- `verified_at` (`TIMESTAMPTZ` NULL)
- `last_checked_at` (`TIMESTAMPTZ` NULL)
- `error_page_html` (`TEXT` NULL — supports `%%subdomain%%` placeholder)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)

### `reserved_subdomains`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `subdomain` (`VARCHAR(63)` NOT NULL — lowercase DNS label)
- `custom_domain_id` (`BIGINT` NULL FK -> `custom_domains.id` CASCADE; NULL = default tunnel domain)
- `webhook_inbox_enabled` (`BOOLEAN` NOT NULL DEFAULT FALSE)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique:** `UNIQUE NULLS NOT DISTINCT (subdomain, custom_domain_id)` (PostgreSQL 15+)

### `reserved_tcp_ports`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `region` (`VARCHAR(32)` NOT NULL DEFAULT `'default'`)
- `port` (`INTEGER` NOT NULL)
- `label` (`VARCHAR(120)` NULL)
- `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique:** `(region, port)`

---

## 5. Tunnel Sessions, Usage & Cloud Webhook Inbox

### `tunnel_sessions`
- `id` (`UUID` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `user_id` (`BIGINT` FK -> `users.id` SET NULL)
- `api_token_id` (`BIGINT` NULL FK -> `api_tokens.id` SET NULL)
- `edge_node_id` (`VARCHAR(64)` NOT NULL)
- `region` (`VARCHAR(32)` NOT NULL DEFAULT `'default'`)
- `protocol` (`VARCHAR(16)` NOT NULL: `http`, `tcp`)
- `subdomain` (`VARCHAR(63)` NULL)
- `custom_domain_id` (`BIGINT` NULL FK -> `custom_domains.id` SET NULL)
- `tcp_port` (`INTEGER` NULL)
- `local_target` (`VARCHAR(255)` NOT NULL)
- `client_version` (`VARCHAR(32)` NOT NULL)
- `client_ip` (`VARCHAR(45)` NOT NULL)
- `policy_summary` (`JSONB` NOT NULL DEFAULT `'{}'`)
- `bytes_in` (`BIGINT` NOT NULL DEFAULT 0)
- `bytes_out` (`BIGINT` NOT NULL DEFAULT 0)
- `request_count` (`BIGINT` NOT NULL DEFAULT 0)
- `connected_at` (`TIMESTAMPTZ` NOT NULL)
- `disconnected_at` (`TIMESTAMPTZ` NULL)
- `disconnect_reason` (`VARCHAR(64)` NULL)
- **Indexes:** `(workspace_id, disconnected_at)`, `(disconnected_at, edge_node_id)`, `(subdomain, custom_domain_id)`

### `workspace_usage_monthly`
- `id` (`BIGSERIAL` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `period_ym` (`CHAR(7)` NOT NULL — e.g. `2026-12`)
- `bytes_in` (`BIGINT` NOT NULL DEFAULT 0)
- `bytes_out` (`BIGINT` NOT NULL DEFAULT 0)
- `request_count` (`BIGINT` NOT NULL DEFAULT 0)
- `cooldown_count` (`INTEGER` NOT NULL DEFAULT 0)
- `quota_warned_80_at` (`TIMESTAMPTZ` NULL)
- `quota_warned_100_at` (`TIMESTAMPTZ` NULL)
- `updated_at` (`TIMESTAMPTZ` NOT NULL)
- **Unique:** `(workspace_id, period_ym)`

### `webhook_inbox_deliveries`
- `id` (`UUID` PK)
- `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE)
- `reserved_subdomain_id` (`BIGINT` FK -> `reserved_subdomains.id` CASCADE)
- `method` (`VARCHAR(16)` NOT NULL)
- `path` (`TEXT` NOT NULL)
- `query_string` (`TEXT` NULL)
- `headers` (`JSONB` NOT NULL)
- `body` (`BYTEA` NOT NULL)
- `body_size` (`INTEGER` NOT NULL)
- `source_ip` (`VARCHAR(45)` NOT NULL)
- `status` (`VARCHAR(24)` NOT NULL DEFAULT `'queued'` — `queued`, `replayed`, `failed`, `expired`)
- `replay_attempts` (`INTEGER` NOT NULL DEFAULT 0)
- `last_replayed_at` (`TIMESTAMPTZ` NULL)
- `last_response_status` (`INTEGER` NULL)
- `received_at` (`TIMESTAMPTZ` NOT NULL)
- `expires_at` (`TIMESTAMPTZ` NOT NULL)
- **Indexes:** `(reserved_subdomain_id, status, received_at)`, `(expires_at)`

---

## 6. Security Support, Alerts, Announcements & Audit Logs

### `edge_otp_challenges`
- `id` (`UUID` PK), `tunnel_session_id` (`UUID` NOT NULL), `email` (`VARCHAR(255)` NOT NULL), `code_hash` (`VARCHAR(64)` NOT NULL), `magic_token_hash` (`VARCHAR(64)` UNIQUE NOT NULL), `attempts` (`SMALLINT` NOT NULL DEFAULT 0), `expires_at` (`TIMESTAMPTZ` NOT NULL), `verified_at` (`TIMESTAMPTZ` NULL), `created_at` (`TIMESTAMPTZ` NOT NULL).

### `ip_preset_lists`
- `slug` (`VARCHAR(32)` PK — `stripe`, `github`), `cidrs` (`JSONB` NOT NULL), `source_url` (`TEXT` NOT NULL), `synced_at` (`TIMESTAMPTZ` NOT NULL).

### `alert_channels`
- `id` (`BIGSERIAL` PK), `workspace_id` (`BIGINT` FK -> `workspaces.id` CASCADE), `name` (`VARCHAR(120)` NOT NULL), `channel_type` (`VARCHAR(24)` NOT NULL: `email`, `slack`, `discord`, `webhook`), `config_encrypted` (`TEXT` NOT NULL), `events` (`JSONB` NOT NULL), `is_enabled` (`BOOLEAN` NOT NULL DEFAULT TRUE), `last_triggered_at` (`TIMESTAMPTZ` NULL), `last_error` (`TEXT` NULL), `created_at`, `updated_at` (`TIMESTAMPTZ`).

### `announcements`
- `id` (`BIGSERIAL` PK), `title` (`VARCHAR(160)` NOT NULL), `message` (`TEXT` NOT NULL), `target_plan_id` (`BIGINT` NULL FK -> `plans.id` SET NULL), `min_client_version` (`VARCHAR(32)` NULL), `block_below_min_version` (`BOOLEAN` NOT NULL DEFAULT FALSE), `is_active` (`BOOLEAN` NOT NULL DEFAULT TRUE), `starts_at` (`TIMESTAMPTZ` NULL), `ends_at` (`TIMESTAMPTZ` NULL), `created_at`, `updated_at` (`TIMESTAMPTZ`).

### `app_settings`
- `key` (`VARCHAR(120)` PK), `value` (`JSONB` NOT NULL), `updated_by_user_id` (`BIGINT` NULL FK -> `users.id` SET NULL), `updated_at` (`TIMESTAMPTZ` NOT NULL).
- Canonical keys: `registration_enabled`, `blocked_subdomain_patterns`, `default_motd`, `grace_hold_seconds`, `tcp_port_range`.

### `audit_logs` (Append-Only)
- `id` (`BIGSERIAL` PK), `actor_user_id` (`BIGINT` NULL FK -> `users.id` SET NULL), `impersonator_user_id` (`BIGINT` NULL FK -> `users.id` SET NULL), `workspace_id` (`BIGINT` NULL FK -> `workspaces.id` SET NULL), `action` (`VARCHAR(96)` NOT NULL — e.g. `admin.tunnel.force_disconnect`, `admin.impersonation.start`, `token.created`, `plan.overridden`), `target_type` (`VARCHAR(64)` NULL), `target_id` (`VARCHAR(64)` NULL), `metadata` (`JSONB` NOT NULL DEFAULT `'{}'`), `ip_address` (`VARCHAR(45)` NULL), `created_at` (`TIMESTAMPTZ` NOT NULL).
- **Indexes:** `(created_at DESC, id DESC)`, `(actor_user_id, created_at DESC)`, `(workspace_id, created_at DESC)`.
