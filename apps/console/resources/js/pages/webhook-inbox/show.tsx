import { Head, Link, router } from '@inertiajs/react';
import { ArrowLeft, RotateCw, Trash2 } from 'lucide-react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { prettyJson as formatJson } from '@telpora/shared/format';
import { AppLayout } from '@/layouts/app-layout';

interface DeliveryDetail {
    id: string;
    reserved_subdomain_id: number;
    subdomain: string;
    method: string;
    path: string;
    query_string: string | null;
    headers: [string, string][];
    body_utf8: string | null;
    body_size: number;
    source_ip: string;
    status: string;
    replay_attempts: number;
    last_response_status: number | null;
    last_replayed_at: string | null;
    received_at: string;
    expires_at: string;
}

export default function WebhookInboxShow({ delivery }: { delivery: DeliveryDetail }) {
    return (
        <AppLayout
            title={`${delivery.method} ${delivery.path}`}
            description={`Captured offline on ${delivery.subdomain} from ${delivery.source_ip}`}
            actions={
                <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" render={<Link href="/webhook-inbox" />} nativeButton={false}>
                        <ArrowLeft className="mr-1.5 size-3.5" />
                        Back to Inbox
                    </Button>
                    <Button size="sm" onClick={() => router.post(`/webhook-inbox/${delivery.id}/replay`)}>
                        <RotateCw className="mr-1.5 size-3.5" />
                        Replay Now
                    </Button>
                    <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => router.delete(`/webhook-inbox/${delivery.id}`)}
                    >
                        <Trash2 className="mr-1.5 size-3.5" />
                        Delete
                    </Button>
                </div>
            }
        >
            <Head title={`Webhook ${delivery.id}`} />

            <div className="space-y-6">
                <Card>
                    <CardHeader>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle className="font-mono text-sm">{delivery.id}</CardTitle>
                            <Badge variant={delivery.status === 'replayed' ? 'default' : 'secondary'}>
                                {delivery.status}
                                {delivery.last_response_status ? ` (HTTP ${delivery.last_response_status})` : ''}
                            </Badge>
                        </div>
                        <CardDescription>
                            Attempts: {delivery.replay_attempts} · Size: {delivery.body_size} bytes · Received:{' '}
                            {delivery.received_at}
                        </CardDescription>
                    </CardHeader>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Request Headers ({delivery.headers.length})</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="overflow-x-auto rounded-md border border-border">
                            <table className="w-full text-left font-mono text-xs">
                                <tbody className="divide-y divide-border/60">
                                    {delivery.headers.map(([k, v], idx) => (
                                        <tr key={`${k}-${idx}`}>
                                            <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{k}</td>
                                            <td className="break-all px-3 py-1.5">{v}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Request Payload</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {delivery.body_utf8 !== null ? (
                            <pre className="max-h-[480px] overflow-auto rounded-md border border-border bg-muted/40 p-4 font-mono text-xs">
                                {formatJson(delivery.body_utf8)}
                            </pre>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Binary payload ({delivery.body_size} bytes) — preserved byte-for-byte for replay.
                            </p>
                        )}
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
