import { Head, router, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AdminLayout } from '@/layouts/admin-layout';
import type { Plan } from '@/types/models';

interface AnnouncementRow {
    id: number;
    title: string;
    message: string;
    target_plan_id: number | null;
    min_client_version: string | null;
    block_below_min_version: boolean;
    is_active: boolean;
}

interface Props {
    announcements: AnnouncementRow[];
    plans: Plan[];
}

export default function AdminAnnouncementsIndex({ announcements, plans }: Props) {
    const form = useForm({
        title: '',
        message: '',
        target_plan_id: 0,
        min_client_version: '',
        block_below_min_version: false,
        is_active: true,
    });

    function handleCreate(e: FormEvent) {
        e.preventDefault();
        form.post('/admin/announcements', {
            onSuccess: () => form.reset('title', 'message', 'min_client_version'),
        });
    }

    return (
        <AdminLayout
            title="CLI Announcements & Version Gating"
            description="Broadcast targeted MOTD banners on CLI handshake and enforce minimum required CLI versions."
        >
            <Head title="Announcements — Admin" />

            <div className="grid gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader>
                        <CardTitle className="text-base">Announcements ({announcements.length})</CardTitle>
                    </CardHeader>
                    <CardContent className="divide-y divide-border">
                        {announcements.length === 0 ? (
                            <p className="py-6 text-sm text-muted-foreground">No announcements configured.</p>
                        ) : (
                            announcements.map((a) => (
                                <div key={a.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                                    <div className="space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-medium">{a.title}</span>
                                            <Badge variant={a.is_active ? 'default' : 'outline'}>
                                                {a.is_active ? 'Active' : 'Inactive'}
                                            </Badge>
                                            {a.min_client_version && (
                                                <Badge
                                                    variant={a.block_below_min_version ? 'destructive' : 'secondary'}
                                                >
                                                    Min CLI v{a.min_client_version}
                                                    {a.block_below_min_version ? ' (Blocking)' : ''}
                                                </Badge>
                                            )}
                                        </div>
                                        <p className="text-xs text-muted-foreground">{a.message}</p>
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => router.delete(`/admin/announcements/${a.id}`)}
                                    >
                                        Delete
                                    </Button>
                                </div>
                            ))
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Create Announcement</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleCreate} className="space-y-3">
                            <Input
                                placeholder="Title"
                                value={form.data.title}
                                onChange={(e) => form.setData('title', e.target.value)}
                                required
                            />
                            <textarea
                                rows={3}
                                placeholder="Message shown in CLI banner..."
                                className="w-full rounded-md border border-input bg-background p-2 text-sm"
                                value={form.data.message}
                                onChange={(e) => form.setData('message', e.target.value)}
                                required
                            />
                            <select
                                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                                value={form.data.target_plan_id}
                                onChange={(e) => form.setData('target_plan_id', Number(e.target.value))}
                            >
                                <option value={0}>All Plans (Global)</option>
                                {plans.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name}
                                    </option>
                                ))}
                            </select>
                            <Input
                                placeholder="Min CLI version (e.g. 0.2.0)"
                                value={form.data.min_client_version}
                                onChange={(e) => form.setData('min_client_version', e.target.value)}
                            />
                            <label className="flex items-center gap-2 text-xs">
                                <input
                                    type="checkbox"
                                    checked={form.data.block_below_min_version}
                                    onChange={(e) => form.setData('block_below_min_version', e.target.checked)}
                                />
                                Reject CLI versions below minimum (ClientVersionTooOld)
                            </label>
                            <Button type="submit" size="sm" className="w-full" disabled={form.processing}>
                                Publish Announcement
                            </Button>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </AdminLayout>
    );
}
