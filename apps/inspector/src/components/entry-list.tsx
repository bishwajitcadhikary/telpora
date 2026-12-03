import { cn, formatDuration, formatTime, methodTone, statusTone } from '../lib/format';
import type { Filters, TrafficEntry } from '../types';
import { WebhookBadge } from './webhook-badge';

interface EntryListProps {
    entries: TrafficEntry[];
    selectedId: string | null;
    filters: Filters;
    onSelect: (id: string) => void;
    onFilterChange: (next: Filters) => void;
    onClear: () => void;
}

export function EntryList({ entries, selectedId, filters, onSelect, onFilterChange, onClear }: EntryListProps) {
    return (
        <aside class="flex h-full w-full flex-col border-r border-border bg-card/60 md:w-[360px] lg:w-[400px] shrink-0">
            <div class="space-y-2 border-b border-border p-2.5">
                <div class="flex items-center gap-1.5">
                    <input
                        type="search"
                        value={filters.q}
                        onInput={(e) => onFilterChange({ ...filters, q: (e.target as HTMLInputElement).value })}
                        placeholder="Filter path, body, webhook..."
                        class="h-8 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-accent focus:outline-none"
                    />
                    <button
                        type="button"
                        onClick={onClear}
                        class="h-8 rounded-md border border-border bg-muted px-2.5 text-xs text-muted-foreground transition hover:text-foreground"
                        title="Clear captured entries"
                    >
                        Clear
                    </button>
                </div>
                <div class="grid grid-cols-3 gap-1.5">
                    <select
                        value={filters.method}
                        onChange={(e) => onFilterChange({ ...filters, method: (e.target as HTMLSelectElement).value })}
                        class="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground focus:border-accent focus:outline-none"
                    >
                        <option value="">All methods</option>
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                        <option value="PUT">PUT</option>
                        <option value="PATCH">PATCH</option>
                        <option value="DELETE">DELETE</option>
                    </select>
                    <select
                        value={filters.status}
                        onChange={(e) => onFilterChange({ ...filters, status: (e.target as HTMLSelectElement).value })}
                        class="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground focus:border-accent focus:outline-none"
                    >
                        <option value="">All status</option>
                        <option value="2xx">2xx OK</option>
                        <option value="3xx">3xx Redir</option>
                        <option value="4xx">4xx Client</option>
                        <option value="5xx">5xx Server</option>
                    </select>
                    <select
                        value={filters.kind}
                        onChange={(e) => onFilterChange({ ...filters, kind: (e.target as HTMLSelectElement).value })}
                        class="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground focus:border-accent focus:outline-none"
                    >
                        <option value="">All types</option>
                        <option value="http">HTTP</option>
                        <option value="ws">WebSocket</option>
                        <option value="sse">SSE</option>
                    </select>
                </div>
            </div>

            <div class="flex-1 overflow-y-auto divide-y divide-border/70">
                {entries.length === 0 ? (
                    <div class="flex h-full flex-col items-center justify-center p-6 text-center">
                        <p class="text-xs font-medium text-foreground">No requests captured yet</p>
                        <p class="mt-1 text-xs text-muted-foreground">
                            Send traffic to your tunnel URL to inspect HTTP, WebSockets, SSE, and webhooks live.
                        </p>
                    </div>
                ) : (
                    entries.map((entry) => {
                        const active = entry.id === selectedId;
                        return (
                            <button
                                key={entry.id}
                                type="button"
                                onClick={() => onSelect(entry.id)}
                                class={cn(
                                    'flex w-full flex-col gap-1 px-3 py-2.5 text-left transition',
                                    active ? 'bg-muted/90' : 'hover:bg-muted/40',
                                )}
                            >
                                <div class="flex items-center justify-between gap-2">
                                    <div class="flex min-w-0 items-center gap-2">
                                        <span class={cn('font-mono text-[11px] font-semibold w-11 shrink-0', methodTone(entry.method))}>
                                            {entry.method}
                                        </span>
                                        <span class="truncate font-mono text-xs text-foreground" title={entry.path}>
                                            {entry.path}
                                            {entry.query ? `?${entry.query}` : ''}
                                        </span>
                                    </div>
                                    <span class={cn('font-mono text-xs font-semibold shrink-0', statusTone(entry.status))}>
                                        {entry.status ?? '…'}
                                    </span>
                                </div>
                                <div class="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                    <div class="flex min-w-0 items-center gap-1.5">
                                        {entry.kind !== 'http' ? (
                                            <span class="rounded bg-muted px-1.5 py-0.2 font-mono text-[10px] uppercase text-accent">
                                                {entry.kind}
                                            </span>
                                        ) : null}
                                        {entry.parent_entry_id ? (
                                            <span class="rounded bg-sky-500/15 px-1.5 py-0.2 font-mono text-[10px] text-sky-400">
                                                replay
                                            </span>
                                        ) : null}
                                        {entry.webhook ? <WebhookBadge webhook={entry.webhook} compact /> : null}
                                    </div>
                                    <div class="flex items-center gap-2 font-mono text-[10px] shrink-0">
                                        <span>{formatDuration(entry.duration_ms)}</span>
                                        <span>{formatTime(entry.started_at_ms)}</span>
                                    </div>
                                </div>
                            </button>
                        );
                    })
                )}
            </div>
        </aside>
    );
}
