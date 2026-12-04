import type { DocBlock } from '@/content/docs/types';

export interface BlogPost {
    slug: string;
    title: string;
    category: 'Architecture' | 'Security' | 'AI & Tooling' | 'Engineering';
    publishedAt: string;
    readTime: string;
    author: string;
    excerpt: string;
    blocks: DocBlock[];
}

export const BLOG_POSTS: BlogPost[] = [
    {
        slug: 'yamux-over-websockets',
        title: 'Why We Built Telpora’s Tunnel Wire Protocol on Yamux over WebSockets',
        category: 'Architecture',
        publishedAt: '2026-12-02',
        readTime: '6 min read',
        author: 'Telpora Engineering',
        excerpt:
            'How multiplexing HTTP, WebSockets, SSE, and raw TCP streams through a single outbound TLS WebSocket eliminates firewall friction and head-of-line stalls.',
        blocks: [
            {
                type: 'paragraph',
                text: 'Early tunneling tools either opened a fresh SSH/TCP channel per incoming connection or wrapped HTTP requests inside JSON WebSocket messages. JSON-wrapped HTTP breaks down quickly as soon as you stream large uploads, Server-Sent Events (SSE), nested WebSockets, or raw PostgreSQL TCP sockets.',
            },
            {
                type: 'heading',
                id: 'why-wss-plus-yamux',
                level: 2,
                text: 'One Outbound Port 443 Connection, Unlimited Concurrent Streams',
            },
            {
                type: 'paragraph',
                text: 'Telpora terminates a single outbound TLS WebSocket (`WSS`) to the nearest `telpora-edge` node using `Authorization: Bearer <token>` in the upgrade headers — never putting API tokens into URL query strings where reverse proxies log them.',
            },
            {
                type: 'paragraph',
                text: 'Immediately after the control handshake succeeds, the binary connection upgrades into a Yamux multiplexer. Every incoming public HTTP request, WebSocket upgrade, SSE stream, or TCP connection opens its own lightweight Yamux logical stream with independent flow-control windows.',
            },
            {
                type: 'heading',
                id: 'grace-hold',
                level: 2,
                text: 'Surviving Wi-Fi Roaming with Grace-Hold Route Locks',
            },
            {
                type: 'paragraph',
                text: 'When a developer closes their laptop lid briefly or switches networks, dropping the Redis route lock immediately lets another session steal an ephemeral subdomain or triggers premature `404` responses. Instead, `telpora-edge` transitions the route into a 45-second `GraceHold` window while `telporad` reconnects with exponential backoff and seamlessly reclaims the session.',
            },
            {
                type: 'code',
                language: 'bash',
                title: 'Inspect live protocol version and region RTT',
                code: `telpora regions
telpora status --json`,
            },
        ],
    },
    {
        slug: 'split-domains-and-caddy-on-demand-tls',
        title: 'Cookie-Safe Split Domains and Caddy On-Demand TLS at the Edge',
        category: 'Security',
        publishedAt: '2026-12-03',
        readTime: '5 min read',
        author: 'Telpora Engineering',
        excerpt:
            'Why hosting your control plane and user tunnels under the same apex domain is a security footgun, and how Telpora enforces strict domain isolation and gated ACME issuance.',
        blocks: [
            {
                type: 'paragraph',
                text: 'If a tunneling platform hosts its dashboard on `app.example.com` and serves untrusted developer tunnels on `*.example.com`, any misconfigured cookie domain attribute or browser quirk risks exposing session cookies across origins — and lets a malicious tunnel tarnish the control plane’s domain reputation.',
            },
            {
                type: 'heading',
                id: 'separate-registrable-domains',
                level: 2,
                text: 'Two Distinct Registrable Domains by Default',
            },
            {
                type: 'paragraph',
                text: 'Telpora enforces split domains from day one: `TELPORA_APP_HOST` (for example `app.example.com`) hosts accounts, workspaces, OAuth callbacks, and WebAuthn Passkeys, while `TELPORA_TUNNEL_DOMAIN` (for example `tunnels.example.net`) exclusively serves wildcard tunnel traffic.',
            },
            {
                type: 'heading',
                id: 'gated-on-demand-tls',
                level: 2,
                text: 'Preventing ACME Abuse with Verified Issuance Checks',
            },
            {
                type: 'paragraph',
                text: 'Custom domains require both a `CNAME` record and a `_telpora-verify` `TXT` ownership challenge verified via DNS before activation. The edge TLS layer checks domain eligibility privately against the Control Plane on every unknown handshake, issuing certificates exclusively for verified, active custom domains.',
            },
        ],
    },
    {
        slug: 'debugging-ai-agents-and-mcp-without-leaking-secrets',
        title: 'Debugging AI Agents & MCP Servers Without Leaking Secrets',
        category: 'AI & Tooling',
        publishedAt: '2026-12-04',
        readTime: '5 min read',
        author: 'Telpora Engineering',
        excerpt:
            'How Telpora’s 18-tool local MCP server, automatic header redaction, and `mcp-expose` turn live tunnel traffic into safe context for Cursor and Claude Code.',
        blocks: [
            {
                type: 'paragraph',
                text: 'When an API integration or webhook handler throws a `500`, developers normally copy-paste stack traces, headers, and JSON payloads into their coding agent by hand — frequently pasting `Authorization: Bearer` tokens or session cookies into model context by accident.',
            },
            { type: 'heading', id: 'redacted-by-default', level: 2, text: 'Secret Redaction Built Into the MCP Layer' },
            {
                type: 'paragraph',
                text: 'Running `telpora ai install-mcp cursor --read-only` gives your coding agent structured access to `traffic_list`, `traffic_get`, `traffic_diff`, and `inbox_list` directly from the local `telporad` ring buffer. Sensitive headers (`Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key`) are masked automatically unless `--include-secrets` is passed explicitly.',
            },
            {
                type: 'heading',
                id: 'stdio-to-https',
                level: 2,
                text: 'Bridging Local Stdio MCP Servers to Remote Agents',
            },
            {
                type: 'paragraph',
                text: 'Many community MCP servers only speak local `stdio`. `telpora mcp-expose` spawns the stdio server locally, translates Streamable HTTP/SSE requests cleanly, and fronts it with edge Bearer authentication so cloud agents can reach local tools safely.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora ai install-mcp claude-code --read-only
telpora mcp-expose --bearer "$MCP_SECRET" -- npx -y @modelcontextprotocol/server-filesystem ./workspace`,
            },
        ],
    },
    {
        slug: 'cloud-webhook-inbox-offline-capture',
        title: 'Capturing Webhooks While Your Laptop Is Asleep: Inside Cloud Webhook Inbox',
        category: 'Engineering',
        publishedAt: '2026-12-04',
        readTime: '4 min read',
        author: 'Telpora Engineering',
        excerpt:
            'How `telpora-edge` hands off offline deliveries to PostgreSQL after enforcing CIDR and HMAC policies, then replays them cleanly when `telpora share` reconnects.',
        blocks: [
            {
                type: 'paragraph',
                text: 'Third-party webhook senders such as Stripe, GitHub, and Shopify do not wait politely while you restart your dev server or commute home. After a few `502` responses, endpoints get throttled or disabled.',
            },
            { type: 'heading', id: 'edge-handoff', level: 2, text: 'Policy Checks First, Durable Queue Second' },
            {
                type: 'paragraph',
                text: 'When Offline Inbox is enabled on a reserved subdomain, `telpora-edge` still evaluates IP CIDR allow/deny rules, payload limits, and edge HMAC signature checks before storing the delivery. Invalid traffic never fills your workspace quota.',
            },
            { type: 'heading', id: 'auto-replay', level: 2, text: 'Automatic Replay on Reconnect' },
            {
                type: 'paragraph',
                text: 'The moment your daemon reconnects to the reserved subdomain, queued deliveries drain directly into your local server and appear inside the Local Web Inspector (`:4040`) and Desktop Workbench so you can inspect and diff every response.',
            },
        ],
    },
];

export function findBlogPost(slug: string): BlogPost | null {
    return BLOG_POSTS.find((post) => post.slug === slug) ?? null;
}
