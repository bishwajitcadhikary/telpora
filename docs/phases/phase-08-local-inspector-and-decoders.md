# Phase 08: Embedded Local Web Inspector & TOML Webhook Decoders

- **Status:** `[x] Done`
- **Prerequisites:** [Phase 07](./phase-07-cli-modes-and-dev-detection.md)
- **Required Reading:**
  - [ADR-0005](../adr/0005-frontend-base-ui-and-lowercase.md)
  - [Spec: CLI & Inspector](../specs/cli-and-inspector.md) (Sections 3–4)
  - Skills: `telpora-cli-and-inspector`, `telpora-frontend-base-ui`

## Goal
Embed a fast, cohesive Preact + Tailwind Local Web Inspector (`127.0.0.1:4040`) directly inside `telpora-cli` via `rust-embed`, supporting HTTP, WebSocket frames, SSE streams, replay/modify, response diffing, `curl`/HTTPie/HAR export, and declarative TOML webhook decoders.

## Deliverables
- [x] **Traffic Recorder & Local Axum API (`client/src/inspector/`):**
  - Bounded ring buffer (`max_logged_requests`, configurable `skip_body_log` by status/content-type/extension/size, binary body guard).
  - Capture HTTP request/response pairs, **WebSocket frames** (direction, text/binary/close opcode, payload preview, timestamp), and **SSE events** (id, event, data, timestamp).
  - Serve local API (`GET /api/tunnels`, `GET /api/entries`, `GET /api/entries/{id}`, `POST /api/entries/{id}/replay`, `POST /api/entries/replay-modified`, `GET /api/entries/{id}/export?format=curl|httpie|fetch|har`, `DELETE /api/entries`, `GET /api/ws` real-time push).
  - Auto-increment port if `4040` is occupied; disable cleanly with `--no-inspector`.
- [x] **Declarative TOML Webhook Decoders (`client/src/decoders/`):**
  - Implement matcher (`headers_present`, `header_regex`, `user_agent_prefix`, `path_prefix`) + JSONPath extractor (`event_label_json_path`, `id_json_path`, `summary_fields`).
  - Ship 9 built-in TOML decoders embedded at compile time: `stripe.toml`, `github.toml`, `paddle.toml`, `shopify.toml`, `slack.toml`, `twilio.toml`, `linear.toml`, `clerk.toml`, `resend.toml`.
  - Load custom decoders from `~/.config/telpora/decoders/*.toml` and expose `telpora decoders list|validate`.
- [x] **Embedded Preact + Tailwind v4 SPA (`client/inspector/`):**
  - Scaffold Preact + TypeScript + Vite + Tailwind v4 project using **strict lowercase `kebab-case` filenames** (`src/app.tsx`, `src/components/entry-list.tsx`, `src/components/http-viewer.tsx`, `src/components/ws-timeline.tsx`, `src/components/sse-viewer.tsx`, `src/components/replay-editor.tsx`, `src/components/response-diff.tsx`, `src/components/webhook-badge.tsx`).
  - Build output embedded via `rust-embed` into `telpora-cli` (target gzipped bundle <= 120 KB).
  - Features: live WebSocket entry stream, search/method/status/kind filter, pretty JSON/header tabs, WebSocket frame timeline, SSE stream viewer, decoded webhook card, edit-and-replay composer, side-by-side response diff (original vs replayed), and one-click export (`curl`, HTTPie, `fetch`, HAR).

## Acceptance Criteria
- `telpora-cli` serves the complete Local Web Inspector at `http://127.0.0.1:4040` from the single binary with zero external files on disk.
- Replaying a captured request records a linked child entry and renders a side-by-side status/header/body diff.
- Sample payloads for all 9 webhook providers display decoded provider badges and extracted fields in both CLI logs and the Web Inspector.

## Verification Gate
- Unit tests for all 9 built-in TOML decoders + custom TOML validation + HAR/curl/HTTPie/fetch exporters + replay/modified-replay integration tests.
- `(cd client/inspector && npm run types:check && npm run build)` + verify bundle size + Universal Phase Gate.
