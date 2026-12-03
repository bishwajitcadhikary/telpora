import { Head, Link, router } from '@inertiajs/react';
import { Activity, ArrowUpRight, Check, Copy, Network, RefreshCw, Terminal } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { toast as toastManager } from '@telpora/ui/toast';
import { formatBytes } from '@telpora/shared/format';
import { AppLayout } from '@/layouts/app-layout';
import type { TunnelSession, Workspace } from '@/types/models';

interface Props {
    workspace: Workspace;
    sessions: TunnelSession[];
    activeCount: number;
    totalRequests: number;
    totalBytes: number;
    tunnelDomain: string;
    edgeAddr: string;
}

function formatDate(iso: string | null): string {
    if (!iso) return '—';
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function publicHostFor(session: TunnelSession, tunnelDomain: string): string {
    if (session.protocol === 'tcp' && session.tcp_port) {
        return `tcp://${tunnelDomain}:${session.tcp_port}`;
    }
    if (session.subdomain) {
        return `${session.subdomain}.${tunnelDomain}`;
    }
    return tunnelDomain;
}

export default function TunnelsIndex({
    workspace,
    sessions,
    activeCount,
    totalRequests,
    totalBytes,
    tunnelDomain,
    edgeAddr,
}: Props) {
    const [copiedCmd, setCopiedCmd] = useState(false);
    const quickCommand = `telpora share http://127.0.0.1:3000 --edge-url ws://${edgeAddr}`;

    const activeSessions = sessions.filter((s) => s.disconnected_at === null);
    const recentSessions = sessions.filter((s) => s.disconnected_at !== null);

    function copyQuickCommand() {
        void navigator.clipboard?.writeText(quickCommand);
        setCopiedCmd(true);
        toastManager.add({
            title: 'Command copied',
            description: 'Paste in your terminal to open a multiplexed WSS + Yamux tunnel.',
            type: 'success',
        });
        window.setTimeout(() => setCopiedCmd(false), 1800);
    }

    return (
        <>
            <Head title="Tunnels — Telpora" />
            <AppLayout
                title="Tunnels"
                description={`Active and recent multiplexed tunnel sessions for ${workspace.name}.`}
                actions={
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                                router.reload({ only: ['sessions', 'activeCount', 'totalRequests', 'totalBytes'] })
                            }
                        >
                            <RefreshCw className="size-4" />
                            Refresh
                        </Button>
                        <Button size="sm" nativeButton={false} render={<Link href="/tokens" />}>
                            Manage API Tokens
                        </Button>
                    </div>
                }
            >
                <div className="grid gap-4 sm:grid-cols-3">
                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Active Tunnels</CardDescription>
                            <CardTitle className="flex items-center gap-2 text-2xl tabular-nums">
                                <Activity className="size-5 text-emerald-600" />
                                {activeCount}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Live WSS + Yamux streams connected to this workspace
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Proxied Requests</CardDescription>
                            <CardTitle className="text-2xl tabular-nums">{totalRequests.toLocaleString()}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Across the last {sessions.length} recorded sessions
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardDescription>Total Bandwidth</CardDescription>
                            <CardTitle className="text-2xl tabular-nums">{formatBytes(totalBytes)}</CardTitle>
                        </CardHeader>
                        <CardContent className="text-xs text-muted-foreground">
                            Combined ingress &amp; egress transferred through edge nodes
                        </CardContent>
                    </Card>
                </div>

                <Card className="mt-6">
                    <CardHeader className="flex flex-row items-center justify-between gap-4">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <Network className="size-4 text-primary" />
                                Active Sessions
                            </CardTitle>
                            <CardDescription>
                                Connected clients currently accepting public HTTP, WebSocket, and SSE traffic.
                            </CardDescription>
                        </div>
                        <Badge variant={activeSessions.length > 0 ? 'success' : 'secondary'}>
                            {activeSessions.length} online
                        </Badge>
                    </CardHeader>
                    <CardContent>
                        {activeSessions.length === 0 ? (
                            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-6">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="space-y-1">
                                        <p className="text-sm font-medium text-foreground">
                                            No tunnels are currently connected
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            Start a local tunnel from the Telpora CLI using an API token from this
                                            workspace.
                                        </p>
                                    </div>
                                    <Button variant="outline" size="sm" onClick={copyQuickCommand}>
                                        {copiedCmd ? <Check className="size-4" /> : <Copy className="size-4" />}
                                        {copiedCmd ? 'Copied' : 'Copy CLI command'}
                                    </Button>
                                </div>
                                <div className="mt-4 flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
                                    <Terminal className="size-3.5 shrink-0 text-muted-foreground" />
                                    <span className="truncate">{quickCommand}</span>
                                </div>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                                            <th className="pb-2.5 pr-4">Public Endpoint</th>
                                            <th className="pb-2.5 pr-4">Local Target</th>
                                            <th className="pb-2.5 pr-4">Region / Node</th>
                                            <th className="pb-2.5 pr-4 text-right">Requests</th>
                                            <th className="pb-2.5 pr-4 text-right">Traffic</th>
                                            <th className="pb-2.5 text-right">Connected</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/60">
                                        {activeSessions.map((session) => {
                                            const host = publicHostFor(session, tunnelDomain);
                                            return (
                                                <tr key={session.id} className="align-middle">
                                                    <td className="py-3 pr-4">
                                                        <div className="flex items-center gap-2">
                                                            <span className="size-2 rounded-full bg-emerald-500" />
                                                            <span className="font-mono text-xs font-medium text-foreground">
                                                                {host}
                                                            </span>
                                                            <ArrowUpRight className="size-3.5 text-muted-foreground" />
                                                        </div>
                                                    </td>
                                                    <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                                                        {session.local_target}
                                                    </td>
                                                    <td className="py-3 pr-4">
                                                        <Badge variant="outline" className="font-mono text-[11px]">
                                                            {session.region} · {session.edge_node_id}
                                                        </Badge>
                                                    </td>
                                                    <td className="py-3 pr-4 text-right tabular-nums text-xs">
                                                        {session.request_count.toLocaleString()}
                                                    </td>
                                                    <td className="py-3 pr-4 text-right tabular-nums text-xs text-muted-foreground">
                                                        {formatBytes(session.bytes_in + session.bytes_out)}
                                                    </td>
                                                    <td className="py-3 text-right text-xs text-muted-foreground">
                                                        {formatDate(session.connected_at)}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {recentSessions.length > 0 && (
                    <Card className="mt-6">
                        <CardHeader>
                            <CardTitle className="text-base">Recent Disconnected Sessions</CardTitle>
                            <CardDescription>
                                Historical sessions with final traffic counts and disconnect reasons.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                                            <th className="pb-2.5 pr-4">Endpoint</th>
                                            <th className="pb-2.5 pr-4">Local Target</th>
                                            <th className="pb-2.5 pr-4">Reason</th>
                                            <th className="pb-2.5 pr-4 text-right">Requests</th>
                                            <th className="pb-2.5 pr-4 text-right">Traffic</th>
                                            <th className="pb-2.5 text-right">Disconnected</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/60">
                                        {recentSessions.map((session) => (
                                            <tr key={session.id} className="align-middle">
                                                <td className="py-3 pr-4 font-mono text-xs text-foreground">
                                                    {publicHostFor(session, tunnelDomain)}
                                                </td>
                                                <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                                                    {session.local_target}
                                                </td>
                                                <td className="py-3 pr-4">
                                                    <Badge variant="secondary" className="font-mono text-[11px]">
                                                        {session.disconnect_reason ?? 'closed'}
                                                    </Badge>
                                                </td>
                                                <td className="py-3 pr-4 text-right tabular-nums text-xs">
                                                    {session.request_count.toLocaleString()}
                                                </td>
                                                <td className="py-3 pr-4 text-right tabular-nums text-xs text-muted-foreground">
                                                    {formatBytes(session.bytes_in + session.bytes_out)}
                                                </td>
                                                <td className="py-3 text-right text-xs text-muted-foreground">
                                                    {formatDate(session.disconnected_at)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </CardContent>
                    </Card>
                )}
            </AppLayout>
        </>
    );
}
