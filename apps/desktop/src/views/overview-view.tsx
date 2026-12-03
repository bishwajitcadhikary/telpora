import { formatBytes } from '@telpora/shared/format';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { PageHeader } from '@telpora/ui/page-header';
import {
    Activity,
    AlertTriangle,
    ArrowUpRight,
    Bell,
    Check,
    CheckCircle2,
    Copy,
    Cpu,
    ExternalLink,
    FolderOpen,
    FolderUp,
    Globe,
    Inbox,
    PauseCircle,
    Plus,
    Radio,
    RefreshCw,
    RotateCcw,
    Server,
    Shield,
    Sparkles,
    Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
    cloudInboxList,
    cloudUsage,
    copyToClipboard,
    daemonInfo,
    openExternalUrl,
    regionsProbe,
} from '@/lib/tauri';
import { entryMatchesTunnel } from '@/lib/tunnel-scope';
import type {
    DaemonRuntimeInfo,
    DesktopSettingsResponse,
    DiscoveredService,
    ManagedTunnelSnapshot,
    PausedRequest,
    ProbedRegionsPayload,
    TrafficEntry,
    WorkbenchViewId,
} from '@/lib/types';

interface OverviewViewProps {
    tunnels: ManagedTunnelSnapshot[];
    services: DiscoveredService[];
    entries: TrafficEntry[];
    paused: PausedRequest[];
    settings: DesktopSettingsResponse;
    profile: {
        userName: string;
        workspaceName: string;
        planName: string;
    } | null;
    onNavigate: (view: WorkbenchViewId) => void;
    onOpenTunnelDetail: (tunnelId: string) => void;
    onInspectEntry: (entryId: string) => void;
    onReplayEntry: (entryId: string) => void;
    onOpenQuickShare: () => void;
    onShareFolder: () => void;
    onShareService: (svc: DiscoveredService) => void;
    onRefreshAll: () => void;
}

function formatUptime(secs: number): string {
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ${mins % 60}m`;
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
}

function statusBadgeVariant(status: number | null): 'success' | 'warning' | 'destructive' | 'secondary' {
    if (status == null) return 'secondary';
    if (status >= 500) return 'destructive';
    if (status >= 400) return 'warning';
    if (status >= 200 && status < 300) return 'success';
    return 'secondary';
}

function getGreeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
}

export function OverviewView({
    tunnels,
    services,
    entries,
    paused,
    settings,
    profile,
    onNavigate,
    onOpenTunnelDetail,
    onInspectEntry,
    onReplayEntry,
    onOpenQuickShare,
    onShareFolder,
    onShareService,
    onRefreshAll,
}: OverviewViewProps) {
    const [usage, setUsage] = useState<Record<string, unknown> | null>(null);
    const [regions, setRegions] = useState<ProbedRegionsPayload | null>(null);
    const [daemon, setDaemon] = useState<DaemonRuntimeInfo | null>(null);
    const [queuedInboxCount, setQueuedInboxCount] = useState<number>(0);
    const [refreshing, setRefreshing] = useState(false);
    const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

    const loadOverviewExtras = useCallback(async () => {
        setRefreshing(true);
        try {
            const [u, r, d, inbox] = await Promise.all([
                settings.has_auth_token ? cloudUsage().catch(() => null) : Promise.resolve(null),
                regionsProbe().catch(() => null),
                daemonInfo().catch(() => null),
                settings.has_auth_token ? cloudInboxList(null, 'queued').catch(() => null) : Promise.resolve(null),
            ]);
            setUsage(u);
            setRegions(r);
            setDaemon(d);
            const deliveries = (inbox?.deliveries as unknown[] | undefined) ?? [];
            setQueuedInboxCount(deliveries.length);
        } finally {
            setRefreshing(false);
        }
    }, [settings.has_auth_token]);

    useEffect(() => {
        void loadOverviewExtras();
    }, [loadOverviewExtras]);

    // Traffic analytics derived from live entries
    const trafficStats = useMemo(() => {
        let ok2xx = 0;
        let redirect3xx = 0;
        let client4xx = 0;
        let server5xx = 0;
        let webhooks = 0;
        const latencies: number[] = [];

        for (const e of entries) {
            if (e.webhook) webhooks += 1;
            if (e.duration_ms != null) latencies.push(e.duration_ms);
            if (e.status != null) {
                if (e.status >= 200 && e.status < 300) ok2xx += 1;
                else if (e.status >= 300 && e.status < 400) redirect3xx += 1;
                else if (e.status >= 400 && e.status < 500) client4xx += 1;
                else if (e.status >= 500) server5xx += 1;
            }
        }

        latencies.sort((a, b) => a - b);
        const avgMs =
            latencies.length > 0 ? Math.round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length) : null;
        const p95Ms = latencies.length > 0 ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] : null;
        const errorRate = entries.length > 0 ? Math.round(((client4xx + server5xx) / entries.length) * 100) : 0;

        // Build 14 timeline buckets for the compact live activity bar chart
        const bucketCount = 14;
        const buckets = Array.from({ length: bucketCount }, () => ({ ok: 0, err: 0 }));
        if (entries.length > 0) {
            const times = entries.map((e) => e.started_at_ms);
            const minT = Math.min(...times);
            const maxT = Math.max(...times);
            const span = Math.max(1, maxT - minT);
            for (const e of entries) {
                const idx =
                    maxT === minT
                        ? bucketCount - 1
                        : Math.min(bucketCount - 1, Math.floor(((e.started_at_ms - minT) / span) * bucketCount));
                if ((e.status ?? 0) >= 500) buckets[idx].err += 1;
                else buckets[idx].ok += 1;
            }
        }
        const maxBucket = Math.max(1, ...buckets.map((b) => b.ok + b.err));

        return {
            total: entries.length,
            ok2xx,
            redirect3xx,
            client4xx,
            server5xx,
            webhooks,
            avgMs,
            p95Ms,
            errorRate,
            buckets,
            maxBucket,
        };
    }, [entries]);

    const recentErrors = useMemo(
        () => entries.filter((e) => (e.status ?? 0) >= 500).slice(0, 3),
        [entries],
    );

    const recentEntries = useMemo(() => entries.slice(0, 6), [entries]);

    // Local services not yet exposed by an active tunnel
    const unsharedServices = useMemo(() => {
        const activeTargets = new Set(tunnels.map((t) => t.local_target.toLowerCase()));
        return services
            .filter((s) => !activeTargets.has(s.target.toLowerCase()))
            .slice(0, 5);
    }, [services, tunnels]);

    // Fastest probed region
    const fastestRegion = useMemo(() => {
        const list = regions?.regions ?? [];
        const withRtt = list.filter((r) => r.rtt_ms != null).sort((a, b) => (a.rtt_ms ?? 9999) - (b.rtt_ms ?? 9999));
        return withRtt[0] ?? list[0] ?? null;
    }, [regions]);

    // Quota & bandwidth metrics
    const limits = (usage?.limits as Record<string, number> | undefined) ?? undefined;
    const bwUsed = Number(usage?.monthly_bandwidth_bytes ?? 0);
    const bwLimit = Number(limits?.max_bandwidth_bytes_monthly ?? 0);
    const bwPct = bwLimit > 0 ? Math.min(100, Math.round((bwUsed / bwLimit) * 100)) : 0;
    const monthlyRequests = Number(usage?.monthly_request_count ?? 0);
    const maxTunnels = limits?.max_tunnels;

    const tunnelBreakdown = useMemo(() => {
        let http = 0;
        let tcp = 0;
        let stat = 0;
        for (const t of tunnels) {
            if (t.kind === 'tcp' || t.kind === 'cli-tcp') tcp += 1;
            else if (t.kind === 'static') stat += 1;
            else http += 1;
        }
        return { http, tcp, stat };
    }, [tunnels]);

    async function handleCopyUrl(url: string) {
        await copyToClipboard(url);
        setCopiedUrl(url);
        toast.success('Copied public URL', { description: url });
        window.setTimeout(() => setCopiedUrl((prev) => (prev === url ? null : prev)), 1500);
    }

    function handleRefreshEverything() {
        onRefreshAll();
        void loadOverviewExtras();
    }

    const firstName = profile?.userName?.split(' ')[0];
    const hasAttentionItems = paused.length > 0 || recentErrors.length > 0 || queuedInboxCount > 0;

    return (
        <div className="flex flex-col gap-5 pb-8">
            <PageHeader
                className="mb-0"
                title={firstName ? `${getGreeting()}, ${firstName}` : 'Overview'}
                description={
                    profile
                        ? `${profile.workspaceName} · ${profile.planName} Plan — live tunnels, traffic health, and workspace usage.`
                        : 'Live tunnels, traffic health, local services, and workspace usage at a glance.'
                }
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="icon"
                            disabled={refreshing}
                            aria-label="Refresh overview"
                            onClick={handleRefreshEverything}
                        >
                            <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} />
                        </Button>
                        <Button variant="outline" size="default" onClick={onShareFolder}>
                            <FolderUp className="size-4" />
                            Share Folder
                        </Button>
                        <Button variant="default" size="default" onClick={onOpenQuickShare}>
                            <Plus className="size-4" />
                            New Tunnel
                        </Button>
                    </>
                }
            />

            {/* Row 1: 4 Live KPI Metric Cards */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
                <button
                    type="button"
                    onClick={() => onNavigate('tunnels')}
                    className="group rounded-2xl bg-card p-4 text-left transition-colors hover:bg-card/80"
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Active Tunnels</span>
                        <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                            <Radio className="size-3.5" />
                        </span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2">
                        <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                            {tunnels.length}
                        </span>
                        {maxTunnels != null && maxTunnels > 0 && (
                            <span className="font-mono text-xs text-muted-foreground">/ {maxTunnels}</span>
                        )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                        {tunnels.length === 0
                            ? 'No active tunnels yet'
                            : `${tunnelBreakdown.http} HTTP · ${tunnelBreakdown.tcp} TCP · ${tunnelBreakdown.stat} Static`}
                    </p>
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate('inspector')}
                    className="group rounded-2xl bg-card p-4 text-left transition-colors hover:bg-card/80"
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Captured Traffic</span>
                        <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                            <Activity className="size-3.5" />
                        </span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2">
                        <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                            {trafficStats.total.toLocaleString()}
                        </span>
                        {trafficStats.server5xx > 0 && (
                            <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
                                {trafficStats.server5xx} 5xx
                            </Badge>
                        )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                        {trafficStats.avgMs != null
                            ? `Avg ${trafficStats.avgMs}ms · ${trafficStats.webhooks} webhooks`
                            : 'Waiting for incoming requests'}
                    </p>
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="group rounded-2xl bg-card p-4 text-left transition-colors hover:bg-card/80"
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Monthly Bandwidth</span>
                        <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                            <Zap className="size-3.5" />
                        </span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-1.5">
                        <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                            {formatBytes(bwUsed, true)}
                        </span>
                        {bwLimit > 0 && (
                            <span className="font-mono text-xs text-muted-foreground">
                                / {formatBytes(bwLimit, true)}
                            </span>
                        )}
                    </div>
                    {bwLimit > 0 ? (
                        <div className="mt-2 space-y-1">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                    className={`h-full rounded-full transition-all ${
                                        bwPct >= 90
                                            ? 'bg-destructive'
                                            : bwPct >= 75
                                              ? 'bg-amber-500'
                                              : 'bg-success-solid'
                                    }`}
                                    style={{ width: `${bwPct}%` }}
                                />
                            </div>
                        </div>
                    ) : (
                        <p className="mt-1.5 text-[11px] text-muted-foreground">
                            {monthlyRequests > 0
                                ? `${monthlyRequests.toLocaleString()} requests this month`
                                : 'No usage recorded yet'}
                        </p>
                    )}
                </button>

                <button
                    type="button"
                    onClick={() => onNavigate('regions')}
                    className="group rounded-2xl bg-card p-4 text-left transition-colors hover:bg-card/80"
                >
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Edge &amp; Service</span>
                        <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-foreground">
                            <Globe className="size-3.5" />
                        </span>
                    </div>
                    <div className="mt-2.5 flex items-baseline gap-2">
                        <span className="truncate text-xl font-semibold tracking-tight text-foreground">
                            {fastestRegion ? fastestRegion.info.label || fastestRegion.info.id : settings.default_region}
                        </span>
                        {fastestRegion?.rtt_ms != null && (
                            <span className="font-mono text-xs font-medium text-success tabular-nums">
                                {fastestRegion.rtt_ms}ms
                            </span>
                        )}
                    </div>
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span
                            className={`size-1.5 rounded-full ${daemon?.connected ? 'bg-success-solid' : 'bg-muted-foreground/40'}`}
                        />
                        {daemon?.connected
                            ? `Background Service · ${formatUptime(daemon.uptime_secs)}`
                            : 'Background Service starting…'}
                    </p>
                </button>
            </div>

            {/* Row 2: Main Operational Grid */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Left Column (7/12): Traffic Health + Active Tunnels */}
                <div className="flex flex-col gap-4 xl:col-span-7">
                    {/* Traffic Health & Live Activity Card */}
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Traffic Health</CardTitle>
                                <CardDescription>
                                    Live response status distribution and recent request activity across all tunnels.
                                </CardDescription>
                            </div>
                            <Button variant="ghost" size="sm" onClick={() => onNavigate('inspector')}>
                                Open Inspector
                                <ArrowUpRight className="size-3.5" />
                            </Button>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {/* Live Activity Bar Chart */}
                            <div className="rounded-xl border border-border/60 bg-background/60 p-3.5">
                                <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
                                    <span>Recent Activity</span>
                                    <span className="font-mono tabular-nums">
                                        {trafficStats.p95Ms != null ? `P95 ${trafficStats.p95Ms}ms` : 'No traffic yet'}
                                    </span>
                                </div>
                                <div className="flex h-20 items-end gap-1.5">
                                    {trafficStats.buckets.map((b, i) => {
                                        const total = b.ok + b.err;
                                        const heightPct = total === 0 ? 6 : Math.max(14, Math.round((total / trafficStats.maxBucket) * 100));
                                        const errPct = total > 0 ? Math.round((b.err / total) * 100) : 0;
                                        return (
                                            <div
                                                key={i}
                                                className="flex h-full flex-1 flex-col justify-end"
                                                title={`${total} requests${b.err > 0 ? ` (${b.err} 5xx)` : ''}`}
                                            >
                                                <div
                                                    className="flex w-full flex-col overflow-hidden rounded-t-md bg-muted/60 transition-all"
                                                    style={{ height: `${heightPct}%` }}
                                                >
                                                    {b.err > 0 && (
                                                        <div
                                                            className="w-full bg-destructive/85"
                                                            style={{ height: `${errPct}%` }}
                                                        />
                                                    )}
                                                    {b.ok > 0 && (
                                                        <div
                                                            className="w-full flex-1 bg-success-solid/80"
                                                        />
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Status Distribution Strip */}
                            <div className="space-y-2">
                                <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                                    {trafficStats.total > 0 && (
                                        <>
                                            <div
                                                className="bg-success-solid transition-all"
                                                style={{ width: `${(trafficStats.ok2xx / trafficStats.total) * 100}%` }}
                                            />
                                            <div
                                                className="bg-sky-500 transition-all"
                                                style={{
                                                    width: `${(trafficStats.redirect3xx / trafficStats.total) * 100}%`,
                                                }}
                                            />
                                            <div
                                                className="bg-amber-500 transition-all"
                                                style={{
                                                    width: `${(trafficStats.client4xx / trafficStats.total) * 100}%`,
                                                }}
                                            />
                                            <div
                                                className="bg-destructive transition-all"
                                                style={{
                                                    width: `${(trafficStats.server5xx / trafficStats.total) * 100}%`,
                                                }}
                                            />
                                        </>
                                    )}
                                </div>
                                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                    <div className="flex items-center justify-between rounded-lg bg-background/60 px-2.5 py-1.5">
                                        <span className="flex items-center gap-1.5 text-muted-foreground">
                                            <span className="size-2 rounded-full bg-success-solid" /> 2xx
                                        </span>
                                        <span className="font-mono font-medium tabular-nums">{trafficStats.ok2xx}</span>
                                    </div>
                                    <div className="flex items-center justify-between rounded-lg bg-background/60 px-2.5 py-1.5">
                                        <span className="flex items-center gap-1.5 text-muted-foreground">
                                            <span className="size-2 rounded-full bg-sky-500" /> 3xx
                                        </span>
                                        <span className="font-mono font-medium tabular-nums">
                                            {trafficStats.redirect3xx}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between rounded-lg bg-background/60 px-2.5 py-1.5">
                                        <span className="flex items-center gap-1.5 text-muted-foreground">
                                            <span className="size-2 rounded-full bg-amber-500" /> 4xx
                                        </span>
                                        <span className="font-mono font-medium tabular-nums">
                                            {trafficStats.client4xx}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between rounded-lg bg-background/60 px-2.5 py-1.5">
                                        <span className="flex items-center gap-1.5 text-muted-foreground">
                                            <span className="size-2 rounded-full bg-destructive" /> 5xx
                                        </span>
                                        <span className="font-mono font-medium tabular-nums">
                                            {trafficStats.server5xx}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Active Tunnels List Card */}
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Active Tunnels ({tunnels.length})</CardTitle>
                                <CardDescription>
                                    Jump into any tunnel workspace or copy its public URL.
                                </CardDescription>
                            </div>
                            <Button variant="ghost" size="sm" onClick={() => onNavigate('tunnels')}>
                                View All
                                <ArrowUpRight className="size-3.5" />
                            </Button>
                        </CardHeader>
                        <CardContent>
                            {tunnels.length === 0 ? (
                                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/70 px-6 py-8 text-center">
                                    <Radio className="mb-2 size-6 text-muted-foreground/60" />
                                    <p className="text-xs font-medium text-foreground">No active tunnels running</p>
                                    <p className="mt-0.5 max-w-xs text-[11px] text-muted-foreground">
                                        Share a local port, Herd/Valet site, TCP database, or static folder in one click.
                                    </p>
                                    <Button variant="default" size="sm" className="mt-3" onClick={onOpenQuickShare}>
                                        <Plus className="size-3.5" />
                                        Start Tunnel
                                    </Button>
                                </div>
                            ) : (
                                <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                    {tunnels.slice(0, 5).map((t) => {
                                        const isTcp = t.kind === 'tcp' || t.kind === 'cli-tcp';
                                        const primaryUrl = t.public_urls[0] ?? '';
                                        const reqCount = isTcp
                                            ? 0
                                            : entries.filter((e) => entryMatchesTunnel(e, t)).length;
                                        return (
                                            <div
                                                key={t.id}
                                                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 transition-colors hover:bg-muted/30"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => onOpenTunnelDetail(t.id)}
                                                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                                >
                                                    <span
                                                        className={`size-2 shrink-0 rounded-full ${
                                                            t.status === 'connected'
                                                                ? 'bg-success-solid'
                                                                : 'bg-amber-500'
                                                        }`}
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="truncate text-xs font-semibold text-foreground">
                                                                {t.name}
                                                            </span>
                                                            <Badge variant="outline" className="text-[10px] uppercase">
                                                                {t.kind}
                                                            </Badge>
                                                            {reqCount > 0 && (
                                                                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                                                    {reqCount} req
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                                                            {primaryUrl || t.local_target}
                                                        </p>
                                                    </div>
                                                </button>
                                                <div className="flex shrink-0 items-center gap-1">
                                                    {primaryUrl && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            title="Copy URL"
                                                            onClick={() => void handleCopyUrl(primaryUrl)}
                                                        >
                                                            {copiedUrl === primaryUrl ? (
                                                                <Check className="size-3.5 text-success" />
                                                            ) : (
                                                                <Copy className="size-3.5" />
                                                            )}
                                                        </Button>
                                                    )}
                                                    {primaryUrl && !isTcp && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            title="Open in browser"
                                                            onClick={() => void openExternalUrl(primaryUrl)}
                                                        >
                                                            <ExternalLink className="size-3.5" />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        variant="outline"
                                                        size="xs"
                                                        onClick={() => onOpenTunnelDetail(t.id)}
                                                    >
                                                        Inspect
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column (5/12): Attention + Quick Share Local Services + Workspace Shortcuts */}
                <div className="flex flex-col gap-4 xl:col-span-5">
                    {/* Needs Attention Card */}
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Needs Attention</CardTitle>
                                <CardDescription>
                                    Paused breakpoints, recent 5xx failures, and queued offline webhooks.
                                </CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-2.5">
                            {!hasAttentionItems ? (
                                <div className="flex items-center gap-3 rounded-xl border border-success/25 bg-success/8 px-3.5 py-3">
                                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                                    <div className="text-xs">
                                        <p className="font-medium text-foreground">All clear</p>
                                        <p className="text-[11px] text-muted-foreground">
                                            No paused requests, 5xx failures, or queued offline webhooks.
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {paused.length > 0 && (
                                        <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5">
                                            <div className="flex items-center gap-2 text-xs">
                                                <PauseCircle className="size-4 shrink-0 text-amber-500" />
                                                <span className="font-medium text-foreground">
                                                    {paused.length} request{paused.length === 1 ? '' : 's'} paused
                                                </span>
                                            </div>
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                onClick={() => onNavigate('intercept')}
                                            >
                                                Resolve
                                            </Button>
                                        </div>
                                    )}

                                    {queuedInboxCount > 0 && (
                                        <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 px-3.5 py-2.5">
                                            <div className="flex items-center gap-2 text-xs">
                                                <Inbox className="size-4 shrink-0 text-primary" />
                                                <span className="font-medium text-foreground">
                                                    {queuedInboxCount} queued offline webhook
                                                    {queuedInboxCount === 1 ? '' : 's'}
                                                </span>
                                            </div>
                                            <Button variant="outline" size="xs" onClick={() => onNavigate('inbox')}>
                                                Open Inbox
                                            </Button>
                                        </div>
                                    )}

                                    {recentErrors.map((errEntry) => (
                                        <div
                                            key={errEntry.id}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive/8 px-3.5 py-2"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => onInspectEntry(errEntry.id)}
                                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                            >
                                                <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate font-mono text-[11px] font-semibold text-foreground">
                                                        {errEntry.method} {errEntry.path}
                                                    </p>
                                                    <p className="text-[10px] text-muted-foreground">
                                                        HTTP {errEntry.status} · {errEntry.duration_ms ?? 0}ms
                                                    </p>
                                                </div>
                                            </button>
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                onClick={() => onReplayEntry(errEntry.id)}
                                            >
                                                <RotateCcw className="size-3" />
                                                Replay
                                            </Button>
                                        </div>
                                    ))}
                                </>
                            )}
                        </CardContent>
                    </Card>

                    {/* Quick Share Detected Local Services */}
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Detected Local Services</CardTitle>
                                <CardDescription>
                                    Running apps, Herd/Valet sites, and ports ready to share.
                                </CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent>
                            {unsharedServices.length === 0 ? (
                                <p className="rounded-xl border border-border/60 bg-background/50 px-3.5 py-4 text-center text-xs text-muted-foreground">
                                    {services.length === 0
                                        ? 'No local services detected on this machine.'
                                        : 'All detected local services are already shared.'}
                                </p>
                            ) : (
                                <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                    {unsharedServices.map((svc) => (
                                        <div
                                            key={`${svc.source}-${svc.target}`}
                                            className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5">
                                                    <Server className="size-3 shrink-0 text-muted-foreground" />
                                                    <span className="truncate text-xs font-medium text-foreground">
                                                        {svc.name}
                                                    </span>
                                                    <Badge variant="secondary" className="text-[10px]">
                                                        {svc.source}
                                                    </Badge>
                                                </div>
                                                <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                                                    {svc.target}
                                                </p>
                                            </div>
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                onClick={() => onShareService(svc)}
                                            >
                                                Share
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* Quick Workspace Shortcuts */}
                    <Card>
                        <CardHeader>
                            <CardTitle>Quick Access</CardTitle>
                        </CardHeader>
                        <CardContent className="grid grid-cols-2 gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                className="justify-start gap-2"
                                onClick={() => onNavigate('resources')}
                            >
                                <Shield className="size-3.5 text-muted-foreground" />
                                Resources
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="justify-start gap-2"
                                onClick={() => onNavigate('alerts')}
                            >
                                <Bell className="size-3.5 text-muted-foreground" />
                                Alerts
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="justify-start gap-2"
                                onClick={() => onNavigate('settings')}
                            >
                                <Sparkles className="size-3.5 text-muted-foreground" />
                                AI &amp; MCP
                            </Button>
                            {daemon?.inspector_url ? (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="justify-start gap-2"
                                    onClick={() => void openExternalUrl(daemon.inspector_url!)}
                                >
                                    <Cpu className="size-3.5 text-muted-foreground" />
                                    Web Inspector
                                </Button>
                            ) : (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="justify-start gap-2"
                                    onClick={() => onNavigate('stacks')}
                                >
                                    <FolderOpen className="size-3.5 text-muted-foreground" />
                                    Stacks
                                </Button>
                            )}
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Row 3: Recent Traffic Activity Feed */}
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Recent Requests</CardTitle>
                        <CardDescription>
                            Click any request to inspect headers, payload, and replay options.
                        </CardDescription>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => onNavigate('inspector')}>
                        All Traffic ({entries.length})
                        <ArrowUpRight className="size-3.5" />
                    </Button>
                </CardHeader>
                <CardContent>
                    {recentEntries.length === 0 ? (
                        <p className="rounded-xl border border-border/60 bg-background/50 px-4 py-6 text-center text-xs text-muted-foreground">
                            No requests captured yet. Traffic will appear here in real time once a tunnel receives
                            requests.
                        </p>
                    ) : (
                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                            {recentEntries.map((entry) => (
                                <button
                                    key={entry.id}
                                    type="button"
                                    onClick={() => onInspectEntry(entry.id)}
                                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/35"
                                >
                                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                        <Badge
                                            variant={statusBadgeVariant(entry.status)}
                                            className="w-11 shrink-0 justify-center px-1.5 py-0 font-mono text-[10px]"
                                        >
                                            {entry.status ?? entry.kind.toUpperCase()}
                                        </Badge>
                                        <span className="w-12 shrink-0 font-mono text-[11px] font-semibold text-foreground">
                                            {entry.method}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                                            {entry.path}
                                            {entry.query ? `?${entry.query}` : ''}
                                        </span>
                                        {entry.webhook && (
                                            <span
                                                className="hidden shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-white sm:inline-block"
                                                style={{ backgroundColor: entry.webhook.badge_color }}
                                            >
                                                {entry.webhook.title}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] text-muted-foreground tabular-nums">
                                        {entry.duration_ms != null && <span>{entry.duration_ms}ms</span>}
                                        <span className="hidden sm:inline">
                                            {new Date(entry.started_at_ms).toLocaleTimeString()}
                                        </span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
