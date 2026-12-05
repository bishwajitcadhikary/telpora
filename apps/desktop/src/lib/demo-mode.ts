import { appConfig } from '@telpora/shared/config';
import type {
    BreakpointRule,
    DecoderSummary,
    DesktopSettingsResponse,
    DiscoveredService,
    EntryDiffResult,
    ManagedTunnelSnapshot,
    MockRule,
    PausedRequest,
    ReplayModifiedPayload,
    StartHttpTunnelRequest,
    StartStaticFolderRequest,
    StartTcpTunnelRequest,
    TrafficEntry,
} from '@/lib/types';

const DEMO_STORAGE_KEY = 'telpora.demo_mode';
const demoListeners = new Set<(enabled: boolean) => void>();
let demoSkillInstalled = false;
let demoDevicePollCount = 0;

function formatDemoStackToml(cfg: Record<string, unknown>): string {
    const version = Number(cfg.version ?? 1);
    const region = String(cfg.region ?? 'auto');
    const port = cfg.inspector_port != null ? Number(cfg.inspector_port) : 4040;
    const lines = [`version = ${version}`, `region = "${region}"`, `inspector_port = ${port}`];
    const tunnels = (cfg.tunnels as Record<string, Record<string, unknown>> | undefined) ?? {};
    for (const [key, t] of Object.entries(tunnels)) {
        lines.push('', `[tunnels.${key}]`);
        lines.push(`kind = "${String(t.kind ?? 'http')}"`);
        lines.push(`target = "${String(t.target ?? '')}"`);
        if (t.subdomain) lines.push(`subdomain = "${String(t.subdomain)}"`);
        if (t.domain) lines.push(`domain = "${String(t.domain)}"`);
        if (t.port != null) lines.push(`port = ${Number(t.port)}`);
        if (t.prevent_cors) lines.push('prevent_cors = true');
        if (t.spa) lines.push('spa = true');
        if (t.dir_listing) lines.push('dir_listing = true');
        if (t.vite) lines.push('vite = true');
        if (t.replay_inbox === false) lines.push('replay_inbox = false');
        const pol = (t.policy as Record<string, unknown> | undefined) ?? {};
        if (pol.basic_auth) lines.push(`basic_auth = "${String(pol.basic_auth)}"`);
        if (pol.bearer_token) lines.push(`bearer_token = "${String(pol.bearer_token)}"`);
        if (pol.verify_webhook) lines.push(`verify_webhook = "${String(pol.verify_webhook)}"`);
        if (pol.rate_limit_rpm != null) lines.push(`rate_limit_rpm = ${Number(pol.rate_limit_rpm)}`);
    }
    return `${lines.join('\n')}\n`;
}

const demoStackFiles = new Map<string, Record<string, unknown>>([
    [
        '/Users/dev/projects/kitchen/telpora.toml',
        {
            version: 1,
            region: 'sgp',
            inspector_port: 4040,
            tunnels: {
                kitchen: {
                    kind: 'http',
                    target: 'https://kitchen.test',
                    subdomain: 'kitchen',
                    domain: null,
                    port: null,
                    host_header: 'rewrite',
                    prevent_cors: false,
                    spa: false,
                    dir_listing: false,
                    replay_inbox: true,
                    vite: true,
                    routes: [],
                    headers: { request_set: {}, response_set: {} },
                    policy: {
                        allow_cidrs: [],
                        deny_cidrs: [],
                        allow_presets: ['stripe'],
                        basic_auth: null,
                        bearer_token: null,
                        email_auth: [],
                        verify_webhook: null,
                        rate_limit_rpm: 120,
                        max_payload_bytes: null,
                    },
                },
                postgres: {
                    kind: 'tcp',
                    target: '127.0.0.1:5432',
                    subdomain: null,
                    domain: null,
                    port: 15432,
                    host_header: 'rewrite',
                    prevent_cors: false,
                    spa: false,
                    dir_listing: false,
                    replay_inbox: false,
                    vite: false,
                    routes: [],
                    headers: { request_set: {}, response_set: {} },
                    policy: {
                        allow_cidrs: ['203.0.113.0/24'],
                        deny_cidrs: [],
                        allow_presets: [],
                        basic_auth: null,
                        bearer_token: null,
                        email_auth: [],
                        verify_webhook: null,
                        rate_limit_rpm: null,
                        max_payload_bytes: null,
                    },
                },
            },
        },
    ],
]);
const DEMO_AGENT_SKILL_MD = `---
name: telpora
description: Manage local Telpora tunnels, inspect live HTTP/WebSocket/SSE/MCP traffic, replay webhooks, and configure local breakpoints and mocks via Telpora MCP tools or the \`telpora\` CLI.
---

# Telpora Local Tunneling & Debugging Skill

Use this skill whenever the user wants to expose a local service over HTTPS/TCP, debug incoming webhooks or HTTP 5xx errors, replay requests, or mock endpoints locally.

## Preferred Workflow (MCP Tools)
When the \`telpora\` MCP server is connected:
1. **Discover & Share**: Call \`services_discover\` to find local Valet/Herd/Vite/Docker/port services, then \`tunnel_start_http\` / \`tunnel_start_tcp\` / \`tunnel_start_static\`.
2. **Debug Failures**: Call \`traffic_list\` (filter by \`tunnel\`, \`status: "5xx"\`, or \`q\`), then \`traffic_get\` on the failing entry ID (sensitive headers are automatically redacted).
3. **Verify Fixes**: After editing local code, call \`traffic_replay\` (or \`traffic_replay_modified\`) with the failing entry ID and confirm it returns \`2xx\`.
4. **Mock & Intercept**: Use \`mock_upsert\` to short-circuit endpoints locally, or \`breakpoint_upsert\` + \`breakpoint_resolve\` to inspect/mutate live requests mid-flight.
5. **Offline Webhooks**: Use \`inbox_list\` and \`inbox_replay\` to inspect and replay webhooks captured while offline.

## CLI Quick Reference
- \`telpora share 3000 --subdomain myapp\` — Expose local port over HTTPS
- \`telpora share ./dist --spa\` — Publish a static folder
- \`telpora share-tcp 5432\` — Expose raw TCP service
- \`telpora mcp-expose --bearer <secret> -- node dist/mcp.js\` — Expose a local stdio MCP server over HTTPS
- \`telpora ls --json\` / \`telpora status --json\` — Machine-readable tunnel status
- \`telpora mcp\` — Run the local stdio MCP server
`;
const viteEnv = (import.meta as ImportMeta & { env?: { DEV?: boolean; VITE_DEMO_MODE?: string } }).env;

/**
 * Demo Mode is ONLY available in dev mode (`import.meta.env.DEV`) or when explicitly
 * enabled at build time via `VITE_DEMO_MODE=1`. Production builds completely hide and disable it.
 */
export const DEMO_MODE_AVAILABLE = Boolean(viteEnv?.DEV || viteEnv?.VITE_DEMO_MODE === '1');

/**
 * Single authoritative switch for isolated Demo Mode.
 * Always `false` in production builds unless `VITE_DEMO_MODE=1` was set.
 */
export function isDemoMode(): boolean {
    if (!DEMO_MODE_AVAILABLE) return false;
    if (typeof window === 'undefined') return false;
    try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('demo') === '1' || params.get('demo') === 'true') {
            return true;
        }
        if (params.get('demo') === '0' || params.get('demo') === 'false') {
            return false;
        }
        if (window.localStorage.getItem(DEMO_STORAGE_KEY) === '1') {
            return true;
        }
    } catch {
        // Ignore storage restrictions
    }
    return viteEnv?.VITE_DEMO_MODE === '1';
}

export function setDemoMode(enabled: boolean): void {
    if (!DEMO_MODE_AVAILABLE) return;
    if (typeof window !== 'undefined') {
        try {
            if (enabled) {
                window.localStorage.setItem(DEMO_STORAGE_KEY, '1');
            } else {
                window.localStorage.removeItem(DEMO_STORAGE_KEY);
            }
        } catch {
            // Ignore storage restrictions
        }
    }
    if (enabled) {
        resetDemoData();
    }
    for (const cb of demoListeners) {
        cb(enabled);
    }
}

export function onDemoModeChange(cb: (enabled: boolean) => void): () => void {
    demoListeners.add(cb);
    return () => {
        demoListeners.delete(cb);
    };
}

// ---------------------------------------------------------------------------
// Stateful In-Memory Demo Store (100% isolated from real daemon / cloud API)
// ---------------------------------------------------------------------------

interface DemoInboxRow {
    id: string;
    reserved_subdomain_id: number;
    subdomain: string;
    method: string;
    path: string;
    query_string: string | null;
    headers: [string, string][];
    body_utf8: string;
    body_size: number;
    source_ip: string;
    status: string;
    replay_attempts: number;
    last_response_status: number | null;
    received_at: string;
}

interface DemoState {
    pausedScopes: Set<string>;
    tunnels: ManagedTunnelSnapshot[];
    services: DiscoveredService[];
    entries: TrafficEntry[];
    breakpoints: BreakpointRule[];
    paused: PausedRequest[];
    mocks: MockRule[];
    subdomains: { id: number; subdomain: string; webhook_inbox_enabled: boolean }[];
    domains: {
        id: number;
        domain: string;
        verification_token: string;
        dns_status: string;
        verified_at: string | null;
        error_page_html: string | null;
    }[];
    tcpPorts: { id: number; port: number; region: string; label: string | null }[];
    tokens: {
        id: number;
        name: string;
        token_prefix: string;
        scopes: string[];
        expires_at: string | null;
        last_used_at: string | null;
        revoked_at: string | null;
    }[];
    alerts: {
        id: number;
        name: string;
        channel_type: string;
        destination_preview: string;
        events: string[];
        is_enabled: boolean;
        last_error: string | null;
        last_triggered_at: string | null;
    }[];
    inbox: DemoInboxRow[];
    decoders: DecoderSummary[];
    settings: DesktopSettingsResponse;
    cliInstalled: boolean;
    nextId: number;
}

function createInitialDemoState(): DemoState {
    const now = Date.now();
    return {
        pausedScopes: new Set<string>(),
        nextId: 100,
        cliInstalled: true,
        tunnels: [
            {
                id: 'demo-t-kitchen',
                name: 'kitchen.test',
                kind: 'http',
                status: 'connected',
                region: 'sgp',
                public_urls: ['https://kitchen.tlpr.cc'],
                local_target: 'https://kitchen.test',
                scope_key: 'http:kitchen',
                tunnel_keys: ['http-kitchen-demo01'],
                subdomain: 'kitchen',
                policy_summary: {
                    basic_auth_enabled: false,
                    bearer_token_enabled: false,
                    email_auth_count: 0,
                    allow_cidrs: [],
                    deny_cidrs: [],
                    allow_presets: ['stripe', 'github'],
                    verify_webhook: 'stripe',
                    rate_limit_rpm: 120,
                    max_body_bytes: 10 * 1024 * 1024,
                    prevent_cors: true,
                    host_header: 'kitchen.test',
                },
                motd: 'Connected to Singapore Edge (sgp-02)',
                last_error: null,
                started_at_ms: now - 1_420_000,
            },
            {
                id: 'demo-t-vite',
                name: 'web-vite',
                kind: 'http',
                status: 'connected',
                region: 'us-east',
                public_urls: ['https://web-vite.tlpr.cc'],
                local_target: 'http://127.0.0.1:5173',
                scope_key: 'http:web-vite',
                tunnel_keys: ['http-web-vite-demo02'],
                subdomain: 'web-vite',
                policy_summary: {
                    basic_auth_enabled: true,
                    bearer_token_enabled: false,
                    email_auth_count: 2,
                    allow_cidrs: [],
                    deny_cidrs: [],
                    allow_presets: [],
                    verify_webhook: null,
                    rate_limit_rpm: null,
                    max_body_bytes: null,
                    prevent_cors: false,
                    host_header: null,
                },
                motd: null,
                last_error: null,
                started_at_ms: now - 680_000,
            },
            {
                id: 'demo-t-static',
                name: 'marketing-site/dist',
                kind: 'static',
                status: 'connected',
                region: 'eu-west',
                public_urls: ['https://marketing-preview.tlpr.cc'],
                local_target: '/Users/dev/projects/marketing-site/dist',
                scope_key: 'static:marketing-preview',
                tunnel_keys: ['static-marketing-demo03'],
                subdomain: 'marketing-preview',
                policy_summary: {
                    basic_auth_enabled: false,
                    bearer_token_enabled: false,
                    email_auth_count: 0,
                    allow_cidrs: [],
                    deny_cidrs: [],
                    allow_presets: [],
                    verify_webhook: null,
                    rate_limit_rpm: 300,
                    max_body_bytes: null,
                    prevent_cors: false,
                    host_header: null,
                },
                motd: null,
                last_error: null,
                started_at_ms: now - 310_000,
            },
            {
                id: 'demo-t-pg',
                name: 'postgres-dev',
                kind: 'tcp',
                status: 'connected',
                region: 'us-east',
                public_urls: ['tcp://us-east.tlpr.cc:15432'],
                local_target: '127.0.0.1:5432',
                scope_key: 'tcp:127.0.0.1:5432',
                tunnel_keys: ['tcp-pg-demo04'],
                subdomain: null,
                policy_summary: {
                    basic_auth_enabled: false,
                    bearer_token_enabled: false,
                    email_auth_count: 0,
                    allow_cidrs: ['10.0.0.0/8', '203.0.113.42/32'],
                    deny_cidrs: ['198.51.100.0/24'],
                    allow_presets: [],
                    verify_webhook: null,
                    rate_limit_rpm: null,
                    max_body_bytes: null,
                    prevent_cors: false,
                    host_header: null,
                },
                motd: null,
                last_error: null,
                started_at_ms: now - 3_840_000,
            },
        ],
        services: [
            {
                id: 'herd-kitchen',
                name: 'kitchen.test',
                source: 'herd',
                protocol: 'http',
                target: 'https://kitchen.test',
                suggested_subdomain: 'kitchen',
                detail: 'Laravel Valet / Herd (HTTPS · TLS cert)',
            },
            {
                id: 'herd-billing',
                name: 'billing.test',
                source: 'herd',
                protocol: 'http',
                target: 'https://billing.test',
                suggested_subdomain: 'billing',
                detail: 'Laravel Valet / Herd (HTTPS · TLS cert)',
            },
            {
                id: 'herd-shop',
                name: 'shop.test',
                source: 'herd',
                protocol: 'http',
                target: 'http://shop.test',
                suggested_subdomain: 'shop',
                detail: 'Laravel Valet / Herd (HTTP · Parked)',
            },
            {
                id: 'herd-docs',
                name: 'docs.test',
                source: 'herd',
                protocol: 'http',
                target: 'http://docs.test',
                suggested_subdomain: 'docs-local',
                detail: 'Laravel Valet / Herd (HTTP · Parked)',
            },
            {
                id: 'vite-5173',
                name: 'localhost:5173',
                source: 'vite',
                protocol: 'http',
                target: 'http://127.0.0.1:5173',
                suggested_subdomain: 'web-vite',
                detail: 'Vite Dev Server (:5173)',
            },
            {
                id: 'vite-5174',
                name: 'localhost:5174',
                source: 'vite',
                protocol: 'http',
                target: 'http://127.0.0.1:5174',
                suggested_subdomain: 'admin-vite',
                detail: 'Vite Dev Server (:5174)',
            },
            {
                id: 'docker-api',
                name: 'api-gateway',
                source: 'docker',
                protocol: 'http',
                target: 'http://127.0.0.1:8080',
                suggested_subdomain: 'api-gateway',
                detail: 'Docker Compose (:8080 -> 8080)',
            },
            {
                id: 'docker-pg',
                name: 'postgres-dev',
                source: 'docker',
                protocol: 'tcp',
                target: '127.0.0.1:5432',
                suggested_subdomain: null,
                detail: 'Docker Postgres 16 (:5432)',
            },
            {
                id: 'docker-redis',
                name: 'redis-cache',
                source: 'docker',
                protocol: 'tcp',
                target: '127.0.0.1:6379',
                suggested_subdomain: null,
                detail: 'Docker Redis 7 (:6379)',
            },
            {
                id: 'port-3000',
                name: 'localhost:3000',
                source: 'port',
                protocol: 'http',
                target: 'http://127.0.0.1:3000',
                suggested_subdomain: 'next-app',
                detail: 'Next.js / Node (:3000)',
            },
            {
                id: 'port-8000',
                name: 'localhost:8000',
                source: 'port',
                protocol: 'http',
                target: 'http://127.0.0.1:8000',
                suggested_subdomain: 'laravel-api',
                detail: 'PHP / Python API (:8000)',
            },
            {
                id: 'port-3306',
                name: 'mysql-local',
                source: 'port',
                protocol: 'tcp',
                target: '127.0.0.1:3306',
                suggested_subdomain: null,
                detail: 'MySQL Server (:3306)',
            },
        ],
        entries: [
            {
                id: 'demo-e-1',
                parent_entry_id: null,
                tunnel_key: 'http-kitchen-demo01',
                scope_key: 'http:kitchen',
                public_url: 'https://kitchen.tlpr.cc',
                local_target: 'https://kitchen.test',
                kind: 'http',
                method: 'POST',
                path: '/webhooks/stripe',
                query: 'env=staging',
                status: 200,
                started_at_ms: now - 14_000,
                duration_ms: 46,
                request_headers: [
                    ['content-type', 'application/json'],
                    ['stripe-signature', 't=1700000000,v1=demo_hmac_verified'],
                    ['user-agent', 'Stripe/1.0 (+https://stripe.com/docs/webhooks)'],
                ],
                response_headers: [
                    ['content-type', 'application/json'],
                    ['x-request-id', 'req_98f71a2b'],
                ],
                request_body: JSON.stringify(
                    {
                        id: 'evt_3Qa8xK2eZvKYlo2C0k9',
                        type: 'invoice.paid',
                        data: {
                            object: {
                                customer_email: 'founder@acme.io',
                                amount_paid: 4900,
                                currency: 'usd',
                                subscription: 'sub_pro_monthly',
                            },
                        },
                    },
                    null,
                    2,
                ),
                response_body: JSON.stringify(
                    { received: true, order_id: 'ord_4412', processed_at: new Date(now - 14_000).toISOString() },
                    null,
                    2,
                ),
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: {
                    provider_id: 'stripe',
                    title: 'Stripe',
                    badge_color: '#635bff',
                    event_label: 'invoice.paid',
                    event_id: 'evt_3Qa8xK2eZvKYlo2C0k9',
                    summary: [
                        ['Customer', 'founder@acme.io'],
                        ['Amount', '$49.00 USD'],
                    ],
                },
                ws_frames: [],
                sse_events: [],
            },
            {
                id: 'demo-e-2',
                parent_entry_id: null,
                tunnel_key: 'http-kitchen-demo01',
                scope_key: 'http:kitchen',
                public_url: 'https://kitchen.tlpr.cc',
                local_target: 'https://kitchen.test',
                kind: 'http',
                method: 'POST',
                path: '/api/orders/checkout',
                query: null,
                status: 500,
                started_at_ms: now - 31_000,
                duration_ms: 184,
                request_headers: [
                    ['content-type', 'application/json'],
                    ['accept', 'application/json'],
                    ['x-inertia', 'true'],
                ],
                response_headers: [['content-type', 'application/json']],
                request_body: JSON.stringify({ cart_id: 'cart_992', coupon: 'LAUNCH25', items: 3 }, null, 2),
                response_body: JSON.stringify(
                    {
                        error: 'PaymentGatewayTimeout',
                        message: 'Upstream Stripe charge timed out after 150ms',
                        trace_id: 'tr_5582a',
                    },
                    null,
                    2,
                ),
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [],
            },
            {
                id: 'demo-e-3',
                parent_entry_id: null,
                tunnel_key: 'http-kitchen-demo01',
                scope_key: 'http:kitchen',
                public_url: 'https://kitchen.tlpr.cc',
                local_target: 'https://kitchen.test',
                kind: 'http',
                method: 'POST',
                path: '/webhooks/github',
                query: null,
                status: 202,
                started_at_ms: now - 58_000,
                duration_ms: 29,
                request_headers: [
                    ['content-type', 'application/json'],
                    ['x-github-event', 'push'],
                    ['x-github-delivery', '72d3162e-cc78-11e3-81ab-4c9367dc0958'],
                ],
                response_headers: [['content-type', 'application/json']],
                request_body: JSON.stringify(
                    {
                        ref: 'refs/heads/main',
                        repository: { full_name: 'frolax/kitchen-app' },
                        pusher: { name: 'bishwajit' },
                    },
                    null,
                    2,
                ),
                response_body: '{"queued":true}',
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: {
                    provider_id: 'github',
                    title: 'GitHub',
                    badge_color: '#24292f',
                    event_label: 'push',
                    event_id: '72d3162e-cc78-11e3',
                    summary: [
                        ['Repo', 'frolax/kitchen-app'],
                        ['Branch', 'main'],
                    ],
                },
                ws_frames: [],
                sse_events: [],
            },
            {
                id: 'demo-e-4',
                parent_entry_id: null,
                tunnel_key: 'http-kitchen-demo01',
                scope_key: 'http:kitchen',
                public_url: 'https://kitchen.tlpr.cc',
                local_target: 'https://kitchen.test',
                kind: 'sse',
                method: 'GET',
                path: '/api/orders/stream',
                query: 'kitchen=main',
                status: 200,
                started_at_ms: now - 85_000,
                duration_ms: 1240,
                request_headers: [['accept', 'text/event-stream']],
                response_headers: [['content-type', 'text/event-stream']],
                request_body: null,
                response_body: null,
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [
                    { id: '1', event: 'order.created', data: '{"id":"ord_4412","table":7}', timestamp_ms: now - 84_000 },
                    { id: '2', event: 'order.ready', data: '{"id":"ord_4412","chef":"Sami"}', timestamp_ms: now - 82_000 },
                ],
            },
            {
                id: 'demo-e-5',
                parent_entry_id: null,
                tunnel_key: 'http-kitchen-demo01',
                scope_key: 'http:kitchen',
                public_url: 'https://kitchen.tlpr.cc',
                local_target: 'https://kitchen.test',
                kind: 'http',
                method: 'GET',
                path: '/login',
                query: null,
                status: 200,
                started_at_ms: now - 120_000,
                duration_ms: 34,
                request_headers: [['accept', 'text/html']],
                response_headers: [['content-type', 'text/html; charset=utf-8']],
                request_body: null,
                response_body:
                    '<!doctype html>\n<html>\n  <head><title>Kitchen Login</title></head>\n  <body><div id="app"></div></body>\n</html>',
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [],
            },
            {
                id: 'demo-e-6',
                parent_entry_id: null,
                tunnel_key: 'http-web-vite-demo02',
                scope_key: 'http:web-vite',
                public_url: 'https://web-vite.tlpr.cc',
                local_target: 'http://127.0.0.1:5173',
                kind: 'http',
                method: 'GET',
                path: '/assets/app.bundle.js',
                query: 'v=2.1',
                status: 200,
                started_at_ms: now - 22_000,
                duration_ms: 11,
                request_headers: [['accept', '*/*']],
                response_headers: [['content-type', 'application/javascript']],
                request_body: null,
                response_body: 'export const version = "2.1.0";\nconsole.log("Telpora Demo Vite Bundle");',
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [],
            },
            {
                id: 'demo-e-7',
                parent_entry_id: null,
                tunnel_key: 'http-web-vite-demo02',
                scope_key: 'http:web-vite',
                public_url: 'https://web-vite.tlpr.cc',
                local_target: 'http://127.0.0.1:5173',
                kind: 'ws',
                method: 'GET',
                path: '/__vite_hmr',
                query: null,
                status: 101,
                started_at_ms: now - 64_000,
                duration_ms: 820,
                request_headers: [
                    ['upgrade', 'websocket'],
                    ['connection', 'Upgrade'],
                ],
                response_headers: [['upgrade', 'websocket']],
                request_body: null,
                response_body: null,
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [
                    {
                        direction: 'in',
                        opcode: 'text',
                        preview: '{"type":"connected"}',
                        size_bytes: 20,
                        timestamp_ms: now - 63_800,
                    },
                    {
                        direction: 'out',
                        opcode: 'text',
                        preview: '{"type":"update","updates":[{"path":"/src/app.tsx"}]}',
                        size_bytes: 53,
                        timestamp_ms: now - 40_000,
                    },
                ],
                sse_events: [],
            },
            {
                id: 'demo-e-8',
                parent_entry_id: null,
                tunnel_key: 'static-marketing-demo03',
                scope_key: 'static:marketing-preview',
                public_url: 'https://marketing-preview.tlpr.cc',
                local_target: '/Users/dev/projects/marketing-site/dist',
                kind: 'http',
                method: 'GET',
                path: '/assets/hero.css',
                query: null,
                status: 200,
                started_at_ms: now - 90_000,
                duration_ms: 4,
                request_headers: [['accept', 'text/css']],
                response_headers: [['content-type', 'text/css']],
                request_body: null,
                response_body: '.hero { display: grid; gap: 1.5rem; }',
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [],
            },
            {
                id: 'demo-e-9',
                parent_entry_id: null,
                tunnel_key: 'static-marketing-demo03',
                scope_key: 'static:marketing-preview',
                public_url: 'https://marketing-preview.tlpr.cc',
                local_target: '/Users/dev/projects/marketing-site/dist',
                kind: 'http',
                method: 'GET',
                path: '/logo.svg',
                query: null,
                status: 200,
                started_at_ms: now - 95_000,
                duration_ms: 3,
                request_headers: [['accept', 'image/svg+xml']],
                response_headers: [['content-type', 'image/svg+xml']],
                request_body: null,
                response_body:
                    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M18 38 A14 14 0 0 0 46 38" fill="none" stroke="#f4f4f2" stroke-width="5" opacity="0.38" stroke-linecap="round"/><path d="M18 38 A14 14 0 0 1 46 38 Z" fill="#c4e58a"/><circle cx="32" cy="30.5" r="3.4" fill="#101010"/><rect x="6" y="35.2" width="52" height="6.8" rx="3.4" fill="#f4f4f2"/></svg>',
                request_body_skipped: null,
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [],
            },
        ],
        breakpoints: [
            {
                id: 'demo-bp-1',
                name: 'Pause Stripe webhooks',
                enabled: true,
                method: 'POST',
                path_pattern: '/webhooks/stripe*',
                tunnel_key: 'http:kitchen',
            },
            {
                id: 'demo-bp-2',
                name: 'Inspect Vite API calls',
                enabled: true,
                method: 'POST',
                path_pattern: '/api/*',
                tunnel_key: 'http:web-vite',
            },
            {
                id: 'demo-bp-global',
                name: 'Global admin DELETE guard',
                enabled: false,
                method: 'DELETE',
                path_pattern: '/api/admin/*',
                tunnel_key: null,
            },
        ],
        paused: [
            {
                id: 'demo-pause-1',
                rule_id: 'demo-bp-1',
                rule_name: 'Pause Stripe webhooks',
                tunnel_key: 'http-kitchen-demo01',
                scope_key: 'http:kitchen',
                public_url: 'https://kitchen.tlpr.cc',
                method: 'POST',
                path: '/webhooks/stripe',
                query: 'retry=1',
                headers: [
                    ['content-type', 'application/json'],
                    ['stripe-signature', 't=1700000123,v1=demo_sig'],
                ],
                body: '{\n  "id": "evt_paused_checkout_01",\n  "type": "checkout.session.completed",\n  "amount_total": 9900\n}',
                paused_at_ms: now - 11_000,
            },
            {
                id: 'demo-pause-2',
                rule_id: 'demo-bp-2',
                rule_name: 'Inspect Vite API calls',
                tunnel_key: 'http-web-vite-demo02',
                scope_key: 'http:web-vite',
                public_url: 'https://web-vite.tlpr.cc',
                method: 'POST',
                path: '/api/feature-flags',
                query: null,
                headers: [['content-type', 'application/json']],
                body: '{\n  "flag": "new_checkout",\n  "enabled": true\n}',
                paused_at_ms: now - 4_000,
            },
        ],
        mocks: [
            {
                id: 'demo-mock-1',
                name: 'Mock health check',
                enabled: true,
                method: 'GET',
                path_pattern: '/api/health',
                tunnel_key: 'http:kitchen',
                status: 200,
                headers: [['content-type', 'application/json']],
                body: '{\n  "ok": true,\n  "service": "kitchen",\n  "source": "telpora-mock"\n}',
                delay_ms: 0,
            },
            {
                id: 'demo-mock-2',
                name: 'Simulate rate limit 429',
                enabled: false,
                method: 'POST',
                path_pattern: '/api/ai/generate',
                tunnel_key: 'http:web-vite',
                status: 429,
                headers: [
                    ['content-type', 'application/json'],
                    ['retry-after', '30'],
                ],
                body: '{\n  "error": "Too many requests"\n}',
                delay_ms: 150,
            },
            {
                id: 'demo-mock-global',
                name: 'Global maintenance stub',
                enabled: false,
                method: null,
                path_pattern: '/maintenance',
                tunnel_key: null,
                status: 503,
                headers: [['content-type', 'application/json']],
                body: '{\n  "maintenance": true\n}',
                delay_ms: 0,
            },
        ],
        subdomains: [
            { id: 1, subdomain: 'kitchen', webhook_inbox_enabled: true },
            { id: 2, subdomain: 'web-vite', webhook_inbox_enabled: false },
            { id: 3, subdomain: 'api-staging', webhook_inbox_enabled: true },
        ],
        domains: [
            {
                id: 1,
                domain: 'hooks.frolax.dev',
                verification_token: 'telpora-verify=9a4e1c8b2f',
                dns_status: 'verified',
                verified_at: new Date(now - 86_400_000 * 14).toISOString(),
                error_page_html: '<h1>Frolax Tunnel Offline</h1><p>Please retry in a moment.</p>',
            },
            {
                id: 2,
                domain: 'preview.frolax.dev',
                verification_token: 'telpora-verify=3d77f0a19c',
                dns_status: 'pending',
                verified_at: null,
                error_page_html: null,
            },
        ],
        tcpPorts: [
            { id: 1, port: 15432, region: 'us-east', label: 'Postgres Dev' },
            { id: 2, port: 16379, region: 'sgp', label: 'Redis Staging' },
        ],
        tokens: [
            {
                id: 1,
                name: 'MacBook Pro Desktop & CLI',
                token_prefix: 'tlp_live_9f8a',
                scopes: ['tunnel:http', 'tunnel:tcp', 'inbox:read', 'inbox:replay'],
                expires_at: null,
                last_used_at: new Date(now - 120_000).toISOString(),
                revoked_at: null,
            },
            {
                id: 2,
                name: 'GitHub Actions Preview',
                token_prefix: 'tlp_live_3c12',
                scopes: ['tunnel:http'],
                expires_at: new Date(now + 86_400_000 * 30).toISOString(),
                last_used_at: new Date(now - 7_200_000).toISOString(),
                revoked_at: null,
            },
        ],
        alerts: [
            {
                id: 1,
                name: 'Engineering Slack',
                channel_type: 'slack',
                destination_preview: 'https://hooks.slack.com/services/T00…/B00…/xxxx',
                events: ['tunnel.disconnected', 'quota.warning_80', 'quota.exceeded'],
                is_enabled: true,
                last_error: null,
                last_triggered_at: new Date(now - 3_600_000 * 6).toISOString(),
            },
            {
                id: 2,
                name: 'DevOps Discord',
                channel_type: 'discord',
                destination_preview: 'https://discord.com/api/webhooks/1122…/yyyy',
                events: ['domain.dns_failed', 'tunnel.disconnected'],
                is_enabled: false,
                last_error: null,
                last_triggered_at: null,
            },
        ],
        inbox: [
            {
                id: 'inb-1',
                reserved_subdomain_id: 1,
                subdomain: 'kitchen',
                method: 'POST',
                path: '/webhooks/stripe',
                query_string: null,
                headers: [
                    ['content-type', 'application/json'],
                    ['stripe-signature', 't=1700000400,v1=offline_capture'],
                ],
                body_utf8: JSON.stringify(
                    { id: 'evt_offline_01', type: 'customer.subscription.updated', status: 'active' },
                    null,
                    2,
                ),
                body_size: 94,
                source_ip: '54.187.174.169',
                status: 'queued',
                replay_attempts: 0,
                last_response_status: null,
                received_at: new Date(now - 900_000).toISOString(),
            },
            {
                id: 'inb-2',
                reserved_subdomain_id: 1,
                subdomain: 'kitchen',
                method: 'POST',
                path: '/webhooks/shopify',
                query_string: 'topic=orders/create',
                headers: [
                    ['content-type', 'application/json'],
                    ['x-shopify-topic', 'orders/create'],
                ],
                body_utf8: JSON.stringify({ id: 9812312, total_price: '129.50', currency: 'USD' }, null, 2),
                body_size: 62,
                source_ip: '23.227.38.65',
                status: 'replayed',
                replay_attempts: 1,
                last_response_status: 200,
                received_at: new Date(now - 2_400_000).toISOString(),
            },
            {
                id: 'inb-3',
                reserved_subdomain_id: 3,
                subdomain: 'api-staging',
                method: 'POST',
                path: '/webhooks/paddle',
                query_string: null,
                headers: [['content-type', 'application/json']],
                body_utf8: JSON.stringify({ event_type: 'transaction.completed', id: 'txn_01' }, null, 2),
                body_size: 58,
                source_ip: '34.232.58.13',
                status: 'failed',
                replay_attempts: 2,
                last_response_status: 500,
                received_at: new Date(now - 5_400_000).toISOString(),
            },
        ],
        decoders: [
            {
                id: 'stripe',
                title: 'Stripe',
                badge_color: '#635bff',
                source: 'builtin',
                is_builtin: true,
                raw_toml: 'id = "stripe"\ntitle = "Stripe"\nbadge_color = "#635bff"\n\n[match]\nheaders_present = ["stripe-signature"]\n',
            },
            {
                id: 'github',
                title: 'GitHub',
                badge_color: '#24292f',
                source: 'builtin',
                is_builtin: true,
                raw_toml: 'id = "github"\ntitle = "GitHub"\nbadge_color = "#24292f"\n\n[match]\nheaders_present = ["x-github-event"]\n',
            },
            {
                id: 'acme-billing',
                title: 'Acme Billing',
                badge_color: '#0ea5e9',
                source: 'custom',
                is_builtin: false,
                raw_toml:
                    'id = "acme-billing"\ntitle = "Acme Billing"\nbadge_color = "#0ea5e9"\n\n[match]\nheaders_present = ["x-acme-signature"]\npath_prefix = "/webhooks"\n',
            },
        ],
        settings: {
            control_url: appConfig.consoleUrl,
            default_region: 'sgp',
            default_domain: appConfig.tunnelDomain,
            inspector_port: appConfig.inspectorPort,
            max_logged_requests: appConfig.maxLoggedRequests,
            has_auth_token: true,
            auth_token_masked: 'tlp_live_9f8a••••••••••••c4e1',
            desktop: {
                auto_install_cli: true,
                launch_at_login: true,
                close_to_tray: true,
                notify_on_5xx: true,
                notify_on_disconnect: true,
                notify_on_inbox_replay: true,
                os_notifications: true,
                theme: 'dark',
                onboarding_completed: true,
                recent_stack_paths: ['/Users/dev/projects/kitchen/telpora.toml'],
                recent_static_folders: [
                    {
                        path: '/Users/dev/projects/marketing-site/dist',
                        name: 'marketing-site/dist',
                        subdomain: 'marketing-preview',
                        domain: null,
                        region: 'eu-west',
                        spa: true,
                        dir_listing: false,
                        basic_auth: null,
                        email_auth: [],
                        last_shared_at_ms: now - 310_000,
                    },
                    {
                        path: '/Users/dev/projects/brand-kit/public',
                        name: 'brand-kit/public',
                        subdomain: 'brand-kit',
                        domain: null,
                        region: 'sgp',
                        spa: false,
                        dir_listing: true,
                        basic_auth: 'team:preview',
                        email_auth: [],
                        last_shared_at_ms: now - 86_400_000,
                    },
                ],
            },
            app_version: '0.1.0-demo',
        },
    };
}

let state: DemoState = createInitialDemoState();

export function resetDemoData(): void {
    state = createInitialDemoState();
}

function demoQrSvg(url: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="180" height="180"><rect width="120" height="120" rx="12" fill="#ffffff"/><rect x="12" y="12" width="28" height="28" rx="4" fill="#111111"/><rect x="18" y="18" width="16" height="16" rx="2" fill="#ffffff"/><rect x="22" y="22" width="8" height="8" fill="#111111"/><rect x="80" y="12" width="28" height="28" rx="4" fill="#111111"/><rect x="86" y="18" width="16" height="16" rx="2" fill="#ffffff"/><rect x="90" y="22" width="8" height="8" fill="#111111"/><rect x="12" y="80" width="28" height="28" rx="4" fill="#111111"/><rect x="18" y="86" width="16" height="16" rx="2" fill="#ffffff"/><rect x="22" y="90" width="8" height="8" fill="#111111"/><rect x="48" y="18" width="8" height="8" fill="#111111"/><rect x="60" y="28" width="10" height="10" fill="#111111"/><rect x="48" y="48" width="24" height="24" rx="4" fill="#111111"/><rect x="54" y="54" width="12" height="12" rx="2" fill="#c7e589"/><rect x="80" y="52" width="10" height="18" fill="#111111"/><rect x="94" y="76" width="14" height="14" fill="#111111"/><rect x="54" y="86" width="18" height="10" fill="#111111"/><title>${url}</title></svg>`;
}

export function handleDemoCommand<T>(cmd: string, args?: Record<string, unknown>): T {
    switch (cmd) {
        // ---- Auth & Usage ----
        case 'auth_whoami':
            return {
                user: { id: 1, name: 'Aarav Rahman', email: 'aarav@frolax.dev' },
                workspace: { id: 1, name: 'Frolax Engineering', slug: 'frolax-eng' },
                plan: {
                    name: 'Pro',
                    slug: 'pro',
                    max_tunnels: 20,
                    max_subdomains: 10,
                    max_custom_domains: 5,
                    max_tcp_ports: 5,
                    monthly_bandwidth_bytes: 100 * 1024 * 1024 * 1024,
                },
                token: {
                    name: 'MacBook Pro Desktop & CLI',
                    scopes: ['tunnel:http', 'tunnel:tcp', 'inbox:read', 'inbox:replay'],
                },
            } as T;
        case 'cloud_usage':
            return {
                active_tunnels: state.tunnels.length,
                max_tunnels: 20,
                reserved_subdomains: state.subdomains.length,
                max_subdomains: 10,
                custom_domains: state.domains.length,
                max_custom_domains: 5,
                tcp_ports: state.tcpPorts.length,
                max_tcp_ports: 5,
                bandwidth_used_bytes: 24.6 * 1024 * 1024 * 1024,
                bandwidth_limit_bytes: 100 * 1024 * 1024 * 1024,
            } as T;
        case 'cloud_announcements_list':
            return {
                announcements: [
                    {
                        id: 101,
                        title: 'Singapore Edge (sgp-02) Upgraded',
                        message:
                            'Low-latency HTTP/2 & WebSocket multiplexing is now live in Singapore with 35% lower handshake overhead.',
                        min_client_version: null,
                        block_below_min_version: false,
                        starts_at: null,
                        ends_at: null,
                        created_at: new Date(Date.now() - 3_600_000 * 4).toISOString(),
                    },
                ],
                default_motd: 'Welcome to Telpora Edge — all regions operational.',
            } as T;
        case 'auth_logout':
            state.settings = { ...state.settings, has_auth_token: false, auth_token_masked: '' };
            return undefined as T;
        case 'auth_start_device_flow': {
            demoDevicePollCount = 0;
            const base = String(args?.controlUrl || state.settings.control_url || appConfig.consoleUrl).replace(
                /\/+$/,
                '',
            );
            return {
                device_code: `demo-dev-${Date.now()}`,
                user_code: 'TLP-8492',
                verification_uri: `${base}/device`,
                verification_uri_complete: `${base}/device?user_code=TLP-8492`,
                expires_in: 600,
                interval: 2,
            } as T;
        }
        case 'auth_poll_device_flow': {
            demoDevicePollCount += 1;
            if (demoDevicePollCount < 2) {
                return { status: 'pending' } as T;
            }
            const base = String(args?.controlUrl || state.settings.control_url || appConfig.consoleUrl).replace(
                /\/+$/,
                '',
            );
            state.settings = {
                ...state.settings,
                control_url: base,
                has_auth_token: true,
                auth_token_masked: 'tlp_live_9f8a••••••••••••c4e1',
            };
            return { status: 'approved', access_token: 'tlp_live_demo_9f8a' } as T;
        }
        case 'auth_set_token': {
            const base = String(args?.controlUrl || state.settings.control_url || appConfig.consoleUrl).replace(
                /\/+$/,
                '',
            );
            state.settings = {
                ...state.settings,
                control_url: base,
                has_auth_token: true,
                auth_token_masked: 'tlp_live_demo••••••••••••9999',
            };
            return { ok: true } as T;
        }
        case 'auth_switch_console_url': {
            const url = String(args?.controlUrl ?? state.settings.control_url);
            state.settings = { ...state.settings, control_url: url, has_auth_token: false, auth_token_masked: '' };
            return state.settings as T;
        }

        // ---- Tunnels & Local Services ----
        case 'tunnels_list':
            return [...state.tunnels] as T;
        case 'cloud_tunnels_list':
            return { tunnels: [] } as T;
        case 'services_discover':
            return [...state.services] as T;
        case 'tunnels_start_http': {
            const req = (args?.req ?? {}) as StartHttpTunnelRequest;
            const sub = req.subdomain?.trim() || `demo-${state.nextId++}`;
            const created: ManagedTunnelSnapshot = {
                id: `demo-t-${state.nextId++}`,
                name: req.name?.trim() || sub,
                kind: 'http',
                status: 'connected',
                region: req.region || state.settings.default_region,
                public_urls: [`https://${sub}.tlpr.cc`],
                local_target: req.target || 'http://127.0.0.1:3000',
                scope_key: `http:${sub}`,
                tunnel_keys: [`http-${sub}-demo`],
                subdomain: sub,
                policy_summary: {
                    basic_auth_enabled: Boolean(req.basic_auth),
                    bearer_token_enabled: Boolean(req.bearer_token),
                    email_auth_count: req.email_auth?.length ?? 0,
                    allow_cidrs: req.allow_ips ?? [],
                    deny_cidrs: req.deny_ips ?? [],
                    allow_presets: req.allow_presets ?? [],
                    verify_webhook: req.verify_webhook ?? null,
                    rate_limit_rpm: req.rate_limit ?? null,
                    max_body_bytes: null,
                    prevent_cors: Boolean(req.prevent_cors),
                    host_header: req.host_header ?? null,
                },
                motd: null,
                last_error: null,
                started_at_ms: Date.now(),
            };
            state.tunnels = [created, ...state.tunnels];
            return created as T;
        }
        case 'tunnels_start_tcp': {
            const req = (args?.req ?? {}) as StartTcpTunnelRequest;
            const port = req.port || 15000 + state.nextId++;
            const created: ManagedTunnelSnapshot = {
                id: `demo-t-${state.nextId++}`,
                name: req.name?.trim() || req.target || `tcp-${port}`,
                kind: 'tcp',
                status: 'connected',
                region: req.region || state.settings.default_region,
                public_urls: [`tcp://us-east.tlpr.cc:${port}`],
                local_target: req.target || '127.0.0.1:5432',
                scope_key: `tcp:${req.target || port}`,
                tunnel_keys: [`tcp-${port}-demo`],
                subdomain: null,
                policy_summary: {
                    basic_auth_enabled: false,
                    bearer_token_enabled: false,
                    email_auth_count: 0,
                    allow_cidrs: req.allow_ips ?? [],
                    deny_cidrs: req.deny_ips ?? [],
                    allow_presets: [],
                    verify_webhook: null,
                    rate_limit_rpm: null,
                    max_body_bytes: null,
                    prevent_cors: false,
                    host_header: null,
                },
                motd: null,
                last_error: null,
                started_at_ms: Date.now(),
            };
            state.tunnels = [created, ...state.tunnels];
            return created as T;
        }
        case 'tunnels_start_static_folder': {
            const req = (args?.req ?? {}) as StartStaticFolderRequest;
            const folderName = req.name?.trim() || req.folder_path.split('/').filter(Boolean).pop() || 'static-site';
            const sub = req.subdomain?.trim() || folderName.toLowerCase().replace(/[^a-z0-9-]/g, '-');
            const created: ManagedTunnelSnapshot = {
                id: `demo-t-${state.nextId++}`,
                name: folderName,
                kind: 'static',
                status: 'connected',
                region: req.region || state.settings.default_region,
                public_urls: [`https://${sub}.tlpr.cc`],
                local_target: req.folder_path,
                scope_key: `static:${sub}`,
                tunnel_keys: [`static-${sub}-demo`],
                subdomain: sub,
                motd: null,
                last_error: null,
                started_at_ms: Date.now(),
            };
            state.tunnels = [created, ...state.tunnels];
            return created as T;
        }
        case 'tunnels_stop': {
            const id = String(args?.id ?? '');
            state.tunnels = state.tunnels.filter((t) => t.id !== id);
            return true as T;
        }
        case 'tunnels_stop_all':
            state.tunnels = [];
            return undefined as T;
        case 'tunnels_qr_svg':
            return demoQrSvg(String(args?.url ?? 'https://kitchen.tlpr.cc')) as T;

        // ---- Inspector ----
        case 'inspector_list':
            return [...state.entries] as T;
        case 'inspector_get': {
            const id = String(args?.id ?? '');
            return (state.entries.find((e) => e.id === id) ?? null) as T;
        }
        case 'inspector_clear': {
            const scope = typeof args?.tunnel === 'string' && args.tunnel.trim() ? args.tunnel.trim() : null;
            if (scope) {
                state.entries = state.entries.filter((e) => e.tunnel_key !== scope && e.scope_key !== scope);
            } else {
                state.entries = [];
            }
            return undefined as T;
        }
        case 'inspector_paused_captures':
            return Array.from(state.pausedScopes) as T;
        case 'inspector_set_capture_paused': {
            const scopeKey = String(args?.scopeKey ?? '');
            const paused = Boolean(args?.paused);
            if (scopeKey) {
                if (paused) state.pausedScopes.add(scopeKey);
                else state.pausedScopes.delete(scopeKey);
            }
            return Array.from(state.pausedScopes) as T;
        }
        case 'inspector_replay': {
            const id = String(args?.id ?? '');
            const orig = state.entries.find((e) => e.id === id) ?? state.entries[0];
            const replayed: TrafficEntry = {
                ...orig,
                id: `demo-replay-${state.nextId++}`,
                parent_entry_id: orig.id,
                status: 200,
                duration_ms: 28,
                started_at_ms: Date.now(),
            };
            state.entries = [replayed, ...state.entries];
            return replayed as T;
        }
        case 'inspector_replay_modified': {
            const payload = (args?.payload ?? {}) as ReplayModifiedPayload;
            const created: TrafficEntry = {
                id: `demo-replay-${state.nextId++}`,
                parent_entry_id: payload.parent_entry_id ?? null,
                tunnel_key: payload.tunnel_key ?? 'http-kitchen-demo01',
                scope_key: payload.scope_key ?? 'http:kitchen',
                public_url: payload.public_url ?? 'https://kitchen.tlpr.cc',
                local_target: payload.local_target ?? 'https://kitchen.test',
                kind: 'http',
                method: payload.method || 'POST',
                path: payload.path || '/',
                query: payload.query ?? null,
                status: 200,
                duration_ms: 34,
                started_at_ms: Date.now(),
                request_headers: payload.headers ?? [],
                request_body: payload.body ?? null,
                request_body_skipped: null,
                response_headers: [['content-type', 'application/json']],
                response_body: '{"replayed":true,"mode":"demo"}',
                response_body_skipped: null,
                webhook: null,
                ws_frames: [],
                sse_events: [],
            };
            state.entries = [created, ...state.entries];
            return created as T;
        }
        case 'inspector_export': {
            const id = String(args?.id ?? '');
            const fmt = String(args?.format ?? 'curl');
            const entry = state.entries.find((e) => e.id === id) ?? state.entries[0];
            const url = `${entry?.public_url ?? 'https://kitchen.tlpr.cc'}${entry?.path ?? '/'}`;
            const body =
                fmt === 'fetch'
                    ? `await fetch("${url}", { method: "${entry?.method ?? 'GET'}" });`
                    : `curl -X ${entry?.method ?? 'GET'} "${url}"`;
            return { content_type: 'text/plain', body } as T;
        }
        case 'inspector_diff': {
            const left = state.entries.find((e) => e.id === args?.leftId) ?? state.entries[0];
            const right = state.entries.find((e) => e.id === args?.rightId) ?? state.entries[1] ?? left;
            const diff: EntryDiffResult = {
                left_id: left.id,
                right_id: right.id,
                left_summary: `${left.method} ${left.path} (${left.status ?? '—'})`,
                right_summary: `${right.method} ${right.path} (${right.status ?? '—'})`,
                status_changed: left.status !== right.status,
                left_status: left.status,
                right_status: right.status,
                request_headers: [
                    { name: 'content-type', kind: 'unchanged', left: 'application/json', right: 'application/json' },
                    { name: 'x-inertia', kind: 'added', left: null, right: 'true' },
                ],
                response_headers: [
                    { name: 'content-type', kind: 'unchanged', left: 'application/json', right: 'application/json' },
                ],
                request_body: [
                    {
                        kind: 'changed',
                        left_line: 1,
                        right_line: 1,
                        left_text: (left.request_body ?? '(empty)').split('\n')[0],
                        right_text: (right.request_body ?? '(empty)').split('\n')[0],
                    },
                ],
                response_body: [
                    {
                        kind: 'changed',
                        left_line: 1,
                        right_line: 1,
                        left_text: (left.response_body ?? '(empty)').split('\n')[0],
                        right_text: (right.response_body ?? '(empty)').split('\n')[0],
                    },
                ],
            };
            return diff as T;
        }

        // ---- Breakpoints & Mocks ----
        case 'breakpoints_list':
            return [...state.breakpoints] as T;
        case 'breakpoints_paused':
            return [...state.paused] as T;
        case 'breakpoints_upsert': {
            const incoming = args?.rule as BreakpointRule;
            const saved: BreakpointRule = {
                ...incoming,
                id: incoming.id || `demo-bp-${state.nextId++}`,
            };
            const idx = state.breakpoints.findIndex((b) => b.id === saved.id);
            if (idx >= 0) state.breakpoints[idx] = saved;
            else state.breakpoints = [saved, ...state.breakpoints];
            return saved as T;
        }
        case 'breakpoints_delete':
            state.breakpoints = state.breakpoints.filter((b) => b.id !== args?.id);
            return true as T;
        case 'breakpoints_resolve':
            state.paused = state.paused.filter((p) => p.id !== args?.pauseId);
            return true as T;
        case 'mocks_list':
            return [...state.mocks] as T;
        case 'mocks_upsert': {
            const incoming = args?.rule as MockRule;
            const saved: MockRule = {
                ...incoming,
                id: incoming.id || `demo-mock-${state.nextId++}`,
            };
            const idx = state.mocks.findIndex((m) => m.id === saved.id);
            if (idx >= 0) state.mocks[idx] = saved;
            else state.mocks = [saved, ...state.mocks];
            return saved as T;
        }
        case 'mocks_delete':
            state.mocks = state.mocks.filter((m) => m.id !== args?.id);
            return true as T;

        // ---- Cloud Resources & Inbox ----
        case 'cloud_subdomains_list':
            return { subdomains: [...state.subdomains] } as T;
        case 'cloud_subdomains_create': {
            const created = {
                id: state.nextId++,
                subdomain: String(args?.subdomain ?? 'new-sub'),
                webhook_inbox_enabled: false,
            };
            state.subdomains = [created, ...state.subdomains];
            return { subdomain: created } as T;
        }
        case 'cloud_subdomains_toggle_inbox': {
            const id = Number(args?.id);
            const enabled = Boolean(args?.enabled);
            state.subdomains = state.subdomains.map((s) =>
                s.id === id ? { ...s, webhook_inbox_enabled: enabled } : s,
            );
            return { ok: true } as T;
        }
        case 'cloud_subdomains_delete':
            state.subdomains = state.subdomains.filter((s) => s.id !== Number(args?.id));
            return { ok: true } as T;

        case 'cloud_domains_list':
            return { domains: [...state.domains] } as T;
        case 'cloud_domains_create': {
            const created = {
                id: state.nextId++,
                domain: String(args?.domain ?? 'app.example.com'),
                verification_token: `telpora-verify=demo${state.nextId}`,
                dns_status: 'pending',
                verified_at: null,
                error_page_html: null,
            };
            state.domains = [created, ...state.domains];
            return { domain: created } as T;
        }
        case 'cloud_domains_verify':
            state.domains = state.domains.map((d) =>
                d.id === Number(args?.id)
                    ? { ...d, dns_status: 'verified', verified_at: new Date().toISOString() }
                    : d,
            );
            return { ok: true } as T;
        case 'cloud_domains_update_error_page':
            state.domains = state.domains.map((d) =>
                d.id === Number(args?.id)
                    ? { ...d, error_page_html: (args?.errorPageHtml as string | null) ?? null }
                    : d,
            );
            return { ok: true } as T;
        case 'cloud_domains_delete':
            state.domains = state.domains.filter((d) => d.id !== Number(args?.id));
            return { ok: true } as T;

        case 'cloud_tcp_ports_list':
            return { ports: [...state.tcpPorts] } as T;
        case 'cloud_tcp_ports_allocate': {
            const created = {
                id: state.nextId++,
                port: 17000 + state.nextId,
                region: String(args?.region || 'us-east'),
                label: (args?.label as string | null) ?? null,
            };
            state.tcpPorts = [created, ...state.tcpPorts];
            return { port: created } as T;
        }
        case 'cloud_tcp_ports_delete':
            state.tcpPorts = state.tcpPorts.filter((p) => p.id !== Number(args?.id));
            return { ok: true } as T;

        case 'cloud_tokens_list':
            return { tokens: [...state.tokens] } as T;
        case 'cloud_tokens_create': {
            const id = state.nextId++;
            const created = {
                id,
                name: String(args?.name ?? 'Demo Token'),
                token_prefix: `tlp_live_d${id}`,
                scopes: (args?.scopes as string[]) ?? ['tunnel:http'],
                expires_at: null,
                last_used_at: null,
                revoked_at: null,
            };
            state.tokens = [created, ...state.tokens];
            return { token: created, plain_text_token: `tlp_live_d${id}_demo_secret_key_value` } as T;
        }
        case 'cloud_tokens_delete':
            state.tokens = state.tokens.filter((t) => t.id !== Number(args?.id));
            return { ok: true } as T;

        case 'cloud_inbox_list': {
            const subId = args?.subdomainId ? Number(args.subdomainId) : null;
            const status = args?.status ? String(args.status) : null;
            const deliveries = state.inbox.filter(
                (d) => (!subId || d.reserved_subdomain_id === subId) && (!status || d.status === status),
            );
            return { deliveries } as T;
        }
        case 'cloud_inbox_get': {
            const found = state.inbox.find((d) => d.id === String(args?.id)) ?? state.inbox[0];
            return { delivery: found } as T;
        }
        case 'cloud_inbox_replay':
            state.inbox = state.inbox.map((d) =>
                d.id === String(args?.id)
                    ? { ...d, status: 'replayed', replay_attempts: d.replay_attempts + 1, last_response_status: 200 }
                    : d,
            );
            return { ok: true } as T;
        case 'cloud_inbox_replay_all': {
            const subId = Number(args?.reservedSubdomainId);
            let count = 0;
            state.inbox = state.inbox.map((d) => {
                if (d.reserved_subdomain_id === subId && d.status !== 'replayed') {
                    count++;
                    return { ...d, status: 'replayed', replay_attempts: d.replay_attempts + 1, last_response_status: 200 };
                }
                return d;
            });
            return { summary: { replayed: count } } as T;
        }
        case 'cloud_inbox_delete':
            state.inbox = state.inbox.filter((d) => d.id !== String(args?.id));
            return { ok: true } as T;

        // ---- Alerts & Regions ----
        case 'cloud_alerts_list':
            return { channels: [...state.alerts] } as T;
        case 'cloud_alerts_create': {
            const payload = (args?.payload ?? {}) as Record<string, unknown>;
            const created = {
                id: state.nextId++,
                name: String(payload.name ?? 'New Channel'),
                channel_type: String(payload.channel_type ?? 'slack'),
                destination_preview: String(payload.webhook_url ?? payload.email ?? 'configured'),
                events: (payload.events as string[]) ?? ['tunnel.disconnected'],
                is_enabled: true,
                last_error: null,
                last_triggered_at: null,
            };
            state.alerts = [created, ...state.alerts];
            return { channel: created } as T;
        }
        case 'cloud_alerts_toggle':
            state.alerts = state.alerts.map((a) =>
                a.id === Number(args?.id) ? { ...a, is_enabled: Boolean(args?.isEnabled) } : a,
            );
            return { ok: true } as T;
        case 'cloud_alerts_test':
            state.alerts = state.alerts.map((a) =>
                a.id === Number(args?.id) ? { ...a, last_triggered_at: new Date().toISOString(), last_error: null } : a,
            );
            return { ok: true, message: 'Demo alert delivered' } as T;
        case 'cloud_alerts_delete':
            state.alerts = state.alerts.filter((a) => a.id !== Number(args?.id));
            return { ok: true } as T;

        case 'regions_probe':
            return {
                default_region: state.settings.default_region,
                selected_region: state.settings.default_region,
                regions: [
                    {
                        info: {
                            id: 'sgp',
                            label: 'Asia Pacific (Singapore)',
                            edge_url: `wss://sgp.${appConfig.appHost}`,
                            ping_url: `https://sgp.${appConfig.appHost}/health`,
                            healthy_nodes: 3,
                            active_tunnels: 42,
                        },
                        rtt_ms: 19,
                    },
                    {
                        info: {
                            id: 'us-east',
                            label: 'US East (Virginia)',
                            edge_url: `wss://us-east.${appConfig.appHost}`,
                            ping_url: `https://us-east.${appConfig.appHost}/health`,
                            healthy_nodes: 4,
                            active_tunnels: 118,
                        },
                        rtt_ms: 48,
                    },
                    {
                        info: {
                            id: 'eu-west',
                            label: 'EU West (Frankfurt)',
                            edge_url: `wss://eu-west.${appConfig.appHost}`,
                            ping_url: `https://eu-west.${appConfig.appHost}/health`,
                            healthy_nodes: 3,
                            active_tunnels: 67,
                        },
                        rtt_ms: 74,
                    },
                    {
                        info: {
                            id: 'ap-northeast',
                            label: 'Asia Pacific (Tokyo)',
                            edge_url: `wss://ap-northeast.${appConfig.appHost}`,
                            ping_url: `https://ap-northeast.${appConfig.appHost}/health`,
                            healthy_nodes: 2,
                            active_tunnels: 29,
                        },
                        rtt_ms: 56,
                    },
                ],
            } as T;

        // ---- Settings, Daemon, CLI, Decoders, Stacks ----
        case 'settings_get':
            return { ...state.settings } as T;
        case 'settings_save': {
            const upd = (args?.update ?? {}) as Record<string, unknown>;
            state.settings = {
                ...state.settings,
                ...(upd.control_url ? { control_url: String(upd.control_url) } : {}),
                ...(upd.default_region ? { default_region: String(upd.default_region) } : {}),
                ...(upd.default_domain !== undefined ? { default_domain: String(upd.default_domain) } : {}),
                ...(upd.inspector_port ? { inspector_port: Number(upd.inspector_port) } : {}),
                ...(upd.max_logged_requests ? { max_logged_requests: Number(upd.max_logged_requests) } : {}),
                ...(upd.desktop ? { desktop: upd.desktop as DesktopSettingsResponse['desktop'] } : {}),
            };
            return { ...state.settings } as T;
        }
        case 'daemon_info':
            return {
                connected: true,
                mode: 'embedded',
                pid: 41820,
                version: '0.1.0-demo',
                uptime_secs: 5420,
                active_tunnels: state.tunnels.length,
                total_tunnels: state.tunnels.length,
                inspector_url: 'http://127.0.0.1:4040',
                socket_path: '~/Library/Application Support/telpora/telporad.sock',
                config_path: '~/Library/Application Support/telpora/config.toml',
                log_path: '~/Library/Application Support/telpora/logs/telporad.log',
            } as T;
        case 'cli_status':
            return (
                state.cliInstalled
                    ? {
                          state: 'installed',
                          link_path: '/usr/local/bin/telpora',
                          target_path: '/Applications/Telpora.app/Contents/MacOS/telpora',
                          in_path: true,
                      }
                    : {
                          state: 'not_installed',
                          bundled_path: '/Applications/Telpora.app/Contents/MacOS/telpora',
                      }
            ) as T;
        case 'cli_install':
            state.cliInstalled = true;
            return handleDemoCommand('cli_status');
        case 'cli_uninstall':
            state.cliInstalled = false;
            return handleDemoCommand('cli_status');
        case 'decoders_list':
            return [...state.decoders] as T;
        case 'decoders_save': {
            const stem = String(args?.fileStem ?? `custom-${state.nextId++}`);
            const rawToml = String(args?.rawToml ?? '');
            const saved: DecoderSummary = {
                id: stem,
                title: stem,
                badge_color: '#0ea5e9',
                source: 'custom',
                is_builtin: false,
                raw_toml: rawToml,
            };
            state.decoders = [saved, ...state.decoders.filter((d) => d.id !== stem)];
            return saved as T;
        }
        case 'decoders_delete':
            state.decoders = state.decoders.filter((d) => d.id !== String(args?.id));
            return true as T;
        case 'decoders_test':
            return {
                provider_id: 'demo-custom',
                title: 'Demo Decoder Match',
                badge_color: '#0ea5e9',
                event_label: 'demo.matched',
                event_id: 'evt_demo_test',
                summary: [['Status', 'Matched in Demo Mode']],
            } as T;
        case 'app_check_update':
            return {
                current_version: '0.1.0-demo',
                latest: null,
                update_available: false,
            } as T;
        case 'stack_load_file': {
            const path = String(args?.path ?? '/Users/dev/projects/kitchen/telpora.toml');
            const cfg =
                demoStackFiles.get(path) ??
                Array.from(demoStackFiles.values())[0] ?? {
                    version: 1,
                    region: 'auto',
                    inspector_port: 4040,
                    tunnels: {},
                };
            state.settings = {
                ...state.settings,
                desktop: {
                    ...state.settings.desktop,
                    recent_stack_paths: [
                        path,
                        ...state.settings.desktop.recent_stack_paths.filter((p) => p !== path),
                    ].slice(0, 8),
                },
            };
            return {
                path,
                config: structuredClone(cfg),
                raw_toml: formatDemoStackToml(cfg),
            } as T;
        }
        case 'stack_save_file': {
            const path = String(args?.path ?? '/Users/dev/projects/kitchen/telpora.toml');
            const cfg = (args?.config as Record<string, unknown>) ?? {
                version: 1,
                region: 'auto',
                inspector_port: 4040,
                tunnels: {},
            };
            demoStackFiles.set(path, structuredClone(cfg));
            state.settings = {
                ...state.settings,
                desktop: {
                    ...state.settings.desktop,
                    recent_stack_paths: [
                        path,
                        ...state.settings.desktop.recent_stack_paths.filter((p) => p !== path),
                    ].slice(0, 8),
                },
            };
            return formatDemoStackToml(cfg) as T;
        }
        case 'stack_format_toml': {
            const cfg = (args?.config as Record<string, unknown>) ?? {};
            return formatDemoStackToml(cfg) as T;
        }
        case 'stack_parse_toml': {
            const existing = Array.from(demoStackFiles.values())[0];
            return structuredClone(
                existing ?? {
                    version: 1,
                    region: 'auto',
                    inspector_port: 4040,
                    tunnels: {},
                },
            ) as T;
        }
        case 'stack_start': {
            const name = String(args?.name ?? 'demo-stack');
            const created: ManagedTunnelSnapshot = {
                id: `demo-stack-${state.nextId++}`,
                name,
                kind: 'stack',
                status: 'connected',
                region: state.settings.default_region,
                public_urls: ['https://kitchen.tlpr.cc', 'tcp://sgp.tlpr.cc:15432'],
                local_target: '2 services (kitchen, postgres)',
                scope_key: `stack:${name}`,
                tunnel_keys: [`stack-${name}-demo`],
                subdomain: 'kitchen',
                motd: null,
                last_error: null,
                started_at_ms: Date.now(),
            };
            state.tunnels = [created, ...state.tunnels];
            return created as T;
        }
        case 'stack_stop':
            state.tunnels = state.tunnels.filter((t) => t.id !== String(args?.id));
            return true as T;

        // ---- AI & MCP Ecosystem (Demo Mode) ----
        case 'ai_config_get':
            return {
                enabled: true,
                provider: 'ollama',
                base_url: 'http://127.0.0.1:11434/v1',
                model: 'llama3.2',
                has_api_key: false,
                mcp_read_only: false,
                mcp_include_secrets: false,
            } as T;
        case 'ai_config_save':
            return {
                ...((args?.update as Record<string, unknown>) ?? {}),
                has_api_key: Boolean((args?.update as Record<string, unknown>)?.api_key),
            } as T;
        case 'ai_test_connection':
            return 'OK (Demo AI Copilot ready)' as T;
        case 'ai_mcp_clients_detect':
            return [
                {
                    id: 'antigravity',
                    name: 'Antigravity',
                    config_path: '~/.gemini/antigravity/mcp_config.json',
                    detected: true,
                    installed: true,
                    snippet: '{\n  "mcpServers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
                },
                {
                    id: 'cursor',
                    name: 'Cursor',
                    config_path: '~/.cursor/mcp.json',
                    detected: true,
                    installed: false,
                    snippet: '{\n  "mcpServers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
                },
                {
                    id: 'claude-code',
                    name: 'Claude Code',
                    config_path: '~/.claude.json',
                    detected: true,
                    installed: false,
                    snippet: '{\n  "mcpServers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
                },
                {
                    id: 'claude-desktop',
                    name: 'Claude Desktop',
                    config_path: '~/Library/Application Support/Claude/claude_desktop_config.json',
                    detected: false,
                    installed: false,
                    snippet: '{\n  "mcpServers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
                },
                {
                    id: 'vscode',
                    name: 'VS Code',
                    config_path: '~/Library/Application Support/Code/User/mcp.json',
                    detected: true,
                    installed: false,
                    snippet: '{\n  "servers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
                },
            ] as T;
        case 'ai_mcp_client_install':
            return {
                id: String(args?.clientId ?? 'cursor'),
                name: String(args?.clientId ?? 'Cursor'),
                config_path: '~/.cursor/mcp.json',
                detected: true,
                installed: true,
                snippet: '{\n  "mcpServers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
            } as T;
        case 'ai_mcp_client_uninstall':
            return {
                id: String(args?.clientId ?? 'cursor'),
                name: String(args?.clientId ?? 'Cursor'),
                config_path: '~/.cursor/mcp.json',
                detected: true,
                installed: false,
                snippet: '{\n  "mcpServers": {\n    "telpora": { "command": "telpora", "args": ["mcp"] }\n  }\n}',
            } as T;
        case 'ai_skill_status':
            return {
                installed: demoSkillInstalled,
                path: '~/.agents/skills/telpora/SKILL.md',
                content: DEMO_AGENT_SKILL_MD,
            } as T;
        case 'ai_install_skill':
            demoSkillInstalled = true;
            return {
                installed: true,
                path: '~/.agents/skills/telpora/SKILL.md',
                content: DEMO_AGENT_SKILL_MD,
            } as T;
        case 'ai_uninstall_skill':
            demoSkillInstalled = false;
            return {
                installed: false,
                path: '~/.agents/skills/telpora/SKILL.md',
                content: DEMO_AGENT_SKILL_MD,
            } as T;
        case 'ai_explain_entry':
            return '### Likely Root Cause\n- Upstream payment gateway timed out after 150ms during `/api/orders/checkout` (`HTTP 500`).\n- `cart_id: cart_992` triggered a synchronous charge call without retry/backoff.\n\n### Concrete Fix Steps\n1. Increase upstream HTTP timeout or move Stripe charge confirmation to a queued job.\n2. Return `202 Accepted` or wrap the gateway call with idempotency key `cart_992`.\n\n### Verify on Replay\nClick **Replay** to re-send this exact checkout payload and confirm `HTTP 200`.' as T;
        case 'ai_generate_mock':
            return {
                id: '',
                name: 'AI Rate Limit 429',
                enabled: true,
                method: 'POST',
                path_pattern: '/api/orders/*',
                tunnel_key: (args?.scopeKey as string | null) ?? null,
                status: 429,
                headers: [
                    ['content-type', 'application/json'],
                    ['retry-after', '30'],
                ],
                body: '{\n  "error": "rate_limited",\n  "message": "Too many requests, retry after 30s"\n}',
                delay_ms: 120,
            } as T;
        case 'ai_generate_decoder':
            return 'id = "custom-ai"\ntitle = "Custom AI Decoder"\nbadge_color = "#0ea5e9"\n\n[match]\npath_prefix = "/webhooks"\n\n[extract]\nevent_label_json_path = "$.type"\nid_json_path = "$.id"\n' as T;
        case 'ai_generate_stack':
            return 'version = 1\nregion = "auto"\ninspector_port = 4040\n\n[tunnels.kitchen]\nkind = "http"\ntarget = "https://kitchen.test"\nsubdomain = "kitchen"\n\n[tunnels.vite]\nkind = "http"\ntarget = "http://127.0.0.1:5173"\nsubdomain = "web-vite"\n' as T;
        default:
            return {} as T;
    }
}
