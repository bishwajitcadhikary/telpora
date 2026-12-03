# Phase 09: Cloud Webhook Inbox (Offline Capture & Auto-Replay)

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 03](./phase-03-quotas-subdomains-interstitial.md), [Phase 06](./phase-06-edge-security-policies.md)
- **Required Reading:**
  - [Spec: Database Schema](../specs/database-schema.md) (Section 5)
  - [Spec: Wire Protocol](../specs/wire-protocol.md) (Sections 2–3)
  - [Spec: Internal Edge API](../specs/internal-edge-api.md) (Sections 2, 4)
  - Skills: `queues-and-workflows`, `telpora-protocol-and-edge`, `telpora-frontend-base-ui`

## Goal
Allow workspaces on Inbox-enabled plans to buffer incoming webhooks sent to their reserved subdomains while offline, inspect them in the SaaS User Portal, and automatically replay them in order when `telpora` reconnects.

## Deliverables
- [x] **Migrations, Model & Portal (`server`):**
  - Create `webhook_inbox_deliveries` table + `WebhookInboxDelivery` model, policy, and factory.
  - Toggle `webhook_inbox_enabled` per `ReservedSubdomain` (gated by `plan.allow_webhook_inbox`).
  - Lowercase `kebab-case` Inertia pages: `pages/webhook-inbox/index.tsx` and `pages/webhook-inbox/show.tsx` (filter by subdomain/status, inspect headers/JSON body, manual single or bulk replay, delete).
- [x] **Offline Capture (`edge/src/offline_inbox.rs` + `server`):**
  - When a request arrives at `telpora-edge` for a reserved subdomain that is offline (or in `GraceHold`) AND `webhook_inbox_enabled == true`:
    - Enforce `max_payload_bytes` and IP/HMAC policies if configured on subdomain defaults; call `capture_offline_webhook` (`POST /internal/v1/inbox/capture`).
    - Return `202 Accepted` with `X-Telpora-Inbox: queued` and `X-Telpora-Delivery-Id: <uuid>`.
    - Broadcast `inbox.delivery_received` to `private-workspace.{id}`.
- [x] **Auto-Replay Job & Scheduled Cleanup (`server` + `edge` + `client`):**
  - On tunnel connect for a reserved subdomain (unless CLI passed `--no-inbox-replay`), send `ControlEvent::InboxReplayStarting { queued_count }` and dispatch `src/jobs/replay_inbox_webhooks.rs`.
  - Replay queued deliveries chronologically through the live edge tunnel (marking `StreamKind::Http { is_inbox_replay: true, inbox_delivery_id }`), updating `status` (`replayed`/`failed`), `replay_attempts`, `last_response_status`, and `last_replayed_at`.
  - Scheduled hourly cleanup job pruning rows where `expires_at < now()`.

## Acceptance Criteria
- Sending 5 Stripe webhooks to a reserved subdomain while the CLI is stopped returns `202 Accepted` for all 5 and displays them in the User Portal Webhook Inbox.
- Reconnecting `telpora share` automatically replays all 5 in exact arrival order and marks them `replayed` with the local app's HTTP status code.
- Workspaces whose plan has `allow_webhook_inbox = false` cannot enable Inbox and continue returning `404` when offline.

## Verification Gate
- End-to-end integration test: offline POST -> `202` -> DB persistence -> CLI connect -> ordered auto-replay -> `replayed` status + manual replay + expiration pruning tests.
- Universal Phase Gate.
