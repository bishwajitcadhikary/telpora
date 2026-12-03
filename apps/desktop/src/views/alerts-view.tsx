import { Bell, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { NativeSelect as Select } from '@telpora/ui/native-select';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import {
    cloudAlertsCreate,
    cloudAlertsDelete,
    cloudAlertsList,
    cloudAlertsTest,
    cloudAlertsToggle,
} from '@/lib/tauri';

const ALERT_EVENTS = ['tunnel.disconnected', 'quota.warning_80', 'quota.exceeded', 'domain.dns_failed'];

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
        }
    }

    async function handleTest(id: number) {
        setError(null);
        try {
            await cloudAlertsTest(id);
            setNotice('Sent test alert ping.');
            await refresh();
        } catch (err) {
            setError(String(err));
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
                        variant="ghost"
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
            {error && <div className="rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">{error}</div>}

            <Card>
                <CardHeader>
                    <CardTitle>Add Alert Channel</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="grid grid-cols-12 gap-2">
                        <Input
                            placeholder="Channel name (e.g. #ops-alerts)"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="col-span-3"
                        />
                        <Select value={channelType} onChange={(e) => setChannelType(e.target.value)} className="col-span-2">
                            <option value="slack">Slack</option>
                            <option value="discord">Discord</option>
                            <option value="webhook">Webhook (HMAC)</option>
                            <option value="email">Email</option>
                        </Select>
                        <Input
                            placeholder={channelType === 'email' ? 'ops@acme.dev' : 'https://hooks.slack.com/...'}
                            value={destination}
                            onChange={(e) => setDestination(e.target.value)}
                            className={channelType === 'webhook' ? 'col-span-3 font-mono' : 'col-span-5 font-mono'}
                        />
                        {channelType === 'webhook' && (
                            <Input
                                placeholder="HMAC signing secret"
                                value={secret}
                                onChange={(e) => setSecret(e.target.value)}
                                className="col-span-2 font-mono"
                            />
                        )}
                        <Button variant="default" className="col-span-2" onClick={() => void handleCreate()}>
                            <Plus className="size-3.5" /> Add Channel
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
                                    className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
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
                        <div className="divide-y divide-border">
                            {channels.map((c) => (
                                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2">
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
                                            <span className="font-mono text-[11px] text-muted-foreground">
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
                                    <div className="flex items-center gap-1.5">
                                        <Button variant="outline" size="xs" onClick={() => void handleTest(c.id)}>
                                            <Send className="size-3" /> Test Ping
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            onClick={() =>
                                                void cloudAlertsDelete(c.id)
                                                    .then(refresh)
                                                    .catch((e) => setError(String(e)))
                                            }
                                        >
                                            <Trash2 className="size-3.5 text-muted-foreground" />
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
