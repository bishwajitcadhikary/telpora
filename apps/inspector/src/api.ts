import type { ActiveTunnel, TrafficEntry } from './types';

async function json<T>(res: Response): Promise<T> {
    if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
    }
    return res.json() as Promise<T>;
}

export async function fetchTunnels(): Promise<ActiveTunnel[]> {
    const data = await json<{ tunnels: ActiveTunnel[] }>(await fetch('/api/tunnels'));
    return data.tunnels;
}

export async function fetchEntries(): Promise<TrafficEntry[]> {
    const data = await json<{ entries: TrafficEntry[] }>(await fetch('/api/entries'));
    return data.entries;
}

export async function clearEntries(): Promise<void> {
    await fetch('/api/entries', { method: 'DELETE' });
}

export async function replayEntry(id: string): Promise<TrafficEntry> {
    return json<TrafficEntry>(await fetch(`/api/entries/${encodeURIComponent(id)}/replay`, { method: 'POST' }));
}

export interface ReplayDraft {
    parent_entry_id: string;
    method: string;
    path: string;
    query: string | null;
    headers: [string, string][];
    body: string | null;
}

export async function replayModified(draft: ReplayDraft): Promise<TrafficEntry> {
    return json<TrafficEntry>(
        await fetch('/api/entries/replay-modified', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(draft),
        }),
    );
}

export type ExportFormat = 'curl' | 'httpie' | 'fetch' | 'har' | 'pest' | 'reqwest';

export async function exportEntry(id: string, format: ExportFormat): Promise<string> {
    const res = await fetch(`/api/entries/${encodeURIComponent(id)}/export?format=${format}`);
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    return res.text();
}
