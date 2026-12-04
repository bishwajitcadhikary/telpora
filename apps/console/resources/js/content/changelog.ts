export interface ChangelogRelease {
    version: string;
    date: string;
    title: string;
    summary: string;
    tagUrl?: string;
    added: string[];
    improved: string[];
    fixed: string[];
}

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
    {
        version: 'v0.1.0-alpha.2',
        date: '2026-12-04',
        title: 'Homebrew Tap, Prebuilt Docker Releases & Full Documentation Portal',
        summary:
            'Official Homebrew formula and desktop cask with automatic quarantine cleanup, parallel multi-platform release artifacts, SMTP mail transport, and complete marketing & docs site.',
        tagUrl: 'https://github.com/bishwajitcadhikary/telpora/releases/tag/v0.1.0-alpha.2',
        added: [
            'Official Homebrew tap (`bishwajitcadhikary/telpora`) with `telpora` CLI formula and `telpora-desktop` macOS cask.',
            'Native `MAIL_MAILER=smtp` transport (`lettre` + `rustls`) alongside Resend and AWS SES.',
            'Full multi-page marketing site, 19-page interactive Documentation Portal with `Cmd+K` search, competitor comparisons, live `/status`, blog, and support center.',
            'Parallel prebuilt server binary workflow producing fast multi-arch Docker images (`console` and `edge`).',
        ],
        improved: [
            'Unified platform configuration across CLI, Desktop, Console, and Edge.',
            'Desktop cask postflight hook automatically clears `com.apple.quarantine` on macOS.',
            'Consolidated integration test binaries and CI caching for significantly faster build times.',
        ],
        fixed: [
            'Resolved Homebrew formula/cask naming conflict by separating `telpora` (formula) and `telpora-desktop` (cask).',
            'Removed deprecated Homebrew `verified:` and string-comparison `depends_on macos:` stanza syntax.',
            'System default theme tracking now respects live OS light/dark changes across Marketing and Console.',
        ],
    },
    {
        version: 'v0.1.0-alpha.1',
        date: '2026-12-03',
        title: 'Unified Desktop Workbench, Local Breakpoints, 14 Decoders & MCP Server',
        summary:
            'First end-to-end alpha spanning all 12 architecture phases: WSS + Yamux tunnel engine, Desktop Workbench + Menu Bar Tray, Local Inspector, Cloud Webhook Inbox, and MCP integration.',
        tagUrl: 'https://github.com/bishwajitcadhikary/telpora/releases/tag/v0.1.0-alpha.1',
        added: [
            'Multiplexed WSS + Yamux binary wire protocol supporting HTTP/1.1, WebSockets, SSE, Static Folders, and concurrent raw TCP.',
            'Cross-platform Tauri v2 Desktop Workbench with 9+ views, Menu Bar Tray, CodeMirror payload editor, and bundled CLI sidecar.',
            'Embedded Preact Local Web Inspector (`127.0.0.1:4040`) with side-by-side Diff, live Breakpoints, Local Mocks, and 7 export formats.',
            '14 built-in declarative TOML decoders covering 9 webhook providers and 5 AI/Agent protocols (OpenAI, Anthropic, Gemini, MCP, A2A).',
            'Local 18-tool MCP server (`telpora mcp`) with secret redaction by default plus `telpora mcp-expose` stdio-to-HTTPS bridge.',
            '7-stage Edge Policy Pipeline (CIDR, Stripe/GitHub presets, rate limits, interstitial, 5-provider HMAC, Basic/Bearer/Email OTP).',
            'Workspace tenancy, OAuth (GitHub/Google), TOTP 2FA, WebAuthn Passkeys, Custom Domains with Caddy On-Demand TLS, and Cloud Webhook Inbox.',
        ],
        improved: [
            'Unified Console and Desktop onto Base UI (`@base-ui/react`) and shared Tailwind v4 design tokens.',
            'Cross-platform Vite `public/hot` watcher with guaranteed restoration on exit.',
        ],
        fixed: ['Hardened tunnel session quota enforcement and stale tunnel reaping.'],
    },
];
