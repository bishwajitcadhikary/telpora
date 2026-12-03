import { useVirtualizer } from '@tanstack/react-virtual';
import {
    ArrowUpRight,
    Check,
    ChevronsUpDown,
    Copy,
    Download,
    Edit3,
    GitCompareArrows,
    Loader2,
    Pause,
    Play,
    RotateCcw,
    Search,
    Sparkles,
    Trash2,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@telpora/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Popover, PopoverContent, PopoverTrigger } from '@telpora/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { AiStreamViewer } from '@/components/ai-stream-viewer';
import { AppSelect } from '@/components/app-select';
import { CodeEditor, detectCodeLanguage } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilterGroup } from '@/components/filter-group';
import { HorizontalScrollStrip } from '@/components/horizontal-scroll-strip';
import {
    HeaderKvEditor,
    type KeyValueRow,
    pairsToRows,
    queryStringToRows,
    rowsToPairs,
    rowsToQueryString,
} from '@/components/header-kv-editor';
import {
    aiExplainEntry,
    copyToClipboard,
    inspectorClear,
    inspectorDiff,
    inspectorExport,
    inspectorReplay,
    inspectorReplayModified,
} from '@/lib/tauri';
import {
    entryMatchesScope,
    formatScopeLabel,
    getEntryScopeKey,
    getTunnelScopeKey,
} from '@/lib/tunnel-scope';
import type {
    EntryDiffResult,
    ManagedTunnelSnapshot,
    TrafficEntry,
    TunnelScopeContext,
} from '@/lib/types';

interface InspectorViewProps {
    entries: TrafficEntry[];
    tunnels?: ManagedTunnelSnapshot[];
    embedded?: boolean;
    tunnelScope?: TunnelScopeContext;
    capturePaused?: boolean;
    onToggleCapturePaused?: () => void;
    onOpenTunnelDetail?: (tunnelId: string) => void;
    focusEntryId?: string | null;
    onClearFocusEntry?: () => void;
    onEntriesChanged: () => void;
}

type ResourceMode =
    | 'all'
    | 'fetch'
    | 'doc'
    | 'js'
    | 'css'
    | 'img'
    | 'media'
    | 'font'
    | 'ws'
    | 'sse'
    | 'webhook'
    | 'other';

const RESOURCE_MODES: { id: ResourceMode; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'fetch', label: 'Fetch/XHR' },
    { id: 'doc', label: 'Doc' },
    { id: 'js', label: 'JS' },
    { id: 'css', label: 'CSS' },
    { id: 'img', label: 'Img' },
    { id: 'media', label: 'Media' },
    { id: 'font', label: 'Font' },
    { id: 'ws', label: 'WS' },
    { id: 'sse', label: 'SSE' },
    { id: 'webhook', label: 'Webhook' },
    { id: 'other', label: 'Other' },
];

const METHOD_OPTIONS = [
    { value: '', label: 'All Methods' },
    { value: 'GET', label: 'GET' },
    { value: 'POST', label: 'POST' },
    { value: 'PUT', label: 'PUT' },
    { value: 'PATCH', label: 'PATCH' },
    { value: 'DELETE', label: 'DELETE' },
    { value: 'OPTIONS', label: 'OPTIONS' },
    { value: 'HEAD', label: 'HEAD' },
];

const EDIT_METHOD_OPTIONS = METHOD_OPTIONS.filter((m) => m.value !== '');

const STATUS_OPTIONS = [
    { value: '', label: 'All Status' },
    { value: '2xx', label: '2xx OK' },
    { value: '3xx', label: '3xx Redirect' },
    { value: '4xx', label: '4xx Client' },
    { value: '5xx', label: '5xx Server' },
];

const EXPORT_FORMATS: { id: string; label: string }[] = [
    { id: 'curl', label: 'cURL command' },
    { id: 'httpie', label: 'HTTPie command' },
    { id: 'fetch', label: 'JavaScript fetch()' },
    { id: 'har', label: 'HAR 1.2 JSON' },
    { id: 'pest', label: 'Laravel / Pest test' },
    { id: 'reqwest', label: 'Rust reqwest test' },
];

function findHeader(headers: [string, string][], name: string): string {
    const target = name.toLowerCase();
    for (const [k, v] of headers) {
        if (k.toLowerCase() === target) return v;
    }
    return '';
}

function classifyResourceMode(entry: TrafficEntry): ResourceMode {
    if (entry.kind === 'ws') return 'ws';
    if (entry.kind === 'sse') return 'sse';
    if (entry.webhook) return 'webhook';

    const respCt = findHeader(entry.response_headers, 'content-type').toLowerCase();
    const reqCt = findHeader(entry.request_headers, 'content-type').toLowerCase();
    const secDest = findHeader(entry.request_headers, 'sec-fetch-dest').toLowerCase();
    const xrw = findHeader(entry.request_headers, 'x-requested-with').toLowerCase();
    const accept = findHeader(entry.request_headers, 'accept').toLowerCase();
    const path = entry.path.toLowerCase().split('?')[0];

    if (
        respCt.startsWith('image/') ||
        secDest === 'image' ||
        /\.(png|jpe?g|gif|webp|svg|ico|avif|bmp)$/.test(path)
    ) {
        return 'img';
    }
    if (
        respCt.startsWith('font/') ||
        respCt.includes('woff') ||
        secDest === 'font' ||
        /\.(woff2?|ttf|otf|eot)$/.test(path)
    ) {
        return 'font';
    }
    if (
        respCt.startsWith('video/') ||
        respCt.startsWith('audio/') ||
        secDest === 'video' ||
        secDest === 'audio' ||
        /\.(mp4|webm|ogg|mp3|wav|m4a|m3u8)$/.test(path)
    ) {
        return 'media';
    }
    if (respCt.includes('text/css') || secDest === 'style' || /\.css$/.test(path)) {
        return 'css';
    }
    if (
        respCt.includes('javascript') ||
        respCt.includes('ecmascript') ||
        secDest === 'script' ||
        /\.(m?js|cjs|jsx|tsx?)$/.test(path)
    ) {
        return 'js';
    }
    if (respCt.includes('text/html') || secDest === 'document' || /\.html?$/.test(path)) {
        return 'doc';
    }
    if (
        respCt.includes('application/json') ||
        reqCt.includes('application/json') ||
        respCt.includes('xml') ||
        xrw === 'xmlhttprequest' ||
        secDest === 'empty' ||
        accept.includes('application/json') ||
        path.startsWith('/api/') ||
        path.includes('/graphql')
    ) {
        return 'fetch';
    }
    return 'other';
}

function statusTone(status: number | null): 'success' | 'warning' | 'destructive' | 'secondary' {
    if (status == null) return 'secondary';
    if (status >= 500) return 'destructive';
    if (status >= 400) return 'warning';
    if (status >= 200 && status < 300) return 'success';
    return 'secondary';
}

function PayloadViewer({
    body,
    skippedReason,
    contentType,
    emptyLabel,
}: {
    body: string | null | undefined;
    skippedReason?: string | null;
    contentType: string;
    emptyLabel: string;
}) {
    const [viewMode, setViewMode] = useState<'code' | 'form' | 'preview'>('code');
    const [findText, setFindText] = useState('');

    const ctLower = contentType.toLowerCase();
    const isFormUrlEncoded = ctLower.includes('application/x-www-form-urlencoded');
    const isInlineSvg =
        Boolean(body) && (ctLower.includes('image/svg+xml') || body!.trim().startsWith('<svg'));

    const parsedFormRows = useMemo(() => {
        if (!isFormUrlEncoded || !body) return [];
        const params = new URLSearchParams(body);
        const rows: [string, string][] = [];
        params.forEach((v, k) => rows.push([k, v]));
        return rows;
    }, [body, isFormUrlEncoded]);

    const matchCount = useMemo(() => {
        const needle = findText.trim().toLowerCase();
        if (!needle || !body) return 0;
        const haystack = body.toLowerCase();
        let count = 0;
        let idx = 0;
        while ((idx = haystack.indexOf(needle, idx)) !== -1) {
            count++;
            idx += needle.length;
        }
        return count;
    }, [body, findText]);

    if (skippedReason) {
        return (
            <div className="rounded-xl border border-border/70 bg-muted/30 p-4 text-xs text-muted-foreground">
                {skippedReason}
            </div>
        );
    }

    if (!body) {
        return <p className="py-4 text-xs text-muted-foreground">{emptyLabel}</p>;
    }

    const lang = detectCodeLanguage(contentType, body);

    return (
        <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                    {contentType && (
                        <Badge variant="outline" className="max-w-[260px] truncate font-mono text-[10px]">
                            {contentType}
                        </Badge>
                    )}
                    {isFormUrlEncoded && (
                        <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                            <button
                                type="button"
                                onClick={() => setViewMode('form')}
                                className={`rounded-md px-2 py-0.5 font-medium ${
                                    viewMode === 'form' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                                }`}
                            >
                                Form Table ({parsedFormRows.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('code')}
                                className={`rounded-md px-2 py-0.5 font-medium ${
                                    viewMode === 'code' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                                }`}
                            >
                                Raw
                            </button>
                        </div>
                    )}
                    {isInlineSvg && (
                        <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5 text-[11px]">
                            <button
                                type="button"
                                onClick={() => setViewMode('code')}
                                className={`rounded-md px-2 py-0.5 font-medium ${
                                    viewMode === 'code' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                                }`}
                            >
                                Source
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('preview')}
                                className={`rounded-md px-2 py-0.5 font-medium ${
                                    viewMode === 'preview' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground'
                                }`}
                            >
                                SVG Preview
                            </button>
                        </div>
                    )}
                </div>

                <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2.5 size-3 text-muted-foreground" />
                    <Input
                        value={findText}
                        onChange={(e) => setFindText(e.target.value)}
                        placeholder="Find in payload…"
                        className="h-7 w-44 rounded-lg pl-7 pr-12 text-[11px]"
                    />
                    {findText && (
                        <span className="pointer-events-none absolute right-2 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {matchCount}
                        </span>
                    )}
                </div>
            </div>

            {viewMode === 'form' && isFormUrlEncoded ? (
                <div className="divide-y divide-border rounded-xl border border-border/80">
                    {parsedFormRows.map(([k, v], i) => (
                        <div key={`${k}-${i}`} className="grid grid-cols-12 gap-2 px-3 py-2 font-mono text-xs">
                            <span className="col-span-4 truncate font-semibold text-muted-foreground">{k}</span>
                            <span className="selectable col-span-8 break-all text-foreground">{v}</span>
                        </div>
                    ))}
                </div>
            ) : viewMode === 'preview' && isInlineSvg ? (
                <div className="flex items-center justify-center rounded-xl border border-border bg-muted/20 p-6">
                    <img
                        src={`data:image/svg+xml;utf8,${encodeURIComponent(body)}`}
                        alt="SVG payload preview"
                        className="max-h-64 max-w-full object-contain"
                    />
                </div>
            ) : (
                <CodeEditor
                    value={body}
                    language={lang}
                    readOnly
                    minHeight="160px"
                    maxHeight="480px"
                    defaultPrettyJson
                />
            )}
        </div>
    );
}

export function InspectorView({
    entries,
    tunnels = [],
    embedded = false,
    tunnelScope,
    capturePaused = false,
    onToggleCapturePaused,
    onOpenTunnelDetail,
    focusEntryId,
    onClearFocusEntry,
    onEntriesChanged,
}: InspectorViewProps) {
    const [q, setQ] = useState('');
    const [methodFilter, setMethodFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [tunnelFilter, setTunnelFilter] = useState('');
    const [resourceMode, setResourceMode] = useState<ResourceMode>('all');
    const [headerQuery, setHeaderQuery] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [replaying, setReplaying] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [confirmClearOpen, setConfirmClearOpen] = useState(false);
    const [explaining, setExplaining] = useState(false);
    const [aiExplanation, setAiExplanation] = useState<{ entryId: string; text: string } | null>(null);

    // Edit & Replay modal
    const [editOpen, setEditOpen] = useState(false);
    const [editMethod, setEditMethod] = useState('POST');
    const [editPath, setEditPath] = useState('/');
    const [editQueryRows, setEditQueryRows] = useState<KeyValueRow[]>([]);
    const [editHeaderRows, setEditHeaderRows] = useState<KeyValueRow[]>([]);
    const [editBody, setEditBody] = useState('');
    const [editBodyLang, setEditBodyLang] = useState<'json' | 'html' | 'xml' | 'text'>('json');

    // Side-by-Side Diff modal with searchable Compare-Against picker
    const [diffOpen, setDiffOpen] = useState(false);
    const [diffRightId, setDiffRightId] = useState('');
    const [diffPickerOpen, setDiffPickerOpen] = useState(false);
    const [diffPickerQuery, setDiffPickerQuery] = useState('');
    const [diffOnlyChanges, setDiffOnlyChanges] = useState(false);
    const [diffLoading, setDiffLoading] = useState(false);
    const [diffResult, setDiffResult] = useState<EntryDiffResult | null>(null);
    const [diffError, setDiffError] = useState<string | null>(null);

    useEffect(() => {
        if (focusEntryId) {
            setSelectedId(focusEntryId);
            onClearFocusEntry?.();
        }
    }, [focusEntryId, onClearFocusEntry]);

    const scopedBaseEntries = useMemo(() => {
        if (!tunnelScope) return entries;
        return entries.filter((e) => entryMatchesScope(e, tunnelScope));
    }, [entries, tunnelScope]);

    const scopePills = useMemo(() => {
        if (tunnelScope) return [];
        const counts = new Map<string, number>();
        for (const e of entries) {
            const sk = getEntryScopeKey(e);
            counts.set(sk, (counts.get(sk) ?? 0) + 1);
        }
        const seen = new Set<string>();
        const items: { scopeKey: string; label: string; count: number; tunnelId?: string }[] = [];
        for (const t of tunnels) {
            if (t.kind === 'tcp' || t.kind === 'cli-tcp') continue;
            const sk = getTunnelScopeKey(t);
            if (seen.has(sk)) continue;
            seen.add(sk);
            const count = entries.filter((e) =>
                entryMatchesScope(e, { scopeKey: sk, tunnelKeys: t.tunnel_keys ?? [] }),
            ).length;
            items.push({ scopeKey: sk, label: t.name, count, tunnelId: t.id });
        }
        for (const [sk, count] of counts.entries()) {
            if (!seen.has(sk)) {
                seen.add(sk);
                items.push({ scopeKey: sk, label: formatScopeLabel(sk, tunnels), count });
            }
        }
        return items;
    }, [entries, tunnelScope, tunnels]);

    const activeTunnelFilterMatch = useMemo(
        () => scopePills.find((p) => p.scopeKey === tunnelFilter) ?? null,
        [scopePills, tunnelFilter],
    );

    const preResourceEntries = useMemo(() => {
        const needle = q.trim().toLowerCase();
        return scopedBaseEntries.filter((e) => {
            if (methodFilter && e.method.toUpperCase() !== methodFilter) return false;
            if (!tunnelScope && tunnelFilter) {
                const matchedTunnel = tunnels.find((t) => getTunnelScopeKey(t) === tunnelFilter);
                const matches = matchedTunnel
                    ? entryMatchesScope(e, {
                          scopeKey: tunnelFilter,
                          tunnelKeys: matchedTunnel.tunnel_keys ?? [],
                      })
                    : getEntryScopeKey(e) === tunnelFilter || e.tunnel_key === tunnelFilter;
                if (!matches) return false;
            }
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
                (e.request_body?.toLowerCase().includes(needle) ?? false) ||
                (e.response_body?.toLowerCase().includes(needle) ?? false)
            );
        });
    }, [methodFilter, q, scopedBaseEntries, statusFilter, tunnelFilter, tunnelScope, tunnels]);

    const resourceCounts = useMemo(() => {
        const map = new Map<ResourceMode, number>();
        for (const e of preResourceEntries) {
            const mode = classifyResourceMode(e);
            map.set(mode, (map.get(mode) ?? 0) + 1);
            if (e.webhook && mode !== 'webhook') {
                map.set('webhook', (map.get('webhook') ?? 0) + 1);
            }
        }
        return map;
    }, [preResourceEntries]);

    const filtered = useMemo(() => {
        if (resourceMode === 'all') return preResourceEntries;
        return preResourceEntries.filter((e) => {
            if (resourceMode === 'webhook') {
                return Boolean(e.webhook);
            }
            return classifyResourceMode(e) === resourceMode;
        });
    }, [preResourceEntries, resourceMode]);

    const selected = useMemo(
        () => filtered.find((e) => e.id === selectedId) ?? filtered[0] ?? null,
        [filtered, selectedId],
    );

    const diffCandidates = useMemo(() => {
        const qNeedle = diffPickerQuery.trim().toLowerCase();
        return scopedBaseEntries
            .filter((e) => e.id !== selected?.id)
            .filter((e) => {
                if (!qNeedle) return true;
                return (
                    e.method.toLowerCase().includes(qNeedle) ||
                    e.path.toLowerCase().includes(qNeedle) ||
                    String(e.status ?? '').includes(qNeedle) ||
                    e.tunnel_key.toLowerCase().includes(qNeedle) ||
                    (e.webhook?.title.toLowerCase().includes(qNeedle) ?? false) ||
                    new Date(e.started_at_ms).toLocaleTimeString().toLowerCase().includes(qNeedle)
                );
            });
    }, [diffPickerQuery, scopedBaseEntries, selected?.id]);

    const diffRightEntry = useMemo(
        () => scopedBaseEntries.find((e) => e.id === diffRightId) ?? null,
        [diffRightId, scopedBaseEntries],
    );

    const listRef = useRef<HTMLDivElement>(null);
    const virtualizer = useVirtualizer({
        count: filtered.length,
        getScrollElement: () => listRef.current,
        estimateSize: () => 58,
        overscan: 8,
    });

    async function handleReplay(id: string) {
        setReplaying(true);
        try {
            const created = await inspectorReplay(id);
            setSelectedId(created.id);
            onEntriesChanged();
            toast.success('Request replayed', {
                description: `${created.method} ${created.path} → HTTP ${created.status ?? '—'}`,
            });
        } catch (err) {
            toast.error('Replay failed', { description: String(err) });
        } finally {
            setReplaying(false);
        }
    }

    function openEditReplay(entry: TrafficEntry) {
        setEditMethod(entry.method);
        setEditPath(entry.path);
        setEditQueryRows(queryStringToRows(entry.query));
        setEditHeaderRows(pairsToRows(entry.request_headers));
        setEditBody(entry.request_body ?? '');
        const ct = findHeader(entry.request_headers, 'content-type');
        const detected = detectCodeLanguage(ct, entry.request_body);
        setEditBodyLang(
            detected === 'json' || detected === 'html' || detected === 'xml' ? detected : 'text',
        );
        setEditOpen(true);
    }

    async function submitEditReplay() {
        if (!selected) return;
        setReplaying(true);
        try {
            const queryStr = rowsToQueryString(editQueryRows);
            const created = await inspectorReplayModified({
                parent_entry_id: selected.id,
                tunnel_key: selected.tunnel_key,
                scope_key: selected.scope_key ?? tunnelScope?.scopeKey ?? null,
                local_target: selected.local_target,
                public_url: selected.public_url,
                method: editMethod,
                path: editPath,
                query: queryStr || null,
                headers: rowsToPairs(editHeaderRows),
                body: editBody || null,
            });
            setEditOpen(false);
            setSelectedId(created.id);
            onEntriesChanged();
            toast.success('Modified request replayed', {
                description: `${created.method} ${created.path} → HTTP ${created.status ?? '—'}`,
            });
        } catch (err) {
            toast.error('Modified replay failed', { description: String(err) });
        } finally {
            setReplaying(false);
        }
    }

    async function handleExport(format: string) {
        if (!selected) return;
        try {
            const res = await inspectorExport(selected.id, format);
            await copyToClipboard(res.body);
            toast.success(
                format === 'ai'
                    ? 'Copied AI debug context (secrets redacted)'
                    : `Copied ${format.toUpperCase()} snippet to clipboard`,
            );
        } catch (err) {
            toast.error('Export failed', { description: String(err) });
        }
    }

    async function handleExplainWithAi() {
        if (!selected) return;
        setExplaining(true);
        try {
            const text = await aiExplainEntry(selected.id);
            setAiExplanation({ entryId: selected.id, text });
        } catch (err) {
            toast.error('AI Explain unavailable', { description: String(err) });
        } finally {
            setExplaining(false);
        }
    }

    async function runDiff(rightId: string) {
        if (!selected || !rightId) return;
        setDiffRightId(rightId);
        setDiffPickerOpen(false);
        setDiffError(null);
        setDiffLoading(true);
        try {
            const res = await inspectorDiff(selected.id, rightId);
            setDiffResult(res);
        } catch (err) {
            setDiffError(String(err));
        } finally {
            setDiffLoading(false);
        }
    }

    function openDiffModal() {
        if (!selected) return;
        setDiffPickerQuery('');
        const candidate = scopedBaseEntries.find((e) => e.id !== selected.id);
        setDiffOpen(true);
        if (candidate) {
            void runDiff(candidate.id);
        } else {
            setDiffResult(null);
        }
    }

    const activeClearScope = tunnelScope?.scopeKey ?? (tunnelFilter || null);
    const activeClearLabel = tunnelScope?.label ?? activeTunnelFilterMatch?.label ?? null;
    const clearableCount = activeClearScope
        ? tunnelScope
            ? scopedBaseEntries.length
            : (activeTunnelFilterMatch?.count ?? filtered.length)
        : scopedBaseEntries.length;

    async function handleConfirmClear() {
        setClearing(true);
        try {
            await inspectorClear(activeClearScope);
            setSelectedId(null);
            setConfirmClearOpen(false);
            onEntriesChanged();
            toast.success(
                activeClearLabel ? `Cleared ${activeClearLabel} traffic` : 'Cleared all inspector traffic',
            );
        } catch (err) {
            toast.error('Failed to clear traffic', { description: String(err) });
        } finally {
            setClearing(false);
        }
    }

    const filteredReqHeaders = useMemo(() => {
        if (!selected) return [];
        const needle = headerQuery.trim().toLowerCase();
        if (!needle) return selected.request_headers;
        return selected.request_headers.filter(
            ([k, v]) => k.toLowerCase().includes(needle) || v.toLowerCase().includes(needle),
        );
    }, [headerQuery, selected]);

    const filteredRespHeaders = useMemo(() => {
        if (!selected) return [];
        const needle = headerQuery.trim().toLowerCase();
        if (!needle) return selected.response_headers;
        return selected.response_headers.filter(
            ([k, v]) => k.toLowerCase().includes(needle) || v.toLowerCase().includes(needle),
        );
    }, [headerQuery, selected]);

    const visibleRespDiffRows = useMemo(
        () =>
            (diffResult?.response_body ?? []).filter((r) => !diffOnlyChanges || r.kind !== 'unchanged'),
        [diffOnlyChanges, diffResult?.response_body],
    );

    const visibleReqDiffRows = useMemo(
        () =>
            (diffResult?.request_body ?? []).filter((r) => !diffOnlyChanges || r.kind !== 'unchanged'),
        [diffOnlyChanges, diffResult?.request_body],
    );

    return (
        <div
            className={
                embedded
                    ? 'flex h-full min-h-0 flex-col gap-3.5'
                    : 'flex h-[calc(100dvh-100px)] min-h-[500px] flex-col gap-3.5'
            }
        >
            {!embedded && (
                <PageHeader
                    className="mb-0"
                    title="Inspector"
                    description="Inspect live HTTP, WebSocket, and SSE traffic across all active tunnels."
                    actions={
                        <Button
                            variant="outline"
                            size="default"
                            onClick={() => setConfirmClearOpen(true)}
                            disabled={clearableCount === 0 || clearing}
                        >
                            {clearing ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                            {activeClearLabel
                                ? `Clear ${activeClearLabel} (${clearableCount})`
                                : `Clear All (${clearableCount})`}
                        </Button>
                    }
                />
            )}

            {embedded && capturePaused && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs">
                    <div className="flex items-center gap-2 text-amber-500">
                        <Pause className="size-3.5 shrink-0" />
                        <span>
                            Traffic capture is paused for <strong>{tunnelScope?.label}</strong>. Requests still flow
                            normally through your tunnel.
                        </span>
                    </div>
                    {onToggleCapturePaused && (
                        <Button variant="outline" size="sm" onClick={onToggleCapturePaused}>
                            <Play className="size-3" />
                            Resume Capture
                        </Button>
                    )}
                </div>
            )}

            {/* Filter Toolbar: Global Tunnel Scope Pills + Search + Base UI Selects + DevTools Resource Strip */}
            <div className="space-y-2 rounded-2xl bg-card p-3">
                {!embedded && scopePills.length > 0 && (
                    <div className="flex min-w-0 items-center gap-2 border-b border-border/50 pb-2">
                        <span className="shrink-0 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Scope
                        </span>
                        <FilterGroup
                            className="flex-1"
                            ariaLabel="Filter traffic by tunnel scope"
                            value={tunnelFilter}
                            onValueChange={setTunnelFilter}
                            items={[
                                { id: '', label: 'All Tunnels', count: entries.length },
                                ...scopePills.map((pill) => ({
                                    id: pill.scopeKey,
                                    label: pill.label,
                                    count: pill.count,
                                })),
                            ]}
                        />
                        {activeTunnelFilterMatch?.tunnelId && onOpenTunnelDetail && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 shrink-0 gap-1 px-2 text-xs text-primary"
                                onClick={() => onOpenTunnelDetail(activeTunnelFilterMatch.tunnelId!)}
                            >
                                Open {activeTunnelFilterMatch.label} Workspace
                                <ArrowUpRight className="size-3.5" />
                            </Button>
                        )}
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            placeholder={
                                tunnelScope
                                    ? `Search ${tunnelScope.label} paths, webhooks, payloads…`
                                    : 'Search path, webhook event, provider, body…'
                            }
                            className="h-8 rounded-xl pl-8 pr-8 text-xs"
                        />
                        {q && (
                            <button
                                type="button"
                                aria-label="Clear search"
                                onClick={() => setQ('')}
                                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                                <X className="size-3.5" />
                            </button>
                        )}
                    </div>
                    <AppSelect
                        size="sm"
                        value={methodFilter}
                        onValueChange={setMethodFilter}
                        options={METHOD_OPTIONS}
                        className="w-32"
                        aria-label="Filter by HTTP method"
                    />
                    <AppSelect
                        size="sm"
                        value={statusFilter}
                        onValueChange={setStatusFilter}
                        options={STATUS_OPTIONS}
                        className="w-32"
                        aria-label="Filter by HTTP status"
                    />
                    {embedded && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setConfirmClearOpen(true)}
                            disabled={clearableCount === 0 || clearing}
                        >
                            {clearing ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                            Clear ({clearableCount})
                        </Button>
                    )}
                </div>

                {/* DevTools-style Grouped Resource Type Bar */}
                <div className="flex min-w-0 items-center gap-2">
                    <FilterGroup
                        className="flex-1"
                        ariaLabel="Filter traffic by resource type"
                        value={resourceMode}
                        onValueChange={(id) => setResourceMode(id as ResourceMode)}
                        items={RESOURCE_MODES.map((m) => ({
                            id: m.id,
                            label: m.label,
                            count: m.id === 'all' ? preResourceEntries.length : (resourceCounts.get(m.id) ?? 0),
                        }))}
                    />
                    {(q || methodFilter || statusFilter || (!tunnelScope && tunnelFilter) || resourceMode !== 'all') && (
                        <button
                            type="button"
                            onClick={() => {
                                setQ('');
                                setMethodFilter('');
                                setStatusFilter('');
                                if (!tunnelScope) setTunnelFilter('');
                                setResourceMode('all');
                            }}
                            className="shrink-0 px-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                        >
                            Reset
                        </button>
                    )}
                </div>
            </div>

            {/* Split Master-Detail Pane (Responsive at min-width) */}
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Left Virtualized Request Stream */}
                <div className="flex min-h-[220px] min-w-0 flex-col overflow-hidden rounded-2xl bg-card lg:col-span-5 lg:min-h-0">
                    <div className="flex items-center justify-between border-b border-border/50 px-4 py-2.5 text-xs font-medium text-muted-foreground">
                        <span>
                            {tunnelScope ? `${tunnelScope.label} Stream` : 'Traffic Stream'} ({filtered.length}
                            {filtered.length !== scopedBaseEntries.length ? ` / ${scopedBaseEntries.length}` : ''})
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px]">
                            <span
                                className={`size-1.5 rounded-full ${
                                    capturePaused ? 'bg-amber-500' : 'bg-success-solid'
                                }`}
                            />
                            {capturePaused ? 'Paused' : 'Live'}
                        </span>
                    </div>
                    <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
                        {filtered.length === 0 ? (
                            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                                <div className="mb-3 flex size-10 items-center justify-center rounded-2xl bg-muted">
                                    <Search className="size-4 text-muted-foreground" />
                                </div>
                                <p className="text-sm font-medium text-foreground">
                                    {entries.length === 0 ? 'No requests yet' : 'No matching requests'}
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {entries.length === 0
                                        ? 'Traffic flowing through your active tunnels appears here automatically.'
                                        : 'Adjust your resource filter, method, status, or search term.'}
                                </p>
                            </div>
                        ) : (
                            <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
                                {virtualizer.getVirtualItems().map((row) => {
                                    const entry = filtered[row.index];
                                    const active = selected?.id === entry.id;
                                    const rMode = classifyResourceMode(entry);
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
                                            className={`flex h-[58px] w-full cursor-pointer flex-col justify-center gap-0.5 border-b border-border/40 px-4 text-left transition-colors ${
                                                active ? 'bg-foreground/[0.08]' : 'hover:bg-foreground/[0.03]'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex min-w-0 items-center gap-1.5">
                                                    <span className="shrink-0 font-mono text-[11px] font-semibold text-foreground">
                                                        {entry.method}
                                                    </span>
                                                    <span className="truncate font-mono text-xs text-foreground">
                                                        {entry.path}
                                                    </span>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-1.5">
                                                    <Badge
                                                        variant={statusTone(entry.status)}
                                                        className="px-1.5 py-0 font-mono text-[10px]"
                                                    >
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
                                                    <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[9px] uppercase">
                                                        {rMode}
                                                    </span>
                                                    {entry.webhook ? (
                                                        <span
                                                            className="truncate rounded px-1.5 py-0.5 font-medium text-white"
                                                            style={{ backgroundColor: entry.webhook.badge_color }}
                                                        >
                                                            {entry.webhook.title}
                                                            {entry.webhook.event_label
                                                                ? ` · ${entry.webhook.event_label}`
                                                                : ''}
                                                        </span>
                                                    ) : (
                                                        <span className="truncate font-mono">{entry.tunnel_key}</span>
                                                    )}
                                                    {entry.parent_entry_id && (
                                                        <span className="shrink-0 text-success">replayed</span>
                                                    )}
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
                <div className="flex min-h-[300px] min-w-0 flex-col overflow-hidden rounded-2xl bg-card lg:col-span-7 lg:min-h-0">
                    {!selected ? (
                        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                            <p className="text-sm font-medium text-foreground">Select a request</p>
                            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                Inspect syntax-highlighted payloads, headers, decoded webhooks, WebSocket &amp; SSE frames,
                                edit &amp; replay, diff, or export.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Entry Header & Actions */}
                            <div className="flex flex-col gap-2.5 border-b border-border/60 px-4 py-3">
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                        <Badge variant={statusTone(selected.status)} className="shrink-0 font-mono">
                                            {selected.status ?? 'OPEN'}
                                        </Badge>
                                        <span className="selectable truncate font-mono text-xs font-semibold">
                                            {selected.method} {selected.path}
                                            {selected.query ? `?${selected.query}` : ''}
                                        </span>
                                    </div>
                                    <p className="selectable mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                        {selected.public_url} → {selected.local_target}
                                    </p>
                                </div>
                                <HorizontalScrollStrip ariaLabel="Request actions" className="w-full">
                                    <Button
                                        variant="default"
                                        size="xs"
                                        className="shrink-0"
                                        disabled={replaying}
                                        onClick={() => void handleReplay(selected.id)}
                                    >
                                        {replaying ? (
                                            <Loader2 className="size-3 animate-spin" />
                                        ) : (
                                            <RotateCcw className="size-3" />
                                        )}
                                        Replay
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        className="shrink-0"
                                        onClick={() => openEditReplay(selected)}
                                    >
                                        <Edit3 className="size-3" /> Edit &amp; Replay
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        className="shrink-0"
                                        disabled={entries.length < 2}
                                        onClick={openDiffModal}
                                    >
                                        <GitCompareArrows className="size-3" /> Diff
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        className="shrink-0"
                                        onClick={() => void handleExport('ai')}
                                        title="Copy redacted Markdown debug bundle for AI coding agents"
                                    >
                                        <Sparkles className="size-3 text-amber-500" /> Copy for AI
                                    </Button>
                                    <Button
                                        variant={selected.status != null && selected.status >= 400 ? 'secondary' : 'outline'}
                                        size="xs"
                                        className="shrink-0"
                                        disabled={explaining}
                                        onClick={() => void handleExplainWithAi()}
                                        title="Explain this request with AI Assistant"
                                    >
                                        {explaining ? (
                                            <Loader2 className="size-3 animate-spin" />
                                        ) : (
                                            <Sparkles className="size-3 text-amber-500" />
                                        )}
                                        Explain
                                    </Button>
                                    <DropdownMenu>
                                        <DropdownMenuTrigger
                                            render={<Button variant="outline" size="xs" className="shrink-0" />}
                                        >
                                            <Download className="size-3" /> Export
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuGroup>
                                                <DropdownMenuLabel>Copy Request As</DropdownMenuLabel>
                                                {EXPORT_FORMATS.map((fmt) => (
                                                    <DropdownMenuItem
                                                        key={fmt.id}
                                                        onClick={() => void handleExport(fmt.id)}
                                                    >
                                                        <Copy className="size-3 text-muted-foreground" />
                                                        {fmt.label}
                                                    </DropdownMenuItem>
                                                ))}
                                            </DropdownMenuGroup>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </HorizontalScrollStrip>
                            </div>

                            {/* AI Copilot Explanation Card */}
                            {aiExplanation && aiExplanation.entryId === selected.id && (
                                <div className="border-b border-amber-500/25 bg-amber-500/8 px-4 py-3 text-xs">
                                    <div className="mb-1.5 flex items-center justify-between gap-2">
                                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-500">
                                            <Sparkles className="size-3.5" /> AI Copilot Analysis
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setAiExplanation(null)}
                                            className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                                            aria-label="Dismiss AI analysis"
                                        >
                                            <X className="size-3.5" />
                                        </button>
                                    </div>
                                    <div className="selectable whitespace-pre-wrap leading-relaxed text-foreground">
                                        {aiExplanation.text}
                                    </div>
                                </div>
                            )}

                            {/* Decoded Webhook Summary Card */}
                            {selected.webhook && (
                                <div className="border-b border-border/60 bg-muted/35 px-4 py-2.5">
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
                                            <span className="selectable font-mono text-[11px] text-muted-foreground">
                                                ID: {selected.webhook.event_id}
                                            </span>
                                        )}
                                    </div>
                                    {selected.webhook.summary.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                            {selected.webhook.summary.map(([k, v]) => (
                                                <div
                                                    key={k}
                                                    className="rounded-lg border border-border bg-card px-2 py-1 text-[11px]"
                                                >
                                                    <span className="text-muted-foreground">{k}: </span>
                                                    <span className="selectable font-mono font-medium text-foreground">
                                                        {v}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Detail Tabs */}
                            <Tabs defaultValue="payload" className="flex min-h-0 flex-1 flex-col p-3.5">
                                <TabsList className="w-fit max-w-full overflow-x-auto">
                                    <TabsTrigger value="payload">Payload</TabsTrigger>
                                    <TabsTrigger value="headers">
                                        Headers ({selected.request_headers.length + selected.response_headers.length})
                                    </TabsTrigger>
                                    <TabsTrigger value="response">Response</TabsTrigger>
                                    <TabsTrigger value="ws">WS ({selected.ws_frames.length})</TabsTrigger>
                                    <TabsTrigger value="sse">SSE ({selected.sse_events.length})</TabsTrigger>
                                </TabsList>

                                <TabsContent value="payload" className="mt-3 min-h-0 flex-1 overflow-y-auto">
                                    <PayloadViewer
                                        body={selected.request_body}
                                        skippedReason={selected.request_body_skipped}
                                        contentType={findHeader(selected.request_headers, 'content-type')}
                                        emptyLabel="Empty request body."
                                    />
                                </TabsContent>

                                <TabsContent value="headers" className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto">
                                    <div className="relative max-w-xs">
                                        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            value={headerQuery}
                                            onChange={(e) => setHeaderQuery(e.target.value)}
                                            placeholder="Filter headers…"
                                            className="h-7.5 rounded-lg pl-8 text-xs"
                                        />
                                    </div>
                                    <div>
                                        <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                            Request Headers ({filteredReqHeaders.length})
                                        </h4>
                                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                            {filteredReqHeaders.length === 0 ? (
                                                <p className="px-3 py-3 text-xs text-muted-foreground">No matching headers.</p>
                                            ) : (
                                                filteredReqHeaders.map(([k, v], i) => (
                                                    <div
                                                        key={`${k}-${i}`}
                                                        className="grid grid-cols-12 gap-2 px-3 py-1.5 font-mono text-[11px]"
                                                    >
                                                        <span className="col-span-4 truncate font-semibold text-muted-foreground">
                                                            {k}
                                                        </span>
                                                        <span className="selectable col-span-8 break-all text-foreground">
                                                            {v}
                                                        </span>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                    <div>
                                        <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                            Response Headers ({filteredRespHeaders.length})
                                        </h4>
                                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                            {filteredRespHeaders.length === 0 ? (
                                                <p className="px-3 py-3 text-xs text-muted-foreground">No matching headers.</p>
                                            ) : (
                                                filteredRespHeaders.map(([k, v], i) => (
                                                    <div
                                                        key={`${k}-${i}`}
                                                        className="grid grid-cols-12 gap-2 px-3 py-1.5 font-mono text-[11px]"
                                                    >
                                                        <span className="col-span-4 truncate font-semibold text-muted-foreground">
                                                            {k}
                                                        </span>
                                                        <span className="selectable col-span-8 break-all text-foreground">
                                                            {v}
                                                        </span>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                </TabsContent>

                                <TabsContent value="response" className="mt-3 min-h-0 flex-1 overflow-y-auto">
                                    <PayloadViewer
                                        body={selected.response_body}
                                        skippedReason={selected.response_body_skipped}
                                        contentType={findHeader(selected.response_headers, 'content-type')}
                                        emptyLabel="No response body captured."
                                    />
                                </TabsContent>

                                <TabsContent value="ws" className="mt-3 min-h-0 flex-1 overflow-y-auto">
                                    {selected.ws_frames.length === 0 ? (
                                        <p className="py-4 text-xs text-muted-foreground">
                                            No WebSocket frames recorded for this entry.
                                        </p>
                                    ) : (
                                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                            {selected.ws_frames.map((frame, i) => (
                                                <div key={i} className="space-y-1.5 p-3 font-mono text-[11px]">
                                                    <div className="flex items-center justify-between text-muted-foreground">
                                                        <span>
                                                            {frame.direction === 'in' || frame.direction === 'client_to_local'
                                                                ? '↑ Client → Local'
                                                                : '↓ Local → Client'}{' '}
                                                            · {frame.opcode}
                                                        </span>
                                                        <span className="tabular-nums">{frame.size_bytes} B</span>
                                                    </div>
                                                    <CodeEditor
                                                        value={frame.preview}
                                                        language={detectCodeLanguage(null, frame.preview)}
                                                        readOnly
                                                        minHeight="48px"
                                                        maxHeight="200px"
                                                        showToolbar={false}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </TabsContent>

                                <TabsContent value="sse" className="mt-3 min-h-0 flex-1 overflow-y-auto">
                                    {selected.sse_events.length === 0 ? (
                                        <p className="py-4 text-xs text-muted-foreground">
                                            No SSE events recorded for this entry.
                                        </p>
                                    ) : (
                                        <AiStreamViewer
                                            events={selected.sse_events}
                                            startedAtMs={selected.started_at_ms}
                                        />
                                    )}
                                </TabsContent>
                            </Tabs>
                        </>
                    )}
                </div>
            </div>

            {/* Advanced Edit & Replay Dialog */}
            <Dialog open={editOpen} onOpenChange={(next) => !replaying && setEditOpen(next)}>
                <DialogContent className="max-w-3xl">
                    <DialogHeader>
                        <DialogTitle>Edit &amp; Replay Request</DialogTitle>
                        <DialogDescription>
                            Modify method, path, query parameters, headers, or body and fire directly to your local server.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogBody className="space-y-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <AppSelect
                                value={editMethod}
                                onValueChange={setEditMethod}
                                options={EDIT_METHOD_OPTIONS}
                                className="w-28 font-mono"
                                aria-label="HTTP Method"
                            />
                            <Input
                                value={editPath}
                                onChange={(e) => setEditPath(e.target.value)}
                                className="min-w-[200px] flex-1 font-mono text-xs"
                                placeholder="/webhooks/stripe"
                            />
                        </div>

                        <HeaderKvEditor
                            mode="query"
                            title="Query Parameters"
                            rows={editQueryRows}
                            onChange={setEditQueryRows}
                        />

                        <HeaderKvEditor
                            mode="headers"
                            title="Request Headers"
                            rows={editHeaderRows}
                            onChange={setEditHeaderRows}
                        />

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                    Request Body
                                </span>
                                <AppSelect
                                    size="sm"
                                    value={editBodyLang}
                                    onValueChange={(v) => setEditBodyLang(v as 'json' | 'html' | 'xml' | 'text')}
                                    options={[
                                        { value: 'json', label: 'JSON' },
                                        { value: 'html', label: 'HTML' },
                                        { value: 'xml', label: 'XML' },
                                        { value: 'text', label: 'Plain Text' },
                                    ]}
                                    className="w-28"
                                    aria-label="Body syntax mode"
                                />
                            </div>
                            <CodeEditor
                                value={editBody}
                                onChange={setEditBody}
                                language={editBodyLang}
                                minHeight="180px"
                                maxHeight="320px"
                                placeholder='{"event": "invoice.paid"}'
                            />
                        </div>
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="outline" disabled={replaying} onClick={() => setEditOpen(false)}>
                            Cancel
                        </Button>
                        <Button variant="default" disabled={replaying} onClick={() => void submitEditReplay()}>
                            {replaying ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
                            {replaying ? 'Sending…' : 'Send Modified Replay'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Responsive Side-by-Side Diff Dialog with Searchable Compare-Against Picker */}
            <Dialog open={diffOpen} onOpenChange={setDiffOpen}>
                <DialogContent className="max-w-5xl">
                    <DialogHeader>
                        <DialogTitle>Side-by-Side Request &amp; Response Diff</DialogTitle>
                        <DialogDescription>
                            Compare the selected request against any other captured request.
                        </DialogDescription>
                    </DialogHeader>

                    <DialogBody className="space-y-3.5">
                        {/* Searchable Compare Against Picker */}
                        <div className="flex flex-wrap items-center gap-2.5">
                            <span className="shrink-0 text-xs font-medium text-muted-foreground">Compare against:</span>
                            <Popover open={diffPickerOpen} onOpenChange={setDiffPickerOpen}>
                                <PopoverTrigger
                                    render={
                                        <button
                                            type="button"
                                            className="flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-border/80 bg-input/60 px-3 text-left font-mono text-xs text-foreground transition-colors hover:bg-input/80"
                                        >
                                            <span className="truncate">
                                                {diffRightEntry
                                                    ? `${diffRightEntry.method} ${diffRightEntry.path} (${diffRightEntry.status ?? '…'}) — ${new Date(diffRightEntry.started_at_ms).toLocaleTimeString()}`
                                                    : 'Search & select request to compare…'}
                                            </span>
                                            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
                                        </button>
                                    }
                                />
                                <PopoverContent
                                    align="start"
                                    sideOffset={6}
                                    className="w-[min(560px,calc(100vw-4rem))] gap-0 overflow-hidden p-0"
                                >
                                    <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
                                        <Search className="size-3.5 shrink-0 text-muted-foreground" />
                                        <input
                                            autoFocus
                                            value={diffPickerQuery}
                                            onChange={(e) => setDiffPickerQuery(e.target.value)}
                                            placeholder="Search method, path, status, tunnel, or time…"
                                            className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
                                        />
                                        {diffPickerQuery && (
                                            <button
                                                type="button"
                                                onClick={() => setDiffPickerQuery('')}
                                                className="text-muted-foreground hover:text-foreground"
                                            >
                                                <X className="size-3.5" />
                                            </button>
                                        )}
                                    </div>
                                    <div className="max-h-64 divide-y divide-border/40 overflow-y-auto p-1">
                                        {diffCandidates.length === 0 ? (
                                            <div className="py-6 text-center text-xs text-muted-foreground">
                                                No matching requests found.
                                            </div>
                                        ) : (
                                            diffCandidates.map((e) => {
                                                const active = e.id === diffRightId;
                                                return (
                                                    <button
                                                        key={e.id}
                                                        type="button"
                                                        onClick={() => void runDiff(e.id)}
                                                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left font-mono text-xs transition-colors ${
                                                            active
                                                                ? 'bg-foreground/[0.09] text-foreground'
                                                                : 'hover:bg-foreground/[0.04]'
                                                        }`}
                                                    >
                                                        <div className="flex min-w-0 items-center gap-2">
                                                            <span className="shrink-0 font-semibold">{e.method}</span>
                                                            <span className="truncate">{e.path}</span>
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-2">
                                                            <Badge
                                                                variant={statusTone(e.status)}
                                                                className="px-1.5 py-0 text-[10px]"
                                                            >
                                                                {e.status ?? '…'}
                                                            </Badge>
                                                            <span className="text-[10px] text-muted-foreground tabular-nums">
                                                                {new Date(e.started_at_ms).toLocaleTimeString()}
                                                            </span>
                                                            {active && <Check className="size-3.5 text-success" />}
                                                        </div>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </PopoverContent>
                            </Popover>

                            <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
                                <input
                                    type="checkbox"
                                    checked={diffOnlyChanges}
                                    onChange={(e) => setDiffOnlyChanges(e.target.checked)}
                                    className="size-3.5 accent-primary"
                                />
                                Changes only
                            </label>
                        </div>

                        {diffError && (
                            <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                {diffError}
                            </p>
                        )}

                        {diffLoading && (
                            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                                <Loader2 className="size-4 animate-spin" />
                                Computing diff…
                            </div>
                        )}

                        {!diffLoading && diffResult && (
                            <div className="min-w-0 space-y-3">
                                <div className="grid grid-cols-1 gap-2 rounded-xl border border-border/70 bg-muted/40 p-2.5 font-mono text-[11px] sm:grid-cols-2">
                                    <div className="min-w-0 truncate">
                                        <span className="font-semibold text-muted-foreground">Left: </span>
                                        {diffResult.left_summary}
                                    </div>
                                    <div className="min-w-0 truncate">
                                        <span className="font-semibold text-muted-foreground">Right: </span>
                                        {diffResult.right_summary}
                                    </div>
                                </div>

                                <Tabs defaultValue="resp_body" className="min-w-0">
                                    <TabsList className="w-fit max-w-full overflow-x-auto">
                                        <TabsTrigger value="resp_body">
                                            Response Body ({visibleRespDiffRows.length})
                                        </TabsTrigger>
                                        <TabsTrigger value="req_body">
                                            Request Body ({visibleReqDiffRows.length})
                                        </TabsTrigger>
                                        <TabsTrigger value="resp_headers">
                                            Response Headers ({diffResult.response_headers.length})
                                        </TabsTrigger>
                                        <TabsTrigger value="req_headers">
                                            Request Headers ({diffResult.request_headers.length})
                                        </TabsTrigger>
                                    </TabsList>

                                    <TabsContent
                                        value="resp_body"
                                        className="mt-2.5 max-h-[46vh] min-w-0 overflow-auto rounded-xl border border-border/70 font-mono text-[11px]"
                                    >
                                        {visibleRespDiffRows.length === 0 ? (
                                            <p className="p-4 text-center text-xs text-muted-foreground">
                                                {diffOnlyChanges
                                                    ? 'Response bodies are identical.'
                                                    : 'No response body content.'}
                                            </p>
                                        ) : (
                                            <div className="min-w-[600px]">
                                                {visibleRespDiffRows.map((row, idx) => (
                                                    <div
                                                        key={idx}
                                                        className={`grid grid-cols-2 border-b border-border/40 ${
                                                            row.kind === 'added'
                                                                ? 'bg-emerald-500/12'
                                                                : row.kind === 'removed'
                                                                  ? 'bg-red-500/12'
                                                                  : row.kind === 'changed'
                                                                    ? 'bg-amber-500/12'
                                                                    : ''
                                                        }`}
                                                    >
                                                        <div className="flex min-w-0 gap-2 px-2.5 py-0.5">
                                                            <span className="w-7 shrink-0 text-right text-muted-foreground/60 select-none">
                                                                {row.left_line ?? ''}
                                                            </span>
                                                            <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                                                                {row.left_text ?? ''}
                                                            </span>
                                                        </div>
                                                        <div className="flex min-w-0 gap-2 border-l border-border/60 px-2.5 py-0.5">
                                                            <span className="w-7 shrink-0 text-right text-muted-foreground/60 select-none">
                                                                {row.right_line ?? ''}
                                                            </span>
                                                            <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                                                                {row.right_text ?? ''}
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </TabsContent>

                                    <TabsContent
                                        value="req_body"
                                        className="mt-2.5 max-h-[46vh] min-w-0 overflow-auto rounded-xl border border-border/70 font-mono text-[11px]"
                                    >
                                        {visibleReqDiffRows.length === 0 ? (
                                            <p className="p-4 text-center text-xs text-muted-foreground">
                                                {diffOnlyChanges
                                                    ? 'Request bodies are identical.'
                                                    : 'No request body content.'}
                                            </p>
                                        ) : (
                                            <div className="min-w-[600px]">
                                                {visibleReqDiffRows.map((row, idx) => (
                                                    <div
                                                        key={idx}
                                                        className={`grid grid-cols-2 border-b border-border/40 ${
                                                            row.kind === 'added'
                                                                ? 'bg-emerald-500/12'
                                                                : row.kind === 'removed'
                                                                  ? 'bg-red-500/12'
                                                                  : row.kind === 'changed'
                                                                    ? 'bg-amber-500/12'
                                                                    : ''
                                                        }`}
                                                    >
                                                        <div className="flex min-w-0 gap-2 px-2.5 py-0.5">
                                                            <span className="w-7 shrink-0 text-right text-muted-foreground/60 select-none">
                                                                {row.left_line ?? ''}
                                                            </span>
                                                            <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                                                                {row.left_text ?? ''}
                                                            </span>
                                                        </div>
                                                        <div className="flex min-w-0 gap-2 border-l border-border/60 px-2.5 py-0.5">
                                                            <span className="w-7 shrink-0 text-right text-muted-foreground/60 select-none">
                                                                {row.right_line ?? ''}
                                                            </span>
                                                            <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                                                                {row.right_text ?? ''}
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </TabsContent>

                                    <TabsContent
                                        value="resp_headers"
                                        className="mt-2.5 max-h-[46vh] min-w-0 overflow-auto rounded-xl border border-border/70 font-mono text-[11px]"
                                    >
                                        {diffResult.response_headers
                                            .filter((h) => !diffOnlyChanges || h.kind !== 'unchanged')
                                            .map((h) => (
                                                <div
                                                    key={h.name}
                                                    className={`grid grid-cols-12 gap-2 border-b border-border/40 px-3 py-1.5 ${
                                                        h.kind !== 'unchanged' ? 'bg-amber-500/10' : ''
                                                    }`}
                                                >
                                                    <span className="col-span-3 truncate font-semibold text-muted-foreground">
                                                        {h.name}
                                                    </span>
                                                    <span className="col-span-4 break-all">{h.left ?? '—'}</span>
                                                    <span className="col-span-5 break-all border-l border-border/60 pl-2">
                                                        {h.right ?? '—'}
                                                    </span>
                                                </div>
                                            ))}
                                    </TabsContent>

                                    <TabsContent
                                        value="req_headers"
                                        className="mt-2.5 max-h-[46vh] min-w-0 overflow-auto rounded-xl border border-border/70 font-mono text-[11px]"
                                    >
                                        {diffResult.request_headers
                                            .filter((h) => !diffOnlyChanges || h.kind !== 'unchanged')
                                            .map((h) => (
                                                <div
                                                    key={h.name}
                                                    className={`grid grid-cols-12 gap-2 border-b border-border/40 px-3 py-1.5 ${
                                                        h.kind !== 'unchanged' ? 'bg-amber-500/10' : ''
                                                    }`}
                                                >
                                                    <span className="col-span-3 truncate font-semibold text-muted-foreground">
                                                        {h.name}
                                                    </span>
                                                    <span className="col-span-4 break-all">{h.left ?? '—'}</span>
                                                    <span className="col-span-5 break-all border-l border-border/60 pl-2">
                                                        {h.right ?? '—'}
                                                    </span>
                                                </div>
                                            ))}
                                    </TabsContent>
                                </Tabs>
                            </div>
                        )}
                    </DialogBody>

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDiffOpen(false)}>
                            Close
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <ConfirmDialog
                open={confirmClearOpen}
                onOpenChange={setConfirmClearOpen}
                title={
                    activeClearLabel
                        ? `Clear ${clearableCount} captured requests for "${activeClearLabel}"?`
                        : `Clear all ${clearableCount} captured requests?`
                }
                description={
                    activeClearLabel
                        ? 'This clears only this tunnel’s traffic history. Other active tunnels and saved rules will not be affected.'
                        : 'This clears the local traffic inspector history across all tunnels. Active tunnels and saved rules will not be affected.'
                }
                confirmLabel={activeClearLabel ? `Clear ${activeClearLabel}` : 'Clear Inspector'}
                busy={clearing}
                onConfirm={handleConfirmClear}
            />
        </div>
    );
}
