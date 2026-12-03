import { Head, router, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AdminLayout } from '@/layouts/admin-layout';

interface PlanRow {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    is_default: boolean;
    max_concurrent_tunnels: number;
    max_reserved_subdomains: number;
    max_custom_domains: number;
    max_static_tcp_ports: number;
    monthly_bandwidth_bytes: number;
    allow_tcp: boolean;
    allow_webhook_inbox: boolean;
    skip_interstitial: boolean;
}

interface Props {
    plans: PlanRow[];
}

export default function AdminPlansIndex({ plans }: Props) {
    const form = useForm({
        slug: '',
        name: '',
        description: '',
        max_concurrent_tunnels: 5,
        max_reserved_subdomains: 5,
        max_custom_domains: 2,
        max_static_tcp_ports: 1,
        monthly_bandwidth_bytes: 21474836480,
        max_session_minutes: 0,
        cooldown_minutes: 0,
        requests_per_minute: 600,
        max_payload_bytes: 52428800,
        allow_custom_subdomains: true,
        allow_tcp: true,
        allow_webhook_inbox: true,
        inbox_retention_hours: 72,
        skip_interstitial: true,
        is_default: false,
    });

    function handleCreate(e: FormEvent) {
        e.preventDefault();
        form.post('/admin/plans', { onSuccess: () => form.reset('slug', 'name', 'description') });
    }

    return (
        <AdminLayout title="Plans" description="Create and manage payment-ready subscription tier limits.">
            <Head title="Plans — Admin" />

            <div className="grid gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader>
                        <CardTitle className="text-base">Configured Plans ({plans.length})</CardTitle>
                    </CardHeader>
                    <CardContent className="divide-y divide-border">
                        {plans.map((p) => (
                            <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                                <div>
                                    <p className="font-medium">
                                        {p.name}{' '}
                                        <span className="font-mono text-xs text-muted-foreground">({p.slug})</span>
                                        {p.is_default && (
                                            <Badge variant="secondary" className="ml-2 text-[10px]">
                                                Default
                                            </Badge>
                                        )}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        Tunnels: {p.max_concurrent_tunnels} · Subdomains: {p.max_reserved_subdomains} ·
                                        Domains: {p.max_custom_domains} · TCP: {p.allow_tcp ? 'Yes' : 'No'} · Inbox:{' '}
                                        {p.allow_webhook_inbox ? 'Yes' : 'No'}
                                    </p>
                                </div>
                                {!p.is_default && (
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => router.delete(`/admin/plans/${p.id}`)}
                                    >
                                        Delete
                                    </Button>
                                )}
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">New Plan</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleCreate} className="space-y-3">
                            <Input
                                placeholder="Slug (e.g. team)"
                                value={form.data.slug}
                                onChange={(e) => form.setData('slug', e.target.value)}
                                required
                            />
                            <Input
                                placeholder="Display name (e.g. Team)"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                required
                            />
                            <Input
                                type="number"
                                placeholder="Max concurrent tunnels"
                                value={form.data.max_concurrent_tunnels}
                                onChange={(e) => form.setData('max_concurrent_tunnels', Number(e.target.value))}
                            />
                            <Button type="submit" size="sm" className="w-full" disabled={form.processing}>
                                Create Plan
                            </Button>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </AdminLayout>
    );
}
