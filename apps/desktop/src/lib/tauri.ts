import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen, type UnlistenFn } from '@tauri-apps/api/event';
import { writeText as tauriWriteClipboard } from '@tauri-apps/plugin-clipboard-manager';
import { open as tauriOpenDialog, save as tauriSaveDialog } from '@tauri-apps/plugin-dialog';
import { openUrl as tauriOpenUrl } from '@tauri-apps/plugin-opener';

import type {
    BreakpointResolution,
    BreakpointRule,
    CliInstallStatus,
    DaemonRuntimeInfo,
    DecodedWebhook,
    DecoderSummary,
    DesktopPreferences,
    DesktopSettingsResponse,
    DeviceCodeSession,
    DeviceFlowPollState,
    DiscoveredService,
    EntryDiffResult,
    ExportResult,
    LoadedStack,
    ManagedTunnelSnapshot,
    MockRule,
    PausedRequest,
    ProbedRegionsPayload,
    ProjectConfig,
    ReplayModifiedPayload,
    StartHttpTunnelRequest,
    StartStaticFolderRequest,
    StartTcpTunnelRequest,
    TrafficEntry,
    UpdateCheckResult,
} from '@/lib/types';

export function isTauriRuntime(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    if (!isTauriRuntime()) {
        return mockFallback<T>(cmd, args);
    }
    return tauriInvoke<T>(cmd, args);
}

export async function subscribeEvent<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
    if (!isTauriRuntime()) {
        return () => {};
    }
    return tauriListen<T>(event, (e) => cb(e.payload));
}

export async function copyToClipboard(text: string): Promise<void> {
    if (isTauriRuntime()) {
        await tauriWriteClipboard(text);
        return;
    }
    if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
    }
}

export async function openExternalUrl(url: string): Promise<void> {
    if (isTauriRuntime()) {
        await tauriOpenUrl(url);
        return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
}

export async function pickFolderDialog(title = 'Select Folder to Share'): Promise<string | null> {
    if (!isTauriRuntime()) {
        return window.prompt(title) || null;
    }
    const selected = await tauriOpenDialog({ directory: true, multiple: false, title });
    return typeof selected === 'string' ? selected : null;
}

export async function pickTomlFileDialog(title = 'Open telpora.toml'): Promise<string | null> {
    if (!isTauriRuntime()) {
        return window.prompt(title, './telpora.toml') || null;
    }
    const selected = await tauriOpenDialog({
        directory: false,
        multiple: false,
        title,
        filters: [{ name: 'TOML', extensions: ['toml'] }],
    });
    return typeof selected === 'string' ? selected : null;
}

export async function saveTomlFileDialog(defaultPath = 'telpora.toml'): Promise<string | null> {
    if (!isTauriRuntime()) {
        return window.prompt('Save telpora.toml path', defaultPath) || null;
    }
    return tauriSaveDialog({
        title: 'Save telpora.toml',
        defaultPath,
        filters: [{ name: 'TOML', extensions: ['toml'] }],
    });
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const authWhoami = () => call<Record<string, unknown>>('auth_whoami');
export const authStartDeviceFlow = (controlUrl?: string) =>
    call<DeviceCodeSession>('auth_start_device_flow', { controlUrl: controlUrl ?? null });
export const authPollDeviceFlow = (deviceCode: string, controlUrl?: string) =>
    call<DeviceFlowPollState>('auth_poll_device_flow', { deviceCode, controlUrl: controlUrl ?? null });
export const authSetToken = (token: string, controlUrl?: string) =>
    call<Record<string, unknown>>('auth_set_token', { token, controlUrl: controlUrl ?? null });
export const authLogout = () => call<void>('auth_logout');
export const authSwitchConsoleUrl = (controlUrl: string) =>
    call<DesktopSettingsResponse>('auth_switch_console_url', { controlUrl });

// ---------------------------------------------------------------------------
// Tunnels & Local Service Discovery
// ---------------------------------------------------------------------------

export const tunnelsList = () => call<ManagedTunnelSnapshot[]>('tunnels_list');
export const tunnelsStartHttp = (req: StartHttpTunnelRequest) =>
    call<ManagedTunnelSnapshot>('tunnels_start_http', { req });
export const tunnelsStartTcp = (req: StartTcpTunnelRequest) =>
    call<ManagedTunnelSnapshot>('tunnels_start_tcp', { req });
export const tunnelsStartStaticFolder = (req: StartStaticFolderRequest) =>
    call<ManagedTunnelSnapshot>('tunnels_start_static_folder', { req });
export const tunnelsStop = (id: string) => call<boolean>('tunnels_stop', { id });
export const tunnelsStopAll = () => call<void>('tunnels_stop_all');
export const tunnelsQrSvg = (url: string) => call<string>('tunnels_qr_svg', { url });
export const servicesDiscover = (extraDirs?: string[]) =>
    call<DiscoveredService[]>('services_discover', { extraDirs: extraDirs ?? null });

// ---------------------------------------------------------------------------
// Inspector, Replay, Export, Diff, Breakpoints & Mocks
// ---------------------------------------------------------------------------

export const inspectorList = (filters?: {
    q?: string;
    method?: string;
    status?: string;
    kind?: string;
    tunnel?: string;
}) =>
    call<TrafficEntry[]>('inspector_list', {
        q: filters?.q || null,
        method: filters?.method || null,
        status: filters?.status || null,
        kind: filters?.kind || null,
        tunnel: filters?.tunnel || null,
    });
export const inspectorGet = (id: string) => call<TrafficEntry | null>('inspector_get', { id });
export const inspectorClear = (tunnel?: string | null) =>
    call<void>('inspector_clear', { tunnel: tunnel ?? null });
export const inspectorPausedCaptures = () => call<string[]>('inspector_paused_captures');
export const inspectorSetCapturePaused = (scopeKey: string, paused: boolean) =>
    call<string[]>('inspector_set_capture_paused', { scopeKey, paused });
export const inspectorReplay = (id: string) => call<TrafficEntry>('inspector_replay', { id });
export const inspectorReplayModified = (payload: ReplayModifiedPayload) =>
    call<TrafficEntry>('inspector_replay_modified', { payload });
export const inspectorExport = (id: string, format: string) =>
    call<ExportResult>('inspector_export', { id, format });
export const inspectorDiff = (leftId: string, rightId: string) =>
    call<EntryDiffResult>('inspector_diff', { leftId, rightId });

export const breakpointsList = () => call<BreakpointRule[]>('breakpoints_list');
export const breakpointsPaused = () => call<PausedRequest[]>('breakpoints_paused');
export const breakpointsUpsert = (rule: BreakpointRule) => call<BreakpointRule>('breakpoints_upsert', { rule });
export const breakpointsDelete = (id: string) => call<boolean>('breakpoints_delete', { id });
export const breakpointsResolve = (pauseId: string, resolution: BreakpointResolution) =>
    call<boolean>('breakpoints_resolve', { pauseId, resolution });

export const mocksList = () => call<MockRule[]>('mocks_list');
export const mocksUpsert = (rule: MockRule) => call<MockRule>('mocks_upsert', { rule });
export const mocksDelete = (id: string) => call<boolean>('mocks_delete', { id });

// ---------------------------------------------------------------------------
// Stacks (telpora.toml)
// ---------------------------------------------------------------------------

export const stackLoadFile = (path: string) => call<LoadedStack>('stack_load_file', { path });
export const stackSaveFile = (path: string, config: ProjectConfig) =>
    call<string>('stack_save_file', { path, config });
export const stackParseToml = (rawToml: string) => call<ProjectConfig>('stack_parse_toml', { rawToml });
export const stackFormatToml = (config: ProjectConfig) => call<string>('stack_format_toml', { config });
export const stackStart = (name: string, config: ProjectConfig) =>
    call<ManagedTunnelSnapshot>('stack_start', { name, config });
export const stackStop = (id: string) => call<boolean>('stack_stop', { id });

// ---------------------------------------------------------------------------
// Cloud Resources & Regions
// ---------------------------------------------------------------------------

export const cloudUsage = () => call<Record<string, unknown>>('cloud_usage');
export const cloudTunnelsList = () => call<{ tunnels?: Record<string, unknown>[] }>('cloud_tunnels_list');
export const cloudTunnelDisconnect = (id: string) => call<Record<string, unknown>>('cloud_tunnel_disconnect', { id });
export const cloudSubdomainsList = () => call<Record<string, unknown>>('cloud_subdomains_list');
export const cloudSubdomainsCreate = (subdomain: string) =>
    call<Record<string, unknown>>('cloud_subdomains_create', { subdomain });
export const cloudSubdomainsToggleInbox = (id: number, enabled: boolean) =>
    call<Record<string, unknown>>('cloud_subdomains_toggle_inbox', { id, enabled });
export const cloudSubdomainsDelete = (id: number) =>
    call<Record<string, unknown>>('cloud_subdomains_delete', { id });

export const cloudDomainsList = () => call<Record<string, unknown>>('cloud_domains_list');
export const cloudDomainsCreate = (domain: string) =>
    call<Record<string, unknown>>('cloud_domains_create', { domain });
export const cloudDomainsUpdateErrorPage = (id: number, errorPageHtml: string | null) =>
    call<Record<string, unknown>>('cloud_domains_update_error_page', { id, errorPageHtml });
export const cloudDomainsVerify = (id: number) => call<Record<string, unknown>>('cloud_domains_verify', { id });
export const cloudDomainsDelete = (id: number) => call<Record<string, unknown>>('cloud_domains_delete', { id });

export const cloudTcpPortsList = () => call<Record<string, unknown>>('cloud_tcp_ports_list');
export const cloudTcpPortsAllocate = (region?: string | null, label?: string | null) =>
    call<Record<string, unknown>>('cloud_tcp_ports_allocate', { region: region ?? null, label: label ?? null });
export const cloudTcpPortsDelete = (id: number) => call<Record<string, unknown>>('cloud_tcp_ports_delete', { id });

export const cloudInboxList = (subdomainId?: number | null, status?: string | null) =>
    call<Record<string, unknown>>('cloud_inbox_list', {
        subdomainId: subdomainId ?? null,
        status: status ?? null,
    });
export const cloudInboxGet = (id: string) => call<Record<string, unknown>>('cloud_inbox_get', { id });
export const cloudInboxReplay = (id: string) => call<Record<string, unknown>>('cloud_inbox_replay', { id });
export const cloudInboxReplayAll = (reservedSubdomainId: number) =>
    call<Record<string, unknown>>('cloud_inbox_replay_all', { reservedSubdomainId });
export const cloudInboxDelete = (id: string) => call<Record<string, unknown>>('cloud_inbox_delete', { id });

export const cloudTokensList = () => call<Record<string, unknown>>('cloud_tokens_list');
export const cloudTokensCreate = (
    name: string,
    scopes: string[],
    expiresInDays?: number | null,
    allowedSubdomains?: string | null,
) =>
    call<Record<string, unknown>>('cloud_tokens_create', {
        name,
        scopes,
        expiresInDays: expiresInDays ?? null,
        allowedSubdomains: allowedSubdomains ?? null,
    });
export const cloudTokensDelete = (id: number) => call<Record<string, unknown>>('cloud_tokens_delete', { id });

export const cloudAlertsList = () => call<Record<string, unknown>>('cloud_alerts_list');
export const cloudAlertsCreate = (payload: Record<string, unknown>) =>
    call<Record<string, unknown>>('cloud_alerts_create', { payload });
export const cloudAlertsToggle = (id: number, isEnabled: boolean) =>
    call<Record<string, unknown>>('cloud_alerts_toggle', { id, isEnabled });
export const cloudAlertsTest = (id: number) => call<Record<string, unknown>>('cloud_alerts_test', { id });
export const cloudAlertsDelete = (id: number) => call<Record<string, unknown>>('cloud_alerts_delete', { id });

export const regionsProbe = () => call<ProbedRegionsPayload>('regions_probe');

// ---------------------------------------------------------------------------
// Settings, CLI Auto-Installer, Decoders, Updater & Windows
// ---------------------------------------------------------------------------

export const settingsGet = () => call<DesktopSettingsResponse>('settings_get');
export const daemonInfo = () => call<DaemonRuntimeInfo>('daemon_info');
export const settingsSave = (update: {
    control_url?: string;
    default_region?: string;
    default_domain?: string;
    inspector_port?: number;
    max_logged_requests?: number;
    desktop?: DesktopPreferences;
}) => call<DesktopSettingsResponse>('settings_save', { update });

export const cliStatus = () => call<CliInstallStatus>('cli_status');
export const cliInstall = () => call<CliInstallStatus>('cli_install');
export const cliUninstall = () => call<CliInstallStatus>('cli_uninstall');

export const decodersList = () => call<DecoderSummary[]>('decoders_list');
export const decodersSave = (fileStem: string, rawToml: string) =>
    call<DecoderSummary>('decoders_save', { fileStem, rawToml });
export const decodersDelete = (id: string) => call<boolean>('decoders_delete', { id });
export const decodersTest = (params: {
    rawToml: string;
    entryId?: string | null;
    path?: string | null;
    headers?: [string, string][] | null;
    body?: string | null;
}) =>
    call<DecodedWebhook | null>('decoders_test', {
        rawToml: params.rawToml,
        entryId: params.entryId ?? null,
        path: params.path ?? null,
        headers: params.headers ?? null,
        body: params.body ?? null,
    });

export const appCheckUpdate = () => call<UpdateCheckResult>('app_check_update');
export const windowOpenWorkbench = () => call<void>('window_open_workbench');
export const windowHideTray = () => call<void>('window_hide_tray');

// ---------------------------------------------------------------------------
// Graceful browser preview fallback (only active outside Tauri webview)
// ---------------------------------------------------------------------------

const previewState = {
    pausedScopes: new Set<string>(),
    tunnels: [
        {
            id: 'preview-t-kitchen',
            name: 'kitchen.test',
            kind: 'http',
            status: 'connected',
            region: 'sgp',
            public_urls: ['https://kitchen.tpl.qd.je'],
            local_target: 'https://kitchen.test',
            scope_key: 'http:kitchen',
            tunnel_keys: ['http-kitchen-a1b2c3'],
            subdomain: 'kitchen',
            policy_summary: {
                basic_auth_enabled: false,
                bearer_token_enabled: false,
                email_auth_count: 0,
                allow_cidrs: [],
                deny_cidrs: [],
                allow_presets: ['stripe'],
                verify_webhook: 'stripe',
                rate_limit_rpm: 120,
                max_body_bytes: 10485760,
                prevent_cors: true,
                host_header: 'kitchen.test',
            },
            motd: null,
            last_error: null,
            started_at_ms: Date.now() - 845_000,
        },
        {
            id: 'preview-t-vite',
            name: 'web-vite',
            kind: 'http',
            status: 'connected',
            region: 'us-east',
            public_urls: ['https://web-vite.tpl.qd.je'],
            local_target: 'http://127.0.0.1:5173',
            scope_key: 'http:web-vite',
            tunnel_keys: ['http-web-vite-d4e5f6'],
            subdomain: 'web-vite',
            policy_summary: {
                basic_auth_enabled: true,
                bearer_token_enabled: false,
                email_auth_count: 1,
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
            started_at_ms: Date.now() - 320_000,
        },
        {
            id: 'preview-t-pg',
            name: 'postgres-dev',
            kind: 'tcp',
            status: 'connected',
            region: 'us-east',
            public_urls: ['tcp://us-east.tpl.qd.je:15432'],
            local_target: '127.0.0.1:5432',
            scope_key: 'tcp:127.0.0.1:5432',
            tunnel_keys: ['tcp-pg-9f8e7d'],
            subdomain: null,
            policy_summary: {
                basic_auth_enabled: false,
                bearer_token_enabled: false,
                email_auth_count: 0,
                allow_cidrs: ['10.0.0.0/8', '203.0.113.42/32'],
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
            started_at_ms: Date.now() - 1_920_000,
        },
    ] as ManagedTunnelSnapshot[],
    entries: [
        {
            id: 'preview-1',
            tunnel_key: 'http-kitchen-a1b2c3',
            scope_key: 'http:kitchen',
            public_url: 'https://kitchen.tpl.qd.je',
            local_target: 'https://kitchen.test',
            kind: 'http',
            method: 'POST',
            path: '/webhooks/stripe',
            query: 'env=staging',
            status: 200,
            started_at_ms: Date.now() - 42_000,
            duration_ms: 48,
            request_headers: [
                ['content-type', 'application/json'],
                ['stripe-signature', 't=1700000000,v1=demo'],
            ],
            response_headers: [['content-type', 'application/json']],
            request_body: '{"id":"evt_1","type":"invoice.paid","amount":4900,"currency":"usd"}',
            response_body: '{"received":true,"processed_at":"2026-12-03T15:00:00Z"}',
            request_body_skipped: null,
            response_body_skipped: null,
            webhook: {
                provider_id: 'stripe',
                title: 'Stripe',
                badge_color: '#635bff',
                event_label: 'invoice.paid',
                event_id: 'evt_1',
                summary: [['Amount', '$49.00']],
            },
            ws_frames: [],
            sse_events: [],
            parent_entry_id: null,
        },
        {
            id: 'preview-3',
            tunnel_key: 'http-kitchen-a1b2c3',
            scope_key: 'http:kitchen',
            public_url: 'https://kitchen.tpl.qd.je',
            local_target: 'https://kitchen.test',
            kind: 'http',
            method: 'POST',
            path: '/api/orders/checkout',
            query: null,
            status: 500,
            started_at_ms: Date.now() - 25_000,
            duration_ms: 142,
            request_headers: [['content-type', 'application/json']],
            response_headers: [['content-type', 'application/json']],
            request_body: '{"cart_id":"c_99","coupon":"SAVE20"}',
            response_body: '{"error":"Payment gateway timeout"}',
            request_body_skipped: null,
            response_body_skipped: null,
            webhook: null,
            ws_frames: [],
            sse_events: [],
            parent_entry_id: null,
        },
        {
            id: 'preview-2',
            tunnel_key: 'http-web-vite-d4e5f6',
            scope_key: 'http:web-vite',
            public_url: 'https://web-vite.tpl.qd.je',
            local_target: 'http://127.0.0.1:5173',
            kind: 'http',
            method: 'GET',
            path: '/assets/app.bundle.js',
            query: null,
            status: 200,
            started_at_ms: Date.now() - 18_000,
            duration_ms: 12,
            request_headers: [['accept', '*/*']],
            response_headers: [['content-type', 'application/javascript']],
            request_body: null,
            response_body: 'export const version = "1.0.0";\nconsole.log("Telpora preview");',
            request_body_skipped: null,
            response_body_skipped: null,
            webhook: null,
            ws_frames: [],
            sse_events: [],
            parent_entry_id: null,
        },
    ] as TrafficEntry[],
    breakpoints: [
        {
            id: 'bp-kitchen-1',
            name: 'Pause Stripe webhooks',
            enabled: true,
            method: 'POST',
            path_pattern: '/webhooks/*',
            tunnel_key: 'http:kitchen',
        },
        {
            id: 'bp-global-1',
            name: 'Global admin audit',
            enabled: false,
            method: 'DELETE',
            path_pattern: '/api/admin/*',
            tunnel_key: null,
        },
    ] as BreakpointRule[],
    paused: [
        {
            id: 'pause-1',
            rule_id: 'bp-kitchen-1',
            rule_name: 'Pause Stripe webhooks',
            tunnel_key: 'http-kitchen-a1b2c3',
            scope_key: 'http:kitchen',
            public_url: 'https://kitchen.tpl.qd.je',
            method: 'POST',
            path: '/webhooks/stripe',
            query: 'retry=1',
            headers: [
                ['content-type', 'application/json'],
                ['stripe-signature', 't=1700000123,v1=demo2'],
            ],
            body: '{\n  "id": "evt_paused_1",\n  "type": "checkout.session.completed"\n}',
            paused_at_ms: Date.now() - 9_000,
        },
    ] as PausedRequest[],
    mocks: [
        {
            id: 'mock-kitchen-1',
            name: 'Mock health check',
            enabled: true,
            method: 'GET',
            path_pattern: '/api/health',
            tunnel_key: 'http:kitchen',
            status: 200,
            headers: [['content-type', 'application/json']],
            body: '{"ok":true,"source":"kitchen-mock"}',
            delay_ms: 0,
        },
        {
            id: 'mock-global-1',
            name: 'Global maintenance stub',
            enabled: false,
            method: null,
            path_pattern: '/maintenance',
            tunnel_key: null,
            status: 503,
            headers: [['content-type', 'application/json']],
            body: '{"maintenance":true}',
            delay_ms: 0,
        },
    ] as MockRule[],
};

function mockFallback<T>(cmd: string, args?: Record<string, unknown>): T {
    if (cmd === 'inspector_clear') {
        const scope = typeof args?.tunnel === 'string' && args.tunnel.trim() ? args.tunnel.trim() : null;
        if (scope) {
            previewState.entries = previewState.entries.filter(
                (e) => e.tunnel_key !== scope && e.scope_key !== scope,
            );
        } else {
            previewState.entries = [];
        }
        return undefined as T;
    }
    if (cmd === 'inspector_paused_captures') {
        return Array.from(previewState.pausedScopes) as T;
    }
    if (cmd === 'inspector_set_capture_paused') {
        const scopeKey = String(args?.scopeKey ?? '');
        const paused = Boolean(args?.paused);
        if (scopeKey) {
            if (paused) previewState.pausedScopes.add(scopeKey);
            else previewState.pausedScopes.delete(scopeKey);
        }
        return Array.from(previewState.pausedScopes) as T;
    }
    if (cmd === 'breakpoints_upsert' && args?.rule) {
        const rule = args.rule as BreakpointRule;
        const idx = previewState.breakpoints.findIndex((b) => b.id === rule.id);
        if (idx >= 0) previewState.breakpoints[idx] = rule;
        else previewState.breakpoints = [rule, ...previewState.breakpoints];
        return rule as T;
    }
    if (cmd === 'breakpoints_delete' && args?.id) {
        previewState.breakpoints = previewState.breakpoints.filter((b) => b.id !== args.id);
        return true as T;
    }
    if (cmd === 'breakpoints_resolve' && args?.pauseId) {
        previewState.paused = previewState.paused.filter((p) => p.id !== args.pauseId);
        return true as T;
    }
    if (cmd === 'mocks_upsert' && args?.rule) {
        const rule = args.rule as MockRule;
        const idx = previewState.mocks.findIndex((m) => m.id === rule.id);
        if (idx >= 0) previewState.mocks[idx] = rule;
        else previewState.mocks = [rule, ...previewState.mocks];
        return rule as T;
    }
    if (cmd === 'mocks_delete' && args?.id) {
        previewState.mocks = previewState.mocks.filter((m) => m.id !== args.id);
        return true as T;
    }

    const empty: Record<string, unknown> = {
        tunnels_list: previewState.tunnels,
        services_discover: [
            {
                id: 'port-8000',
                name: 'localhost:8000',
                source: 'port',
                protocol: 'http',
                target: 'http://127.0.0.1:8000',
                suggested_subdomain: 'api-dev',
                detail: 'Laravel / Python (:8000)',
            },
            {
                id: 'port-5173',
                name: 'localhost:5173',
                source: 'vite',
                protocol: 'http',
                target: 'http://127.0.0.1:5173',
                suggested_subdomain: 'web-vite',
                detail: 'Vite Dev Server (:5173)',
            },
        ],
        inspector_list: previewState.entries,
        inspector_diff: {
            left_id: 'preview-1',
            right_id: 'preview-2',
            left_summary: 'POST /webhooks/stripe (200)',
            right_summary: 'GET /assets/app.bundle.js (200)',
            status_changed: false,
            left_status: 200,
            right_status: 200,
            request_headers: [
                { name: 'content-type', kind: 'removed', left: 'application/json', right: null },
                { name: 'accept', kind: 'added', left: null, right: '*/*' },
            ],
            response_headers: [
                { name: 'content-type', kind: 'changed', left: 'application/json', right: 'application/javascript' },
            ],
            request_body: [
                { kind: 'removed', left_line: 1, right_line: null, left_text: '{"id":"evt_1","type":"invoice.paid"}', right_text: null },
            ],
            response_body: [
                { kind: 'changed', left_line: 1, right_line: 1, left_text: '{"received":true}', right_text: 'export const version = "1.0.0";' },
            ],
        },
        breakpoints_list: previewState.breakpoints,
        breakpoints_paused: previewState.paused,
        mocks_list: previewState.mocks,
        decoders_list: [],
        cli_status: { state: 'bundled_missing' },
        settings_get: {
            control_url: 'https://telpora.io',
            default_region: 'auto',
            default_domain: '',
            inspector_port: 4040,
            max_logged_requests: 500,
            has_auth_token: false,
            auth_token_masked: '',
            desktop: {
                auto_install_cli: true,
                launch_at_login: false,
                close_to_tray: true,
                notify_on_5xx: true,
                notify_on_disconnect: true,
                notify_on_inbox_replay: true,
                os_notifications: true,
                theme: 'system',
                recent_stack_paths: [],
                recent_static_folders: [
                    {
                        path: '/Users/dev/projects/marketing-site/dist',
                        name: 'marketing-site/dist',
                        subdomain: 'marketing-preview',
                        domain: null,
                        region: 'auto',
                        spa: true,
                        dir_listing: false,
                        basic_auth: null,
                        email_auth: [],
                        last_shared_at_ms: Date.now() - 3600_000,
                    },
                ],
            },
            app_version: '0.1.0',
        },
        daemon_info: {
            connected: true,
            mode: 'embedded',
            pid: 41820,
            version: '0.1.0',
            uptime_secs: 4280,
            active_tunnels: 0,
            total_tunnels: 0,
            inspector_url: 'http://127.0.0.1:4040',
            socket_path: '~/Library/Application Support/telpora/telporad.sock',
            config_path: '~/Library/Application Support/telpora/config.toml',
            log_path: '~/Library/Application Support/telpora/logs/telporad.log',
        },
        regions_probe: {
            default_region: 'us-east',
            selected_region: 'auto',
            regions: [
                {
                    info: {
                        id: 'us-east',
                        label: 'US East (Virginia)',
                        edge_url: 'wss://us-east.telpora.io',
                        ping_url: 'https://us-east.telpora.io/health',
                        healthy_nodes: 3,
                        active_tunnels: 18,
                    },
                    rtt_ms: 14,
                },
                {
                    info: {
                        id: 'eu-west',
                        label: 'EU West (Frankfurt)',
                        edge_url: 'wss://eu-west.telpora.io',
                        ping_url: 'https://eu-west.telpora.io/health',
                        healthy_nodes: 2,
                        active_tunnels: 9,
                    },
                    rtt_ms: 38,
                },
                {
                    info: {
                        id: 'ap-south',
                        label: 'Asia Pacific (Singapore)',
                        edge_url: 'wss://ap-south.telpora.io',
                        ping_url: 'https://ap-south.telpora.io/health',
                        healthy_nodes: 2,
                        active_tunnels: 11,
                    },
                    rtt_ms: 52,
                },
            ],
        },
        app_check_update: {
            current_version: '0.1.0',
            latest: null,
            update_available: false,
        },
        cloud_subdomains_list: { subdomains: [] },
        cloud_domains_list: { domains: [] },
        cloud_tcp_ports_list: { ports: [] },
        cloud_inbox_list: { deliveries: [] },
        cloud_tokens_list: { tokens: [] },
        cloud_alerts_list: { channels: [] },
        stack_format_toml: `version = 1\nregion = "auto"\ninspector_port = 4040\n\n[tunnels.app]\nkind = "http"\ntarget = "http://127.0.0.1:8000"\nsubdomain = "my-app"\nreplay_inbox = true\n`,
    };
    return (empty[cmd] ?? {}) as T;
}
