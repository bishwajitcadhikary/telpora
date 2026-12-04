export interface UseCaseProfile {
    slug: string;
    title: string;
    subtitle: string;
    summary: string;
    highlights: Array<{ title: string; detail: string }>;
    codeTitle: string;
    codeLanguage: string;
    code: string;
    relatedDocHref: string;
    relatedDocLabel: string;
}

export const USE_CASES: UseCaseProfile[] = [
    {
        slug: 'webhooks',
        title: 'Local Webhook Development & Offline Capture',
        subtitle:
            'Verify HMAC signatures at the edge, decode 9 SaaS providers automatically, and never miss a delivery while offline.',
        summary:
            'Debugging Stripe, GitHub, Shopify, Slack, Paddle, or Resend webhooks locally usually breaks the moment you close your laptop or need to replay a failed payload ten times. Telpora solves the entire lifecycle from edge verification to local replay diffing.',
        highlights: [
            {
                title: 'Edge HMAC Verification & IP Presets',
                detail: 'Reject forged webhook requests at the edge using `--allow-preset stripe` and `--verify-webhook stripe:whsec_...` before they reach localhost.',
            },
            {
                title: 'Cloud Webhook Inbox',
                detail: 'Keep your reserved subdomain accepting `202 Accepted` deliveries while your machine sleeps and replay them automatically on reconnect.',
            },
            {
                title: 'Structured TOML Decoding & Diff',
                detail: 'View event types, invoice IDs, and amounts immediately in the Inspector, edit payloads, replay, and diff the new response against the original.',
            },
            {
                title: 'One-Click Pest & reqwest Test Export',
                detail: 'Turn a real failing webhook delivery directly into a reproducible Laravel Pest or Rust reqwest regression test.',
            },
        ],
        codeTitle: 'stripe-webhooks.sh',
        codeLanguage: 'bash',
        code: `# Reserve subdomain "billing-dev" with Offline Webhook Inbox enabled, then run:
telpora share 8000 \\
  --subdomain billing-dev \\
  --allow-preset stripe \\
  --verify-webhook stripe:whsec_live_123456 \\
  --rate-limit 120`,
        relatedDocHref: '/docs/inspector/webhook-inbox',
        relatedDocLabel: 'Read Cloud Webhook Inbox docs',
    },
    {
        slug: 'ai-agents',
        title: 'Debugging AI Agents & Exposing MCP Servers',
        subtitle:
            'Inspect OpenAI, Anthropic, Gemini, MCP, and A2A streams — and give coding agents redacted access to live traffic.',
        summary:
            'Modern agentic workflows combine Server-Sent Event streams, JSON-RPC tool invocations, and external webhooks. Telpora decodes AI streams natively and connects directly to Cursor, Claude Code, and Antigravity via MCP without exposing secrets.',
        highlights: [
            {
                title: '5 Built-In AI & Agent Decoders',
                detail: 'Inspect token usage, tool calls, and chunked SSE streams for OpenAI, Anthropic, Gemini, MCP, and A2A out of the box.',
            },
            {
                title: 'Secret-Redacted MCP Server (`telpora mcp`)',
                detail: 'Let your coding agent query 5xx errors (`traffic_list`), inspect redacted payloads (`traffic_get`), and replay fixes (`traffic_replay`) safely.',
            },
            {
                title: 'Bridge Local Stdio MCP Servers Over HTTPS',
                detail: 'Use `telpora mcp-expose --bearer <secret> -- <cmd>` to expose a local stdio MCP server as an authenticated Streamable HTTP endpoint for remote agents.',
            },
            {
                title: 'Simulate Model Failures With Breakpoints',
                detail: 'Pause tool-call callbacks on a breakpoint or inject `429` / `500` local mock responses to harden agent retry loops.',
            },
        ],
        codeTitle: 'mcp-agent-debug.sh',
        codeLanguage: 'bash',
        code: `# 1. Install read-only Telpora MCP into Cursor or Claude Code
telpora ai install-mcp cursor --read-only

# 2. Expose a local stdio MCP server securely over HTTPS
telpora mcp-expose \\
  --subdomain local-db-mcp \\
  --bearer "$MCP_EDGE_TOKEN" \\
  -- npx -y @modelcontextprotocol/server-postgres postgresql://localhost/app`,
        relatedDocHref: '/docs/ai/mcp-server',
        relatedDocLabel: 'Read AI & MCP Server docs',
    },
    {
        slug: 'client-previews',
        title: 'Client Previews & Cross-Device Testing',
        subtitle: 'Share Laravel Herd, Vite HMR, or static builds with Email OTP gating and instant mobile QR codes.',
        summary:
            'Skip slow staging deploys just to review a landing page, test mobile Safari checkout, or share a work-in-progress branch with a client. Telpora handles Vite HMR rewriting and protects previews with Email OTP at the edge.',
        highlights: [
            {
                title: 'Zero-Config Herd, Valet & Vite HMR',
                detail: 'Run `telpora share` inside a project directory to pair `public/hot` automatically and restore it safely on exit.',
            },
            {
                title: 'Email OTP & Magic Link Gate',
                detail: 'Restrict previews to `@clientdomain.com` or specific email addresses without adding authentication code to your local app.',
            },
            {
                title: 'Static Folder & SPA Hosting',
                detail: 'Drag a `./dist` folder onto the macOS Menu Bar Tray or run `telpora share ./dist --spa --qr` to scan directly on a phone.',
            },
            {
                title: 'Path Routing for Fullstack Apps',
                detail: 'Serve Vite on `/` and your API on `/api` under one HTTPS hostname with `--route /api=http://127.0.0.1:8000`.',
            },
        ],
        codeTitle: 'client-preview.sh',
        codeLanguage: 'bash',
        code: `# Share a Vite + API app gated to company & client emails with QR code
telpora share 5173 \\
  --route /api=http://127.0.0.1:8000 \\
  --subdomain client-review \\
  --email-auth @frolax.agency \\
  --email-auth reviewer@client.com \\
  --qr`,
        relatedDocHref: '/docs/guides/framework-detection',
        relatedDocLabel: 'Read Framework Detection docs',
    },
    {
        slug: 'self-hosting',
        title: 'Self-Hosted Multi-Region Tunneling for Teams',
        subtitle: 'Own your tunnel domain, edge regions, audit logs, and traffic policies under FSL-1.1-Apache-2.0.',
        summary:
            'Regulated engineering teams and agencies often cannot route internal staging or staging-database traffic through third-party closed SaaS tunnels. Telpora deploys cleanly on your own infrastructure with one binary or multi-region Docker Compose.',
        highlights: [
            {
                title: 'Embedded Single-Node or Multi-Region Edge',
                detail: 'Start with `TELPORA_EMBEDDED_EDGE=true` on a single VPS, then scale stateless `telpora-edge` nodes globally backed by Redis.',
            },
            {
                title: 'Caddy DNS-01 & Verified On-Demand TLS',
                detail: 'Automatic wildcard TLS for `*.tunnels.yourdomain.com` plus gated custom-domain certificate issuance strictly for DNS-verified hostnames.',
            },
            {
                title: 'Team Workspaces, RBAC & Audit Logs',
                detail: 'Enforce 2FA (TOTP), WebAuthn Passkeys, OAuth (GitHub/Google), scoped API tokens, and immutable audit logs.',
            },
            {
                title: 'SMTP, Resend & SES Mail + Zero-Downtime Draining',
                detail: 'Plug in your own SMTP server (`MAIL_MAILER=smtp`), monitor private cluster health probes, and drain edge nodes with zero dropped clients.',
            },
        ],
        codeTitle: 'self-host.sh',
        codeLanguage: 'bash',
        code: `# Point your CLI at your self-hosted Telpora Control Plane
telpora --control-url https://tunnels.internal.company.com login
telpora up --config ./telpora.toml`,
        relatedDocHref: '/docs/self-hosting/deployment',
        relatedDocLabel: 'Read Self-Hosting Runbook',
    },
];

export function findUseCase(slug: string): UseCaseProfile | null {
    return USE_CASES.find((item) => item.slug === slug) ?? null;
}
