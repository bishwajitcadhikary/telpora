import type { DocPage } from '@/content/docs/types';

export const GETTING_STARTED_DOCS: DocPage[] = [
    {
        section: 'getting-started',
        slug: 'installation',
        href: '/docs/getting-started/installation',
        group: 'Getting Started',
        title: 'Installation',
        description:
            'Install the Telpora Desktop Workbench and single-binary CLI on macOS, Windows, and Linux via Homebrew, shell script, or verified GitHub Release archives.',
        keywords: [
            'install',
            'brew',
            'homebrew',
            'dmg',
            'windows',
            'linux',
            'appimage',
            'deb',
            'rpm',
            'xattr',
            'sha256',
        ],
        blocks: [
            { type: 'heading', id: 'homebrew', level: 2, text: 'macOS & Linux via Homebrew' },
            {
                type: 'paragraph',
                text: 'Homebrew is the fastest way to install and upgrade both the Telpora CLI formula and the native macOS Desktop Workbench cask. The Desktop cask automatically removes the macOS quarantine attribute after install.',
            },
            {
                type: 'code-tabs',
                tabs: [
                    {
                        label: 'Desktop + CLI (macOS)',
                        language: 'bash',
                        code: `brew install bishwajitcadhikary/telpora/telpora
brew install --cask bishwajitcadhikary/telpora/telpora-desktop`,
                    },
                    {
                        label: 'CLI Only (macOS / Linux)',
                        language: 'bash',
                        code: `brew install bishwajitcadhikary/telpora/telpora`,
                    },
                    {
                        label: 'Shell Installer',
                        language: 'bash',
                        code: `curl -fsSL https://raw.githubusercontent.com/bishwajitcadhikary/telpora/main/infra/distribution/install.sh | sh`,
                    },
                ],
            },
            { type: 'heading', id: 'direct-installers', level: 2, text: 'Direct Platform Installers' },
            {
                type: 'table',
                columns: ['Platform', 'Desktop Package', 'CLI Archive'],
                rows: [
                    ['macOS (Apple Silicon)', '`Telpora_<ver>_aarch64.dmg`', '`telpora-aarch64-apple-darwin.tar.gz`'],
                    ['macOS (Intel)', '`Telpora_<ver>_x64.dmg`', '`telpora-x86_64-apple-darwin.tar.gz`'],
                    ['Windows (x64)', '`Telpora_<ver>_x64-setup.exe`', '`telpora-x86_64-pc-windows-msvc.zip`'],
                    ['Linux (x86_64)', '`.AppImage`, `.deb`, `.rpm`', '`telpora-x86_64-unknown-linux-musl.tar.gz`'],
                    ['Linux (ARM64)', 'CLI static musl binary', '`telpora-aarch64-unknown-linux-musl.tar.gz`'],
                ],
            },
            { type: 'heading', id: 'gatekeeper', level: 2, text: 'macOS Direct .dmg Gatekeeper Note' },
            {
                type: 'callout',
                tone: 'warning',
                title: 'Unsigned alpha macOS builds',
                text: 'Early alpha .dmg downloads are not Apple-notarized yet. Installing via Homebrew Cask clears quarantine automatically. If you dragged Telpora.app directly from a downloaded .dmg and macOS warns that the app is damaged, run `xattr -cr /Applications/Telpora.app` once in Terminal.',
            },
            { type: 'heading', id: 'checksums', level: 2, text: 'Verify SHA-256 Checksums' },
            {
                type: 'code',
                language: 'bash',
                title: 'Verify downloaded release asset',
                code: `curl -fsSLO https://github.com/bishwajitcadhikary/telpora/releases/latest/download/SHA256SUMS.txt
shasum -a 256 -c SHA256SUMS.txt --ignore-missing`,
            },
            { type: 'heading', id: 'background-daemon', level: 2, text: 'Optional OS Background Service' },
            {
                type: 'paragraph',
                text: 'Telpora auto-spawns the unified `telporad` daemon on demand when you run `telpora share`. To keep `telporad` running across reboots using LaunchAgent (macOS), systemd --user (Linux), or Windows Task Scheduler, install the background service:',
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora daemon install
telpora daemon status`,
            },
        ],
    },
    {
        section: 'getting-started',
        slug: 'quickstart',
        href: '/docs/getting-started/quickstart',
        group: 'Getting Started',
        title: 'Quickstart',
        description:
            'Authenticate your machine with browser device login, expose your first local HTTP port, and inspect live requests in under 60 seconds.',
        keywords: ['quickstart', 'login', 'share', 'whoami', 'inspect', 'first tunnel'],
        blocks: [
            { type: 'heading', id: 'authenticate', level: 2, text: '1. Sign in via Device Flow' },
            {
                type: 'paragraph',
                text: 'Run `telpora login` to authenticate this machine through your browser without manually pasting tokens. Telpora mints a scoped API token (`tlp_live_...`) and stores credentials securely in your system keychain or `~/.config/telpora/config.toml`.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora login --name "macbook-pro"
telpora whoami`,
            },
            {
                type: 'paragraph',
                text: 'For headless CI pipelines or Docker containers, pass `TELPORA_TOKEN` in the environment or pipe a token cleanly via `telpora token set --stdin`.',
            },
            { type: 'heading', id: 'first-tunnel', level: 2, text: '2. Expose a Local Server' },
            {
                type: 'paragraph',
                text: 'Pass a port number, local URL, `.test` site, or folder path to `telpora share`. Running `telpora share` with no target automatically detects Laravel Herd, Valet, Vite HMR, or Docker Compose in the current directory.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `# Share port 3000 with an explicit subdomain and terminal QR code
telpora share 3000 --subdomain demo --qr

# Or auto-detect inside a Laravel Herd / Vite / Docker project folder
telpora share`,
            },
            { type: 'heading', id: 'inspect-traffic', level: 2, text: '3. Open the Local Web Inspector' },
            {
                type: 'paragraph',
                text: 'Every tunnel attaches to the embedded Local Web Inspector running strictly on `http://127.0.0.1:4040`. Open it from your terminal or use the native Desktop Workbench.',
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora inspect
telpora ls
telpora logs -f`,
            },
            { type: 'heading', id: 'stop-tunnels', level: 2, text: '4. Detach or Stop Tunnels' },
            {
                type: 'code',
                language: 'bash',
                code: `# Start detached in the unified background daemon
telpora share 8000 --subdomain api -d

# Stop one tunnel by subdomain/id or stop all
telpora stop api
telpora stop --all`,
            },
        ],
    },
    {
        section: 'getting-started',
        slug: 'concepts',
        href: '/docs/getting-started/concepts',
        group: 'Getting Started',
        title: 'Core Concepts',
        description:
            'Understand how Telpora splits the Control Plane, stateless Rust Edge nodes, WSS + Yamux binary multiplexing, and the shared local daemon.',
        keywords: ['architecture', 'yamux', 'wss', 'control plane', 'edge', 'daemon', 'split domain', 'grace hold'],
        blocks: [
            { type: 'heading', id: 'three-components', level: 2, text: 'Control Plane, Edge, and Local Daemon' },
            {
                type: 'list',
                items: [
                    '`telpora-console` (Control Plane): Manages accounts, workspaces, plan quotas, scoped API tokens, DNS verification, Cloud Webhook Inbox storage, and audit logs over PostgreSQL.',
                    '`telpora-edge` (Edge Router): Stateless high-throughput Rust proxy terminating incoming public HTTP, WebSocket, SSE, and raw TCP traffic. Runs embedded inside `telpora-console` for single-node setups or horizontally across regions using Redis route locks and Pub/Sub.',
                    '`telporad` (Unified Local Daemon): Runs on your machine and multiplexes all tunnels over outbound WebSockets (WSS) + Yamux streams. CLI, Desktop Workbench, Local Web Inspector (`:4040`), and MCP server all speak to the same daemon.',
                ],
            },
            {
                type: 'heading',
                id: 'yamux-protocol',
                level: 2,
                text: 'WSS + Yamux Multiplexing & Grace-Hold Reconnect',
            },
            {
                type: 'paragraph',
                text: 'Instead of opening one TCP socket per incoming request, Telpora establishes a single outbound TLS WebSocket (`Authorization: Bearer <token>` — never in query strings) and multiplexes unlimited concurrent HTTP, WebSocket, SSE, and TCP streams through Yamux framing.',
            },
            {
                type: 'paragraph',
                text: 'When your laptop briefly switches Wi-Fi or wakes from sleep, the edge enters a configurable `GraceHold` window (default 45 seconds) holding your route lock while the daemon transparently reconnects with exponential backoff.',
            },
            { type: 'heading', id: 'split-domains', level: 2, text: 'Cookie-Safe Split Domains' },
            {
                type: 'paragraph',
                text: 'Your Telpora Control Plane (`TELPORA_APP_HOST`, e.g. `app.example.com`) and public tunnel wildcard (`*.TELPORA_TUNNEL_DOMAIN`, e.g. `*.tunnels.example.net`) always live on separate registrable domains. Control plane session cookies are pinned strictly to the control plane host (`HttpOnly`, `SameSite=Lax`, `Secure`) and can never be read or overwritten by untrusted code hosted behind a public tunnel.',
            },
        ],
    },
];
