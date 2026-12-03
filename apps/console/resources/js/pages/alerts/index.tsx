import { Head, router, useForm } from '@inertiajs/react';
import { Bell, Send, Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AppLayout } from '@/layouts/app-layout';

interface AlertChannelRow {
    id: number;
    name: string;
    channel_type: string;
    events: string[];
    is_enabled: boolean;
    destination_preview: string;
    last_triggered_at: string | null;
    last_error: string | null;
}

interface Props {
    channels: AlertChannelRow[];
    validTypes: string[];
    validEvents: string[];
}

export default function AlertsIndex({ channels, validTypes, validEvents }: Props) {
    const form = useForm({
        name: '',
        channel_type: 'webhook',
        email: '',
        webhook_url: '',
        secret: '',
        events: ['tunnel.disconnected', 'quota.warning_80'] as string[],
    });

    function toggleEvent(ev: string) {
        const current = form.data.events;
        if (current.includes(ev)) {
            form.setData(
                'events',
                current.filter((item) => item !== ev),
            );
        } else {
            form.setData('events', [...current, ev]);
        }
    }

    function handleCreate(e: FormEvent) {
        e.preventDefault();
        form.post('/alerts', {
            onSuccess: () => form.reset('name', 'email', 'webhook_url', 'secret'),
        });
    }

    return (
        <AppLayout
            title="Alerts & Outbound Webhooks"
            description="Get notified via Email, Slack, Discord, or HMAC-signed webhooks when tunnels disconnect, quotas spike, or DNS checks fail."
        >
            <Head title="Alerts — Telpora" />

            <div className="grid gap-6 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Bell className="size-4" />
                            Configured Channels ({channels.length})
                        </CardTitle>
                        <CardDescription>
                            Secrets and webhook URLs are encrypted at rest and never exposed in API responses.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="divide-y divide-border">
                        {channels.length === 0 ? (
                            <p className="py-6 text-sm text-muted-foreground">No alert channels configured yet.</p>
                        ) : (
                            channels.map((c) => (
                                <div
                                    key={c.id}
                                    className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm"
                                >
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2">
                                            <span className="font-medium">{c.name}</span>
                                            <Badge variant="outline" className="uppercase">
                                                {c.channel_type}
                                            </Badge>
                                            <Badge variant={c.is_enabled ? 'default' : 'secondary'}>
                                                {c.is_enabled ? 'Enabled' : 'Paused'}
                                            </Badge>
                                        </div>
                                        <p className="font-mono text-xs text-muted-foreground">
                                            {c.destination_preview}
                                        </p>
                                        <div className="flex flex-wrap gap-1">
                                            {c.events.map((ev) => (
                                                <Badge key={ev} variant="secondary" className="font-mono text-[10px]">
                                                    {ev}
                                                </Badge>
                                            ))}
                                        </div>
                                        {c.last_error && (
                                            <p className="text-xs text-destructive">Last error: {c.last_error}</p>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => router.post(`/alerts/${c.id}/test`)}
                                        >
                                            <Send className="size-3.5" />
                                            Test Ping
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() =>
                                                router.patch(`/alerts/${c.id}`, { is_enabled: !c.is_enabled })
                                            }
                                        >
                                            {c.is_enabled ? 'Pause' : 'Enable'}
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => router.delete(`/alerts/${c.id}`)}
                                        >
                                            <Trash2 className="size-3.5 text-destructive" />
                                        </Button>
                                    </div>
                                </div>
                            ))
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Add Alert Channel</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={handleCreate} className="space-y-3">
                            <Input
                                placeholder="Channel name (e.g. Ops Slack)"
                                value={form.data.name}
                                onChange={(e) => form.setData('name', e.target.value)}
                                required
                            />
                            <select
                                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm capitalize"
                                value={form.data.channel_type}
                                onChange={(e) => form.setData('channel_type', e.target.value)}
                            >
                                {validTypes.map((t) => (
                                    <option key={t} value={t}>
                                        {t}
                                    </option>
                                ))}
                            </select>

                            {form.data.channel_type === 'email' ? (
                                <Input
                                    type="email"
                                    placeholder="alerts@company.com"
                                    value={form.data.email}
                                    onChange={(e) => form.setData('email', e.target.value)}
                                    required
                                />
                            ) : (
                                <>
                                    <Input
                                        type="url"
                                        placeholder="https://hooks.example.com/..."
                                        value={form.data.webhook_url}
                                        onChange={(e) => form.setData('webhook_url', e.target.value)}
                                        required
                                    />
                                    {form.data.channel_type === 'webhook' && (
                                        <Input
                                            placeholder="Optional HMAC signing secret"
                                            value={form.data.secret}
                                            onChange={(e) => form.setData('secret', e.target.value)}
                                        />
                                    )}
                                </>
                            )}

                            <div className="space-y-1.5 pt-1">
                                <p className="text-xs font-medium text-muted-foreground">Subscribed Events</p>
                                {validEvents.map((ev) => (
                                    <label key={ev} className="flex items-center gap-2 font-mono text-xs">
                                        <input
                                            type="checkbox"
                                            checked={form.data.events.includes(ev)}
                                            onChange={() => toggleEvent(ev)}
                                        />
                                        {ev}
                                    </label>
                                ))}
                            </div>

                            <Button type="submit" size="sm" className="w-full" disabled={form.processing}>
                                Create Channel
                            </Button>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
