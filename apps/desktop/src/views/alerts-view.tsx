import { Bell, Loader2, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import { AppSelect } from '@/components/app-select';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
    cloudAlertsCreate,
    cloudAlertsDelete,
    cloudAlertsList,
    cloudAlertsTest,
    cloudAlertsToggle,
} from '@/lib/tauri';

const ALERT_EVENTS = ['tunnel.disconnected', 'quota.warning_80', 'quota.exceeded', 'domain.dns_failed'];

const CHANNEL_OPTIONS = [
    { value: 'slack', label: 'Slack' },
    { value: 'discord', label: 'Discord' },
    { value: 'webhook', label: 'Webhook (HMAC)' },
    { value: 'email', label: 'Email' },
];

interface AlertChannelRow {
    id: number;
    name: string;
    channel_type: string;
    destination_preview: string;
    events: string[];
    is_enabled: boolean;
    last_error: string | null;
    last_triggered_at: string | null;
}

export function AlertsView() {
    const [channels, setChannels] = useState<AlertChannelRow[]>([]);
    const [name, setName] = useState('');
    const [channelType, setChannelType] = useState('slack');
    const [destination, setDestination] = useState('');
    const [secret, setSecret] = useState('');
    const [events, setEvents] = useState<string[]>([...ALERT_EVENTS]);
    const [loading, setLoading] = useState(false);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<AlertChannelRow | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await cloudAlertsList();
            setChannels((res.channels as AlertChannelRow[]) ?? []);
        } catch (err) {
            setError(String(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    function toggleEvent(ev: string) {
        setEvents((prev) => (prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev]));
    }

    async function handleCreate() {
        if (!name.trim() || !destination.trim()) return;
        setError(null);
        setBusyKey('create');
        const payload: Record<string, unknown> = {
            name: name.trim(),
            channel_type: channelType,
            events,
        };
        if (channelType === 'email') {
            payload.email = destination.trim();
        } else {
            payload.webhook_url = destination.trim();
            if (channelType === 'webhook' && secret.trim()) {
                payload.secret = secret.trim();
            }
        }
        try {
            await cloudAlertsCreate(payload);
            setName('');
            setDestination('');
            setSecret('');
            setNotice('Alert channel created.');
            await refresh();
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyKey(null);
        }
    }

    async function handleTest(id: number) {
        setError(null);
        setBusyKey(`test-${id}`);
        try {
            await cloudAlertsTest(id);
            setNotice('Sent test alert ping.');
            await refresh();
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyKey(null);
        }
    }

    async function handleConfirmDelete() {
        if (!confirmDelete) return;
        setBusyKey('delete');
        try {
            await cloudAlertsDelete(confirmDelete.id);
            setNotice(`Deleted alert channel "${confirmDelete.name}".`);
            setConfirmDelete(null);
            await refresh();
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyKey(null);
        }
    }

    return (
        <div className="space-y-5">
            <PageHeader
                className="mb-0"
                title="Alerts"
                description="Real-time email, Slack, Discord, and HMAC-SHA256 webhook alerts on tunnel drops, quota spikes, and DNS failures."
                actions={
                    <Button
                        variant="outline"
                        size="icon"
                        disabled={loading}
                        aria-label="Refresh alert channels"
                        onClick={() => void refresh()}
                    >
                        <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                    </Button>
                }
            />

            {notice && <div className="rounded-2xl bg-success/10 px-4 py-3 text-xs font-medium text-success">{notice}</div>}
            {error && (
                <div className="rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">
                    {error}
                </div>
            )}

            <Card>
                <CardHeader>
                    <CardTitle>Add Alert Channel</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <Input
                            placeholder="Channel name (e.g. #ops-alerts)"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="min-w-[160px] flex-1"
                        />
                        <AppSelect
                            value={channelType}
                            onValueChange={setChannelType}
                            options={CHANNEL_OPTIONS}
                            className="w-40"
                            aria-label="Alert channel type"
                        />
                        <Input
                            placeholder={channelType === 'email' ? 'ops@acme.dev' : 'https://hooks.slack.com/...'}
                            value={destination}
                            onChange={(e) => setDestination(e.target.value)}
                            className="min-w-[200px] flex-[1.5] font-mono"
                        />
                        {channelType === 'webhook' && (
                            <Input
                                placeholder="HMAC signing secret"
                                value={secret}
                                onChange={(e) => setSecret(e.target.value)}
                                className="w-44 font-mono"
                            />
                        )}
                        <Button
                            variant="default"
                            size="default"
                            disabled={busyKey === 'create' || !name.trim() || !destination.trim()}
                            onClick={() => void handleCreate()}
                        >
                            {busyKey === 'create' ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <Plus className="size-4" />
                            )}
                            Add Channel
                        </Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {ALERT_EVENTS.map((ev) => {
                            const active = events.includes(ev);
                            return (
                                <button
                                    key={ev}
                                    type="button"
                                    onClick={() => toggleEvent(ev)}
                                    className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                                        active
                                            ? 'border-brand-accent bg-brand-accent/15 text-foreground'
                                            : 'border-border bg-card text-muted-foreground'
                                    }`}
                                >
                                    {ev}
                                </button>
                            );
                        })}
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Configured Channels ({channels.length})</CardTitle>
                        <CardDescription>Toggle pause/active state or trigger a live test delivery.</CardDescription>
                    </div>
                </CardHeader>
                <CardContent className="p-0">
                    {channels.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-10 text-xs text-muted-foreground">
                            <Bell className="size-6 opacity-50" />
                            <span>No alert channels configured yet.</span>
                        </div>
                    ) : (
                        <div className="divide-y divide-border/60">
                            {channels.map((c) => (
                                <div
                                    key={c.id}
                                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Switch
                                                checked={c.is_enabled}
                                                onCheckedChange={(v) =>
                                                    void cloudAlertsToggle(c.id, v)
                                                        .then(refresh)
                                                        .catch((e) => setError(String(e)))
                                                }
                                            />
                                            <span className="text-xs font-semibold">{c.name}</span>
                                            <Badge variant="outline" className="font-mono text-[10px] uppercase">
                                                {c.channel_type}
                                            </Badge>
                                            <span className="truncate font-mono text-[11px] text-muted-foreground">
                                                {c.destination_preview}
                                            </span>
                                        </div>
                                        <p className="font-mono text-[10px] text-muted-foreground">
                                            Events: {(c.events ?? []).join(', ')}
                                        </p>
                                        {c.last_error && (
                                            <p className="text-[11px] text-destructive">Last error: {c.last_error}</p>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={busyKey === `test-${c.id}`}
                                            onClick={() => void handleTest(c.id)}
                                        >
                                            {busyKey === `test-${c.id}` ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : (
                                                <Send className="size-3.5" />
                                            )}
                                            Test Ping
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`Delete ${c.name}`}
                                            onClick={() => setConfirmDelete(c)}
                                        >
                                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>

            <ConfirmDialog
                open={Boolean(confirmDelete)}
                onOpenChange={(open) => !open && setConfirmDelete(null)}
                title={`Delete alert channel "${confirmDelete?.name ?? ''}"?`}
                description="This channel will stop receiving tunnel disconnect, quota, and DNS failure alerts."
                confirmLabel="Delete Channel"
                busy={busyKey === 'delete'}
                onConfirm={handleConfirmDelete}
            />
        </div>
    );
}
