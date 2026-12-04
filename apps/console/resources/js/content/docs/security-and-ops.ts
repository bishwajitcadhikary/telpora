import type { DocPage } from '@/content/docs/types';

export const SECURITY_AND_OPS_DOCS: DocPage[] = [
    {
        section: 'security',
        slug: 'edge-policies',
        href: '/docs/security/edge-policies',
        group: 'Security',
        title: 'Edge Security & Policy Pipeline',
        description:
            'Configure Basic Auth, Bearer tokens, Email OTP, IP CIDR allow/deny rules, Stripe/GitHub IP presets, and edge webhook HMAC signature verification.',
        keywords: [
            'security',
            'policy',
            'basic-auth',
            'bearer-token',
            'email-auth',
            'allow-ip',
            'deny-ip',
            'hmac',
            'interstitial',
        ],
        blocks: [
            { type: 'heading', id: 'evaluation-order', level: 2, text: '7-Stage Deterministic Evaluation Order' },
            {
                type: 'paragraph',
                text: 'Every incoming HTTP and WebSocket request passes through the following stages on `telpora-edge` in strict order, short-circuiting immediately before opening a Yamux stream to your machine:',
            },
            {
                type: 'list',
                ordered: true,
                items: [
                    '**Host & Route Lookup:** Resolves the active tunnel route (or captures to offline Cloud Webhook Inbox when enabled).',
                    '**IP Allowlist / Denylist (`--deny-ip`, `--allow-ip`, `--allow-preset`):** Extracts trusted client IP; evaluates explicit deny CIDRs first, then allow CIDRs and daily-synced `stripe` / `github` provider IP presets (`403 Forbidden`).',
                    '**Payload Size & Rate Limiting (`--max-body`, `--rate-limit`):** Enforces the stricter of plan and tunnel body size limits (`413`) plus sliding-window RPM limits (`429` with `Retry-After`).',
                    '**Anti-Phishing Interstitial (Free Tier):** Applies only on Free-tier browser HTML navigations; sets a signed 24h host-scoped cookie after confirmation. Bypassed automatically for APIs and Pro/Custom plans.',
                    '**Edge Webhook HMAC Verification (`--verify-webhook`):** Constant-time signature validation for `stripe`, `github`, `slack`, `shopify`, and `paddle` with ±5 minute timestamp replay checks (`401 Unauthorized`).',
                    '**Auth Gate (`--basic-auth`, `--bearer-token`, `--email-auth`):** Constant-time credential verification or Email OTP + Magic Link with host-pinned `HttpOnly` cookie.',
                    '**Header Rewrite & Yamux Forward:** Mutates configured headers, injects `X-Forwarded-*` and `X-Telpora-Request-Id`, and streams over Yamux.',
                ],
            },
            { type: 'heading', id: 'cli-examples', level: 2, text: 'Common Policy Recipes' },
            {
                type: 'code',
                language: 'bash',
                code: `# Gate client preview to company emails via Email OTP / Magic Link
telpora share 3000 --subdomain staging --email-auth @company.com --email-auth client@partner.io

# Accept only Stripe IPs + verify Stripe webhook HMAC signature at the edge
telpora share 8000 --subdomain billing-hooks \\
  --allow-preset stripe \\
  --verify-webhook stripe:whsec_live_xxx \\
  --rate-limit 120`,
            },
        ],
    },
    {
        section: 'reference',
        slug: 'cli',
        href: '/docs/reference/cli',
        group: 'Reference',
        title: 'CLI Reference',
        description:
            'Complete command, subcommand, flag, environment variable, and exit code reference for the `telpora` binary.',
        keywords: [
            'cli',
            'commands',
            'flags',
            'exit codes',
            'share',
            'up',
            'daemon',
            'completion',
            'update',
            'regions',
        ],
        blocks: [
            { type: 'heading', id: 'commands', level: 2, text: 'Top-Level Commands' },
            {
                type: 'table',
                columns: ['Command', 'Summary'],
                rows: [
                    [
                        '`telpora login [--name <label>]`',
                        'Browser device-flow login saving scoped token into keychain/config',
                    ],
                    ['`telpora logout`', 'Clear locally stored credentials'],
                    ['`telpora whoami`', 'Display authenticated user, active workspace, plan, and token scopes'],
                    [
                        '`telpora token set [<tok> | --stdin]` / `show`',
                        'Save or inspect masked API token (supports `TELPORA_TOKEN`)',
                    ],
                    [
                        '`telpora share [target]`',
                        'Share a local port/URL/folder or auto-detect CWD (Herd/Valet/Vite/Docker)',
                    ],
                    [
                        '`telpora share-tcp <target>`',
                        'Share a local raw TCP port with optional `--port` and CIDR rules',
                    ],
                    [
                        '`telpora up [--config telpora.toml]`',
                        'Launch and supervise all HTTP/TCP tunnels defined in `telpora.toml`',
                    ],
                    [
                        '`telpora ls [--json]` / `status [--json]`',
                        'List active local tunnels or daemon status and Inspector URL',
                    ],
                    ['`telpora stop [<target> | --all]`', 'Stop one tunnel (by ID, name, or subdomain) or all tunnels'],
                    ['`telpora logs [-f] [-n 50]`', 'View or tail local `telporad` daemon logs'],
                    [
                        '`telpora inspect [--print-only]`',
                        'Open or print the Local Web Inspector URL (`http://127.0.0.1:4040`)',
                    ],
                    [
                        '`telpora daemon start|stop|restart|status|install|uninstall`',
                        'Manage local `telporad` daemon and OS background service',
                    ],
                    [
                        '`telpora decoders list|validate [path]`',
                        'List built-in/custom TOML decoders and validate custom files',
                    ],
                    ['`telpora regions`', 'List healthy edge regions with measured RTT latency'],
                    ['`telpora mcp [--http <addr>] [--read-only]`', 'Run local MCP server for AI coding agents'],
                    [
                        '`telpora mcp-expose [--bearer <tok>] -- <cmd>`',
                        'Expose a local stdio MCP server over HTTPS Streamable HTTP',
                    ],
                    [
                        '`telpora ai status|install-mcp|uninstall-mcp|install-skill`',
                        'Auto-configure AI clients and Agent Skill (`SKILL.md`)',
                    ],
                    ['`telpora config path`', 'Print canonical paths for config, daemon socket, state, and logs'],
                    ['`telpora completion <bash|zsh|fish|powershell|elvish>`', 'Generate shell completion scripts'],
                    ['`telpora update [--check]`', 'Check for or apply verified SHA-256 binary updates'],
                ],
            },
            { type: 'heading', id: 'share-flags', level: 2, text: 'Key `telpora share` Flags' },
            {
                type: 'table',
                columns: ['Flag', 'Description'],
                rows: [
                    [
                        '`--subdomain <name>`, `--domain <host>`',
                        'Request a reserved subdomain or verified custom domain',
                    ],
                    [
                        '`--region <slug|auto>`, `--edge-url <ws>`',
                        'Choose edge region or override edge WebSocket endpoint',
                    ],
                    [
                        '`--route <prefix>=<target>`',
                        'Repeatable path-prefix route mapping (e.g. `/api=http://127.0.0.1:8000`)',
                    ],
                    [
                        '`--host-header`, `--request-header`, `--response-header`',
                        'Rewrite Host header (`rewrite`, `preserve`, custom) and inject headers',
                    ],
                    [
                        '`--spa`, `--dir-listing`, `--prevent-cors`, `--qr`',
                        'Static directory SPA fallback, listing, permissive CORS, terminal QR',
                    ],
                    [
                        '`--basic-auth`, `--bearer-token`, `--email-auth`',
                        'Edge authentication gates (`user:pass`, Bearer token, Email OTP patterns)',
                    ],
                    [
                        '`--allow-ip`, `--deny-ip`, `--allow-preset`',
                        'CIDR allow/deny rules and `stripe` / `github` IP presets',
                    ],
                    [
                        '`--verify-webhook <provider:secret>`',
                        'Edge HMAC verification (`stripe`, `github`, `slack`, `shopify`, `paddle`)',
                    ],
                    [
                        '`--rate-limit <rpm>`, `--max-body <bytes>`',
                        'Per-tunnel edge rate limit and payload cap (clamped to plan max)',
                    ],
                    [
                        '`-d` / `--detach`, `--standalone`, `--json`',
                        'Run detached in daemon, bypass daemon (CI/Docker), or emit JSON',
                    ],
                    [
                        '`--no-vite`, `--no-inspector`, `--no-inbox-replay`',
                        'Disable automatic Vite pairing, local inspector, or offline inbox replay',
                    ],
                ],
            },
            { type: 'heading', id: 'exit-codes', level: 2, text: 'Exit Codes' },
            {
                type: 'table',
                columns: ['Code', 'Meaning'],
                rows: [
                    ['`0`', 'Clean shutdown (`SIGINT` / `SIGTERM`)'],
                    ['`1`', 'General runtime or network error'],
                    ['`2`', 'Invalid CLI arguments or malformed `telpora.toml`'],
                    ['`3`', 'Authentication or authorization failure (invalid, expired, or suspended token)'],
                    ['`4`', 'Plan quota, subdomain reservation, or minimum client version rejection'],
                ],
            },
        ],
    },
    {
        section: 'reference',
        slug: 'api',
        href: '/docs/reference/api',
        group: 'Reference',
        title: 'REST API Reference',
        description:
            'Automate workspaces, tunnels, subdomains, custom domains, TCP ports, offline webhook inbox, API tokens, and alerts with the Bearer `/api/v1/*` API.',
        keywords: ['api', 'rest', 'bearer', 'tokens', 'scopes', 'device flow', 'endpoints'],
        blocks: [
            { type: 'heading', id: 'authentication', level: 2, text: 'Bearer Authentication & Scopes' },
            {
                type: 'paragraph',
                text: 'Create scoped API tokens in the Console under **API Tokens** or via Device Flow (`POST /api/v1/auth/device/code` and `POST /api/v1/auth/device/poll`). Tokens use the format `tlp_live_<32_base62>` and are passed strictly via the `Authorization: Bearer <token>` header.',
            },
            {
                type: 'table',
                columns: ['Scope', 'Grants'],
                rows: [
                    ['`tunnel:http`', 'Open HTTP, WebSocket, SSE, and static folder tunnels'],
                    ['`tunnel:tcp`', 'Open concurrent raw TCP tunnels and bind static TCP ports'],
                    ['`inbox:read`', 'Inspect queued offline Cloud Webhook Inbox deliveries'],
                    ['`inbox:replay`', 'Replay or delete offline Cloud Webhook Inbox deliveries'],
                    ['`mcp:read`', 'Read-only MCP inspection tools'],
                    ['`mcp:write`', 'Mutating MCP tunnel, replay, breakpoint, and mock tools'],
                ],
            },
            { type: 'heading', id: 'endpoints', level: 2, text: 'Endpoints (`/api/v1/*`)' },
            {
                type: 'table',
                columns: ['Method & Path', 'Description'],
                rows: [
                    [
                        '`GET /api/v1/whoami`',
                        'Authenticated user, workspace, active plan, effective limits, token scopes',
                    ],
                    ['`GET /api/v1/usage`', 'Current active tunnels, reserved counts, and monthly bandwidth usage'],
                    ['`GET /api/v1/regions`', 'Healthy edge regions with WebSocket URLs and latency probe endpoints'],
                    [
                        '`GET /api/v1/client/latest`',
                        'Latest CLI version, minimum required version, and release asset manifest',
                    ],
                    ['`GET /api/v1/announcements`', 'Active platform announcements and maintenance advisories'],
                    [
                        '`GET /api/v1/tunnels`, `DELETE /api/v1/tunnels/{id}`',
                        'List or force-disconnect active cloud tunnels',
                    ],
                    [
                        '`GET|POST /api/v1/subdomains`, `PATCH .../inbox`, `DELETE ...`',
                        'Manage reserved subdomains and toggle Offline Webhook Inbox',
                    ],
                    [
                        '`GET|POST /api/v1/domains`, `PATCH ...`, `POST .../verify`, `DELETE ...`',
                        'Register, verify DNS, and manage custom domains',
                    ],
                    [
                        '`GET|POST /api/v1/tcp-ports`, `DELETE /api/v1/tcp-ports/{id}`',
                        'Allocate and release static TCP ports',
                    ],
                    [
                        '`GET /api/v1/webhook-inbox`, `POST .../replay`, `POST .../replay-all`',
                        'Inspect and replay captured offline webhook deliveries',
                    ],
                    [
                        '`GET|POST /api/v1/tokens`, `DELETE /api/v1/tokens/{id}`',
                        'Create and revoke scoped workspace API tokens',
                    ],
                    [
                        '`GET|POST /api/v1/alerts`, `PATCH ...`, `POST .../test`, `DELETE ...`',
                        'Configure and test email, Slack, Discord, or webhook alert channels',
                    ],
                ],
            },
            {
                type: 'code',
                language: 'bash',
                title: 'Inspect workspace identity and quotas',
                code: `curl -fsSL https://app.telpora.dev/api/v1/whoami \\
  -H "Authorization: Bearer $TELPORA_TOKEN" | jq`,
            },
        ],
    },
    {
        section: 'self-hosting',
        slug: 'deployment',
        href: '/docs/self-hosting/deployment',
        group: 'Self-Hosting',
        title: 'Self-Hosting & Production Deployment',
        description:
            'Deploy Telpora as a single-node binary with embedded edge or scale horizontally with standalone `telpora-edge` nodes, Caddy On-Demand TLS, PostgreSQL 17, Redis 7, and SMTP/Resend/SES mail.',
        keywords: ['self-hosting', 'docker', 'caddy', 'postgres', 'redis', 'smtp', 'resend', 'ses', 'draining'],
        blocks: [
            { type: 'heading', id: 'modes', level: 2, text: 'Two Deployment Topologies' },
            {
                type: 'list',
                items: [
                    '**Mode A — Single-Node (Embedded Edge):** Set `TELPORA_EMBEDDED_EDGE=true` on `telpora-console`. Control Plane listens on `:8000` and embedded `telpora-edge` listens on `:8080`. Ideal for small teams and staging servers.',
                    '**Mode B — Multi-Region Standalone Edge (Production):** Run `telpora-console` (`TELPORA_EMBEDDED_EDGE=false`), queue workers, and scheduler alongside PostgreSQL + Redis, and deploy stateless `telpora-edge` nodes in any region.',
                ],
            },
            { type: 'heading', id: 'env-vars', level: 2, text: 'Core Environment Variables' },
            {
                type: 'code',
                language: 'ini',
                title: '.env (Production)',
                code: `APP_URL=https://telpora.example.com
TELPORA_APP_HOST=telpora.example.com
TELPORA_TUNNEL_DOMAIN=tunnels.example.net
TELPORA_EMBEDDED_EDGE=false
DATABASE_URL=postgres://telpora:secret@postgres:5432/telpora
REDIS_URL=redis://redis:6379`,
            },
            {
                type: 'callout',
                tone: 'note',
                title: 'Cluster secrets & reverse proxy templates',
                text: 'Generate distinct cluster signing secrets from the repository `.env.example` and follow the private deployment runbook bundled in the GitHub release before exposing your self-hosted control plane publicly.',
            },
            { type: 'heading', id: 'mailers', level: 2, text: 'Transactional Email (SMTP, Resend, or AWS SES)' },
            {
                type: 'paragraph',
                text: '`telpora-console` ships with `smtp`, `resend`, and `ses` mailers compiled in for email verification, password resets, workspace invitations, Edge Email OTP, alert notifications, and support inquiries.',
            },
            {
                type: 'code-tabs',
                tabs: [
                    {
                        label: 'SMTP',
                        language: 'ini',
                        code: `MAIL_MAILER=smtp
MAIL_HOST=smtp.example.com
MAIL_PORT=587
MAIL_USERNAME=postmaster@example.com
MAIL_PASSWORD=your-smtp-password
MAIL_ENCRYPTION=starttls # starttls | tls | none
MAIL_FROM_ADDRESS=noreply@example.com
MAIL_FROM_NAME="Telpora"
TELPORA_SUPPORT_EMAIL=support@example.com`,
                    },
                    {
                        label: 'Resend',
                        language: 'ini',
                        code: `MAIL_MAILER=resend
RESEND_API_KEY=re_xxxxxxxxx
MAIL_FROM_ADDRESS=noreply@example.com
MAIL_FROM_NAME="Telpora"`,
                    },
                    {
                        label: 'AWS SES',
                        language: 'ini',
                        code: `MAIL_MAILER=ses
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
AWS_DEFAULT_REGION=us-east-1
MAIL_FROM_ADDRESS=noreply@example.com`,
                    },
                ],
            },
            { type: 'heading', id: 'caddy', level: 2, text: 'Wildcard DNS-01 & Verified On-Demand TLS' },
            {
                type: 'paragraph',
                text: 'Use the bundled Caddy configuration template from the repository to terminate HTTPS on `:443`, issue wildcard certificates for `*.${TELPORA_TUNNEL_DOMAIN}` via DNS-01, and verify custom-domain certificate issuance against your private Control Plane network.',
            },
            { type: 'heading', id: 'operations', level: 2, text: 'Operations & Zero-Downtime Draining' },
            {
                type: 'list',
                items: [
                    'Run database migrations before shifting traffic during upgrades and take automated snapshots of PostgreSQL before major schema changes.',
                    'Edge nodes support graceful `SIGTERM` draining: readiness probes flip immediately so load balancers stop routing new sessions while active tunnels migrate cleanly.',
                    'Prometheus metrics and internal readiness endpoints should remain bound strictly to your private cluster network and never exposed on the public internet.',
                ],
            },
        ],
    },
];
