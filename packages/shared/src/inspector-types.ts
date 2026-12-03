export type TrafficKind = 'http' | 'ws' | 'sse';

export interface DecodedWebhook {
    provider_id: string;
    title: string;
    badge_color: string;
    event_label: string | null;
    event_id: string | null;
    summary: [string, string][];
}

export interface WsFrame {
    direction: 'in' | 'out' | string;
    opcode: string;
    preview: string;
    size_bytes: number;
    timestamp_ms: number;
}

export interface SseEvent {
    id: string | null;
    event: string | null;
    data: string;
    timestamp_ms: number;
}

export interface TrafficEntry {
    id: string;
    parent_entry_id: string | null;
    tunnel_key: string;
    scope_key?: string;
    public_url: string;
    local_target: string;
    kind: TrafficKind;
    method: string;
    path: string;
    query: string | null;
    status: number | null;
    duration_ms: number | null;
    started_at_ms: number;
    request_headers: [string, string][];
    request_body: string | null;
    request_body_skipped: string | null;
    response_headers: [string, string][];
    response_body: string | null;
    response_body_skipped: string | null;
    webhook: DecodedWebhook | null;
    ws_frames: WsFrame[];
    sse_events: SseEvent[];
}

export interface ActiveTunnel {
    tunnel_key: string;
    scope_key?: string;
    kind: string;
    public_url: string;
    local_target: string;
    status: string;
}

export type InspectorEvent =
    | { type: 'entry_created'; entry: TrafficEntry }
    | { type: 'entry_updated'; entry: TrafficEntry }
    | { type: 'ws_frame_added'; entry_id: string; frame: WsFrame }
    | { type: 'sse_event_added'; entry_id: string; event: SseEvent }
    | { type: 'entries_cleared' }
    | { type: 'tunnel_entries_cleared'; tunnel_key: string }
    | { type: 'capture_state_changed'; scope_key: string; paused: boolean }
    | { type: 'tunnels_updated'; tunnels: ActiveTunnel[] };

export interface Filters {
    q: string;
    method: string;
    status: string;
    kind: string;
}
