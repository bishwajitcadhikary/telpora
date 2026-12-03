import { Head, Link, router } from '@inertiajs/react';
import { Inbox, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { AppLayout } from '@/layouts/app-layout';
import type { EffectiveLimits, Plan, ReservedSubdomain, Workspace } from '@/types/models';

interface DeliverySummary {
    id: string;
    reserved_subdomain_id: number;
    subdomain: string;
    method: string;
    path: string;
    query_string: string | null;
    body_size: number;
    source_ip: string;
    status: string;
    replay_attempts: number;
    last_response_status: number | null;
    received_at: string;
    expires_at: string;
}

interface Props {
    workspace: Workspace;
    plan: Plan;
    limits: EffectiveLimits;
    subdomains: ReservedSubdomain[];
    deliveries: DeliverySummary[];
    filterStatus: string | null;
    filterSubdomainId: number | null;
}

function statusVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
    switch (status) {
        case 'replayed':
            return 'default';
        case 'failed':
            return 'destructive';
        case 'queued':
            return 'secondary';
        default:
            return 'outline';
    }
}

export default function WebhookInboxIndex({ limits, subdomains, deliveries, filterStatus, filterSubdomainId }: Props) {
    const [status, setStatus] = useState(filterStatus ?? '');
    const [subdomainId, setSubdomainId] = useState(filterSubdomainId ? String(filterSubdomainId) : '');

    const applyFilters = (nextStatus: string, nextSubId: string) => {
        setStatus(nextStatus);
        setSubdomainId(nextSubId);
        router.get(
            '/webhook-inbox',
            {
                ...(nextStatus ? { status: nextStatus } : {}),
                ...(nextSubId ? { subdomain_id: nextSubId } : {}),
            },
            { preserveState: true, replace: true },
        );
    };

    const enabledSubdomains = subdomains.filter((s) => s.webhook_inbox_enabled);

    return (
        <AppLayout
            title="Cloud Webhook Inbox"
            description="Buffer incoming webhooks sent to your reserved subdomains while offline and replay them automatically on reconnect."
            actions={
                enabledSubdomains.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                        {enabledSubdomains.slice(0, 2).map((sub) => (
                            <Button
                                key={sub.id}
                                size="sm"
                                variant="outline"
                                onClick={() => router.post(`/webhook-inbox/subdomains/${sub.id}/replay-all`)}
                            >
                                <RotateCw className="mr-1.5 size-3.5" />
                                Replay {sub.subdomain}
                            </Button>
                        ))}
                    </div>
                ) : null
            }
        >
            <Head title="Webhook Inbox" />

            <div className="space-y-6">
                {!limits.allow_webhook_inbox ? (
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">
                                Offline Webhook Capture Requires an Upgraded Plan
                            </CardTitle>
                            <CardDescription>
                                Your workspace plan does not currently include Cloud Webhook Inbox. Requests sent while
                                your CLI is offline will return HTTP 404 until enabled on a Pro or Team plan.
                            </CardDescription>
                        </CardHeader>
                    </Card>
                ) : (
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Subdomain Capture Settings</CardTitle>
                            <CardDescription>
                                Toggle offline webhook capture per reserved subdomain (retention:{' '}
                                {limits.inbox_retention_hours}h).
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            {subdomains.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    Reserve a subdomain first on the{' '}
                                    <Link href="/subdomains" className="underline">
                                        Subdomains
                                    </Link>{' '}
                                    page to enable offline capture.
                                </p>
                            ) : (
                                <div className="flex flex-wrap gap-2">
                                    {subdomains.map((sub) => (
                                        <div
                                            key={sub.id}
                                            className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs"
                                        >
                                            <span className="font-mono font-medium">{sub.subdomain}</span>
                                            <Badge variant={sub.webhook_inbox_enabled ? 'default' : 'outline'}>
                                                {sub.webhook_inbox_enabled ? 'Inbox On' : 'Off'}
                                            </Badge>
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => router.patch(`/subdomains/${sub.id}/inbox`)}
                                            >
                                                {sub.webhook_inbox_enabled ? 'Disable' : 'Enable'}
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}

                <Card>
                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <CardTitle className="text-base">Captured Deliveries ({deliveries.length})</CardTitle>
                            <CardDescription>
                                Filter queued, replayed, or failed offline webhook deliveries.
                            </CardDescription>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <select
                                value={subdomainId}
                                onChange={(e) => applyFilters(status, e.target.value)}
                                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                            >
                                <option value="">All subdomains</option>
                                {subdomains.map((s) => (
                                    <option key={s.id} value={String(s.id)}>
                                        {s.subdomain}
                                    </option>
                                ))}
                            </select>
                            <select
                                value={status}
                                onChange={(e) => applyFilters(e.target.value, subdomainId)}
                                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                            >
                                <option value="">All statuses</option>
                                <option value="queued">Queued</option>
                                <option value="replayed">Replayed</option>
                                <option value="failed">Failed</option>
                            </select>
                        </div>
                    </CardHeader>
                    <CardContent>
                        {deliveries.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-12 text-center">
                                <Inbox className="mb-3 size-8 text-muted-foreground/60" />
                                <p className="text-sm font-medium">No captured webhook deliveries</p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    Requests sent to an Inbox-enabled reserved subdomain while offline appear here.
                                </p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs text-muted-foreground">
                                            <th className="py-2 pr-4 font-medium">Subdomain</th>
                                            <th className="py-2 pr-4 font-medium">Request</th>
                                            <th className="py-2 pr-4 font-medium">Status</th>
                                            <th className="py-2 pr-4 font-medium">Attempts</th>
                                            <th className="py-2 pr-4 font-medium">Size</th>
                                            <th className="py-2 text-right font-medium">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/60">
                                        {deliveries.map((item) => (
                                            <tr key={item.id} className="hover:bg-muted/30">
                                                <td className="py-2.5 pr-4 font-mono text-xs">{item.subdomain}</td>
                                                <td className="py-2.5 pr-4 font-mono text-xs">
                                                    <Link
                                                        href={`/webhook-inbox/${item.id}`}
                                                        className="hover:underline"
                                                    >
                                                        <span className="mr-1.5 font-semibold">{item.method}</span>
                                                        <span>
                                                            {item.path}
                                                            {item.query_string ? `?${item.query_string}` : ''}
                                                        </span>
                                                    </Link>
                                                </td>
                                                <td className="py-2.5 pr-4">
                                                    <Badge variant={statusVariant(item.status)}>
                                                        {item.status}
                                                        {item.last_response_status
                                                            ? ` (${item.last_response_status})`
                                                            : ''}
                                                    </Badge>
                                                </td>
                                                <td className="py-2.5 pr-4 font-mono text-xs">
                                                    {item.replay_attempts}
                                                </td>
                                                <td className="py-2.5 pr-4 font-mono text-xs">{item.body_size} B</td>
                                                <td className="py-2.5 text-right">
                                                    <div className="inline-flex items-center gap-1">
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            onClick={() =>
                                                                router.post(`/webhook-inbox/${item.id}/replay`)
                                                            }
                                                        >
                                                            <RotateCw className="mr-1 size-3" />
                                                            Replay
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => router.delete(`/webhook-inbox/${item.id}`)}
                                                        >
                                                            <Trash2 className="size-3.5 text-destructive" />
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
