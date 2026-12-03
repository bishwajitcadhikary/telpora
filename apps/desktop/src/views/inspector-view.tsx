import { useVirtualizer } from '@tanstack/react-virtual';
import {
    Check,
    Copy,
    Download,
    Edit3,
    GitCompareArrows,
    RotateCcw,
    Search,
    Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@telpora/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import { Input } from '@telpora/ui/input';
import { NativeSelect as Select } from '@telpora/ui/native-select';
import { PageHeader } from '@telpora/ui/page-header';
import { Textarea } from '@telpora/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import {
    copyToClipboard,
    inspectorClear,
    inspectorDiff,
    inspectorExport,
    inspectorReplay,
    inspectorReplayModified,
} from '@/lib/tauri';
import { prettyJson as prettyBody } from '@telpora/shared/format';
import type { EntryDiffResult, TrafficEntry } from '@/lib/types';

interface InspectorViewProps {
    entries: TrafficEntry[];
    onEntriesChanged: () => void;
}

const EXPORT_FORMATS: { id: string; label: string }[] = [
    { id: 'curl', label: 'cURL command' },
    { id: 'httpie', label: 'HTTPie command' },
    { id: 'fetch', label: 'JavaScript fetch()' },
    { id: 'har', label: 'HAR 1.2 JSON' },
    { id: 'pest', label: 'Laravel / Pest test' },
    { id: 'reqwest', label: 'Rust reqwest test' },
];

function statusTone(status: number | null): 'success' | 'warning' | 'destructive' | 'secondary' {
    if (status == null) return 'secondary';
    if (status >= 500) return 'destructive';
    if (status >= 400) return 'warning';
    if (status >= 200 && status < 300) return 'success';
    return 'secondary';
}

export function InspectorView({ entries, onEntriesChanged }: InspectorViewProps) {
    const [q, setQ] = useState('');
    const [methodFilter, setMethodFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [kindFilter, setKindFilter] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [replaying, setReplaying] = useState(false);
    const [exportNotice, setExportNotice] = useState<string | null>(null);

    // Edit & Replay modal
    const [editOpen, setEditOpen] = useState(false);
    const [editMethod, setEditMethod] = useState('POST');
    const [editPath, setEditPath] = useState('/');
    const [editQuery, setEditQuery] = useState('');
    const [editHeaders, setEditHeaders] = useState('');
    const [editBody, setEditBody] = useState('');

    // Side-by-Side Diff modal
    const [diffOpen, setDiffOpen] = useState(false);
    const [diffRightId, setDiffRightId] = useState('');
    const [diffResult, setDiffResult] = useState<EntryDiffResult | null>(null);
    const [diffError, setDiffError] = useState<string | null>(null);

    const filtered = useMemo(() => {
        const needle = q.trim().toLowerCase();
        return entries.filter((e) => {
            if (methodFilter && e.method.toUpperCase() !== methodFilter) return false;
            if (kindFilter && e.kind !== kindFilter) return false;
            if (statusFilter) {
                const st = e.status ?? 0;
                if (statusFilter === '2xx' && (st < 200 || st >= 300)) return false;
                if (statusFilter === '3xx' && (st < 300 || st >= 400)) return false;
                if (statusFilter === '4xx' && (st < 400 || st >= 500)) return false;
                if (statusFilter === '5xx' && st < 500) return false;
            }
            if (!needle) return true;
            return (
                e.path.toLowerCase().includes(needle) ||
                e.method.toLowerCase().includes(needle) ||
                e.tunnel_key.toLowerCase().includes(needle) ||
                (e.webhook?.title.toLowerCase().includes(needle) ?? false) ||
                (e.webhook?.event_label?.toLowerCase().includes(needle) ?? false) ||
                (e.request_body?.toLowerCase().includes(needle) ?? false)
            );
        });
    }, [entries, kindFilter, methodFilter, q, statusFilter]);

    const selected = useMemo(
        () => filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null,
        [filtered, selectedId],
    );

    const listRef = useRef<HTMLDivElement>(null);
    const virtualizer = useVirtualizer({
        count: filtered.length,
        getScrollElement: () => listRef.current,
        estimateSize: () => 56,
        overscan: 8,
    });

    async function handleReplay(id: string) {
        setReplaying(true);
        try {
            const created = await inspectorReplay(id);
            setSelectedId(created.id);
            onEntriesChanged();
        } finally {
            setReplaying(false);
        }
    }

    function openEditReplay(entry: TrafficEntry) {
        setEditMethod(entry.method);
        setEditPath(entry.path);
        setEditQuery(entry.query ?? '');
        setEditHeaders(entry.request_headers.map(([k, v]) => `${k}: ${v}`).join('\n'));
        setEditBody(entry.request_body ?? '');
        setEditOpen(true);
    }

    async function submitEditReplay() {
        if (!selected) return;
        setReplaying(true);
        try {
            const headers: [string, string][] = editHeaders
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
                .map((line) => {
                    const idx = line.indexOf(':');
                    if (idx < 0) return [line, ''];
                    return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
                });
            const created = await inspectorReplayModified({
                parent_entry_id: selected.id,
                tunnel_key: selected.tunnel_key,
                local_target: selected.local_target,
                public_url: selected.public_url,
                method: editMethod,
                path: editPath,
                query: editQuery.trim() || null,
                headers,
                body: editBody || null,
            });
            setEditOpen(false);
            setSelectedId(created.id);
            onEntriesChanged();
        } finally {
            setReplaying(false);
        }
    }

    async function handleExport(format: string) {
        if (!selected) return;
        const res = await inspectorExport(selected.id, format);
        await copyToClipboard(res.body);
        setExportNotice(`Copied ${format.toUpperCase()} snippet to clipboard`);
        window.setTimeout(() => setExportNotice(null), 2000);
    }

    async function runDiff(rightId: string) {
        if (!selected || !rightId) return;
        setDiffRightId(rightId);
        setDiffError(null);
        try {
            const res = await inspectorDiff(selected.id, rightId);
            setDiffResult(res);
        } catch (err) {
            setDiffError(String(err));
        }
    }

    function openDiffModal() {
        if (!selected) return;
        const candidate = entries.find((e) => e.id !== selected.id);
        setDiffOpen(true);
        if (candidate) {
            void runDiff(candidate.id);
        } else {
            setDiffResult(null);
        }
    }

    async function handleClear() {
        await inspectorClear();
        setSelectedId(null);
        onEntriesChanged();
    }

    return (
        <div className="flex h-[calc(100dvh-100px)] flex-col gap-4">
            <PageHeader
                className="mb-0"
                title="Inspector"
                description="Real-time HTTP, WebSocket, and SSE traffic stream with webhook decoding, replay, diff, and export."
                actions={
                    <Button variant="outline" size="sm" onClick={() => void handleClear()} disabled={entries.length === 0}>
                        <Trash2 className="size-3.5" /> Clear ({entries.length})
                    </Button>
                }
            />

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-56 flex-1">
                    <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
                    <Input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="Search path, webhook event, provider, body…"
                        className="pl-9"
                    />
                </div>
                <Select value={methodFilter} onChange={(e) => setMethodFilter(e.target.value)}>
                    <option value="">All Methods</option>
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                </Select>
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="">All Status</option>
                    <option value="2xx">2xx OK</option>
                    <option value="3xx">3xx Redirect</option>
                    <option value="4xx">4xx Client</option>
                    <option value="5xx">5xx Server</option>
                </Select>
                <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
                    <option value="">HTTP / WS / SSE</option>
                    <option value="http">HTTP</option>
                    <option value="ws">WebSocket</option>
                    <option value="sse">SSE</option>
                </Select>
            </div>

            {exportNotice && (
                <div className="flex items-center gap-2 rounded-2xl bg-success/10 px-4 py-2.5 text-xs font-medium text-success">
                    <Check className="size-3.5" /> {exportNotice}
                </div>
            )}

            {/* Split Master-Detail Pane */}
            <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
                {/* Left Virtualized Request Stream */}
                <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card">
                    <div className="flex items-center justify-between border-b border-border/50 px-4 py-3 text-xs font-medium text-muted-foreground">
                        <span>Traffic Stream ({filtered.length})</span>
                        <span className="font-mono text-[11px] opacity-70">Live</span>
                    </div>
                    <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
                        {filtered.length === 0 ? (
                            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                                <div className="mb-3 flex size-10 items-center justify-center rounded-2xl bg-muted">
                                    <Search className="size-4 text-muted-foreground" />
                                </div>
                                <p className="text-sm font-medium text-foreground">No requests yet</p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Traffic flowing through your active tunnels appears here automatically.
                                </p>
                            </div>
                        ) : (
                            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
                                {virtualizer.getVirtualItems().map((row) => {
                                    const entry = filtered[row.index];
                                    const active = selected?.id === entry.id;
                                    return (
                                        <button
                                            key={entry.id}
                                            type="button"
                                            onClick={() => setSelectedId(entry.id)}
                                            style={{
                                                position: 'absolute',
                                                top: 0,
                                                left: 0,
                                                width: '100%',
                                                transform: `translateY(${row.start}px)`,
                                            }}
                                            className={`flex h-14 w-full cursor-pointer flex-col justify-center gap-0.5 border-b border-border/40 px-4 text-left transition-colors ${
                                                active ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.03]'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex min-w-0 items-center gap-1.5">
                                                    <span className="font-mono text-[11px] font-semibold text-foreground">
                                                        {entry.method}
                                                    </span>
                                                    <span className="truncate font-mono text-xs text-foreground">
                                                        {entry.path}
                                                    </span>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-1.5">
                                                    <Badge variant={statusTone(entry.status)} className="px-1.5 py-0 font-mono text-[10px]">
                                                        {entry.status ?? entry.kind.toUpperCase()}
                                                    </Badge>
                                                    {entry.duration_ms != null && (
                                                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                                            {entry.duration_ms}ms
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                                                <div className="flex min-w-0 items-center gap-1.5">
                                                    {entry.webhook ? (
                                                        <span
                                                            className="truncate rounded px-1.5 py-0.5 font-medium text-white"
                                                            style={{ backgroundColor: entry.webhook.badge_color }}
                                                        >
                                                            {entry.webhook.title}
                                                            {entry.webhook.event_label ? ` · ${entry.webhook.event_label}` : ''}
                                                        </span>
                                                    ) : (
                                                        <span className="truncate font-mono">{entry.tunnel_key}</span>
                                                    )}
                                                    {entry.parent_entry_id && <span className="text-brand-accent">replayed</span>}
                                                </div>
                                                <span className="shrink-0 font-mono tabular-nums">
                                                    {new Date(entry.started_at_ms).toLocaleTimeString()}
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Detail Inspector */}
                <div className="col-span-7 flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card">
                    {!selected ? (
                        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                            <p className="text-sm font-medium text-foreground">Select a request</p>
                            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                Inspect headers, decoded webhooks, WebSocket and SSE frames, replay with edits, diff, or export.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Entry Header & Actions */}
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <Badge variant={statusTone(selected.status)} className="font-mono">
                                            {selected.status ?? 'OPEN'}
                                        </Badge>
                                        <span className="truncate font-mono text-xs font-semibold">
                                            {selected.method} {selected.path}
                                            {selected.query ? `?${selected.query}` : ''}
                                        </span>
                                    </div>
                                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                        {selected.public_url} → {selected.local_target}
                                    </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    <Button
                                        variant="default"
                                        size="xs"
                                        disabled={replaying}
                                        onClick={() => void handleReplay(selected.id)}
                                    >
                                        <RotateCcw className="size-3" /> Replay
                                    </Button>
                                    <Button variant="outline" size="xs" onClick={() => openEditReplay(selected)}>
                                        <Edit3 className="size-3" /> Edit &amp; Replay
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        disabled={entries.length < 2}
                                        onClick={openDiffModal}
                                    >
                                        <GitCompareArrows className="size-3" /> Diff
                                    </Button>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger render={<Button variant="outline" size="xs" />}>
                                            <Download className="size-3" /> Export
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent>
                                            <DropdownMenuLabel>Copy Request As</DropdownMenuLabel>
                                            {EXPORT_FORMATS.map((fmt) => (
                                                <DropdownMenuItem key={fmt.id} onClick={() => void handleExport(fmt.id)}>
                                                    <Copy className="size-3 text-muted-foreground" />
                                                    {fmt.label}
                                                </DropdownMenuItem>
                                            ))}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </div>
                            </div>

                            {/* Decoded Webhook Summary Card */}
                            {selected.webhook && (
                                <div className="border-b border-border bg-muted/40 px-4 py-2.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span
                                            className="rounded px-2 py-0.5 text-[11px] font-semibold text-white"
                                            style={{ backgroundColor: selected.webhook.badge_color }}
                                        >
                                            {selected.webhook.title}
                                        </span>
                                        {selected.webhook.event_label && (
                                            <span className="font-mono text-xs font-semibold text-foreground">
                                                {selected.webhook.event_label}
                                            </span>
                                        )}
                                        {selected.webhook.event_id && (
                                            <span className="font-mono text-[11px] text-muted-foreground">
                                                ID: {selected.webhook.event_id}
                                            </span>
                                        )}
                                    </div>
                                    {selected.webhook.summary.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-3">
                                            {selected.webhook.summary.map(([k, v]) => (
                                                <div key={k} className="rounded border border-border bg-card px-2 py-1 text-[11px]">
                                                    <span className="text-muted-foreground">{k}: </span>
                                                    <span className="selectable font-mono font-medium text-foreground">{v}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Detail Tabs */}
                            <Tabs defaultValue="payload" className="flex min-h-0 flex-1 flex-col p-3">
                                <TabsList>
                                    <TabsTrigger value="payload">Payload</TabsTrigger>
                                    <TabsTrigger value="headers">
                                        Headers ({selected.request_headers.length + selected.response_headers.length})
                                    </TabsTrigger>
                                    <TabsTrigger value="response">Response</TabsTrigger>
                                    <TabsTrigger value="ws">WS Frames ({selected.ws_frames.length})</TabsTrigger>
                                    <TabsTrigger value="sse">SSE ({selected.sse_events.length})</TabsTrigger>
                                </TabsList>

                                <TabsContent value="payload" className="mt-2.5 min-h-0 flex-1 overflow-auto">
                                    {selected.request_body_skipped ? (
                                        <p className="text-xs text-muted-foreground">{selected.request_body_skipped}</p>
                                    ) : selected.request_body ? (
                                        <pre className="selectable rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
                                            {prettyBody(selected.request_body)}
                                        </pre>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">Empty request body.</p>
                                    )}
                                </TabsContent>

                                <TabsContent value="headers" className="mt-2.5 min-h-0 flex-1 space-y-4 overflow-auto">
                                    <div>
                                        <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                            Request Headers
                                        </h4>
                                        <div className="divide-y divide-border rounded-md border border-border">
                                            {selected.request_headers.map(([k, v], i) => (
                                                <div key={`${k}-${i}`} className="grid grid-cols-12 gap-2 px-2.5 py-1.5 font-mono text-[11px]">
                                                    <span className="col-span-4 truncate font-semibold text-muted-foreground">{k}</span>
                                                    <span className="selectable col-span-8 break-all text-foreground">{v}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                            Response Headers
                                        </h4>
                                        <div className="divide-y divide-border rounded-md border border-border">
                                            {selected.response_headers.map(([k, v], i) => (
                                                <div key={`${k}-${i}`} className="grid grid-cols-12 gap-2 px-2.5 py-1.5 font-mono text-[11px]">
                                                    <span className="col-span-4 truncate font-semibold text-muted-foreground">{k}</span>
                                                    <span className="selectable col-span-8 break-all text-foreground">{v}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </TabsContent>

                                <TabsContent value="response" className="mt-2.5 min-h-0 flex-1 overflow-auto">
                                    {selected.response_body_skipped ? (
                                        <p className="text-xs text-muted-foreground">{selected.response_body_skipped}</p>
                                    ) : selected.response_body ? (
                                        <pre className="selectable rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
                                            {prettyBody(selected.response_body)}
                                        </pre>
                                    ) : (
                                        <p className="text-xs text-muted-foreground">No response body captured.</p>
                                    )}
                                </TabsContent>

                                <TabsContent value="ws" className="mt-2.5 min-h-0 flex-1 overflow-auto">
                                    {selected.ws_frames.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">No WebSocket frames recorded for this entry.</p>
                                    ) : (
                                        <div className="divide-y divide-border rounded-md border border-border">
                                            {selected.ws_frames.map((frame, i) => (
                                                <div key={i} className="space-y-1 p-2.5 font-mono text-[11px]">
                                                    <div className="flex items-center justify-between text-muted-foreground">
                                                        <span>
                                                            {frame.direction === 'in' || frame.direction === 'client_to_local'
                                                                ? '↑ Client → Local'
                                                                : '↓ Local → Client'}{' '}
                                                            · {frame.opcode}
                                                        </span>
                                                        <span>{frame.size_bytes} B</span>
                                                    </div>
                                                    <pre className="selectable whitespace-pre-wrap break-all text-foreground">{frame.preview}</pre>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </TabsContent>

                                <TabsContent value="sse" className="mt-2.5 min-h-0 flex-1 overflow-auto">
                                    {selected.sse_events.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">No SSE events recorded for this entry.</p>
                                    ) : (
                                        <div className="divide-y divide-border rounded-md border border-border">
                                            {selected.sse_events.map((ev, i) => (
                                                <div key={i} className="space-y-1 p-2.5 font-mono text-[11px]">
                                                    <div className="flex items-center justify-between text-muted-foreground">
                                                        <span>event: {ev.event ?? 'message'}</span>
                                                        <span>{ev.id ? `id: ${ev.id}` : ''}</span>
                                                    </div>
                                                    <pre className="selectable whitespace-pre-wrap break-all text-foreground">{ev.data}</pre>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </TabsContent>
                            </Tabs>
                        </>
                    )}
                </div>
            </div>

            {/* Edit & Replay Dialog */}
            <Dialog open={editOpen} onOpenChange={setEditOpen}>
                <DialogContent className="max-w-xl">
                    <DialogHeader>
                        <DialogTitle>Edit &amp; Replay Request</DialogTitle>
                        <DialogDescription>Modify method, path, headers, or body and fire directly to your local server.</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2.5">
                        <div className="flex gap-2">
                            <Select value={editMethod} onChange={(e) => setEditMethod(e.target.value)} className="w-28 font-mono">
                                <option value="GET">GET</option>
                                <option value="POST">POST</option>
                                <option value="PUT">PUT</option>
                                <option value="PATCH">PATCH</option>
                                <option value="DELETE">DELETE</option>
                            </Select>
                            <Input value={editPath} onChange={(e) => setEditPath(e.target.value)} className="flex-1 font-mono" placeholder="/webhooks/stripe" />
                            <Input value={editQuery} onChange={(e) => setEditQuery(e.target.value)} className="w-40 font-mono" placeholder="query=1" />
                        </div>
                        <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Headers (Key: Value per line)</span>
                            <Textarea rows={4} value={editHeaders} onChange={(e) => setEditHeaders(e.target.value)} className="font-mono text-[11px]" />
                        </label>
                        <label className="block space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground">Body</span>
                            <Textarea rows={7} value={editBody} onChange={(e) => setEditBody(e.target.value)} className="font-mono text-[11px]" />
                        </label>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
                        <Button variant="default" disabled={replaying} onClick={() => void submitEditReplay()}>
                            <RotateCcw className="size-3.5" /> {replaying ? 'Sending…' : 'Send Modified Replay'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Side-by-Side Diff Dialog */}
            <Dialog open={diffOpen} onOpenChange={setDiffOpen}>
                <DialogContent className="max-w-4xl">
                    <DialogHeader>
                        <DialogTitle>Side-by-Side Request &amp; Response Diff</DialogTitle>
                        <DialogDescription>Compare the selected request against another captured request.</DialogDescription>
                    </DialogHeader>
                    <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Compare against:</span>
                        <Select value={diffRightId} onChange={(e) => void runDiff(e.target.value)} className="flex-1 font-mono">
                            {entries
                                .filter((e) => e.id !== selected?.id)
                                .map((e) => (
                                    <option key={e.id} value={e.id}>
                                        {e.method} {e.path} ({e.status ?? '…'}) — {new Date(e.started_at_ms).toLocaleTimeString()}
                                    </option>
                                ))}
                        </Select>
                    </div>
                    {diffError && <p className="text-xs text-destructive">{diffError}</p>}
                    {diffResult && (
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/40 p-2 font-mono text-[11px]">
                                <div>Left: {diffResult.left_summary}</div>
                                <div>Right: {diffResult.right_summary}</div>
                            </div>
                            <Tabs defaultValue="resp_body">
                                <TabsList>
                                    <TabsTrigger value="resp_body">Response Body</TabsTrigger>
                                    <TabsTrigger value="req_body">Request Body</TabsTrigger>
                                    <TabsTrigger value="resp_headers">Response Headers</TabsTrigger>
                                    <TabsTrigger value="req_headers">Request Headers</TabsTrigger>
                                </TabsList>
                                <TabsContent value="resp_body" className="mt-2 max-h-72 overflow-auto rounded border border-border font-mono text-[11px]">
                                    {diffResult.response_body.map((row, idx) => (
                                        <div
                                            key={idx}
                                            className={`grid grid-cols-2 border-b border-border/50 px-2 py-0.5 ${
                                                row.kind === 'added'
                                                    ? 'bg-emerald-500/12'
                                                    : row.kind === 'removed'
                                                      ? 'bg-red-500/12'
                                                      : row.kind === 'changed'
                                                        ? 'bg-amber-500/12'
                                                        : ''
                                            }`}
                                        >
                                            <span className="truncate pr-2">{row.left_text ?? ''}</span>
                                            <span className="truncate border-l border-border/60 pl-2">{row.right_text ?? ''}</span>
                                        </div>
                                    ))}
                                </TabsContent>
                                <TabsContent value="req_body" className="mt-2 max-h-72 overflow-auto rounded border border-border font-mono text-[11px]">
                                    {diffResult.request_body.map((row, idx) => (
                                        <div
                                            key={idx}
                                            className={`grid grid-cols-2 border-b border-border/50 px-2 py-0.5 ${
                                                row.kind === 'added'
                                                    ? 'bg-emerald-500/12'
                                                    : row.kind === 'removed'
                                                      ? 'bg-red-500/12'
                                                      : row.kind === 'changed'
                                                        ? 'bg-amber-500/12'
                                                        : ''
                                            }`}
                                        >
                                            <span className="truncate pr-2">{row.left_text ?? ''}</span>
                                            <span className="truncate border-l border-border/60 pl-2">{row.right_text ?? ''}</span>
                                        </div>
                                    ))}
                                </TabsContent>
                                <TabsContent value="resp_headers" className="mt-2 max-h-72 overflow-auto rounded border border-border font-mono text-[11px]">
                                    {diffResult.response_headers.map((h) => (
                                        <div
                                            key={h.name}
                                            className={`grid grid-cols-12 border-b border-border/50 px-2 py-1 ${
                                                h.kind !== 'unchanged' ? 'bg-amber-500/10' : ''
                                            }`}
                                        >
                                            <span className="col-span-3 truncate font-semibold">{h.name}</span>
                                            <span className="col-span-4 truncate">{h.left ?? '—'}</span>
                                            <span className="col-span-5 truncate border-l border-border/60 pl-2">{h.right ?? '—'}</span>
                                        </div>
                                    ))}
                                </TabsContent>
                                <TabsContent value="req_headers" className="mt-2 max-h-72 overflow-auto rounded border border-border font-mono text-[11px]">
                                    {diffResult.request_headers.map((h) => (
                                        <div
                                            key={h.name}
                                            className={`grid grid-cols-12 border-b border-border/50 px-2 py-1 ${
                                                h.kind !== 'unchanged' ? 'bg-amber-500/10' : ''
                                            }`}
                                        >
                                            <span className="col-span-3 truncate font-semibold">{h.name}</span>
                                            <span className="col-span-4 truncate">{h.left ?? '—'}</span>
                                            <span className="col-span-5 truncate border-l border-border/60 pl-2">{h.right ?? '—'}</span>
                                        </div>
                                    ))}
                                </TabsContent>
                            </Tabs>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}
