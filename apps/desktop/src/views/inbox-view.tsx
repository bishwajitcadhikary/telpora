import { Inbox, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Select } from '@telpora/ui/input';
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

export function InboxView() {
    const [deliveries, setDeliveries] = useState<InboxDeliveryRow[]>([]);
    const [subdomains, setSubdomains] = useState<SubdomainRow[]>([]);
    const [subdomainFilter, setSubdomainFilter] = useState<string>('');
    const [statusFilter, setStatusFilter] = useState<string>('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [detail, setDetail] = useState<InboxDeliveryDetail | null>(null);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [subsRes, inboxRes] = await Promise.all([
                cloudSubdomainsList(),
                cloudInboxList(subdomainFilter ? Number(subdomainFilter) : null, statusFilter || null),
            ]);
            setSubdomains((subsRes.subdomains as SubdomainRow[]) ?? []);
            setDeliveries((inboxRes.deliveries as InboxDeliveryRow[]) ?? []);
        } catch (err) {
            setError(String(err));
        } finally {
            setLoading(false);
        }
    }, [statusFilter, subdomainFilter]);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    async function selectDelivery(id: string) {
        setSelectedId(id);
        setError(null);
        try {
            const res = await cloudInboxGet(id);
            const unwrapped = (res.delivery ?? res) as InboxDeliveryDetail;
            setDetail(unwrapped);
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleReplayOne(id: string) {
        setMessage(null);
        try {
            await cloudInboxReplay(id);
            setMessage('Replayed delivery through live tunnel.');
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleReplayAll() {
        const subId = subdomainFilter ? Number(subdomainFilter) : subdomains[0]?.id;
        if (!subId) return;
        setMessage(null);
        try {
            const res = await cloudInboxReplayAll(subId);
            setMessage(`Replay All finished: ${JSON.stringify(res.summary ?? res)}`);
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleDelete(id: string) {
        await cloudInboxDelete(id);
        if (selectedId === id) {
            setSelectedId(null);
            setDetail(null);
        }
        await refresh();
    }

    return (
        <div className="flex h-[calc(100vh-88px)] flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h1 className="text-base font-semibold tracking-tight">Cloud Webhook Inbox</h1>
                    <p className="text-xs text-muted-foreground">
                        Webhooks captured by Telpora Edge while your laptop was asleep or offline.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Select value={subdomainFilter} onChange={(e) => setSubdomainFilter(e.target.value)}>
                        <option value="">All Reserved Subdomains</option>
                        {subdomains.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                                {s.subdomain}
                            </option>
                        ))}
                    </Select>
                    <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                        <option value="">All Status</option>
                        <option value="queued">Queued</option>
                        <option value="replayed">Replayed</option>
                        <option value="failed">Failed</option>
                    </Select>
                    <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={loading}>
                        <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
                    </Button>
                    <Button variant="accent" size="sm" onClick={() => void handleReplayAll()} disabled={subdomains.length === 0}>
                        <RotateCcw className="size-3.5" /> Replay All
                    </Button>
                </div>
            </div>

            {message && (
                <div className="rounded-md border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs text-foreground">{message}</div>
            )}
            {error && (
                <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">{error}</div>
            )}

            <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
                <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
                    <div className="border-b border-border px-3 py-2 text-[11px] font-medium text-muted-foreground">
                        Captured Deliveries ({deliveries.length})
                    </div>
                    <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
                        {deliveries.length === 0 ? (
                            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-xs text-muted-foreground">
                                <Inbox className="size-6 opacity-50" />
                                <span>No offline deliveries in Cloud Webhook Inbox.</span>
                            </div>
                        ) : (
                            deliveries.map((d) => (
                                <button
                                    key={d.id}
                                    type="button"
                                    onClick={() => void selectDelivery(d.id)}
                                    className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                                        selectedId === d.id ? 'bg-accent/12' : 'hover:bg-muted/50'
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 font-mono text-xs">
                                            <span className="font-semibold">{d.method}</span>
                                            <span className="truncate">{d.path}</span>
                                        </div>
                                        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                                            {d.body_size} B
                                            {d.last_response_status != null ? ` · HTTP ${d.last_response_status}` : ''} · {d.received_at}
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
                                    >
                                        {d.status}
                                    </Badge>
                                </button>
                            ))
                        )}
                    </div>
                </div>

                <div className="col-span-7 flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
                    {!detail ? (
                        <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                            Select a queued webhook delivery to inspect headers and payload or replay it.
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                                <span className="font-mono text-xs font-semibold">Delivery {selectedId}</span>
                                <div className="flex items-center gap-1.5">
                                    {selectedId && (
                                        <>
                                            <Button variant="accent" size="xs" onClick={() => void handleReplayOne(selectedId)}>
                                                <RotateCcw className="size-3" /> Replay Now
                                            </Button>
                                            <Button variant="destructive" size="xs" onClick={() => void handleDelete(selectedId)}>
                                                <Trash2 className="size-3" /> Delete
                                            </Button>
                                        </>
                                    )}
                                </div>
                            </div>
                            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                                <div>
                                    <h4 className="mb-1 text-[11px] font-semibold text-muted-foreground uppercase">
                                        Payload {detail.body_utf8 == null && detail.body_base64 ? '(Base64 binary)' : ''}
                                    </h4>
                                    <pre className="selectable rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
                                        {detail.body_utf8 ?? (detail.body_base64 ? detail.body_base64 : '(empty)')}
                                    </pre>
                                </div>
                                {Array.isArray(detail.headers) && detail.headers.length > 0 && (
                                    <div>
                                        <h4 className="mb-1 text-[11px] font-semibold text-muted-foreground uppercase">
                                            Headers ({detail.headers.length})
                                        </h4>
                                        <div className="divide-y divide-border rounded-md border border-border">
                                            {detail.headers.map(([hk, hv], i) => (
                                                <div key={`${hk}-${i}`} className="grid grid-cols-12 gap-2 px-2.5 py-1.5 font-mono text-[11px]">
                                                    <span className="col-span-4 truncate font-semibold text-muted-foreground">{hk}</span>
                                                    <span className="selectable col-span-8 break-all text-foreground">{hv}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                <div>
                                    <h4 className="mb-1 text-[11px] font-semibold text-muted-foreground uppercase">Delivery Metadata</h4>
                                    <pre className="selectable rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] whitespace-pre-wrap break-all">
                                        {JSON.stringify(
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
                                    </pre>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
