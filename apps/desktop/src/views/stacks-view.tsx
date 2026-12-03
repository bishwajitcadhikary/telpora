import { FolderOpen, Layers, Loader2, Play, Plus, Save, Square, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import { AppSelect } from '@/components/app-select';
import { CodeEditor } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { HeaderKvEditor, pairsToRows, rowsToPairs } from '@/components/header-kv-editor';
import {
    pickTomlFileDialog,
    saveTomlFileDialog,
    stackFormatToml,
    stackLoadFile,
    stackParseToml,
    stackSaveFile,
    stackStart,
    stackStop,
} from '@/lib/tauri';
import type { ManagedTunnelSnapshot, ProjectConfig, ProjectTunnelConfig } from '@/lib/types';

interface StacksViewProps {
    recentPaths: string[];
    activeTunnels: ManagedTunnelSnapshot[];
    onStackStarted: (t: ManagedTunnelSnapshot) => void;
}

const KIND_OPTIONS = [
    { value: 'http', label: 'http' },
    { value: 'tcp', label: 'tcp' },
];

function emptyTunnel(kind: 'http' | 'tcp' = 'http'): ProjectTunnelConfig {
    return {
        kind,
        target: kind === 'tcp' ? '127.0.0.1:5432' : 'http://127.0.0.1:8000',
        subdomain: null,
        domain: null,
        port: null,
        host_header: 'rewrite',
        prevent_cors: false,
        spa: false,
        dir_listing: false,
        replay_inbox: true,
        vite: false,
        routes: [],
        headers: { request_set: {}, response_set: {} },
        policy: {
            allow_cidrs: [],
            deny_cidrs: [],
            allow_presets: [],
            basic_auth: null,
            bearer_token: null,
            email_auth: [],
            verify_webhook: null,
            rate_limit_rpm: null,
            max_payload_bytes: null,
        },
    };
}

function defaultStack(): ProjectConfig {
    return {
        version: 1,
        region: 'auto',
        inspector_port: 4040,
        tunnels: {
            app: { ...emptyTunnel('http'), subdomain: 'my-app', target: 'http://127.0.0.1:8000' },
        },
    };
}

function mapToRecord(pairs: [string, string][]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of pairs) {
        if (k.trim()) out[k.trim()] = v;
    }
    return out;
}

export function StacksView({ recentPaths, activeTunnels, onStackStarted }: StacksViewProps) {
    const [filePath, setFilePath] = useState<string>('');
    const [config, setConfig] = useState<ProjectConfig>(defaultStack);
    const [rawToml, setRawToml] = useState<string>('');
    const [newKey, setNewKey] = useState('');
    const [status, setStatus] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [runningStackId, setRunningStackId] = useState<string | null>(null);
    const [busyAction, setBusyAction] = useState<string | null>(null);
    const [confirmStopStack, setConfirmStopStack] = useState(false);
    const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);

    useEffect(() => {
        stackFormatToml(config)
            .then((toml) => {
                if (typeof toml === 'string') {
                    setRawToml(toml);
                }
                setError(null);
            })
            .catch(() => {});
    }, [config]);

    const activeStack = activeTunnels.find((t) => t.id === runningStackId || t.kind === 'stack');

    async function handleOpen(pathOverride?: string) {
        const path = pathOverride ?? (await pickTomlFileDialog('Open telpora.toml'));
        if (!path) return;
        setError(null);
        setBusyAction('open');
        try {
            const loaded = await stackLoadFile(path);
            setFilePath(loaded.path);
            setConfig(loaded.config);
            setRawToml(loaded.raw_toml);
            setStatus(`Loaded ${loaded.path}`);
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyAction(null);
        }
    }

    async function handleSave() {
        const targetPath = filePath || (await saveTomlFileDialog('telpora.toml'));
        if (!targetPath) return;
        setError(null);
        setBusyAction('save');
        try {
            const formatted = await stackSaveFile(targetPath, config);
            setFilePath(targetPath);
            setRawToml(formatted);
            setStatus(`Saved ${targetPath}`);
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyAction(null);
        }
    }

    async function handleApplyRawToml() {
        setError(null);
        setBusyAction('parse');
        try {
            const parsed = await stackParseToml(rawToml);
            setConfig(parsed);
            setStatus('Parsed TOML into visual stack editor.');
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyAction(null);
        }
    }

    async function handleStartStack() {
        setError(null);
        setBusyAction('start');
        try {
            const name = filePath ? filePath.split('/').slice(-2).join('/') : 'telpora.toml';
            const started = await stackStart(name, config);
            setRunningStackId(started.id);
            onStackStarted(started);
            setStatus('Stack started.');
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmStopStack() {
        if (!activeStack) return;
        setBusyAction('stop');
        try {
            await stackStop(activeStack.id);
            setRunningStackId(null);
            setConfirmStopStack(false);
            setStatus('Stack stopped.');
        } finally {
            setBusyAction(null);
        }
    }

    function updateTunnel(key: string, updater: (t: ProjectTunnelConfig) => ProjectTunnelConfig) {
        setConfig((prev) => ({
            ...prev,
            tunnels: {
                ...prev.tunnels,
                [key]: updater(prev.tunnels[key]),
            },
        }));
    }

    function addTunnel() {
        const key =
            newKey
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9_-]/g, '') || `svc-${Object.keys(config.tunnels).length + 1}`;
        setConfig((prev) => ({
            ...prev,
            tunnels: { ...prev.tunnels, [key]: emptyTunnel('http') },
        }));
        setNewKey('');
    }

    function confirmDeleteTunnel() {
        if (!confirmRemoveKey) return;
        const target = confirmRemoveKey;
        setConfig((prev) => {
            const next = { ...prev.tunnels };
            delete next[target];
            return { ...prev, tunnels: next };
        });
        setConfirmRemoveKey(null);
    }

    return (
        <div className="space-y-5">
            <PageHeader
                className="mb-0"
                title="Stacks"
                description="Visual multi-tunnel stack builder with two-way telpora.toml CodeMirror sync and edge security policies."
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="default"
                            disabled={busyAction !== null}
                            onClick={() => void handleOpen()}
                        >
                            {busyAction === 'open' ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <FolderOpen className="size-4" />
                            )}
                            Open File
                        </Button>
                        <Button
                            variant="outline"
                            size="default"
                            disabled={busyAction !== null}
                            onClick={() => void handleSave()}
                        >
                            {busyAction === 'save' ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <Save className="size-4" />
                            )}
                            Save TOML
                        </Button>
                        {activeStack ? (
                            <Button
                                variant="destructive"
                                size="default"
                                disabled={busyAction !== null}
                                onClick={() => setConfirmStopStack(true)}
                            >
                                {busyAction === 'stop' ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <Square className="size-3.5" />
                                )}
                                Stop Stack
                            </Button>
                        ) : (
                            <Button
                                size="default"
                                disabled={busyAction !== null}
                                onClick={() => void handleStartStack()}
                            >
                                {busyAction === 'start' ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <Play className="size-4" />
                                )}
                                {busyAction === 'start' ? 'Starting…' : 'Start Stack'}
                            </Button>
                        )}
                    </>
                }
            />

            {recentPaths.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-muted-foreground">Recent:</span>
                    {recentPaths.map((p) => (
                        <button
                            key={p}
                            type="button"
                            onClick={() => void handleOpen(p)}
                            className="max-w-xs cursor-pointer truncate rounded-lg border border-border bg-card px-2.5 py-1 font-mono text-muted-foreground hover:text-foreground"
                        >
                            {p}
                        </button>
                    ))}
                </div>
            )}

            {status && (
                <div className="rounded-xl border border-success/30 bg-success/10 px-3.5 py-2 text-xs text-success">
                    {status}
                </div>
            )}
            {error && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-xs text-destructive">
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Visual Builder */}
                <div className="min-w-0 space-y-3 xl:col-span-7">
                    <Card>
                        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle>Stack Globals</CardTitle>
                            {filePath && (
                                <Badge variant="outline" className="max-w-full truncate font-mono text-[10px]">
                                    {filePath}
                                </Badge>
                            )}
                        </CardHeader>
                        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="space-y-1">
                                <span className="text-[11px] text-muted-foreground">Region</span>
                                <Input
                                    value={config.region}
                                    onChange={(e) => setConfig((c) => ({ ...c, region: e.target.value || 'auto' }))}
                                    className="font-mono"
                                />
                            </label>
                            <label className="space-y-1">
                                <span className="text-[11px] text-muted-foreground">CLI Inspector Port</span>
                                <Input
                                    type="number"
                                    value={config.inspector_port ?? 4040}
                                    onChange={(e) =>
                                        setConfig((c) => ({
                                            ...c,
                                            inspector_port: Number.parseInt(e.target.value, 10) || 4040,
                                        }))
                                    }
                                    className="font-mono"
                                />
                            </label>
                        </CardContent>
                    </Card>

                    {Object.entries(config.tunnels).map(([key, t]) => (
                        <Card key={key}>
                            <CardHeader className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                    <Layers className="size-3.5 shrink-0 text-success" />
                                    <CardTitle className="truncate font-mono">[tunnels.{key}]</CardTitle>
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Remove ${key}`}
                                    onClick={() => setConfirmRemoveKey(key)}
                                >
                                    <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                </Button>
                            </CardHeader>
                            <CardContent className="space-y-3">
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                    <div className="space-y-1">
                                        <span className="block text-[11px] text-muted-foreground">Kind</span>
                                        <AppSelect
                                            value={t.kind}
                                            onValueChange={(v) => updateTunnel(key, (x) => ({ ...x, kind: v }))}
                                            options={KIND_OPTIONS}
                                            className="font-mono"
                                            aria-label={`Kind for ${key}`}
                                        />
                                    </div>
                                    <label className="space-y-1 sm:col-span-2">
                                        <span className="text-[11px] text-muted-foreground">Local Target</span>
                                        <Input
                                            value={t.target}
                                            onChange={(e) =>
                                                updateTunnel(key, (x) => ({ ...x, target: e.target.value }))
                                            }
                                            className="font-mono"
                                        />
                                    </label>
                                </div>

                                {t.kind === 'http' ? (
                                    <>
                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Subdomain</span>
                                                <Input
                                                    value={t.subdomain ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            subdomain: e.target.value || null,
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Custom Domain</span>
                                                <Input
                                                    value={t.domain ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            domain: e.target.value || null,
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                        </div>

                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Basic Auth</span>
                                                <Input
                                                    placeholder="user:pass"
                                                    value={t.policy.basic_auth ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                basic_auth: e.target.value || null,
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Webhook HMAC</span>
                                                <Input
                                                    placeholder="stripe:whsec_..."
                                                    value={t.policy.verify_webhook ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                verify_webhook: e.target.value || null,
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                        </div>

                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">
                                                    Email OTP Allowlist
                                                </span>
                                                <Input
                                                    placeholder="dev@acme.com"
                                                    value={t.policy.email_auth.join(', ')}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                email_auth: e.target.value
                                                                    .split(',')
                                                                    .map((s) => s.trim())
                                                                    .filter(Boolean),
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">
                                                    Bearer Token Gate
                                                </span>
                                                <Input
                                                    placeholder="optional-secret"
                                                    value={t.policy.bearer_token ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                bearer_token: e.target.value || null,
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                        </div>

                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Allow CIDRs</span>
                                                <Input
                                                    placeholder="203.0.113.0/24"
                                                    value={t.policy.allow_cidrs.join(', ')}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                allow_cidrs: e.target.value
                                                                    .split(',')
                                                                    .map((s) => s.trim())
                                                                    .filter(Boolean),
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Deny CIDRs</span>
                                                <Input
                                                    placeholder="198.51.100.0/24"
                                                    value={t.policy.deny_cidrs.join(', ')}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                deny_cidrs: e.target.value
                                                                    .split(',')
                                                                    .map((s) => s.trim())
                                                                    .filter(Boolean),
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">IP Presets</span>
                                                <Input
                                                    placeholder="stripe, github"
                                                    value={t.policy.allow_presets.join(', ')}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                allow_presets: e.target.value
                                                                    .split(',')
                                                                    .map((s) => s.trim())
                                                                    .filter(Boolean),
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                        </div>

                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">
                                                    Rate Limit (req/min)
                                                </span>
                                                <Input
                                                    type="number"
                                                    value={t.policy.rate_limit_rpm ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                rate_limit_rpm: e.target.value
                                                                    ? Number.parseInt(e.target.value, 10)
                                                                    : null,
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">
                                                    Max Payload Bytes
                                                </span>
                                                <Input
                                                    type="number"
                                                    placeholder="5242880"
                                                    value={t.policy.max_payload_bytes ?? ''}
                                                    onChange={(e) =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            policy: {
                                                                ...x.policy,
                                                                max_payload_bytes: e.target.value
                                                                    ? Number.parseInt(e.target.value, 10)
                                                                    : null,
                                                            },
                                                        }))
                                                    }
                                                    className="font-mono"
                                                />
                                            </label>
                                        </div>

                                        {/* Path-Prefix Routes */}
                                        <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                                    Path-Prefix Routes ({t.routes.length})
                                                </span>
                                                <Button
                                                    variant="secondary"
                                                    size="xs"
                                                    onClick={() =>
                                                        updateTunnel(key, (x) => ({
                                                            ...x,
                                                            routes: [
                                                                ...x.routes,
                                                                { prefix: '/api', target: 'http://127.0.0.1:4000' },
                                                            ],
                                                        }))
                                                    }
                                                >
                                                    <Plus className="size-3" /> Add Route
                                                </Button>
                                            </div>
                                            {t.routes.map((r, rIdx) => (
                                                <div key={rIdx} className="flex items-center gap-1.5">
                                                    <Input
                                                        value={r.prefix}
                                                        onChange={(e) =>
                                                            updateTunnel(key, (x) => ({
                                                                ...x,
                                                                routes: x.routes.map((item, i) =>
                                                                    i === rIdx
                                                                        ? { ...item, prefix: e.target.value }
                                                                        : item,
                                                                ),
                                                            }))
                                                        }
                                                        className="h-8 w-28 font-mono text-xs"
                                                        placeholder="/api"
                                                    />
                                                    <Input
                                                        value={r.target}
                                                        onChange={(e) =>
                                                            updateTunnel(key, (x) => ({
                                                                ...x,
                                                                routes: x.routes.map((item, i) =>
                                                                    i === rIdx
                                                                        ? { ...item, target: e.target.value }
                                                                        : item,
                                                                ),
                                                            }))
                                                        }
                                                        className="h-8 min-w-0 flex-1 font-mono text-xs"
                                                        placeholder="http://127.0.0.1:4000"
                                                    />
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-xs"
                                                        onClick={() =>
                                                            updateTunnel(key, (x) => ({
                                                                ...x,
                                                                routes: x.routes.filter((_, i) => i !== rIdx),
                                                            }))
                                                        }
                                                    >
                                                        <Trash2 className="size-3 text-muted-foreground" />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>

                                        {/* Custom Request & Response Headers */}
                                        <HeaderKvEditor
                                            title="Inject Request Headers"
                                            rows={pairsToRows(Object.entries(t.headers.request_set))}
                                            onChange={(rows) =>
                                                updateTunnel(key, (x) => ({
                                                    ...x,
                                                    headers: {
                                                        ...x.headers,
                                                        request_set: mapToRecord(rowsToPairs(rows)),
                                                    },
                                                }))
                                            }
                                        />
                                        <HeaderKvEditor
                                            title="Inject Response Headers"
                                            rows={pairsToRows(Object.entries(t.headers.response_set))}
                                            onChange={(rows) =>
                                                updateTunnel(key, (x) => ({
                                                    ...x,
                                                    headers: {
                                                        ...x.headers,
                                                        response_set: mapToRecord(rowsToPairs(rows)),
                                                    },
                                                }))
                                            }
                                        />

                                        <div className="flex flex-wrap gap-4 pt-1">
                                            <label className="flex items-center gap-2 text-xs">
                                                <Switch
                                                    checked={t.replay_inbox}
                                                    onCheckedChange={(v) =>
                                                        updateTunnel(key, (x) => ({ ...x, replay_inbox: v }))
                                                    }
                                                />
                                                Replay Inbox
                                            </label>
                                            <label className="flex items-center gap-2 text-xs">
                                                <Switch
                                                    checked={t.vite}
                                                    onCheckedChange={(v) =>
                                                        updateTunnel(key, (x) => ({ ...x, vite: v }))
                                                    }
                                                />
                                                Vite HMR
                                            </label>
                                            <label className="flex items-center gap-2 text-xs">
                                                <Switch
                                                    checked={t.prevent_cors}
                                                    onCheckedChange={(v) =>
                                                        updateTunnel(key, (x) => ({ ...x, prevent_cors: v }))
                                                    }
                                                />
                                                Prevent CORS
                                            </label>
                                            <label className="flex items-center gap-2 text-xs">
                                                <Switch
                                                    checked={t.spa}
                                                    onCheckedChange={(v) =>
                                                        updateTunnel(key, (x) => ({ ...x, spa: v }))
                                                    }
                                                />
                                                SPA Fallback
                                            </label>
                                            <label className="flex items-center gap-2 text-xs">
                                                <Switch
                                                    checked={t.dir_listing}
                                                    onCheckedChange={(v) =>
                                                        updateTunnel(key, (x) => ({ ...x, dir_listing: v }))
                                                    }
                                                />
                                                Dir Listing
                                            </label>
                                        </div>
                                    </>
                                ) : (
                                    <label className="block space-y-1">
                                        <span className="text-[11px] text-muted-foreground">Requested Public Port</span>
                                        <Input
                                            type="number"
                                            placeholder="Auto"
                                            value={t.port ?? ''}
                                            onChange={(e) =>
                                                updateTunnel(key, (x) => ({
                                                    ...x,
                                                    port: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                                                }))
                                            }
                                            className="font-mono"
                                        />
                                    </label>
                                )}
                            </CardContent>
                        </Card>
                    ))}

                    <div className="flex flex-wrap gap-2">
                        <Input
                            placeholder="New tunnel key (e.g. api, webhooks, postgres)"
                            value={newKey}
                            onChange={(e) => setNewKey(e.target.value)}
                            className="min-w-[200px] flex-1 font-mono"
                        />
                        <Button variant="outline" size="default" onClick={addTunnel}>
                            <Plus className="size-4" /> Add Tunnel
                        </Button>
                    </div>
                </div>

                {/* Live Two-Way TOML CodeMirror Editor */}
                <div className="min-w-0 xl:col-span-5">
                    <Card className="xl:sticky xl:top-6">
                        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle className="font-mono">telpora.toml</CardTitle>
                            <Button
                                variant="secondary"
                                size="xs"
                                disabled={busyAction === 'parse'}
                                onClick={() => void handleApplyRawToml()}
                            >
                                {busyAction === 'parse' && <Loader2 className="size-3 animate-spin" />}
                                Parse TOML → Visual
                            </Button>
                        </CardHeader>
                        <CardContent>
                            <CodeEditor
                                value={rawToml}
                                onChange={setRawToml}
                                language="toml"
                                minHeight="420px"
                                maxHeight="68vh"
                            />
                        </CardContent>
                    </Card>
                </div>
            </div>

            <ConfirmDialog
                open={confirmStopStack}
                onOpenChange={setConfirmStopStack}
                title="Stop running stack?"
                description="All tunnels launched by this telpora.toml stack will disconnect immediately."
                confirmLabel="Stop Stack"
                busy={busyAction === 'stop'}
                onConfirm={handleConfirmStopStack}
            />

            <ConfirmDialog
                open={Boolean(confirmRemoveKey)}
                onOpenChange={(open) => !open && setConfirmRemoveKey(null)}
                title={`Remove [tunnels.${confirmRemoveKey ?? ''}] from stack?`}
                description="This removes the tunnel block from the current stack configuration."
                confirmLabel="Remove Tunnel"
                onConfirm={confirmDeleteTunnel}
            />
        </div>
    );
}
