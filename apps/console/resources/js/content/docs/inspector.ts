import type { DocPage } from '@/content/docs/types';

export const INSPECTOR_DOCS: DocPage[] = [
    {
        section: 'inspector',
        slug: 'local-inspector',
        href: '/docs/inspector/local-inspector',
        group: 'Inspection & Debugging',
        title: 'Local Web Inspector (:4040)',
        description:
            'Inspect live HTTP, WebSocket, and SSE streams on localhost, replay modified requests, diff responses side by side, and export into 7 formats.',
        keywords: [
            'inspector',
            '4040',
            'replay',
            'diff',
            'export',
            'curl',
            'httpie',
            'fetch',
            'har',
            'pest',
            'reqwest',
        ],
        blocks: [
            { type: 'heading', id: 'overview', level: 2, text: 'Embedded Local Privacy' },
            {
                type: 'paragraph',
                text: 'Telpora embeds a lightweight Preact Local Web Inspector directly inside the CLI binary and serves it on `http://127.0.0.1:4040` (auto-incrementing if port 4040 is occupied). Traffic payloads are stored in an in-memory ring buffer strictly on your machine and never uploaded to the Control Plane.',
            },
            { type: 'heading', id: 'replay-and-diff', level: 2, text: 'Replay & Side-by-Side Response Diff' },
            {
                type: 'paragraph',
                text: 'Click **Replay** on any captured entry to resend the exact raw request to your local target, or use **Edit & Replay** to change method, query parameters, headers, or body. Replayed entries link back to their `parent_entry_id` so you can diff status codes, headers, and response bodies side by side.',
            },
            { type: 'heading', id: 'exporters', level: 2, text: '7 Built-In Export Formats' },
            {
                type: 'table',
                columns: ['Format', 'Endpoint Query', 'Output'],
                rows: [
                    ['cURL', '`?format=curl`', 'Copy-pasteable `curl` shell command'],
                    ['HTTPie', '`?format=httpie`', 'Clean `http` CLI invocation'],
                    ['Fetch', '`?format=fetch`', 'JavaScript/TypeScript `fetch()` call'],
                    ['HAR', '`?format=har`', 'Standard HTTP Archive 1.2 JSON file'],
                    ['Pest', '`?format=pest`', 'Ready-to-run Laravel Pest HTTP feature test'],
                    ['reqwest', '`?format=reqwest`', 'Idiomatic Rust `reqwest::Client` snippet'],
                    ['AI Markdown', '`?format=ai`', 'Structured Markdown report with secrets redacted for LLMs'],
                ],
            },
            { type: 'heading', id: 'local-api', level: 2, text: 'Local Inspector HTTP & WebSocket API' },
            {
                type: 'table',
                columns: ['Endpoint', 'Description'],
                rows: [
                    ['`GET /api/tunnels`', 'Active local tunnels, public URLs, connection state, byte counters'],
                    [
                        '`GET /api/entries?q=&method=&status=&kind=&tunnel=`',
                        'Search and filter ring buffer (`http`, `ws`, `sse`)',
                    ],
                    [
                        '`GET /api/entries/{id}`',
                        'Full headers, body, decoded webhook summary, WS frames, or SSE chunks',
                    ],
                    ['`POST /api/entries/{id}/replay`', 'Replay exact captured request and link diff to parent entry'],
                    ['`POST /api/entries/replay-modified`', 'Send modified method, path, headers, or body locally'],
                    [
                        '`GET /api/entries/{id}/export?format=...`',
                        'Export captured request in any of the 7 supported formats',
                    ],
                    ['`GET /api/ws`', 'Real-time WebSocket stream for entries, WS frames, and SSE chunks'],
                ],
            },
        ],
    },
    {
        section: 'inspector',
        slug: 'breakpoints-and-mocks',
        href: '/docs/inspector/breakpoints-and-mocks',
        group: 'Inspection & Debugging',
        title: 'Breakpoints & Local Mocks',
        description:
            'Intercept live tunnel requests before they reach localhost, edit headers or JSON payloads mid-flight, or short-circuit paths with local mock responses.',
        keywords: ['breakpoints', 'intercept', 'mocks', 'pause', 'forward', 'abort', 'mock_response'],
        blocks: [
            { type: 'heading', id: 'breakpoints', level: 2, text: 'Live Request Breakpoints' },
            {
                type: 'paragraph',
                text: 'Breakpoint rules match incoming requests by HTTP method (`ANY`, `GET`, `POST`, `PUT`, `PATCH`, `DELETE`) and path pattern, scoped either globally across all tunnels or pinned to a single tunnel.',
            },
            {
                type: 'list',
                items: [
                    '**Forward:** Edit request headers or JSON body while paused, then release the request to your local server.',
                    '**Mock Response:** Bypass localhost entirely and return a custom HTTP status, headers, and body immediately.',
                    '**Abort:** Close the intercepted stream cleanly with a `502` response to test upstream retry handling.',
                ],
            },
            { type: 'heading', id: 'local-mocks', level: 2, text: 'Persistent Local Mock Rules' },
            {
                type: 'paragraph',
                text: 'Create reusable Mock rules in the Desktop Workbench (**Intercept -> Mocks**) or programmatically via MCP (`mock_upsert`). Local mocks let frontend and mobile teams test error states, slow responses, or unfinished endpoints immediately without modifying backend code.',
            },
            {
                type: 'callout',
                tone: 'note',
                title: 'AI Agent Integration',
                text: 'When running `telpora mcp` without `--read-only`, AI coding agents can manage breakpoint and mock rules directly using `breakpoint_upsert`, `breakpoint_resolve`, `mock_upsert`, and `mock_delete`.',
            },
        ],
    },
    {
        section: 'inspector',
        slug: 'webhook-decoders',
        href: '/docs/inspector/webhook-decoders',
        group: 'Inspection & Debugging',
        title: 'Declarative TOML Decoders',
        description:
            'Inspect structured summaries across 14 built-in webhook and AI/Agent decoders, and author custom TOML decoders for your own internal protocols.',
        keywords: [
            'decoders',
            'toml',
            'stripe',
            'github',
            'openai',
            'anthropic',
            'gemini',
            'mcp',
            'a2a',
            'shopify',
            'clerk',
        ],
        blocks: [
            { type: 'heading', id: 'builtin-decoders', level: 2, text: '14 Built-In Decoders' },
            {
                type: 'paragraph',
                text: 'Telpora embeds 14 declarative TOML decoders at compile time covering both SaaS webhooks and AI/Agent streaming protocols:',
            },
            {
                type: 'table',
                columns: ['Category', 'Built-In Decoder IDs'],
                rows: [
                    [
                        'Webhooks (9)',
                        '`stripe`, `github`, `paddle`, `shopify`, `slack`, `twilio`, `linear`, `clerk`, `resend`',
                    ],
                    ['AI & Agent Protocols (5)', '`openai`, `anthropic`, `gemini`, `mcp`, `a2a`'],
                ],
            },
            { type: 'heading', id: 'custom-decoders', level: 2, text: 'Write a Custom Decoder' },
            {
                type: 'paragraph',
                text: 'Drop any `.toml` file into `~/.config/telpora/decoders/` to automatically decode your own webhook payloads or internal APIs without recompiling Telpora:',
            },
            {
                type: 'code',
                language: 'toml',
                title: '~/.config/telpora/decoders/acme-billing.toml',
                code: `id = "acme-billing"
title = "Acme Billing"
badge_color = "#10b981"

[match]
headers_present = ["x-acme-signature"]
user_agent_prefix = "AcmeHooks/"

[extract]
event_label_json_path = "$.event_type"
id_json_path = "$.delivery_id"

[[extract.summary_fields]]
label = "Customer"
json_path = "$.data.customer_id"

[[extract.summary_fields]]
label = "Total"
json_path = "$.data.amount_cents"`,
            },
            { type: 'heading', id: 'validate-cli', level: 2, text: 'List & Validate Decoders via CLI' },
            {
                type: 'code',
                language: 'bash',
                code: `telpora decoders list
telpora decoders validate
telpora decoders validate ~/.config/telpora/decoders/acme-billing.toml`,
            },
        ],
    },
    {
        section: 'inspector',
        slug: 'webhook-inbox',
        href: '/docs/inspector/webhook-inbox',
        group: 'Inspection & Debugging',
        title: 'Cloud Webhook Inbox',
        description:
            'Capture incoming webhooks at the edge while your local tunnel is disconnected and replay them automatically when you reconnect.',
        keywords: ['webhook inbox', 'offline', 'replay', 'capture', 'retention', 'no-inbox-replay'],
        blocks: [
            { type: 'heading', id: 'enable-inbox', level: 2, text: 'Enabling Offline Capture' },
            {
                type: 'paragraph',
                text: 'Cloud Webhook Inbox is toggled per **Reserved Subdomain** in the Console (**Subdomains -> Offline Inbox**) or via `PATCH /api/v1/subdomains/{id}/inbox`. Available on Pro (7-day / 168h retention) and Custom plans (30-day / 720h retention).',
            },
            { type: 'heading', id: 'how-capture-works', level: 2, text: 'How Edge Capture & Auto-Replay Works' },
            {
                type: 'list',
                ordered: true,
                items: [
                    'When your local tunnel is offline, `telpora-edge` checks whether the reserved subdomain has Offline Inbox enabled.',
                    'Incoming webhook requests (after passing IP CIDR and HMAC checks) are saved durably in PostgreSQL and acknowledged with `202 Accepted` so third-party webhook providers do not trip exponential backoff or disable your endpoint.',
                    'The next time `telpora share --subdomain <name>` connects, queued deliveries automatically replay to your local server (disable per-run with `--no-inbox-replay`).',
                    'You can also inspect, replay individually, or batch-replay queued deliveries anytime from the Desktop Workbench, Console UI, MCP (`inbox_list`, `inbox_replay`), or `/api/v1/webhook-inbox`.',
                ],
            },
            {
                type: 'code',
                language: 'bash',
                code: `# Connect and auto-replay queued offline webhooks
telpora share 3000 --subdomain stripe-dev

# Connect without auto-replaying yet (replay manually from Workbench/Console)
telpora share 3000 --subdomain stripe-dev --no-inbox-replay`,
            },
        ],
    },
];
