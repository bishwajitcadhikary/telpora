export interface ComparisonRow {
    criterion: string;
    telpora: string;
    competitor: string;
}

export interface CompetitorProfile {
    slug: string;
    name: string;
    tagline: string;
    summary: string;
    whenTelporaWins: string[];
    whenCompetitorFits: string[];
    rows: ComparisonRow[];
    migrationNote: string;
    migrationSnippet: string;
}

export const COMPETITORS: CompetitorProfile[] = [
    {
        slug: 'ngrok',
        name: 'ngrok',
        tagline:
            'Self-hostable Rust engine, breakpoints, offline inbox, and AI/MCP tooling without per-feature paywalls.',
        summary:
            'ngrok pioneered developer tunneling and offers a mature global cloud edge. Telpora focuses on giving developers complete local debugging depth (breakpoints, local mocks, response diffs, 14 webhook/AI decoders, native MCP server) plus a source-available Rust edge you can self-host when needed.',
        whenTelporaWins: [
            'You want live request breakpoints, local mock rules, side-by-side response diffs, and 7 code exporters (including Pest, reqwest, and redacted AI Markdown) built into the tunnel.',
            'You need Cloud Webhook Inbox to capture Stripe/GitHub deliveries while your laptop is offline and auto-replay on reconnect.',
            'You debug AI/LLM streaming apps or want Cursor / Claude Code to inspect traffic safely over MCP with automatic secret redaction.',
            'You want a native cross-platform Desktop Workbench + Menu Bar Tray synced with your CLI, and the option to self-host the entire stack.',
        ],
        whenCompetitorFits: [
            'You specifically need ngrok Enterprise Kubernetes Ingress operators or existing enterprise Traffic Policy CEL contracts already standardized across your org.',
            'You require a closed-source SOC-2 Type II enterprise SaaS vendor contract today.',
        ],
        rows: [
            {
                criterion: 'License & Self-Hosting',
                telpora: 'FSL-1.1-Apache-2.0 · Full Rust control plane + edge self-hostable',
                competitor: 'Closed-source managed SaaS only',
            },
            {
                criterion: 'Local Inspector & Diff',
                telpora: 'Embedded :4040 SPA + Desktop Workbench + parent/replay response Diff',
                competitor: 'Local :4040 web UI (basic replay, no diff/mocks)',
            },
            {
                criterion: 'Breakpoints & Local Mocks',
                telpora: 'Built-in live pause/modify/forward/mock/abort + scoped mock rules',
                competitor: 'Not built into local agent',
            },
            {
                criterion: 'Offline Webhook Capture',
                telpora: 'Cloud Webhook Inbox per reserved subdomain + auto-replay on connect',
                competitor: 'Drops requests with 502 while offline',
            },
            {
                criterion: 'Protocol & AI Decoders',
                telpora: '14 TOML decoders (9 webhook + OpenAI/Anthropic/Gemini/MCP/A2A) + custom TOML',
                competitor: 'Raw HTTP inspection only',
            },
            {
                criterion: 'AI / MCP Server',
                telpora: 'Built-in 18-tool MCP server (`telpora mcp`) + `mcp-expose` + secret redaction',
                competitor: 'No native local traffic MCP server',
            },
            {
                criterion: 'Desktop Workbench',
                telpora: 'Native Tauri v2 Desktop App + Menu Bar Tray (macOS/Windows/Linux)',
                competitor: 'CLI only',
            },
            {
                criterion: 'Edge Security Policies',
                telpora: 'Basic, Bearer, Email OTP, CIDR, Stripe/GitHub presets, 5-provider HMAC',
                competitor: 'OAuth, Basic, IP restrictions, Traffic Policy (paid tiers)',
            },
        ],
        migrationNote:
            'Moving from `ngrok http 3000` takes one command and keeps your workflow familiar while adding auto-detection and the local inspector:',
        migrationSnippet: `# Instead of: ngrok http 3000 --domain=myapp.ngrok.app
telpora login
telpora share 3000 --subdomain myapp`,
    },
    {
        slug: 'cloudflare-tunnel',
        name: 'Cloudflare Tunnel',
        tagline: 'Zero-DNS instant developer previews, local inspection, breakpoints, and webhook replay.',
        summary:
            'Cloudflare Tunnel (`cloudflared`) is excellent for exposing production services behind Cloudflare DNS and Zero Trust. Telpora is purpose-built for the inner development loop: zero DNS configuration required, full local traffic inspection, replay diffs, breakpoints, and offline webhook capture.',
        whenTelporaWins: [
            'You need a real local traffic inspector, request replay, side-by-side response diff, and live breakpoints — `cloudflared` intentionally provides none.',
            'You want instant custom subdomains without migrating your DNS zone to Cloudflare or managing tunnel credentials per project.',
            'You test third-party webhooks (Stripe, GitHub, Shopify) and want structured decoding, edge HMAC checks, and offline capture.',
            'You want automatic Laravel Herd, Valet, Vite `public/hot` HMR pairing, and one-click Menu Bar Tray folder sharing.',
        ],
        whenCompetitorFits: [
            'You are connecting always-on production origin servers in private VPCs directly into Cloudflare WAF and Cloudflare Access.',
            'Your domain is already proxied on Cloudflare DNS and you do not need local traffic inspection or replay.',
        ],
        rows: [
            {
                criterion: 'DNS Lock-In',
                telpora: 'Zero lock-in; bring any custom domain via CNAME + TXT',
                competitor: 'Requires delegating domain nameservers to Cloudflare',
            },
            {
                criterion: 'Local Traffic Inspector',
                telpora: 'Built-in :4040 SPA + Desktop Workbench + 7 exporters',
                competitor: 'None',
            },
            {
                criterion: 'Replay, Diff & Breakpoints',
                telpora: 'Full replay, modified replay, side-by-side diff, live breakpoints & mocks',
                competitor: 'None',
            },
            {
                criterion: 'Offline Webhook Inbox',
                telpora: 'Captures webhooks while disconnected and auto-replays on reconnect',
                competitor: 'None (returns 502/530)',
            },
            {
                criterion: 'Vite HMR & Herd Auto-Detect',
                telpora: 'Automatic `.test` and `public/hot` pairing with safe restore on exit',
                competitor: 'Manual port configuration',
            },
            {
                criterion: 'AI / MCP Debugging',
                telpora: 'Native MCP server + OpenAI/Anthropic/Gemini/MCP/A2A decoders',
                competitor: 'None',
            },
            {
                criterion: 'Self-Hostable Edge',
                telpora: 'Yes — run `telpora-console` + `telpora-edge` on your own VPS',
                competitor: 'Edge runs exclusively on Cloudflare network',
            },
        ],
        migrationNote:
            'Replace ephemeral `cloudflared tunnel --url http://localhost:3000` with persistent subdomains, local inspection, and Vite HMR pairing:',
        migrationSnippet: `# Instead of: cloudflared tunnel --url http://localhost:3000
telpora share 3000 --subdomain dev-preview --qr`,
    },
    {
        slug: 'expose',
        name: 'Expose (Beyond Code)',
        tagline:
            'Compiled Rust performance, concurrent TCP, breakpoints, offline inbox, AI/MCP tooling, and cross-platform desktop.',
        summary:
            'Expose is well loved in the Laravel community for sharing local PHP sites. Telpora honors that Laravel-first ergonomic heritage (including Herd/Valet & Vite HMR auto-detection and Pest test export) while re-engineering the entire stack in compiled Rust with multiplexed Yamux, TCP tunneling, live breakpoints, offline inbox, and AI/MCP support.',
        whenTelporaWins: [
            'You want a single compiled Rust binary with zero PHP runtime dependency, lower memory footprint, and true Yamux stream multiplexing.',
            'You need raw TCP tunneling (PostgreSQL, Redis, SSH), live breakpoints, local mocks, and Offline Cloud Webhook Inbox.',
            'You work on Linux or Windows as well as macOS — Telpora Desktop ships natively for all three platforms.',
            'You want edge-enforced Email OTP, CIDR presets, Stripe/GitHub HMAC verification, and built-in AI/MCP tooling.',
        ],
        whenCompetitorFits: [
            'Your team already has an active Expose Pro subscription and prefers staying inside a pure PHP/Composer ecosystem.',
        ],
        rows: [
            {
                criterion: 'Runtime & Performance',
                telpora: 'Compiled Rust (Axum + Tokio + Yamux over WSS), single static binary',
                competitor: 'PHP / ReactPHP CLI + server',
            },
            {
                criterion: 'Laravel Herd & Vite HMR',
                telpora: 'Native Herd/Valet detection + cross-platform Vite `public/hot` + Pest export',
                competitor: 'Strong Valet/Herd integration',
            },
            {
                criterion: 'Desktop App Platforms',
                telpora: 'Native Tauri v2 Desktop App on macOS, Windows, and Linux',
                competitor: 'macOS companion app (paid)',
            },
            {
                criterion: 'TCP Tunneling',
                telpora: 'Concurrent raw TCP forwarding + static reserved TCP ports + CIDR',
                competitor: 'HTTP/WS focused',
            },
            {
                criterion: 'Breakpoints & Local Mocks',
                telpora: 'Live pause/modify/forward/abort + persistent local mock rules',
                competitor: 'Not included',
            },
            {
                criterion: 'Offline Cloud Webhook Inbox',
                telpora: 'Edge capture while offline + auto-replay on reconnect',
                competitor: 'Not included',
            },
            {
                criterion: 'AI / MCP & Decoders',
                telpora: '14 TOML decoders + 18-tool MCP server + `mcp-expose`',
                competitor: 'Not included',
            },
        ],
        migrationNote:
            'Laravel developers feel right at home — `telpora share` detects Herd/Valet automatically and even exports captured requests as Pest tests:',
        migrationSnippet: `cd ~/Herd/my-laravel-app
telpora share --subdomain my-laravel-app`,
    },
    {
        slug: 'tailscale-funnel',
        name: 'Tailscale Funnel',
        tagline: 'Purpose-built HTTP/webhook debugging, custom domains, and edge auth gates without joining a tailnet.',
        summary:
            'Tailscale Funnel is convenient when every machine already runs Tailscale and you only need basic public forwarding on a `.ts.net` hostname. Telpora is designed specifically for API/webhook debugging, branded custom domains, client previews, and AI agent workflows.',
        whenTelporaWins: [
            'You need custom domains (`webhooks.yourdomain.com`) with automatic On-Demand TLS rather than `.ts.net` URLs.',
            'You want a full Local Web Inspector, replay diffing, breakpoints, mocks, and 14 webhook/AI decoders.',
            'You need edge-level Basic Auth, Bearer tokens, Email OTP, or HMAC signature validation before traffic hits localhost.',
            'You want Offline Webhook Inbox so webhook deliveries are preserved when your machine sleeps.',
        ],
        whenCompetitorFits: [
            'Your primary goal is a private WireGuard mesh VPN across servers and you occasionally toggle public forwarding for a personal service.',
        ],
        rows: [
            {
                criterion: 'Primary Focus',
                telpora: 'Developer tunneling, traffic inspection, webhook & AI debugging',
                competitor: 'Mesh VPN with basic public HTTP relay',
            },
            {
                criterion: 'Custom Domains',
                telpora: 'Verified custom domains via CNAME + Caddy On-Demand TLS',
                competitor: 'Fixed `<node>.<tailnet>.ts.net` hostname only',
            },
            {
                criterion: 'Traffic Inspector & Replay',
                telpora: 'Embedded :4040 SPA + Desktop Workbench + Diff + 7 Exporters',
                competitor: 'None',
            },
            { criterion: 'Breakpoints, Mocks & Inbox', telpora: 'All built in', competitor: 'None' },
            {
                criterion: 'Edge Auth & HMAC Gates',
                telpora: 'Email OTP, Basic, Bearer, CIDR presets, 5-provider HMAC',
                competitor: 'None at Funnel layer',
            },
            {
                criterion: 'Self-Hostable Control Plane',
                telpora: 'Full `telpora-console` + `telpora-edge` self-hosting',
                competitor: 'Tailscale Funnel relay requires Tailscale SaaS',
            },
        ],
        migrationNote:
            'Keep Tailscale for private infrastructure networking, and run Telpora whenever you share previews or debug public webhooks:',
        migrationSnippet: `telpora share 8080 --domain hooks.example.com --verify-webhook github:whsec_...`,
    },
];

export function findCompetitor(slug: string): CompetitorProfile | null {
    return COMPETITORS.find((item) => item.slug === slug) ?? null;
}
