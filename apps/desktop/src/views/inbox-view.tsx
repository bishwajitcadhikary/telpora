import { Inbox, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { NativeSelect as Select } from '@telpora/ui/native-select';
import { PageHeader } from '@telpora/ui/page-header';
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
        <div className="flex h-[calc(100dvh-100px)] flex-col gap-4">
            <PageHeader
                className="mb-0"
                title="Inbox"
                description="Webhooks captured by Telpora Edge while your machine was asleep or offline."
                actions={
                    <>
                        <Select value={subdomainFilter} onChange={(e) => setSubdomainFilter(e.target.value)}>
                            <option value="">All Subdomains</option>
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
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Refresh Inbox"
                            onClick={() => void refresh()}
                            disabled={loading}
                        >
                            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                        </Button>
                        <Button onClick={() => void handleReplayAll()} disabled={subdomains.length === 0}>
                            <RotateCcw className="size-4" /> Replay All
                        </Button>
                    </>
                }
            />

            {message && (
                <div className="rounded-2xl bg-success/10 px-4 py-2.5 text-xs font-medium text-success">{message}</div>
            )}
            {error && (
                <div className="rounded-2xl bg-destructive/12 px-4 py-2.5 text-xs font-medium text-destructive">{error}</div>
            )}

            <div className="grid min-h-0 flex-1 grid-cols-12 gap-4">
                <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card">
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
                                        selectedId === d.id ? 'bg-foreground/[0.07]' : 'hover:bg-foreground/[0.03]'
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5 font-mono text-xs">
                                            <span className="font-semibold text-foreground">{d.method}</span>
                                            <span className="truncate text-foreground/85">{d.path}</span>
                                        </div>
                                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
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

                <div className="col-span-7 flex min-h-0 flex-col overflow-hidden rounded-2xl bg-card">
                    {!detail ? (
                        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
                            <p className="text-sm font-medium text-foreground">Select a delivery</p>
                            <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                Inspect captured headers, raw payload, and replay directly into your local service.
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
                                <span className="font-mono text-xs font-semibold">Delivery {selectedId}</span>
                                <div className="flex items-center gap-1.5">
                                    {selectedId && (
                                        <>
                                            <Button variant="default" size="xs" onClick={() => void handleReplayOne(selectedId)}>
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
