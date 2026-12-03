export interface AuthUser {
    id: number;
    name: string;
    email: string;
    role: string;
    email_verified: boolean;
    two_factor_enabled?: boolean;
}

export interface UserWorkspaceSummary {
    id: number;
    name: string;
    slug: string;
    is_personal: boolean;
    role: string;
}

export interface Plan {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    is_default: boolean;
}

export interface EffectiveLimits {
    max_concurrent_tunnels: number;
    max_reserved_subdomains: number;
    max_custom_domains: number;
    max_static_tcp_ports: number;
    monthly_bandwidth_bytes: number;
    max_session_minutes: number;
    cooldown_minutes: number;
    requests_per_minute: number;
    max_payload_bytes: number;
    allow_custom_subdomains: boolean;
    allow_tcp: boolean;
    allow_webhook_inbox: boolean;
    inbox_retention_hours: number;
    skip_interstitial: boolean;
}

export interface Workspace {
    id: number;
    name: string;
    slug: string;
    owner_id: number;
    is_personal: boolean;
    plan_id: number;
}

export interface ApiToken {
    id: number;
    workspace_id: number;
    user_id: number;
    name: string;
    token_prefix: string;
    scopes: string[];
    allowed_subdomains: string[] | null;
    expires_at: string | null;
    last_used_at: string | null;
    last_used_ip: string | null;
    revoked_at: string | null;
    created_at: string;
}

export interface TunnelSession {
    id: string;
    workspace_id: number;
    user_id: number | null;
    api_token_id: number | null;
    edge_node_id: string;
    region: string;
    protocol: string;
    subdomain: string | null;
    custom_domain_id: number | null;
    tcp_port: number | null;
    local_target: string;
    client_version: string;
    client_ip: string;
    bytes_in: number;
    bytes_out: number;
    request_count: number;
    connected_at: string;
    disconnected_at: string | null;
    disconnect_reason: string | null;
}

export interface ReservedSubdomain {
    id: number;
    workspace_id: number;
    subdomain: string;
    custom_domain_id: number | null;
    webhook_inbox_enabled: boolean;
    created_at: string;
    updated_at: string;
}

export interface ReservedTcpPort {
    id: number;
    workspace_id: number;
    region: string;
    port: number;
    label: string | null;
    created_at: string;
    updated_at: string;
}

export interface CustomDomain {
    id: number;
    workspace_id: number;
    domain: string;
    verification_token: string;
    dns_status: string;
    dns_failure_reason: string | null;
    verified_at: string | null;
    last_checked_at: string | null;
    error_page_html: string | null;
    created_at: string;
    updated_at: string;
}

export interface SharedPageProps {
    name: string;
    auth: {
        user: AuthUser | null;
    };
    workspaces?: UserWorkspaceSummary[];
    activeWorkspaceId?: number | null;
    impersonating?: {
        admin_id: number;
        admin_name: string;
    } | null;
    status: string | null;
    [key: string]: unknown;
}
