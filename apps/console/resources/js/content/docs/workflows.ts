import type { DocPage } from '@/content/docs/types';

export const WORKFLOW_DOCS: DocPage[] = [
    {
        section: 'guides',
        slug: 'http-and-static',
        href: '/docs/guides/http-and-static',
        group: 'Core Workflows',
        title: 'HTTP, WebSockets, SSE & Static Folders',
        description:
            'Expose local HTTP apps, real-time WebSockets, Server-Sent Events, multi-service path routes, and static build folders with SPA fallback.',
        keywords: ['http', 'websocket', 'sse', 'static', 'spa', 'route', 'cors', 'headers', 'qr', 'host-header'],
        blocks: [
            { type: 'heading', id: 'http-streaming', level: 2, text: 'Streaming HTTP, WebSockets & SSE' },
            {
                type: 'paragraph',
                text: 'Telpora streams HTTP request and response bodies end-to-end without buffering unless edge HMAC verification is enabled. WebSocket upgrades (`101 Switching Protocols`) and Server-Sent Events (`text/event-stream`, including LLM token streams) work out of the box with zero timeout truncation.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `# Share a local port, host:port, or virtual host URL
telpora share 3000
telpora share http://127.0.0.1:8080 --subdomain api
telpora share https://shop.test --host-header rewrite`,
            },
            { type: 'heading', id: 'path-routing', level: 2, text: 'Multi-Service Path Routing (`--route`)' },
            {
                type: 'paragraph',
                text: 'Expose a frontend and backend under a single public hostname without dealing with cross-origin cookies by mapping path prefixes to separate local ports:',
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora share 3000 \\
  --route /api=http://127.0.0.1:8000 \\
  --route /ws=http://127.0.0.1:6001 \\
  --subdomain app`,
            },
            { type: 'heading', id: 'static-folders', level: 2, text: 'Static Folders & Single-Page Apps' },
            {
                type: 'paragraph',
                text: 'Pass any local directory or file path directly to `telpora share`. Telpora spins up an embedded static file server with clean MIME detection, optional `--spa` fallback to `index.html`, and `--dir-listing` when browsing raw directories.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `# Share a Vite / React production build with SPA routing
telpora share ./dist --spa --qr

# Share a directory with HTML directory listing enabled
telpora share ./exports --dir-listing --basic-auth client:preview123`,
            },
            { type: 'heading', id: 'headers-and-cors', level: 2, text: 'Header Rewriting & CORS' },
            {
                type: 'code',
                language: 'bash',
                code: `telpora share 8000 \\
  --host-header preserve \\
  --request-header "X-Forwarded-Env: tunnel" \\
  --response-header "X-Frame-Options: SAMEORIGIN" \\
  --prevent-cors`,
            },
        ],
    },
    {
        section: 'guides',
        slug: 'tcp-tunnels',
        href: '/docs/guides/tcp-tunnels',
        group: 'Core Workflows',
        title: 'TCP Tunnels & Static Ports',
        description:
            'Expose local PostgreSQL, Redis, MySQL, SSH, or custom binary TCP services concurrently with optional reserved static TCP ports and CIDR rules.',
        keywords: ['tcp', 'share-tcp', 'postgres', 'redis', 'ssh', 'static port', 'allow-ip'],
        blocks: [
            { type: 'heading', id: 'share-tcp', level: 2, text: 'Sharing a Local TCP Port' },
            {
                type: 'paragraph',
                text: 'Use `telpora share-tcp` to tunnel any raw TCP protocol over the same multiplexed WSS + Yamux transport. Multiple TCP connections run concurrently inside one session.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `# Share local PostgreSQL on an ephemeral edge port
telpora share-tcp 5432

# Bind to a workspace-reserved static TCP port with CIDR restrictions
telpora share-tcp 127.0.0.1:5432 \\
  --port 51432 \\
  --allow-ip 203.0.113.0/24 \\
  --deny-ip 203.0.113.99/32`,
            },
            { type: 'heading', id: 'reserving-ports', level: 2, text: 'Reserved Static TCP Ports' },
            {
                type: 'paragraph',
                text: 'On Pro and Custom plans (`allow_tcp = true`), allocate stable ports from the workspace pool (configured via `tcp_port_range`, default `50000`–`60000`) in the Console under **TCP Ports** or via `POST /api/v1/tcp-ports`.',
            },
            {
                type: 'callout',
                tone: 'note',
                title: 'Always pair TCP tunnels with CIDR allowlists',
                text: 'Because raw TCP bypasses HTTP auth gates, always restrict sensitive databases or SSH ports with `--allow-ip` and database-level TLS authentication.',
            },
        ],
    },
    {
        section: 'guides',
        slug: 'framework-detection',
        href: '/docs/guides/framework-detection',
        group: 'Core Workflows',
        title: 'Framework & Local Runtime Detection',
        description:
            'Automatic zero-config detection for Laravel Herd, Valet, Vite HMR (`public/hot`), and Docker Compose projects.',
        keywords: ['laravel', 'herd', 'valet', 'vite', 'hmr', 'public/hot', 'docker', 'compose', 'auto-detect'],
        blocks: [
            { type: 'heading', id: 'how-it-works', level: 2, text: 'Zero-Argument Auto-Detection' },
            {
                type: 'paragraph',
                text: 'Running `telpora share` (or `telpora share .`) inspects your current working directory in priority order before falling back to static folder sharing:',
            },
            {
                type: 'list',
                ordered: true,
                items: [
                    '**Laravel Herd & Valet:** Reads `~/Library/Application Support/Herd/config/valet/config.json` and `~/.config/valet/config.json` to match parked directories, resolve the `.test` domain, and respect local HTTPS certs.',
                    '**Cross-Platform Vite HMR (`public/hot`):** Watches `<cwd>/public/hot` using native filesystem notifications on macOS, Linux, and Windows. When active, Telpora opens a paired tunnel for the Vite origin, rewrites `public/hot` to the public URL so hot module replacement works on phones and remote browsers, and guarantees restoration of the original `public/hot` file on exit (`SIGINT`/`SIGTERM`/Drop guard). Pass `--no-vite` to disable.',
                    '**Docker Compose:** Parses `compose.yaml` or `docker-compose.yml` to discover published localhost container ports when no explicit target is passed.',
                ],
            },
            {
                type: 'code',
                language: 'bash',
                title: 'Inside a Laravel + Vite project',
                code: `cd ~/Code/storefront
telpora share --subdomain storefront
# Auto-detected: Laravel Herd (https://storefront.test) + Vite HMR (public/hot)`,
            },
        ],
    },
    {
        section: 'guides',
        slug: 'project-config',
        href: '/docs/guides/project-config',
        group: 'Core Workflows',
        title: 'Project & Global Configuration',
        description:
            'Launch multi-tunnel stacks declaratively with `telpora.toml` (`telpora up`) and tune global client behavior in `~/.config/telpora/config.toml`.',
        keywords: ['telpora.toml', 'config.toml', 'telpora up', 'stacks', 'config path'],
        blocks: [
            { type: 'heading', id: 'project-toml', level: 2, text: 'Project Stack File (`telpora.toml`)' },
            {
                type: 'paragraph',
                text: 'Commit a `telpora.toml` file to your repository so every teammate can launch the same HTTP routes, header rules, edge policies, and TCP services with `telpora up`.',
            },
            {
                type: 'code',
                language: 'toml',
                title: 'telpora.toml',
                code: `version = 1
region = "auto"

[tunnels.web]
kind = "http"
target = "http://127.0.0.1:3000"
subdomain = "my-app"
host_header = "rewrite"
replay_inbox = true

[[tunnels.web.routes]]
prefix = "/api"
target = "http://127.0.0.1:8000"

[tunnels.web.headers]
request_set = { "X-Env" = "tunnel" }
response_set = { "X-Frame-Options" = "SAMEORIGIN" }

[tunnels.web.policy]
email_auth = ["@mycompany.com"]
allow_presets = ["stripe"]
rate_limit_rpm = 120

[tunnels.db]
kind = "tcp"
target = "127.0.0.1:5432"
port = 51000`,
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora up
telpora up --config ./deploy/telpora.staging.toml -d`,
            },
            { type: 'heading', id: 'global-config', level: 2, text: 'Global Config (`config.toml`)' },
            {
                type: 'paragraph',
                text: 'Run `telpora config path` to print the exact OS-specific paths for `config.toml`, daemon socket, persisted state, and logs.',
            },
            {
                type: 'code',
                language: 'toml',
                title: '~/.config/telpora/config.toml',
                code: `control_url = "https://app.telpora.dev"
default_region = "auto"
inspector_port = 4040
max_logged_requests = 250

[skip_body_log]
extensions = [".js.map", ".css.map", ".woff2"]
max_size = "2MB"`,
            },
        ],
    },
    {
        section: 'guides',
        slug: 'custom-domains',
        href: '/docs/guides/custom-domains',
        group: 'Core Workflows',
        title: 'Custom Domains & On-Demand TLS',
        description:
            'Attach branded staging or webhook domains to your workspace with CNAME/TXT verification and automatic Caddy On-Demand TLS certificates.',
        keywords: ['custom domain', 'cname', 'txt', 'tls', 'caddy', 'ssl', 'subdomain', 'verify'],
        blocks: [
            { type: 'heading', id: 'dns-setup', level: 2, text: '1. Register & Verify DNS Ownership' },
            {
                type: 'paragraph',
                text: 'Add your hostname under **Domains** in the Telpora Console (or via `POST /api/v1/domains`). Telpora issues a unique ownership TXT challenge token alongside the CNAME target.',
            },
            {
                type: 'table',
                columns: ['Record Type', 'Host', 'Target / Value'],
                rows: [
                    ['`CNAME`', '`webhooks.yourdomain.com`', 'Your assigned Telpora edge target host'],
                    ['`TXT`', '`_telpora-verify.webhooks.yourdomain.com`', '`telpora-verify=<unique-token>`'],
                ],
            },
            {
                type: 'paragraph',
                text: 'Click **Verify DNS** in Console or call `POST /api/v1/domains/{id}/verify`. Telpora validates both records via authoritative DNS lookup before activating the domain.',
            },
            { type: 'heading', id: 'on-demand-tls', level: 2, text: '2. Automatic On-Demand TLS' },
            {
                type: 'paragraph',
                text: 'Once verified, the edge TLS gateway automatically provisions and renews ACME certificates strictly for active, verified custom domains — rejecting unverified or suspended hostnames to prevent certificate abuse.',
            },
            { type: 'heading', id: 'bind-domain', level: 2, text: '3. Route Traffic to Your Custom Domain' },
            {
                type: 'code',
                language: 'bash',
                code: `telpora share 8000 --domain webhooks.yourdomain.com`,
            },
        ],
    },
];
