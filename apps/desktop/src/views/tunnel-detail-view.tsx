import {
    Activity,
    ArrowLeft,
    Check,
    Cloud,
    Copy,
    ExternalLink,
    FolderOpen,
    Globe,
    Inbox,
    Info,
    Layers,
    Pause,
    PauseCircle,
    Play,
    QrCode,
    Radio,
    Shield,
    SlidersHorizontal,
    Square,
    Terminal,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { UnderlineTabs } from '@telpora/ui/underline-tabs';
import { AppSelect } from '@/components/app-select';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { copyToClipboard, openExternalUrl } from '@/lib/tauri';
import {
    detectTcpConnectCommand,
    entryMatchesTunnel,
    formatUptime,
    getTunnelScopeContext,
    getTunnelScopeKey,
    pausedMatchesTunnel,
} from '@/lib/tunnel-scope';
import type {
    ManagedTunnelSnapshot,
    PausedRequest,
    TrafficEntry,
    TunnelDetailTab,
} from '@/lib/types';
import { InboxView } from '@/views/inbox-view';
import { InspectorView } from '@/views/inspector-view';
import { InterceptView } from '@/views/intercept-view';

interface TunnelDetailViewProps {
    tunnel: ManagedTunnelSnapshot;
    allTunnels: ManagedTunnelSnapshot[];
    activeTab: TunnelDetailTab;
    onTabChange: (tab: TunnelDetailTab) => void;
    onBack: () => void;
    onSelectTunnel: (tunnelId: string) => void;
    entries: TrafficEntry[];
    paused: PausedRequest[];
    capturePaused: boolean;
    focusEntryId?: string | null;
    onClearFocusEntry?: () => void;
    onEntriesChanged: () => void;
    onPausedChanged: (paused: PausedRequest[]) => void;
    onToggleCapturePaused: (scopeKey: string, paused: boolean) => Promise<void> | void;
    onStopTunnel: (id: string) => Promise<void>;
    onShowQr: (url: string) => void;
    onEditTunnel?: (tunnel: ManagedTunnelSnapshot) => void;
}

function kindBadge(kind: string) {
    switch (kind) {
        case 'tcp':
        case 'cli-tcp':
            return { label: kind === 'cli-tcp' ? 'CLI TCP' : 'TCP', icon: Radio };
        case 'static':
            return { label: 'STATIC', icon: FolderOpen };
        case 'stack':
            return { label: 'STACK', icon: Layers };
        case 'cli':
            return { label: 'CLI', icon: Cloud };
        default:
            return { label: 'HTTP', icon: Globe };
    }
}

function statusDotClass(status: string): string {
    if (status === 'connected') return 'bg-emerald-500';
    if (status === 'connecting' || status === 'reconnecting') return 'bg-amber-500 animate-pulse';
    if (status === 'error') return 'bg-destructive';
    return 'bg-muted-foreground';
}

export function TunnelDetailView({
    tunnel,
    allTunnels,
    activeTab,
    onTabChange,
    onBack,
    onSelectTunnel,
    entries,
    paused,
    capturePaused,
    focusEntryId,
    onClearFocusEntry,
    onEntriesChanged,
    onPausedChanged,
    onToggleCapturePaused,
    onStopTunnel,
    onShowQr,
    onEditTunnel,
}: TunnelDetailViewProps) {
    const isRemoteCloud = tunnel.id.startsWith('cloud:');
    const isTcp = tunnel.kind === 'tcp' || tunnel.kind === 'cli-tcp';
    const supportsHttpInspector = !isTcp && !isRemoteCloud;
    const scopeCtx = useMemo(() => getTunnelScopeContext(tunnel), [tunnel]);
    const scopeKey = useMemo(() => getTunnelScopeKey(tunnel), [tunnel]);
    const primaryUrl = tunnel.public_urls[0] ?? '';

    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [confirmStopOpen, setConfirmStopOpen] = useState(false);
    const [stopping, setStopping] = useState(false);
    const [togglingCapture, setTogglingCapture] = useState(false);
    const [nowMs, setNowMs] = useState(() => Date.now());

    // Keep uptime fresh every 10s while on overview or detail view
    useEffect(() => {
        const timer = window.setInterval(() => setNowMs(Date.now()), 10_000);
        return () => window.clearInterval(timer);
    }, []);

    const scopedEntries = useMemo(
        () => entries.filter((e) => entryMatchesTunnel(e, tunnel)),
        [entries, tunnel],
    );

    const scopedPaused = useMemo(
        () => paused.filter((p) => pausedMatchesTunnel(p, tunnel)),
        [paused, tunnel],
    );

    const stats = useMemo(() => {
        let ok2xx = 0;
        let redirect3xx = 0;
        let client4xx = 0;
        let server5xx = 0;
        let latencySum = 0;
        let latencyCount = 0;
        for (const e of scopedEntries) {
            if (e.status != null) {
                if (e.status >= 200 && e.status < 300) ok2xx++;
                else if (e.status >= 300 && e.status < 400) redirect3xx++;
                else if (e.status >= 400 && e.status < 500) client4xx++;
                else if (e.status >= 500) server5xx++;
            }
            if (e.duration_ms != null) {
                latencySum += e.duration_ms;
                latencyCount++;
            }
        }
        return {
            total: scopedEntries.length,
            ok2xx,
            redirect3xx,
            client4xx,
            server5xx,
            avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
        };
    }, [scopedEntries]);

    // Compute valid tabs for this tunnel type
    const availableTabs = useMemo(() => {
        if (isTcp) {
            return [
                { key: 'overview' as const, label: 'Overview', icon: <Info className="size-4" /> },
                { key: 'policies' as const, label: 'Policies', icon: <Shield className="size-4" /> },
            ];
        }
        if (isRemoteCloud) {
            const list: { key: TunnelDetailTab; label: string; icon: React.ReactNode; count?: number }[] = [
                { key: 'overview', label: 'Overview', icon: <Info className="size-4" /> },
            ];
            if (tunnel.subdomain) {
                list.push({ key: 'inbox', label: 'Inbox', icon: <Inbox className="size-4" /> });
            }
            return list;
        }
        const list: { key: TunnelDetailTab; label: string; icon: React.ReactNode; count?: number }[] = [
            {
                key: 'inspector',
                label: 'Inspector',
                icon: <Activity className="size-4" />,
                count: stats.total > 0 ? stats.total : undefined,
            },
            {
                key: 'intercept',
                label: 'Intercept',
                icon: <PauseCircle className="size-4" />,
                count: scopedPaused.length > 0 ? scopedPaused.length : undefined,
            },
            { key: 'policies', label: 'Policies', icon: <Shield className="size-4" /> },
        ];
        if (tunnel.kind !== 'static') {
            list.push({ key: 'inbox', label: 'Inbox', icon: <Inbox className="size-4" /> });
        }
        list.push({ key: 'overview', label: 'Overview', icon: <Info className="size-4" /> });
        return list;
    }, [isTcp, isRemoteCloud, stats.total, scopedPaused.length, tunnel.kind, tunnel.subdomain]);

    // Ensure activeTab is valid when switching between HTTP and TCP/Cloud tunnels
    const effectiveTab: TunnelDetailTab = useMemo(() => {
        if (availableTabs.some((t) => t.key === activeTab)) {
            return activeTab;
        }
        return availableTabs[0]?.key ?? 'overview';
    }, [activeTab, availableTabs]);

    const switcherOptions = useMemo(
        () =>
            allTunnels.map((t) => ({
                value: t.id,
                label: `${t.name} (${t.kind.toUpperCase()})`,
            })),
        [allTunnels],
    );

    const { label: kindLabel, icon: KindIcon } = kindBadge(tunnel.kind);

    async function handleCopy(key: string, text: string) {
        await copyToClipboard(text);
        setCopiedKey(key);
        toast.success('Copied to clipboard', { description: text, duration: 2200 });
        window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    }

    async function handleToggleCapture() {
        setTogglingCapture(true);
        try {
            const nextPaused = !capturePaused;
            await onToggleCapturePaused(scopeKey, nextPaused);
            toast.info(
                nextPaused ? `Paused capture for ${tunnel.name}` : `Resumed capture for ${tunnel.name}`,
                { duration: 2500 },
            );
        } finally {
            setTogglingCapture(false);
        }
    }

    async function handleConfirmStop() {
        setStopping(true);
        try {
            await onStopTunnel(tunnel.id);
            setConfirmStopOpen(false);
            onBack();
        } finally {
            setStopping(false);
        }
    }

    const policy = tunnel.policy_summary;
    const tcpCmd = isTcp && primaryUrl ? detectTcpConnectCommand(primaryUrl, tunnel.local_target) : null;
    const curlCmd = !isTcp && primaryUrl ? `curl -i "${primaryUrl}/"` : null;

    return (
        <div className="flex h-full min-h-0 flex-col gap-3.5">
            {/* Sticky Rounded Per-Tunnel Workspace Header */}
            <div className="shrink-0 rounded-2xl border border-border/60 bg-card px-5 pt-3.5 pb-0">
                {/* Row 1: Breadcrumb + Switcher + Primary Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={onBack}
                            className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                        >
                            <ArrowLeft className="size-3.5" />
                            Tunnels
                        </Button>
                        <span className="text-muted-foreground/40">/</span>
                        {allTunnels.length > 1 ? (
                            <div className="w-[210px]">
                                <AppSelect
                                    value={tunnel.id}
                                    onValueChange={onSelectTunnel}
                                    options={switcherOptions}
                                    size="sm"
                                    aria-label="Switch active tunnel workspace"
                                />
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <span className={`size-2 shrink-0 rounded-full ${statusDotClass(tunnel.status)}`} />
                                <h1 className="truncate text-sm font-semibold text-foreground">{tunnel.name}</h1>
                            </div>
                        )}
                        <Badge variant="outline" className="gap-1 text-[10px] font-medium">
                            <KindIcon className="size-3" />
                            {kindLabel}
                        </Badge>
                        <Badge
                            variant={tunnel.status === 'connected' ? 'default' : 'secondary'}
                            className="text-[10px] capitalize"
                        >
                            {tunnel.status}
                        </Badge>
                        {tunnel.region && (
                            <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                                {tunnel.region}
                            </Badge>
                        )}
                        {capturePaused && supportsHttpInspector && (
                            <Badge variant="secondary" className="gap-1 bg-amber-500/15 text-[10px] text-amber-500">
                                <Pause className="size-2.5" />
                                Capture Paused
                            </Badge>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        {supportsHttpInspector && (
                            <Button
                                variant={capturePaused ? 'default' : 'outline'}
                                size="sm"
                                disabled={togglingCapture}
                                onClick={() => void handleToggleCapture()}
                                title={
                                    capturePaused
                                        ? 'Resume recording traffic for this tunnel'
                                        : 'Pause recording traffic for this tunnel (tunnel stays live)'
                                }
                            >
                                {capturePaused ? (
                                    <>
                                        <Play className="size-3.5" />
                                        Resume Capture
                                    </>
                                ) : (
                                    <>
                                        <Pause className="size-3.5" />
                                        Pause Capture
                                    </>
                                )}
                            </Button>
                        )}
                        <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => setConfirmStopOpen(true)}
                        >
                            <Square className="size-3 fill-current" />
                            {isRemoteCloud ? 'Disconnect' : 'Stop Tunnel'}
                        </Button>
                    </div>
                </div>

                {/* Row 2: Public URL + Local Target + Quick Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {primaryUrl ? (
                            <div className="flex min-w-0 items-center gap-1 rounded-md border border-border bg-background/80 px-2.5 py-1">
                                <button
                                    type="button"
                                    onClick={() => !isTcp && void openExternalUrl(primaryUrl)}
                                    className={`truncate font-mono text-xs font-medium ${
                                        isTcp
                                            ? 'cursor-default text-foreground'
                                            : 'text-primary hover:underline'
                                    }`}
                                    title={primaryUrl}
                                >
                                    {primaryUrl}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleCopy('url', primaryUrl)}
                                    className="ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                    title="Copy public URL"
                                >
                                    {copiedKey === 'url' ? (
                                        <Check className="size-3 text-emerald-500" />
                                    ) : (
                                        <Copy className="size-3" />
                                    )}
                                </button>
                                {!isTcp && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => void openExternalUrl(primaryUrl)}
                                            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                            title="Open in browser"
                                        >
                                            <ExternalLink className="size-3" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => onShowQr(primaryUrl)}
                                            className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                            title="Show QR code"
                                        >
                                            <QrCode className="size-3" />
                                        </button>
                                    </>
                                )}
                            </div>
                        ) : (
                            <span className="text-muted-foreground">Waiting for public URL…</span>
                        )}
                        <span className="text-muted-foreground">→</span>
                        <span className="truncate font-mono text-xs text-muted-foreground" title={tunnel.local_target}>
                            {tunnel.local_target}
                        </span>
                    </div>

                    {/* Compact Live Telemetry Strip */}
                    {supportsHttpInspector && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-md bg-muted/60 px-2 py-0.5 font-mono text-muted-foreground">
                                {stats.total} req
                            </span>
                            {stats.ok2xx > 0 && (
                                <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-mono text-emerald-500">
                                    {stats.ok2xx} 2xx
                                </span>
                            )}
                            {stats.client4xx > 0 && (
                                <span className="rounded-md bg-amber-500/10 px-2 py-0.5 font-mono text-amber-500">
                                    {stats.client4xx} 4xx
                                </span>
                            )}
                            {stats.server5xx > 0 && (
                                <span className="rounded-md bg-destructive/15 px-2 py-0.5 font-mono font-medium text-destructive">
                                    {stats.server5xx} 5xx
                                </span>
                            )}
                            {stats.avgLatencyMs != null && (
                                <span className="rounded-md bg-muted/60 px-2 py-0.5 font-mono text-muted-foreground">
                                    ~{stats.avgLatencyMs}ms
                                </span>
                            )}
                            {scopedPaused.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => onTabChange('intercept')}
                                    className="rounded-md bg-amber-500/15 px-2 py-0.5 font-medium text-amber-500 transition-colors hover:bg-amber-500/25"
                                >
                                    {scopedPaused.length} paused
                                </button>
                            )}
                        </div>
                    )}
                </div>

                {/* Row 3: Per-Tunnel Workspace Tabs */}
                <UnderlineTabs
                    tabs={availableTabs}
                    value={effectiveTab}
                    onChange={(v) => onTabChange(v as TunnelDetailTab)}
                />
            </div>

            {/* Tab Content */}
            <div className="min-h-0 flex-1 overflow-hidden">
                {effectiveTab === 'inspector' && supportsHttpInspector && (
                    <InspectorView
                        embedded
                        tunnelScope={scopeCtx}
                        capturePaused={capturePaused}
                        onToggleCapturePaused={() => void handleToggleCapture()}
                        entries={entries}
                        tunnels={allTunnels}
                        focusEntryId={focusEntryId}
                        onClearFocusEntry={onClearFocusEntry}
                        onEntriesChanged={onEntriesChanged}
                    />
                )}

                {effectiveTab === 'intercept' && supportsHttpInspector && (
                    <InterceptView
                        embedded
                        tunnelScope={scopeCtx}
                        tunnels={allTunnels}
                        pausedFromEvents={paused}
                        onPausedChanged={onPausedChanged}
                    />
                )}

                {effectiveTab === 'inbox' && !isTcp && (
                    <InboxView
                        embedded
                        initialSubdomainName={tunnel.subdomain ?? undefined}
                    />
                )}

                {effectiveTab === 'policies' && (
                    <div className="h-full overflow-y-auto py-1 pr-1">
                        <div className="space-y-5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-semibold text-foreground">
                                        Active Edge Policies &amp; Routing
                                    </h2>
                                    <p className="text-xs text-muted-foreground">
                                        Security gates and header rules currently enforced at the Telpora edge for{' '}
                                        <span className="font-mono text-foreground">{tunnel.name}</span>.
                                    </p>
                                </div>
                                {onEditTunnel && !isRemoteCloud && (
                                    <Button variant="outline" size="sm" onClick={() => onEditTunnel(tunnel)}>
                                        <SlidersHorizontal className="size-3.5" />
                                        Configure &amp; Restart…
                                    </Button>
                                )}
                            </div>

                            <div className="grid gap-4 md:grid-cols-2">
                                {/* Auth Gate */}
                                {!isTcp && (
                                    <Card>
                                        <CardHeader className="pb-2">
                                            <CardTitle className="text-sm">Authentication Gates</CardTitle>
                                            <CardDescription>
                                                Access checks evaluated before requests reach your machine.
                                            </CardDescription>
                                        </CardHeader>
                                        <CardContent className="space-y-2.5 text-xs">
                                            <PolicyRow
                                                label="HTTP Basic Auth"
                                                active={Boolean(policy?.basic_auth_enabled)}
                                                value={policy?.basic_auth_enabled ? 'Enabled' : 'Off'}
                                            />
                                            <PolicyRow
                                                label="Bearer Token"
                                                active={Boolean(policy?.bearer_token_enabled)}
                                                value={policy?.bearer_token_enabled ? 'Enabled' : 'Off'}
                                            />
                                            <PolicyRow
                                                label="Email Allowlist"
                                                active={(policy?.email_auth_count ?? 0) > 0}
                                                value={
                                                    (policy?.email_auth_count ?? 0) > 0
                                                        ? `${policy?.email_auth_count} allowed email(s)`
                                                        : 'Off'
                                                }
                                            />
                                        </CardContent>
                                    </Card>
                                )}

                                {/* Network & IP Firewall */}
                                <Card>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-sm">IP &amp; Network Firewall</CardTitle>
                                        <CardDescription>
                                            CIDR allowlists, blocklists, and webhook provider IP presets.
                                        </CardDescription>
                                    </CardHeader>
                                    <CardContent className="space-y-2.5 text-xs">
                                        <PolicyRow
                                            label="Allow CIDRs"
                                            active={(policy?.allow_cidrs?.length ?? 0) > 0}
                                            value={
                                                policy?.allow_cidrs?.length
                                                    ? policy.allow_cidrs.join(', ')
                                                    : 'All IPs allowed'
                                            }
                                        />
                                        <PolicyRow
                                            label="Deny CIDRs"
                                            active={(policy?.deny_cidrs?.length ?? 0) > 0}
                                            value={
                                                policy?.deny_cidrs?.length
                                                    ? policy.deny_cidrs.join(', ')
                                                    : 'None blocked'
                                            }
                                        />
                                        {!isTcp && (
                                            <PolicyRow
                                                label="IP Presets"
                                                active={(policy?.allow_presets?.length ?? 0) > 0}
                                                value={
                                                    policy?.allow_presets?.length
                                                        ? policy.allow_presets.join(', ')
                                                        : 'None'
                                                }
                                            />
                                        )}
                                    </CardContent>
                                </Card>

                                {/* Protection & Routing */}
                                {!isTcp && (
                                    <Card className="md:col-span-2">
                                        <CardHeader className="pb-2">
                                            <CardTitle className="text-sm">Traffic Protection &amp; Forwarding</CardTitle>
                                            <CardDescription>
                                                Webhook signature verification, rate limits, payload caps, and host rewrites.
                                            </CardDescription>
                                        </CardHeader>
                                        <CardContent className="grid gap-2.5 text-xs sm:grid-cols-2">
                                            <PolicyRow
                                                label="Webhook HMAC Verification"
                                                active={Boolean(policy?.verify_webhook)}
                                                value={policy?.verify_webhook ?? 'Off'}
                                            />
                                            <PolicyRow
                                                label="Rate Limit"
                                                active={Boolean(policy?.rate_limit_rpm)}
                                                value={
                                                    policy?.rate_limit_rpm
                                                        ? `${policy.rate_limit_rpm} req/min`
                                                        : 'Unlimited'
                                                }
                                            />
                                            <PolicyRow
                                                label="Max Body Size"
                                                active={Boolean(policy?.max_body_bytes)}
                                                value={
                                                    policy?.max_body_bytes
                                                        ? `${Math.round(policy.max_body_bytes / (1024 * 1024))} MB`
                                                        : 'Default'
                                                }
                                            />
                                            <PolicyRow
                                                label="Prevent CORS Preflight"
                                                active={Boolean(policy?.prevent_cors)}
                                                value={policy?.prevent_cors ? 'Handled locally' : 'Passthrough'}
                                            />
                                            <PolicyRow
                                                label="Host Header Rewrite"
                                                active={Boolean(policy?.host_header)}
                                                value={policy?.host_header ?? 'Auto (local target)'}
                                            />
                                        </CardContent>
                                    </Card>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {effectiveTab === 'overview' && (
                    <div className="h-full overflow-y-auto py-1 pr-1">
                        <div className="space-y-5">
                            {isRemoteCloud && (
                                <div className="flex items-start gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs text-sky-200">
                                    <Cloud className="mt-0.5 size-4 shrink-0 text-sky-400" />
                                    <div>
                                        <p className="font-medium text-foreground">
                                            Hosted by a remote CLI session
                                        </p>
                                        <p className="mt-0.5 text-muted-foreground">
                                            This tunnel is connected from another CLI process or machine. Live traffic
                                            inspection and local breakpoints are available for tunnels managed by this
                                            desktop app&apos;s daemon.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {tunnel.last_error && (
                                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive">
                                    <span className="font-semibold">Last Error:</span> {tunnel.last_error}
                                </div>
                            )}

                            {tunnel.motd && (
                                <div className="flex items-start gap-2.5 rounded-lg border border-border bg-card p-3.5 text-xs text-muted-foreground">
                                    <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                                    <div>
                                        <span className="font-semibold text-foreground">Edge Notice:</span>{' '}
                                        {tunnel.motd}
                                    </div>
                                </div>
                            )}

                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <StatTile label="Status" value={tunnel.status} accent={tunnel.status === 'connected'} />
                                <StatTile label="Uptime" value={formatUptime(tunnel.started_at_ms, nowMs)} />
                                <StatTile label="Region" value={tunnel.region || 'auto'} mono />
                                <StatTile
                                    label={isTcp ? 'Protocol' : 'Captured Traffic'}
                                    value={isTcp ? 'Raw TCP' : `${stats.total} requests`}
                                />
                            </div>

                            <Card>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm">Connection &amp; Identity</CardTitle>
                                    <CardDescription>
                                        Public endpoints, local upstream target, and persistent rule scope key.
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-3 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 py-2">
                                        <span className="text-muted-foreground">Public Endpoint</span>
                                        <div className="flex items-center gap-1.5">
                                            <code className="font-mono text-foreground">{primaryUrl || '—'}</code>
                                            {primaryUrl && (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-6 px-1.5"
                                                    onClick={() => void handleCopy('ov-url', primaryUrl)}
                                                >
                                                    {copiedKey === 'ov-url' ? (
                                                        <Check className="size-3 text-emerald-500" />
                                                    ) : (
                                                        <Copy className="size-3" />
                                                    )}
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 py-2">
                                        <span className="text-muted-foreground">Local Target</span>
                                        <code className="font-mono text-foreground">{tunnel.local_target}</code>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/20 px-3 py-2">
                                        <span className="text-muted-foreground">
                                            Persistent Scope Key
                                            <span className="ml-1.5 text-[10px] text-muted-foreground/70">
                                                (rules re-attach automatically on restart)
                                            </span>
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                                                {scopeKey}
                                            </code>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 px-1.5"
                                                onClick={() => void handleCopy('scope-key', scopeKey)}
                                            >
                                                {copiedKey === 'scope-key' ? (
                                                    <Check className="size-3 text-emerald-500" />
                                                ) : (
                                                    <Copy className="size-3" />
                                                )}
                                            </Button>
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>

                            {/* Quick Connect / Test Snippet */}
                            {(tcpCmd || curlCmd) && (
                                <Card>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="flex items-center gap-2 text-sm">
                                            <Terminal className="size-4 text-primary" />
                                            {tcpCmd ? `Quick Connect (${tcpCmd.label})` : 'Quick Test Command'}
                                        </CardTitle>
                                        <CardDescription>
                                            {tcpCmd
                                                ? 'Copy and run this command from any remote machine to connect through your TCP tunnel.'
                                                : 'Verify your public endpoint from a terminal.'}
                                        </CardDescription>
                                    </CardHeader>
                                    <CardContent>
                                        <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2.5">
                                            <code className="min-w-0 truncate font-mono text-xs text-foreground">
                                                {tcpCmd ? tcpCmd.command : curlCmd}
                                            </code>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="shrink-0"
                                                onClick={() =>
                                                    void handleCopy('cmd', (tcpCmd ? tcpCmd.command : curlCmd) ?? '')
                                                }
                                            >
                                                {copiedKey === 'cmd' ? (
                                                    <>
                                                        <Check className="size-3.5 text-emerald-500" />
                                                        Copied
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy className="size-3.5" />
                                                        Copy
                                                    </>
                                                )}
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            )}

                            {/* Traffic Status Breakdown Bar (HTTP/Static/Stack) */}
                            {supportsHttpInspector && stats.total > 0 && (
                                <Card>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-sm">Traffic Status Breakdown</CardTitle>
                                    </CardHeader>
                                    <CardContent className="space-y-3">
                                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                                            {stats.ok2xx > 0 && (
                                                <div
                                                    className="bg-emerald-500"
                                                    style={{ width: `${(stats.ok2xx / stats.total) * 100}%` }}
                                                />
                                            )}
                                            {stats.redirect3xx > 0 && (
                                                <div
                                                    className="bg-sky-500"
                                                    style={{ width: `${(stats.redirect3xx / stats.total) * 100}%` }}
                                                />
                                            )}
                                            {stats.client4xx > 0 && (
                                                <div
                                                    className="bg-amber-500"
                                                    style={{ width: `${(stats.client4xx / stats.total) * 100}%` }}
                                                />
                                            )}
                                            {stats.server5xx > 0 && (
                                                <div
                                                    className="bg-destructive"
                                                    style={{ width: `${(stats.server5xx / stats.total) * 100}%` }}
                                                />
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                                            <span className="flex items-center gap-1.5">
                                                <span className="size-2 rounded-full bg-emerald-500" /> 2xx: {stats.ok2xx}
                                            </span>
                                            <span className="flex items-center gap-1.5">
                                                <span className="size-2 rounded-full bg-sky-500" /> 3xx: {stats.redirect3xx}
                                            </span>
                                            <span className="flex items-center gap-1.5">
                                                <span className="size-2 rounded-full bg-amber-500" /> 4xx: {stats.client4xx}
                                            </span>
                                            <span className="flex items-center gap-1.5">
                                                <span className="size-2 rounded-full bg-destructive" /> 5xx: {stats.server5xx}
                                            </span>
                                        </div>
                                    </CardContent>
                                </Card>
                            )}
                        </div>
                    </div>
                )}
            </div>

            <ConfirmDialog
                open={confirmStopOpen}
                onOpenChange={setConfirmStopOpen}
                title={isRemoteCloud ? `Disconnect "${tunnel.name}"?` : `Stop tunnel "${tunnel.name}"?`}
                description={
                    isRemoteCloud
                        ? 'This disconnects the remote CLI tunnel from the Telpora edge.'
                        : 'Traffic to the public URL will immediately stop. Your per-tunnel breakpoint and mock rules remain saved and will automatically re-activate next time you start this tunnel.'
                }
                confirmLabel={isRemoteCloud ? 'Disconnect' : 'Stop Tunnel'}
                variant="destructive"
                busy={stopping}
                onConfirm={handleConfirmStop}
            />
        </div>
    );
}

function PolicyRow({ label, active, value }: { label: string; active: boolean; value: string }) {
    return (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5">
            <span className="text-muted-foreground">{label}</span>
            <span
                className={`truncate font-mono text-[11px] ${
                    active ? 'font-medium text-foreground' : 'text-muted-foreground/70'
                }`}
                title={value}
            >
                {value}
            </span>
        </div>
    );
}

function StatTile({
    label,
    value,
    mono = false,
    accent = false,
}: {
    label: string;
    value: string;
    mono?: boolean;
    accent?: boolean;
}) {
    return (
        <div className="rounded-lg border border-border bg-card px-3.5 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <p
                className={`mt-1 truncate text-base font-semibold capitalize ${mono ? 'font-mono' : ''} ${
                    accent ? 'text-emerald-500' : 'text-foreground'
                }`}
            >
                {value}
            </p>
        </div>
    );
}
