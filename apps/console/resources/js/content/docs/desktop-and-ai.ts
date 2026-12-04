import type { DocPage } from '@/content/docs/types';

export const DESKTOP_AND_AI_DOCS: DocPage[] = [
    {
        section: 'desktop',
        slug: 'workbench',
        href: '/docs/desktop/workbench',
        group: 'Desktop & AI',
        title: 'Desktop Workbench & Menu Bar Tray',
        description:
            'Use the native cross-platform Tauri v2 Desktop Workbench, menu bar tray, bundled sidecar CLI, and keyboard command palette.',
        keywords: ['desktop', 'tauri', 'workbench', 'tray', 'menu bar', 'sidecar', 'shortcuts', 'stacks'],
        blocks: [
            { type: 'heading', id: 'architecture', level: 2, text: 'Bundled Sidecar & Shared Daemon' },
            {
                type: 'paragraph',
                text: 'Telpora Desktop ships as a native Tauri v2 binary for macOS, Windows, and Linux with the `telpora` CLI sidecar bundled inside the app package. Starting a tunnel from Terminal immediately shows up in Desktop, and starting a tunnel from Desktop is immediately visible to `telpora ls` and `telpora mcp`.',
            },
            { type: 'heading', id: 'views', level: 2, text: 'Workbench Views' },
            {
                type: 'table',
                columns: ['View', 'Purpose'],
                rows: [
                    [
                        'Overview',
                        'Active tunnels, discovered local services (Herd/Valet/Vite/Docker), bandwidth usage, quick actions',
                    ],
                    [
                        'Tunnels & Detail',
                        'Start HTTP, Static Folder, or TCP tunnels; inspect per-tunnel headers, routes, QR codes, and metrics',
                    ],
                    [
                        'Inspector',
                        'Virtualized traffic stream, CodeMirror payload viewer, AI SSE stream viewer, side-by-side Diff, 7 exporters',
                    ],
                    [
                        'Intercept',
                        'Live request breakpoints (`Forward`, `Mock`, `Abort`) and scoped persistent local mock rules',
                    ],
                    ['Webhook Inbox', 'Inspect and replay queued offline webhooks captured while disconnected'],
                    ['Stacks', 'Visual editor and supervisor for `telpora.toml` multi-tunnel stacks'],
                    [
                        'Resources',
                        'Manage reserved subdomains, custom domains + DNS verification, and static TCP ports',
                    ],
                    ['Regions', 'Live RTT latency probe across all healthy Telpora edge regions'],
                    [
                        'Alerts & Settings',
                        'Webhook/Slack/Discord/Email alert channels, Light/Dark/System theme, CLI PATH installer, auto-updater',
                    ],
                ],
            },
            { type: 'heading', id: 'tray', level: 2, text: 'Menu Bar Tray' },
            {
                type: 'paragraph',
                text: 'Click the monochrome Telpora icon in your macOS menu bar or Windows/Linux system tray to copy active URLs, view QR codes for mobile testing, share discovered local ports in one click, or drag-and-drop any static folder to publish instantly.',
            },
        ],
    },
    {
        section: 'ai',
        slug: 'mcp-server',
        href: '/docs/ai/mcp-server',
        group: 'Desktop & AI',
        title: 'AI Agents & MCP Server',
        description:
            'Connect Cursor, Claude Code, Antigravity, Windsurf, or VS Code to Telpora via Model Context Protocol (MCP) with automatic secret redaction, or expose local stdio MCP servers over HTTPS.',
        keywords: [
            'mcp',
            'ai',
            'cursor',
            'claude',
            'antigravity',
            'windsurf',
            'vscode',
            'mcp-expose',
            'redaction',
            'skill',
        ],
        blocks: [
            { type: 'heading', id: 'one-line-install', level: 2, text: 'Install MCP into Your AI Client' },
            {
                type: 'paragraph',
                text: 'Telpora configures your AI coding clients automatically with `telpora ai install-mcp`. Pass `--read-only` to restrict agents to inspection only (disabling tunnel start/stop, replay, and rule mutations).',
            },
            {
                type: 'code',
                language: 'bash',
                code: `# Check detected AI clients and current MCP installation status
telpora ai status

# Install into Cursor, Claude Code, Claude Desktop, Antigravity, Windsurf, or VS Code
telpora ai install-mcp cursor
telpora ai install-mcp claude-code --read-only
telpora ai install-mcp antigravity

# Install the Telpora Agent Skill (SKILL.md)
telpora ai install-skill --global`,
            },
            { type: 'heading', id: 'secret-redaction', level: 2, text: 'Secret Redaction by Default' },
            {
                type: 'callout',
                tone: 'note',
                title: 'Credentials never leak into model context',
                text: 'By default, `telpora mcp` strips and redacts `Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key`, and bearer tokens from `traffic_get` responses. Only pass `--include-secrets` explicitly when debugging auth headers locally.',
            },
            { type: 'heading', id: 'transports', level: 2, text: 'Stdio & Streamable HTTP Transports' },
            {
                type: 'code',
                language: 'bash',
                code: `# Stdio transport (default for IDE MCP configs)
telpora mcp --read-only

# Loopback Streamable HTTP transport
telpora mcp --http 127.0.0.1:4041`,
            },
            { type: 'heading', id: 'expose-stdio', level: 2, text: 'Expose Any Local Stdio MCP Server Over HTTPS' },
            {
                type: 'paragraph',
                text: 'Use `telpora mcp-expose` to bridge any local stdio MCP server onto an authenticated HTTPS Streamable HTTP/SSE endpoint protected by a Bearer token at the Telpora edge:',
            },
            {
                type: 'code',
                language: 'bash',
                code: `telpora mcp-expose \\
  --subdomain local-pg-mcp \\
  --bearer "$MCP_EDGE_SECRET" \\
  -- npx -y @modelcontextprotocol/server-postgres postgresql://localhost/mydb`,
            },
            { type: 'heading', id: 'mcp-tools', level: 2, text: 'Available MCP Tools' },
            {
                type: 'table',
                columns: ['Tool Name', 'Mode', 'Description'],
                rows: [
                    [
                        '`traffic_list`',
                        'Read-only',
                        'Filter captured HTTP, WS, and SSE requests by status, method, path, or tunnel',
                    ],
                    [
                        '`traffic_get`',
                        'Read-only',
                        'Inspect full decoded request/response entry with automatic secret redaction',
                    ],
                    [
                        '`traffic_diff`',
                        'Read-only',
                        'Compare original and replayed response status, headers, and bodies',
                    ],
                    ['`inbox_list`', 'Read-only', 'List queued offline Cloud Webhook Inbox deliveries'],
                    [
                        '`tunnel_start_http` / `_tcp` / `_static`',
                        'Read-write',
                        'Start local HTTP, TCP, or static folder tunnels through `telporad`',
                    ],
                    ['`tunnel_stop`', 'Read-write', 'Stop an active local tunnel cleanly'],
                    [
                        '`traffic_replay` / `traffic_replay_modified`',
                        'Read-write',
                        'Replay captured requests or send edited mutations locally',
                    ],
                    ['`traffic_clear`', 'Read-write', 'Clear local inspector ring buffer'],
                    [
                        '`breakpoint_upsert` / `breakpoint_resolve`',
                        'Read-write',
                        'Create breakpoints and resolve paused requests (`forward`, `mock_response`, `abort`)',
                    ],
                    ['`mock_upsert` / `mock_delete`', 'Read-write', 'Create or remove local HTTP mock rules'],
                    ['`inbox_replay`', 'Read-write', 'Replay a queued Cloud Webhook Inbox delivery to localhost'],
                ],
            },
        ],
    },
];
