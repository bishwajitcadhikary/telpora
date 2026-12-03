import { Head, router, useForm } from '@inertiajs/react';
import { Check, Copy, Globe, Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { toast as toastManager } from '@telpora/ui/toast';
import { AppLayout } from '@/layouts/app-layout';
import type { EffectiveLimits, Plan, ReservedSubdomain, Workspace } from '@/types/models';

interface Props {
    workspace: Workspace;
    plan: Plan;
    limits: EffectiveLimits;
    subdomains: ReservedSubdomain[];
    tunnelDomain: string;
}

export default function SubdomainsIndex({ workspace, plan, limits, subdomains, tunnelDomain }: Props) {
    const [copiedId, setCopiedId] = useState<number | null>(null);
    const form = useForm({
        subdomain: '',
    });

    const canReserveMore = limits.max_reserved_subdomains < 0 || subdomains.length < limits.max_reserved_subdomains;

    function handleReserve(event: FormEvent) {
        event.preventDefault();
        form.post('/subdomains', {
            onSuccess: () => form.reset(),
        });
    }

    function handleRelease(item: ReservedSubdomain) {
        router.delete(`/subdomains/${item.id}`);
    }

    function copyShareCommand(item: ReservedSubdomain) {
        const command = `telpora share http://127.0.0.1:3000 --subdomain ${item.subdomain}`;
        void navigator.clipboard?.writeText(command);
        setCopiedId(item.id);
        toastManager.add({
            title: 'Command copied',
            description: `Run this in your terminal to bind ${item.subdomain}.${tunnelDomain}.`,
            type: 'success',
        });
        window.setTimeout(() => setCopiedId(null), 1800);
    }

    return (
        <>
            <Head title="Subdomains — Telpora" />
            <AppLayout
                title="Reserved Subdomains"
                description={`Pin permanent hostnames under *.${tunnelDomain} exclusively for ${workspace.name}.`}
                actions={
                    <Badge variant="outline" className="font-mono text-xs tabular-nums">
                        {subdomains.length} /{' '}
                        {limits.max_reserved_subdomains < 0 ? '∞' : limits.max_reserved_subdomains} used
                    </Badge>
                }
            >
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Plus className="size-4 text-primary" />
                            Reserve a subdomain
                        </CardTitle>
                        <CardDescription>
                            Reserved subdomains cannot be claimed by any other Telpora workspace.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        {limits.max_reserved_subdomains === 0 ? (
                            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-5 text-sm text-muted-foreground">
                                Your <strong className="text-foreground">{plan.name}</strong> plan uses random tunnel
                                URLs and does not include reserved subdomains. Upgrade your workspace plan to reserve
                                permanent hostnames.
                            </div>
                        ) : (
                            <form onSubmit={handleReserve} className="space-y-3">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2">
                                            <Input
                                                id="subdomain"
                                                name="subdomain"
                                                placeholder="my-app"
                                                value={form.data.subdomain}
                                                onChange={(event) => form.setData('subdomain', event.target.value)}
                                                disabled={!canReserveMore || form.processing}
                                                className="font-mono"
                                                required
                                            />
                                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                                .{tunnelDomain}
                                            </span>
                                        </div>
                                        {form.errors.subdomain && (
                                            <p className="mt-1.5 text-xs text-destructive">{form.errors.subdomain}</p>
                                        )}
                                    </div>
                                    <Button type="submit" disabled={!canReserveMore || form.processing}>
                                        <Plus className="size-4" />
                                        {form.processing ? 'Reserving…' : 'Reserve'}
                                    </Button>
                                </div>
                                {!canReserveMore && (
                                    <p className="text-xs text-muted-foreground">
                                        You have reached your workspace limit of {limits.max_reserved_subdomains}{' '}
                                        reserved subdomains. Release one below to reserve another.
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
                                <Globe className="size-4 text-primary" />
                                Workspace Subdomains
                            </CardTitle>
                            <CardDescription>Active reservations owned by {workspace.name}.</CardDescription>
                        </div>
                        <Badge variant={subdomains.length > 0 ? 'success' : 'secondary'}>
                            {subdomains.length} reserved
                        </Badge>
                    </CardHeader>
                    <CardContent>
                        {subdomains.length === 0 ? (
                            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                                No subdomains reserved yet. Reserve a hostname above to keep your webhook URLs stable
                                across restarts.
                            </div>
                        ) : (
                            <div className="divide-y divide-border">
                                {subdomains.map((item) => (
                                    <div
                                        key={item.id}
                                        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div className="space-y-0.5">
                                            <p className="font-mono text-sm font-medium text-foreground">
                                                {item.subdomain}.{tunnelDomain}
                                            </p>
                                            <p className="text-xs text-muted-foreground">
                                                Reserved {new Date(item.created_at).toLocaleDateString()}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <Button variant="outline" size="sm" onClick={() => copyShareCommand(item)}>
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
