import { Inbox, Loader2, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { PageHeader } from '@telpora/ui/page-header';
import { AppSelect } from '@/components/app-select';
import { CodeEditor, detectCodeLanguage } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { SearchableSelect } from '@/components/searchable-select';
import {
    cloudInboxDelete,
    cloudInboxGet,
    cloudInboxList,
    cloudInboxReplay,
    cloudInboxReplayAll,
    cloudSubdomainsList,
} from '@/lib/tauri';

interface InboxDeliveryRow {
    id: string;
    reserved_subdomain_id: number;
    subdomain?: string;
    method: string;
    path: string;
    status: string;
    last_response_status: number | null;
    received_at: string;
    body_size: number;
}

interface InboxDeliveryDetail {
    id: string;
    subdomain?: string;
    method: string;
    path: string;
    query_string?: string | null;
    headers?: [string, string][];
    body_utf8?: string | null;
    body_base64?: string | null;
    body_size: number;
    source_ip?: string;
    status: string;
    replay_attempts?: number;
    last_response_status?: number | null;
    received_at: string;
}

interface SubdomainRow {
    id: number;
    subdomain: string;
    webhook_inbox_enabled?: boolean;
}

const STATUS_OPTIONS = [
    { value: '', label: 'All Status' },
    { value: 'queued', label: 'Queued' },
    { value: 'replayed', label: 'Replayed' },
    { value: 'failed', label: 'Failed' },
];

interface InboxViewProps {
    embedded?: boolean;
    initialSubdomainName?: string;
}

export function InboxView({ embedded = false, initialSubdomainName }: InboxViewProps = {}) {
    const [deliveries, setDeliveries] = useState<InboxDeliveryRow[]>([]);
    const [subdomains, setSubdomains] = useState<SubdomainRow[]>([]);
    const [subdomainFilter, setSubdomainFilter] = useState<string>('');
    const [didApplyInitialSubdomain, setDidApplyInitialSubdomain] = useState(false);
    const [statusFilter, setStatusFilter] = useState<string>('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [detail, setDetail] = useState<InboxDeliveryDetail | null>(null);
    const [loading, setLoading] = useState(false);
    const [busyAction, setBusyAction] = useState<string | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const subdomainOptions = useMemo(
        () => [
            { value: '', label: 'All Subdomains' },
            ...subdomains.map((s) => ({ value: String(s.id), label: s.subdomain })),
        ],
        [subdomains],
    );

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [subsRes, inboxRes] = await Promise.all([
                cloudSubdomainsList(),
                cloudInboxList(subdomainFilter ? Number(subdomainFilter) : null, statusFilter || null),
            ]);
            const fetchedSubs = (subsRes.subdomains as SubdomainRow[]) ?? [];
            setSubdomains(fetchedSubs);
            setDeliveries((inboxRes.deliveries as InboxDeliveryRow[]) ?? []);
            if (initialSubdomainName && !didApplyInitialSubdomain && !subdomainFilter) {
                const match = fetchedSubs.find(
                    (s) => s.subdomain.toLowerCase() === initialSubdomainName.toLowerCase(),
                );
                setDidApplyInitialSubdomain(true);
                if (match) {
                    setSubdomainFilter(String(match.id));
                }
            }
        } catch (err) {
            setError(String(err));
        } finally {
            setLoading(false);
        }
    }, [didApplyInitialSubdomain, initialSubdomainName, statusFilter, subdomainFilter]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    async function selectDelivery(id: string) {
        setSelectedId(id);
        setError(null);
        setBusyAction(`load-${id}`);
        try {
            const res = await cloudInboxGet(id);
            const unwrapped = (res.delivery ?? res) as InboxDeliveryDetail;
            setDetail(unwrapped);
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyAction(null);
        }
    }

    async function handleReplayOne(id: string) {
        setError(null);
        setBusyAction('replay-one');
        try {
            await cloudInboxReplay(id);
            toast.success('Replayed delivery through live tunnel');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Replay failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleReplayAll() {
        const subId = subdomainFilter ? Number(subdomainFilter) : subdomains[0]?.id;
        if (!subId) return;
        setError(null);
        setBusyAction('replay-all');
        try {
            const res = await cloudInboxReplayAll(subId);
            toast.success('Replay All finished', {
                description: JSON.stringify(res.summary ?? res),
            });
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Replay All failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmDelete() {
        if (!confirmDeleteId) return;
        setBusyAction('delete');
        try {
            await cloudInboxDelete(confirmDeleteId);
            if (selectedId === confirmDeleteId) {
                setSelectedId(null);
                setDetail(null);
            }
            setConfirmDeleteId(null);
            toast.success('Deleted queued webhook delivery');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Delete failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    const detailContentType =
        detail?.headers?.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';

    return (
        <div
            className={
                embedded
                    ? 'flex h-full min-h-0 flex-col gap-3.5'
                    : 'flex h-[calc(100dvh-100px)] min-h-[480px] flex-col gap-4'
            }
        >
            {embedded ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                        {initialSubdomainName
                            ? `Offline webhooks queued for "${initialSubdomainName}" while your machine was offline.`
                            : 'Offline webhooks captured by Telpora Edge.'}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchableSelect
                            size="sm"
                            value={subdomainFilter}
                            onValueChange={setSubdomainFilter}
                            options={subdomainOptions}
                            searchPlaceholder="Search subdomains…"
                            className="w-44"
                            aria-label="Filter by subdomain"
                        />
                        <AppSelect
                            size="sm"
                            value={statusFilter}
                            onValueChange={setStatusFilter}
                            options={STATUS_OPTIONS}
                            className="w-32"
                            aria-label="Filter by status"
                        />
                        <Button
                            variant="outline"
                            size="icon-sm"
                            aria-label="Refresh Inbox"
                            onClick={() => void refresh()}
                            disabled={loading}
                        >
                            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
                        </Button>
                        <Button
                            size="sm"
                            onClick={() => void handleReplayAll()}
                            disabled={subdomains.length === 0 || busyAction === 'replay-all'}
                        >
                            {busyAction === 'replay-all' ? (
                                <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                                <RotateCcw className="size-3.5" />
                            )}
                            Replay All
                        </Button>
                    </div>
                </div>
            ) : (
                <PageHeader
                    className="mb-0"
                    title="Inbox"
                    description="Webhooks captured by Telpora Edge while your machine was asleep or offline."
                    actions={
                        <>
                            <SearchableSelect
                                value={subdomainFilter}
                                onValueChange={setSubdomainFilter}
                                options={subdomainOptions}
                                searchPlaceholder="Search subdomains…"
                                className="w-48"
                                aria-label="Filter by subdomain"
                            />
                            <AppSelect
                                value={statusFilter}
                                onValueChange={setStatusFilter}
                                options={STATUS_OPTIONS}
                                className="w-32"
                                aria-label="Filter by status"
                            />
                            <Button
                                variant="outline"
                                size="icon"
                                aria-label="Refresh Inbox"
                                onClick={() => void refresh()}
                                disabled={loading}
                            >
                                <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                            </Button>
                            <Button
                                size="default"
                                onClick={() => void handleReplayAll()}
                                disabled={subdomains.length === 0 || busyAction === 'replay-all'}
                            >
                                {busyAction === 'replay-all' ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <RotateCcw className="size-4" />
                                )}
                                Replay All
                            </Button>
                        </>
                    }
                />
            )}

            {error && (
                <div className="rounded-2xl bg-destructive/12 px-4 py-2.5 text-xs font-medium text-destructive">
                    {error}
                </div>
            )}

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="flex min-h-[200px] min-w-0 flex-col overflow-hidden rounded-2xl bg-card lg:col-span-5 lg:min-h-0">
                    <div className="border-b border-border/50 px-4 py-3 text-xs font-medium text-muted-foreground">
                        Captured Deliveries ({deliveries.length})
                    </div>
                    <div className="min-h-0 flex-1 divide-y divide-border/40 overflow-y-auto">
                        {deliveries.length === 0 ? (
                            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                                <div className="mb-3 flex size-10 items-center justify-center rounded-2xl bg-muted">
                                    <Inbox className="size-4 text-muted-foreground" />
                                </div>
                                <p className="text-sm font-medium text-foreground">Inbox is empty</p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    No offline webhook deliveries are waiting for replay.
                                </p>
                            </div>
                        ) : (
                            deliveries.map((d) => (
                                <button
                                    key={d.id}
                                    type="button"
                                    onClick={() => void selectDelivery(d.id)}
                                    className={`flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
                                        selectedId === d.id ? 'bg-foreground/[0.08]' : 'hover:bg-foreground/[0.03]'
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 font-mono text-xs">
                                            <span className="shrink-0 font-semibold text-foreground">{d.method}</span>
                                            <span className="truncate text-foreground/85">{d.path}</span>
                                        </div>
                                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground tabular-nums">
                                            {d.body_size} B
                                            {d.last_response_status != null ? ` · HTTP ${d.last_response_status}` : ''} ·{' '}
                                            {d.received_at}
                                        </p>
                                    </div>
                                    <Badge
                                        variant={
                                            d.status === 'replayed'
                                                ? 'success'
                                                : d.status === 'failed'
                                                  ? 'destructive'
                                                  : 'warning'
                                        }
                                        className="shrink-0"
                                    >
                                        {d.status}
                                    </Badge>
                                </button>
                            ))
                        )}
                    </div>
                </div>

                <div className="flex min-h-[260px] min-w-0 flex-col overflow-hidden rounded-2xl bg-card lg:col-span-7 lg:min-h-0">
                    {!detail ? (
                        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                            <p className="text-sm font-medium text-foreground">Select a delivery</p>
                            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                Inspect captured headers, syntax-highlighted payload, and replay directly into your local
                                service.
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
                                <span className="truncate font-mono text-xs font-semibold">
                                    Delivery {selectedId}
                                </span>
                                <div className="flex shrink-0 items-center gap-1.5">
                                    {selectedId && (
                                        <>
                                            <Button
                                                variant="default"
                                                size="xs"
                                                disabled={busyAction !== null}
                                                onClick={() => void handleReplayOne(selectedId)}
                                            >
                                                {busyAction === 'replay-one' ? (
                                                    <Loader2 className="size-3 animate-spin" />
                                                ) : (
                                                    <RotateCcw className="size-3" />
                                                )}
                                                Replay Now
                                            </Button>
                                            <Button
                                                variant="destructive"
                                                size="xs"
                                                disabled={busyAction !== null}
                                                onClick={() => setConfirmDeleteId(selectedId)}
                                            >
                                                <Trash2 className="size-3" /> Delete
                                            </Button>
                                        </>
                                    )}
                                </div>
                            </div>
                            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
                                <div>
                                    <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                        Payload {detail.body_utf8 == null && detail.body_base64 ? '(Base64 binary)' : ''}
                                    </h4>
                                    <CodeEditor
                                        value={detail.body_utf8 ?? (detail.body_base64 ? detail.body_base64 : '')}
                                        language={detectCodeLanguage(detailContentType, detail.body_utf8)}
                                        readOnly
                                        minHeight="120px"
                                        maxHeight="320px"
                                        placeholder="(empty payload)"
                                    />
                                </div>
                                {Array.isArray(detail.headers) && detail.headers.length > 0 && (
                                    <div>
                                        <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                            Headers ({detail.headers.length})
                                        </h4>
                                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                            {detail.headers.map(([hk, hv], i) => (
                                                <div
                                                    key={`${hk}-${i}`}
                                                    className="grid grid-cols-12 gap-2 px-3 py-1.5 font-mono text-[11px]"
                                                >
                                                    <span className="col-span-4 truncate font-semibold text-muted-foreground">
                                                        {hk}
                                                    </span>
                                                    <span className="selectable col-span-8 break-all text-foreground">
                                                        {hv}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                <div>
                                    <h4 className="mb-1.5 text-[11px] font-semibold text-muted-foreground uppercase">
                                        Delivery Metadata
                                    </h4>
                                    <CodeEditor
                                        value={JSON.stringify(
                                            {
                                                id: detail.id,
                                                subdomain: detail.subdomain,
                                                method: detail.method,
                                                path: detail.path,
                                                query_string: detail.query_string,
                                                source_ip: detail.source_ip,
                                                body_size: detail.body_size,
                                                status: detail.status,
                                                replay_attempts: detail.replay_attempts,
                                                last_response_status: detail.last_response_status,
                                                received_at: detail.received_at,
                                            },
                                            null,
                                            2,
                                        )}
                                        language="json"
                                        readOnly
                                        minHeight="140px"
                                        maxHeight="260px"
                                    />
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            <ConfirmDialog
                open={Boolean(confirmDeleteId)}
                onOpenChange={(open) => !open && setConfirmDeleteId(null)}
                title="Delete captured webhook delivery?"
                description="This removes the stored webhook payload from your Cloud Inbox permanently."
                confirmLabel="Delete Delivery"
                busy={busyAction === 'delete'}
                onConfirm={handleConfirmDelete}
            />
        </div>
    );
}
