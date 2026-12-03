import { Head, router, useForm } from '@inertiajs/react';
import { Cable, Check, Copy, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { toast as toastManager } from '@telpora/ui/toast';
import { AppLayout } from '@/layouts/app-layout';
import type { EffectiveLimits, Plan, ReservedTcpPort, Workspace } from '@/types/models';

interface Props {
    workspace: Workspace;
    plan: Plan;
    limits: EffectiveLimits;
    ports: ReservedTcpPort[];
    tunnelDomain: string;
    defaultRegion: string;
    portRange: {
        min: number;
        max: number;
    };
}

export default function TcpPortsIndex({
    workspace,
    plan,
    limits,
    ports,
    tunnelDomain,
    defaultRegion,
    portRange,
}: Props) {
    const [copiedId, setCopiedId] = useState<number | null>(null);
    const form = useForm({
        label: '',
        region: defaultRegion,
    });

    const tcpAllowed = limits.allow_tcp && limits.max_static_tcp_ports !== 0;
    const canAllocateMore =
        tcpAllowed && (limits.max_static_tcp_ports < 0 || ports.length < limits.max_static_tcp_ports);

    function handleAllocate(event: FormEvent) {
        event.preventDefault();
        form.post('/tcp-ports', {
            onSuccess: () => form.reset('label'),
        });
    }

    function handleRelease(item: ReservedTcpPort) {
        router.delete(`/tcp-ports/${item.id}`);
    }

    function copyCliCommand(item: ReservedTcpPort) {
        const command = `telpora share-tcp 127.0.0.1:5432 --port ${item.port} --region ${item.region}`;
        void navigator.clipboard?.writeText(command);
        setCopiedId(item.id);
        toastManager.add({
            title: 'CLI command copied',
            description: `Run this to bind tcp://${tunnelDomain}:${item.port}.`,
            type: 'success',
        });
        window.setTimeout(() => setCopiedId(null), 1800);
    }

    return (
        <>
            <Head title="TCP Ports — Telpora" />
            <AppLayout
                title="Static TCP Ports"
                description={`Allocate persistent TCP ports (${portRange.min}–${portRange.max}) for SSH, PostgreSQL, and Redis tunnels in ${workspace.name}.`}
                actions={
                    <Badge variant="outline" className="font-mono text-xs tabular-nums">
                        {ports.length} / {limits.max_static_tcp_ports < 0 ? '∞' : limits.max_static_tcp_ports} used
                    </Badge>
                }
            >
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Plus className="size-4 text-primary" />
                            Allocate a static TCP port
                        </CardTitle>
                        <CardDescription>
                            Allocated ports remain pinned to your workspace across reconnects and support concurrent TCP
                            streams over one Yamux session.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        {!tcpAllowed ? (
                            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-5 text-sm text-muted-foreground">
                                Your <strong className="text-foreground">{plan.name}</strong> plan does not include TCP
                                port sharing. Upgrade to Pro to allocate static TCP ports.
                            </div>
                        ) : (
                            <form onSubmit={handleAllocate} className="space-y-3">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                    <div className="flex-1">
                                        <Input
                                            id="label"
                                            name="label"
                                            placeholder="PostgreSQL staging (optional label)"
                                            value={form.data.label}
                                            onChange={(event) => form.setData('label', event.target.value)}
                                            disabled={!canAllocateMore || form.processing}
                                        />
                                        {form.errors.label && (
                                            <p className="mt-1.5 text-xs text-destructive">{form.errors.label}</p>
                                        )}
                                    </div>
                                    <div className="w-full sm:w-36">
                                        <Input
                                            id="region"
                                            name="region"
                                            placeholder="default"
                                            value={form.data.region}
                                            onChange={(event) => form.setData('region', event.target.value)}
                                            disabled={!canAllocateMore || form.processing}
                                            className="font-mono"
                                        />
                                    </div>
                                    <Button type="submit" disabled={!canAllocateMore || form.processing}>
                                        <Plus className="size-4" />
                                        {form.processing ? 'Allocating…' : 'Allocate port'}
                                    </Button>
                                </div>
                                {!canAllocateMore && (
                                    <p className="text-xs text-muted-foreground">
                                        You have reached your workspace limit of {limits.max_static_tcp_ports} static
                                        TCP ports. Release one below to allocate another.
                                    </p>
                                )}
                            </form>
                        )}
                    </CardContent>
                </Card>

                <Card className="mt-6">
                    <CardHeader className="flex flex-row items-center justify-between gap-4">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <Cable className="size-4 text-primary" />
                                Allocated Ports
                            </CardTitle>
                            <CardDescription>Static TCP endpoints reserved for {workspace.name}.</CardDescription>
                        </div>
                        <Badge variant={ports.length > 0 ? 'success' : 'secondary'}>{ports.length} allocated</Badge>
                    </CardHeader>
                    <CardContent>
                        {ports.length === 0 ? (
                            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                                No static TCP ports allocated yet. Allocate a port above to expose SSH, PostgreSQL, or
                                Redis on a permanent address.
                            </div>
                        ) : (
                            <div className="divide-y divide-border">
                                {ports.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div className="space-y-0.5">
                                            <div className="flex items-center gap-2">
                                                <p className="font-mono text-sm font-medium text-foreground">
                                                    tcp://{tunnelDomain}:{item.port}
                                                </p>
                                                <Badge variant="outline" className="font-mono text-[11px]">
                                                    {item.region}
                                                </Badge>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                {item.label ? `${item.label} · ` : ''}
                                                Allocated {new Date(item.created_at).toLocaleDateString()}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Button variant="outline" size="sm" onClick={() => copyCliCommand(item)}>
                                                {copiedId === item.id ? (
                                                    <Check className="size-3.5 text-emerald-600" />
                                                ) : (
                                                    <Copy className="size-3.5" />
                                                )}
                                                {copiedId === item.id ? 'Copied' : 'Copy CLI'}
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-destructive hover:text-destructive"
                                                onClick={() => handleRelease(item)}
                                            >
                                                <Trash2 className="size-3.5" />
                                                Release
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </AppLayout>
        </>
    );
}
