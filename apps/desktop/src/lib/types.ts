export interface TunnelPolicySummary {
    basic_auth_enabled: boolean;
    bearer_token_enabled: boolean;
    email_auth_count: number;
    allow_cidrs: string[];
    deny_cidrs: string[];
    allow_presets: string[];
    verify_webhook: string | null;
    rate_limit_rpm: number | null;
    max_body_bytes: number | null;
    prevent_cors: boolean;
    host_header: string | null;
}

export interface ManagedTunnelSnapshot {
    id: string;
    name: string;
    kind: 'http' | 'tcp' | 'static' | 'stack' | 'cli' | 'cli-tcp' | string;
    status: 'connecting' | 'connected' | 'reconnecting' | 'error' | 'stopped' | string;
    region: string;
    public_urls: string[];
    local_target: string;
    scope_key?: string;
    tunnel_keys?: string[];
    subdomain?: string | null;
    policy_summary?: TunnelPolicySummary;
    motd: string | null;
    last_error: string | null;
    started_at_ms: number;
}

export interface TunnelScopeContext {
    tunnelId: string;
    scopeKey: string;
    tunnelKeys: string[];
    label: string;
    publicUrl?: string;
    localTarget?: string;
}

export type TunnelDetailTab = 'inspector' | 'intercept' | 'policies' | 'inbox' | 'overview';

export interface DiscoveredService {
    id: string;
    name: string;
    source: 'herd' | 'docker' | 'vite' | 'port' | string;
    protocol: 'http' | 'tcp' | string;
    target: string;
    suggested_subdomain: string | null;
    detail: string;
}

export interface StartHttpTunnelRequest {
    name?: string | null;
    target: string;
    subdomain?: string | null;
    domain?: string | null;
    region?: string | null;
    routes?: [string, string][];
    host_header?: string | null;
    request_headers?: string[];
    response_headers?: string[];
    prevent_cors?: boolean;
    replay_inbox?: boolean;
    basic_auth?: string | null;
    bearer_token?: string | null;
    email_auth?: string[];
    allow_ips?: string[];
    deny_ips?: string[];
    allow_presets?: string[];
    verify_webhook?: string | null;
    rate_limit?: number | null;
    max_body?: string | null;
}

export interface StartTcpTunnelRequest {
    name?: string | null;
    target: string;
    port?: number | null;
    region?: string | null;
    allow_ips?: string[];
    deny_ips?: string[];
}

export interface StartStaticFolderRequest {
    name?: string | null;
    folder_path: string;
    subdomain?: string | null;
    domain?: string | null;
    region?: string | null;
    spa?: boolean;
    dir_listing?: boolean;
    basic_auth?: string | null;
    email_auth?: string[];
}

export type {
    DecodedWebhook,
    SseEvent as SseEventRecord,
    TrafficEntry,
    TrafficKind,
    WsFrame as WsFrameRecord,
} from '@telpora/shared/inspector-types';

export interface ReplayModifiedPayload {
    parent_entry_id?: string | null;
    tunnel_key?: string | null;
    scope_key?: string | null;
    local_target?: string | null;
    public_url?: string | null;
    method: string;
    path: string;
    query?: string | null;
    headers: [string, string][];
    body?: string | null;
}

export interface ExportResult {
    content_type: string;
    body: string;
}

export type DiffChangeKind = 'unchanged' | 'added' | 'removed' | 'changed';

export interface HeaderDiffRow {
    name: string;
    kind: DiffChangeKind;
    left: string | null;
    right: string | null;
}

export interface LineDiffRow {
    kind: DiffChangeKind;
    left_line: number | null;
    right_line: number | null;
    left_text: string | null;
    right_text: string | null;
}

export interface EntryDiffResult {
    left_id: string;
    right_id: string;
    left_summary: string;
    right_summary: string;
    status_changed: boolean;
    left_status: number | null;
    right_status: number | null;
    request_headers: HeaderDiffRow[];
    response_headers: HeaderDiffRow[];
    request_body: LineDiffRow[];
    response_body: LineDiffRow[];
}

export interface BreakpointRule {
    id: string;
    name: string;
    enabled: boolean;
    method: string | null;
    path_pattern: string;
    tunnel_key: string | null;
}

export interface PausedRequest {
    id: string;
    rule_id: string;
    rule_name: string;
    tunnel_key: string;
    scope_key?: string;
    public_url: string;
    method: string;
    path: string;
    query: string | null;
    headers: [string, string][];
    body: string;
    paused_at_ms: number;
}

export type BreakpointResolution =
    | {
          action: 'forward';
          method: string;
          path: string;
          query: string | null;
          headers: [string, string][];
          body: string;
      }
    | {
          action: 'mock_response';
          status: number;
          headers: [string, string][];
          body: string;
      }
    | {
          action: 'abort';
          status: number;
          message: string;
      };

export interface MockRule {
    id: string;
    name: string;
    enabled: boolean;
    method: string | null;
    path_pattern: string;
    tunnel_key: string | null;
    status: number;
    headers: [string, string][];
    body: string;
    delay_ms: number;
}

export interface ProjectPathRoute {
    prefix: string;
    target: string;
}

export interface ProjectTunnelHeaders {
    request_set: Record<string, string>;
    response_set: Record<string, string>;
}

export interface ProjectTunnelPolicy {
    allow_cidrs: string[];
    deny_cidrs: string[];
    allow_presets: string[];
    basic_auth: string | null;
    bearer_token: string | null;
    email_auth: string[];
    verify_webhook: string | null;
    rate_limit_rpm: number | null;
    max_payload_bytes: number | null;
}

export interface ProjectTunnelConfig {
    kind: string;
    target: string;
    subdomain: string | null;
    domain: string | null;
    port: number | null;
    host_header: string | null;
    prevent_cors: boolean;
    spa: boolean;
    dir_listing: boolean;
    replay_inbox: boolean;
    vite: boolean;
    routes: ProjectPathRoute[];
    headers: ProjectTunnelHeaders;
    policy: ProjectTunnelPolicy;
}

export interface ProjectConfig {
    version: number;
    region: string;
    inspector_port: number | null;
    tunnels: Record<string, ProjectTunnelConfig>;
}

export interface LoadedStack {
    path: string;
    config: ProjectConfig;
    raw_toml: string;
}

export interface SavedStaticFolder {
    path: string;
    name: string;
    subdomain: string | null;
    domain: string | null;
    region: string | null;
    spa: boolean;
    dir_listing: boolean;
    basic_auth: string | null;
    email_auth: string[];
    last_shared_at_ms: number;
}

export interface DesktopPreferences {
    auto_install_cli: boolean;
    launch_at_login: boolean;
    close_to_tray: boolean;
    notify_on_5xx: boolean;
    notify_on_disconnect: boolean;
    notify_on_inbox_replay: boolean;
    os_notifications?: boolean;
    theme: 'system' | 'light' | 'dark';
    onboarding_completed?: boolean;
    recent_stack_paths: string[];
    recent_static_folders?: SavedStaticFolder[];
}

export interface DaemonRuntimeInfo {
    connected: boolean;
    mode: 'embedded' | 'remote' | 'offline' | string;
    pid: number | null;
    version: string | null;
    uptime_secs: number;
    active_tunnels: number;
    total_tunnels: number;
    inspector_url: string | null;
    socket_path: string;
    config_path: string;
    log_path: string;
}

export interface AppNotificationPayload {
    kind: 'breakpoint' | 'http_5xx' | 'disconnect' | 'inbox_replay' | string;
    severity: 'info' | 'success' | 'warning' | 'error';
    title: string;
    body: string;
    entry_id?: string | null;
    pause_id?: string | null;
    tunnel_name?: string | null;
    scope_key?: string | null;
    subdomain?: string | null;
}

export interface DesktopSettingsResponse {
    control_url: string;
    default_region: string;
    default_domain: string;
    inspector_port: number;
    max_logged_requests: number;
    has_auth_token: boolean;
    auth_token_masked: string;
    desktop: DesktopPreferences;
    app_version: string;
}

export type CliInstallStatus =
    | { state: 'installed'; link_path: string; target_path: string; in_path: boolean }
    | { state: 'outdated'; link_path: string; bundled_path: string }
    | { state: 'standalone_detected'; existing_path: string }
    | { state: 'not_installed'; bundled_path: string }
    | { state: 'bundled_missing' };

export interface DecoderSummary {
    id: string;
    title: string;
    badge_color: string;
    source: string;
    is_builtin: boolean;
    raw_toml: string;
}

export interface RegionInfo {
    id: string;
    label: string;
    edge_url: string;
    ping_url: string;
    healthy_nodes: number;
    active_tunnels: number;
}

export interface ProbedRegion {
    info: RegionInfo;
    rtt_ms: number | null;
}

export interface ProbedRegionsPayload {
    default_region: string;
    selected_region: string;
    regions: ProbedRegion[];
}

export interface DeviceCodeSession {
    device_code: string;
    user_code: string;
    verification_uri: string;
    verification_uri_complete: string;
    expires_in: number;
    interval: number;
}

export type DeviceFlowPollState =
    | { status: 'pending' }
    | { status: 'approved'; access_token: string }
    | { status: 'denied' }
    | { status: 'expired' }
    | { status: 'error'; message: string };

export interface AiCopilotConfig {
    enabled: boolean;
    provider: 'ollama' | 'lmstudio' | 'openai' | 'anthropic' | 'gemini' | 'openrouter' | string;
    base_url: string;
    model: string;
    has_api_key: boolean;
    mcp_read_only: boolean;
    mcp_include_secrets: boolean;
}

export interface McpClientStatus {
    id: string;
    name: string;
    config_path: string;
    detected: boolean;
    installed: boolean;
    snippet: string;
}

export interface AgentSkillStatus {
    installed: boolean;
    path: string;
    content: string;
}

export interface CloudAnnouncement {
    id: number;
    title: string;
    message: string;
    min_client_version: string | null;
    block_below_min_version: boolean;
    starts_at: string | null;
    ends_at: string | null;
    created_at: string;
}

export interface CloudAnnouncementsResponse {
    announcements: CloudAnnouncement[];
    default_motd: string | null;
}

export interface UpdateCheckResult {
    current_version: string;
    latest: {
        version: string;
        latest_version: string;
        min_client_version: string | null;
        block_below_min_version: boolean;
        release_url: string;
    } | null;
    update_available: boolean;
}

export type WorkbenchViewId =
    | 'overview'
    | 'tunnels'
    | 'tunnel-detail'
    | 'inspector'
    | 'intercept'
    | 'inbox'
    | 'stacks'
    | 'resources'
    | 'alerts'
    | 'regions'
    | 'settings';
