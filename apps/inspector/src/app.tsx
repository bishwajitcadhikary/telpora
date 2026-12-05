import { useEffect, useMemo, useState } from 'preact/hooks';
import {
    clearEntries,
    exportEntry,
    fetchEntries,
    fetchPausedCaptures,
    fetchTunnels,
    replayEntry,
    setCapturePaused,
} from './api';
import { EntryList } from './components/entry-list';
import { HttpViewer } from './components/http-viewer';
import { ReplayEditor } from './components/replay-editor';
import { ResponseDiff } from './components/response-diff';
import { SseViewer } from './components/sse-viewer';
import { WebhookBadge } from './components/webhook-badge';
import { WsTimeline } from './components/ws-timeline';
import { cn, formatDuration, methodTone, statusTone } from './lib/format';
import type { ActiveTunnel, Filters, InspectorEvent, TrafficEntry } from './types';

export function App() {
    const [tunnels, setTunnels] = useState<ActiveTunnel[]>([]);
    const [entries, setEntries] = useState<TrafficEntry[]>([]);
    const [activeScope, setActiveScope] = useState<string>('');
    const [pausedScopes, setPausedScopes] = useState<string[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [filters, setFilters] = useState<Filters>({ q: '', method: '', status: '', kind: '' });
    const [wsConnected, setWsConnected] = useState(false);
    const [editingReplay, setEditingReplay] = useState(false);
    const [exportNotice, setExportNotice] = useState<string | null>(null);
    const [replaying, setReplaying] = useState(false);

    useEffect(() => {
        void fetchTunnels().then(setTunnels).catch(() => {});
        void fetchPausedCaptures().then(setPausedScopes).catch(() => {});
        void fetchEntries()
            .then((list) => {
                setEntries(list);
                if (list.length > 0) setSelectedId((cur) => cur ?? list[0].id);
            })
            .catch(() => {});

        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        let socket: WebSocket | null = null;
        let retryTimer: number | null = null;
        let disposed = false;

        const connect = () => {
            if (disposed) return;
            socket = new WebSocket(`${proto}//${location.host}/api/ws`);
            socket.onopen = () => setWsConnected(true);
            socket.onclose = () => {
                setWsConnected(false);
                if (!disposed) {
                    retryTimer = window.setTimeout(connect, 1500);
                }
            };
            socket.onmessage = (evt) => {
                try {
                    const msg = JSON.parse(evt.data as string) as InspectorEvent;
                    if (msg.type === 'entry_created') {
                        setEntries((prev) => [msg.entry, ...prev.filter((e) => e.id !== msg.entry.id)].slice(0, 500));
                        setSelectedId((cur) => cur ?? msg.entry.id);
                    } else if (msg.type === 'entry_updated') {
                        setEntries((prev) => prev.map((e) => (e.id === msg.entry.id ? msg.entry : e)));
                    } else if (msg.type === 'ws_frame_added') {
                        setEntries((prev) =>
                            prev.map((e) =>
                                e.id === msg.entry_id ? { ...e, ws_frames: [...e.ws_frames, msg.frame] } : e,
                            ),
                        );
                    } else if (msg.type === 'sse_event_added') {
                        setEntries((prev) =>
                            prev.map((e) =>
                                e.id === msg.entry_id
                                    ? { ...e, kind: 'sse', sse_events: [...e.sse_events, msg.event] }
                                    : e,
                            ),
                        );
                    } else if (msg.type === 'entries_cleared') {
                        setEntries([]);
                        setSelectedId(null);
                    } else if (msg.type === 'tunnel_entries_cleared') {
                        const target = msg.tunnel_key;
                        setEntries((prev) =>
                            prev.filter((e) => e.tunnel_key !== target && (e.scope_key || e.tunnel_key) !== target),
                        );
                    } else if (msg.type === 'capture_state_changed') {
                        setPausedScopes((prev) => {
                            const next = new Set(prev);
                            if (msg.paused) next.add(msg.scope_key);
                            else next.delete(msg.scope_key);
                            return Array.from(next);
                        });
                    } else if (msg.type === 'tunnels_updated') {
                        setTunnels(msg.tunnels);
                    }
                } catch {
                    // ignore malformed events
                }
            };
        };

        connect();
        return () => {
            disposed = true;
            if (retryTimer !== null) window.clearTimeout(retryTimer);
            socket?.close();
        };
    }, []);

    const tunnelTabs = useMemo(() => {
        const tabs: { scopeKey: string; tunnelKeys: string[]; label: string; publicUrl?: string; count: number }[] = [];
        const seen = new Set<string>();
        for (const t of tunnels) {
            const sk = t.scope_key || t.tunnel_key;
            if (seen.has(sk)) continue;
            seen.add(sk);
            const count = entries.filter(
                (e) => (e.scope_key || e.tunnel_key) === sk || e.tunnel_key === t.tunnel_key,
            ).length;
            tabs.push({
                scopeKey: sk,
                tunnelKeys: [t.tunnel_key],
                label: t.public_url.replace(/^https?:\/\//, '') || t.tunnel_key,
                publicUrl: t.public_url,
                count,
            });
        }
        for (const e of entries) {
            const sk = e.scope_key || e.tunnel_key;
            if (!seen.has(sk)) {
                seen.add(sk);
                const count = entries.filter((x) => (x.scope_key || x.tunnel_key) === sk).length;
                tabs.push({
                    scopeKey: sk,
                    tunnelKeys: [e.tunnel_key],
                    label: e.public_url.replace(/^https?:\/\//, '') || sk,
                    publicUrl: e.public_url,
                    count,
                });
            }
        }
        return tabs;
    }, [entries, tunnels]);

    const filtered = useMemo(() => {
        const needle = filters.q.trim().toLowerCase();
        const activeTab = tunnelTabs.find((t) => t.scopeKey === activeScope);
        return entries.filter((e) => {
            if (activeScope) {
                const eScope = e.scope_key || e.tunnel_key;
                const matches =
                    eScope === activeScope ||
                    e.tunnel_key === activeScope ||
                    Boolean(activeTab?.tunnelKeys.includes(e.tunnel_key));
                if (!matches) return false;
            }
            if (filters.method && e.method.toUpperCase() !== filters.method) return false;
            if (filters.kind && e.kind !== filters.kind) return false;
            if (filters.status) {
                if (e.status === null) return false;
                if (filters.status === '2xx' && (e.status < 200 || e.status >= 300)) return false;
                if (filters.status === '3xx' && (e.status < 300 || e.status >= 400)) return false;
                if (filters.status === '4xx' && (e.status < 400 || e.status >= 500)) return false;
                if (filters.status === '5xx' && e.status < 500) return false;
            }
            if (needle) {
                const hay = [
                    e.path,
                    e.query ?? '',
                    e.request_body ?? '',
                    e.response_body ?? '',
                    e.webhook?.title ?? '',
                    e.webhook?.event_label ?? '',
                    e.webhook?.event_id ?? '',
                ]
                    .join(' ')
                    .toLowerCase();
                if (!hay.includes(needle)) return false;
            }
            return true;
        });
    }, [activeScope, entries, filters, tunnelTabs]);

    const selected = useMemo(
        () => filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null,
        [filtered, selectedId],
    );

    const parentEntry = useMemo(
        () => (selected?.parent_entry_id ? entries.find((e) => e.id === selected.parent_entry_id) ?? null : null),
        [entries, selected],
    );

    const handleQuickReplay = async () => {
        if (!selected) return;
        setReplaying(true);
        try {
            const created = await replayEntry(selected.id);
            setEntries((prev) => [created, ...prev.filter((e) => e.id !== created.id)].slice(0, 500));
            setSelectedId(created.id);
        } catch (err) {
            setExportNotice(err instanceof Error ? err.message : 'Replay failed');
            window.setTimeout(() => setExportNotice(null), 3000);
        } finally {
            setReplaying(false);
        }
    };

    const handleExport = async (format: 'ai' | 'curl' | 'httpie' | 'fetch' | 'har' | 'pest' | 'reqwest') => {
        if (!selected) return;
        try {
            const text = await exportEntry(selected.id, format);
            if (navigator.clipboard) {
                await navigator.clipboard.writeText(text);
                setExportNotice(`Copied ${format.toUpperCase()} to clipboard`);
            } else {
                setExportNotice(`Exported ${format.toUpperCase()}`);
            }
            window.setTimeout(() => setExportNotice(null), 2000);
        } catch {
            setExportNotice('Export failed');
        }
    };

    return (
        <div class="flex h-full flex-col bg-background text-foreground">
            <header class="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-2.5">
                <div class="flex items-center gap-3">
                    <div class="flex items-center gap-2.5">
                        <svg
                            viewBox="0 12 64 36"
                            class="inline-block h-5 w-9 shrink-0 text-foreground"
                            fill="none"
                            aria-hidden="true"
                        >
                            <path
                                d="M15 36 A17 17 0 0 1 49 36 Z M27.8 27.5 a4.2 4.2 0 1 0 8.4 0 a4.2 4.2 0 1 0 -8.4 0"
                                fill="var(--brand-lime, #c4e58a)"
                                fill-rule="evenodd"
                            />
                            <rect x="8" y="33.4" width="48" height="7.6" rx="3.8" fill="currentColor" />
                        </svg>
                        <span class="text-sm font-semibold tracking-tight lowercase">telpora</span>
                        <span class="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            Inspector
                        </span>
                        <span
                            class={cn(
                                'h-2 w-2 rounded-full',
                                wsConnected ? 'bg-accent' : 'bg-amber-400',
                            )}
                            title={wsConnected ? 'Connected' : 'Reconnecting'}
                        />
                    </div>
                    <div
                        role="group"
                        aria-label="Filter by tunnel"
                        class="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-border bg-background/70 p-0.5"
                    >
                        <button
                            type="button"
                            onClick={() => setActiveScope('')}
                            class={cn(
                                'rounded-lg px-2.5 py-0.5 font-mono text-[11px] transition',
                                activeScope === ''
                                    ? 'bg-accent/20 text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            All Tunnels ({entries.length})
                        </button>
                        {tunnelTabs.map((t) => {
                            const isActive = activeScope === t.scopeKey;
                            const isPaused = pausedScopes.includes(t.scopeKey);
                            return (
                                <button
                                    key={t.scopeKey}
                                    type="button"
                                    onClick={() => setActiveScope(t.scopeKey)}
                                    class={cn(
                                        'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-0.5 font-mono text-[11px] transition',
                                        isActive
                                            ? 'bg-accent/20 text-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground',
                                    )}
                                >
                                    <span>{t.label}</span>
                                    <span class="opacity-70">{t.count}</span>
                                    {isPaused && <span class="text-[10px] text-amber-400">paused</span>}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div class="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                    {activeScope && (
                        <button
                            type="button"
                            onClick={() => {
                                const next = !pausedScopes.includes(activeScope);
                                void setCapturePaused(activeScope, next).then(setPausedScopes).catch(() => {});
                            }}
                            class="rounded border border-border bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-muted"
                        >
                            {pausedScopes.includes(activeScope) ? 'Resume Capture' : 'Pause Capture'}
                        </button>
                    )}
                    <span>{filtered.length} shown</span>
                    <span>·</span>
                    <span>{wsConnected ? 'live' : 'reconnecting'}</span>
                </div>
            </header>

            <main class="flex min-h-0 flex-1 flex-col md:flex-row">
                <EntryList
                    entries={filtered}
                    selectedId={selected?.id ?? null}
                    filters={filters}
                    onSelect={(id) => {
                        setSelectedId(id);
                        setEditingReplay(false);
                    }}
                    onFilterChange={setFilters}
                    onClear={() => {
                        void clearEntries(activeScope || undefined);
                        if (activeScope) {
                            setEntries((prev) =>
                                prev.filter(
                                    (e) => e.tunnel_key !== activeScope && (e.scope_key || e.tunnel_key) !== activeScope,
                                ),
                            );
                        } else {
                            setEntries([]);
                        }
                        setSelectedId(null);
                    }}
                />

                <section class="min-w-0 flex-1 overflow-y-auto p-4">
                    {!selected ? (
                        <div class="flex h-full items-center justify-center text-xs text-muted-foreground">
                            Select a captured request on the left to inspect headers, body, frames, or replay.
                        </div>
                    ) : (
                        <div class="mx-auto max-w-5xl space-y-4">
                            <div class="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                                <div class="min-w-0 space-y-1">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <span class={cn('font-mono text-sm font-bold', methodTone(selected.method))}>
                                            {selected.method}
                                        </span>
                                        <span class="break-all font-mono text-sm text-foreground">
                                            {selected.path}
                                            {selected.query ? `?${selected.query}` : ''}
                                        </span>
                                        <span class={cn('font-mono text-sm font-semibold', statusTone(selected.status))}>
                                            {selected.status ?? 'pending'}
                                        </span>
                                        <span class="font-mono text-xs text-muted-foreground">
                                            {formatDuration(selected.duration_ms)}
                                        </span>
                                    </div>
                                    <p class="font-mono text-[11px] text-muted-foreground">
                                        {selected.public_url} → {selected.local_target}
                                    </p>
                                </div>

                                <div class="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        disabled={replaying}
                                        onClick={() => void handleQuickReplay()}
                                        class="h-7 rounded bg-accent px-2.5 text-xs font-semibold text-zinc-950 transition hover:opacity-90 disabled:opacity-50"
                                    >
                                        {replaying ? 'Replaying...' : 'Replay'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setEditingReplay((v) => !v)}
                                        class="h-7 rounded border border-border bg-card px-2.5 text-xs text-foreground hover:bg-muted"
                                    >
                                        Edit &amp; Replay
                                    </button>
                                    {(['ai', 'curl', 'httpie', 'fetch', 'har', 'pest', 'reqwest'] as const).map((fmt) => (
                                        <button
                                            key={fmt}
                                            type="button"
                                            onClick={() => void handleExport(fmt)}
                                            class="h-7 rounded border border-border bg-background px-2 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                                        >
                                            {fmt === 'ai' ? 'Copy for AI' : fmt}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {exportNotice ? (
                                <div class="rounded border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs text-accent">
                                    {exportNotice}
                                </div>
                            ) : null}

                            {selected.webhook ? <WebhookBadge webhook={selected.webhook} /> : null}

                            {editingReplay ? (
                                <ReplayEditor
                                    entry={selected}
                                    onReplayed={(created) => {
                                        setEntries((prev) => [created, ...prev.filter((e) => e.id !== created.id)]);
                                        setSelectedId(created.id);
                                        setEditingReplay(false);
                                    }}
                                    onCancel={() => setEditingReplay(false)}
                                />
                            ) : null}

                            {parentEntry ? <ResponseDiff original={parentEntry} replayed={selected} /> : null}

                            {selected.kind === 'ws' ? (
                                <div class="space-y-2">
                                    <h3 class="text-xs font-semibold text-foreground">
                                        WebSocket Frames ({selected.ws_frames.length})
                                    </h3>
                                    <WsTimeline frames={selected.ws_frames} />
                                </div>
                            ) : selected.kind === 'sse' ? (
                                <div class="space-y-2">
                                    <h3 class="text-xs font-semibold text-foreground">
                                        Server-Sent Events ({selected.sse_events.length})
                                    </h3>
                                    <SseViewer events={selected.sse_events} />
                                </div>
                            ) : (
                                <HttpViewer entry={selected} />
                            )}
                        </div>
                    )}
                </section>
            </main>
        </div>
    );
}
