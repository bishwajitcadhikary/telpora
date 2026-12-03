import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen, type UnlistenFn } from '@tauri-apps/api/event';
import { writeText as tauriWriteClipboard } from '@tauri-apps/plugin-clipboard-manager';
import { open as tauriOpenDialog, save as tauriSaveDialog } from '@tauri-apps/plugin-dialog';
import { openUrl as tauriOpenUrl } from '@tauri-apps/plugin-opener';

import { handleDemoCommand, isDemoMode } from '@/lib/demo-mode';
import type {
    AgentSkillStatus,
    AiCopilotConfig,
    BreakpointResolution,
    BreakpointRule,
    CliInstallStatus,
    CloudAnnouncementsResponse,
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
    McpClientStatus,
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
    if (isDemoMode() || !isTauriRuntime()) {
        return handleDemoCommand<T>(cmd, args);
    }
    return tauriInvoke<T>(cmd, args);
}

export async function subscribeEvent<T>(event: string, cb: (payload: T) => void): Promise<UnlistenFn> {
    if (isDemoMode() || !isTauriRuntime()) {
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
export const cloudAnnouncementsList = () => call<CloudAnnouncementsResponse>('cloud_announcements_list');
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
// AI & MCP Ecosystem
// ---------------------------------------------------------------------------

export const aiConfigGet = () => call<AiCopilotConfig>('ai_config_get');
export const aiConfigSave = (update: {
    enabled: boolean;
    provider: string;
    base_url: string;
    model: string;
    api_key?: string | null;
    clear_api_key?: boolean;
    mcp_read_only?: boolean;
    mcp_include_secrets?: boolean;
}) => call<AiCopilotConfig>('ai_config_save', { update });
export const aiTestConnection = () => call<string>('ai_test_connection');
export const aiMcpClientsDetect = (readOnly?: boolean) =>
    call<McpClientStatus[]>('ai_mcp_clients_detect', { readOnly: readOnly ?? null });
export const aiMcpClientInstall = (clientId: string, readOnly?: boolean) =>
    call<McpClientStatus>('ai_mcp_client_install', { clientId, readOnly: readOnly ?? null });
export const aiMcpClientUninstall = (clientId: string) =>
    call<McpClientStatus>('ai_mcp_client_uninstall', { clientId });
export const aiSkillStatus = (global = true) => call<AgentSkillStatus>('ai_skill_status', { global });
export const aiInstallSkill = (global = true) => call<AgentSkillStatus>('ai_install_skill', { global });
export const aiUninstallSkill = (global = true) => call<AgentSkillStatus>('ai_uninstall_skill', { global });
export const aiExplainEntry = (entryId: string) => call<string>('ai_explain_entry', { entryId });
export const aiGenerateMock = (prompt: string, scopeKey?: string | null) =>
    call<MockRule>('ai_generate_mock', { prompt, scopeKey: scopeKey ?? null });
export const aiGenerateDecoder = (entryId: string) => call<string>('ai_generate_decoder', { entryId });
export const aiGenerateStack = (prompt: string) => call<string>('ai_generate_stack', { prompt });
