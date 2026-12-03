import { Head, router } from '@inertiajs/react';
import { RefreshCw, Unplug } from 'lucide-react';
import { useEffect } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { AdminLayout } from '@/layouts/admin-layout';

interface TunnelRow {
    id: string;
    workspace_id: number;
    workspace_name: string;
    edge_node_id: string;
    region: string;
    protocol: string;
    subdomain: string | null;
    tcp_port: number | null;
    local_target: string;
    client_version: string;
    client_ip: string;
    bytes_in: number;
    bytes_out: number;
    request_count: number;
    connected_at: string;
}

interface Props {
    tunnels: TunnelRow[];
}

export default function AdminTunnelsIndex({ tunnels }: Props) {
    useEffect(() => {
        const timer = window.setInterval(() => {
            router.reload({ only: ['tunnels'] });
        }, 5000);
        return () => window.clearInterval(timer);
    }, []);

    return (
        <AdminLayout
            title="Live Active Tunnels"
            description="Real-time view of active tunnel sessions across all edge nodes. Force-disconnect publishes immediately over Redis Pub/Sub."
            actions={
                <Button size="sm" variant="outline" onClick={() => router.reload({ only: ['tunnels'] })}>
                    <RefreshCw className="size-3.5" />
                    Refresh
                </Button>
            }
        >
            <Head title="Live Tunnels — Admin" />

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Active Sessions ({tunnels.length})</CardTitle>
                    <CardDescription>
                        Auto-refreshes every 5 seconds and subscribes to `private-admin.tunnels`.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    {tunnels.length === 0 ? (
                        <p className="py-8 text-center text-sm text-muted-foreground">No active tunnels right now.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                                    <tr>
                                        <th className="py-2 pr-4">Workspace</th>
                                        <th className="py-2 pr-4">Route</th>
                                        <th className="py-2 pr-4">Edge Node</th>
                                        <th className="py-2 pr-4">Client</th>
                                        <th className="py-2 pr-4">Traffic</th>
                                        <th className="py-2 text-right">Action</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                    {tunnels.map((t) => (
                                        <tr key={t.id}>
                                            <td className="py-2.5 pr-4 font-medium">{t.workspace_name}</td>
                                            <td className="py-2.5 pr-4 font-mono text-xs">
                                                <Badge variant="outline" className="mr-1.5 uppercase">
                                                    {t.protocol}
                                                </Badge>
                                                {t.subdomain ?? (t.tcp_port ? `:${t.tcp_port}` : t.local_target)}
                                            </td>
                                            <td className="py-2.5 pr-4 font-mono text-xs text-muted-foreground">
                                                {t.edge_node_id} ({t.region})
                                            </td>
                                            <td className="py-2.5 pr-4 font-mono text-xs text-muted-foreground">
                                                v{t.client_version} · {t.client_ip}
                                            </td>
                                            <td className="py-2.5 pr-4 font-mono text-xs text-muted-foreground">
                                                {t.request_count} req · {Math.round((t.bytes_in + t.bytes_out) / 1024)}{' '}
                                                KB
                                            </td>
                                            <td className="py-2.5 text-right">
                                                <Button
                                                    size="sm"
                                                    variant="destructive"
                                                    onClick={() =>
                                                        router.post(`/admin/tunnels/${t.id}/force-disconnect`, {
                                                            reason: 'Force disconnected by administrator.',
                                                        })
                                                    }
                                                >
                                                    <Unplug className="size-3.5" />
                                                    Disconnect
                                                </Button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </CardContent>
            </Card>
        </AdminLayout>
    );
}
