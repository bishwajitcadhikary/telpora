import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { UnderlineTabs } from '@telpora/ui/underline-tabs';
import {
    Activity,
    ArrowRight,
    Check,
    ChevronLeft,
    ChevronRight,
    Clock,
    Copy,
    ExternalLink,
    FolderOpen,
    FolderUp,
    Globe,
    Loader2,
    Lock,
    MoreHorizontal,
    Network,
    Plus,
    QrCode,
    Radio,
    RefreshCw,
    Search,
    Server,
    SlidersHorizontal,
    Square,
    Terminal,
    Trash2,
    X,
    Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { AppSelect } from '@/components/app-select';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilterGroup } from '@/components/filter-group';
import type { QuickSharePreset } from '@/components/quick-share-dialog';
import { copyToClipboard, openExternalUrl, pickFolderDialog } from '@/lib/tauri';
import {
    entryMatchesTunnel,
    getTunnelScopeKey,
    pausedMatchesTunnel,
} from '@/lib/tunnel-scope';
import type {
    DiscoveredService,
    ManagedTunnelSnapshot,
    PausedRequest,
    SavedStaticFolder,
    StartStaticFolderRequest,
    TrafficEntry,
    TunnelDetailTab,
} from '@/lib/types';

type TunnelsTab = 'tunnels' | 'services' | 'static';

export interface PendingTunnelStart {
    id: string;
    label: string;
    target: string;
    kind: string;
}

interface TunnelsViewProps {
    tunnels: ManagedTunnelSnapshot[];
    entries: TrafficEntry[];
    paused: PausedRequest[];
    pausedCaptureScopes: Set<string>;
    pendingStarts: PendingTunnelStart[];
    services: DiscoveredService[];
    savedFolders: SavedStaticFolder[];
    defaultRegion: string;
    draggingFolder: boolean;
    onOpenTunnelDetail: (tunnelId: string, initialTab?: TunnelDetailTab) => void;
    onOpenQuickShare: (preset?: QuickSharePreset) => void;
    onShareFolder: (req: string | StartStaticFolderRequest) => Promise<void>;
    onRemoveSavedFolder: (path: string) => Promise<void>;
    onShareService: (svc: DiscoveredService) => Promise<void>;
    onStopTunnel: (id: string) => Promise<void>;
    onStopAll: () => Promise<void>;
    onRefreshServices: () => Promise<void>;
    onShowQr: (url: string) => void;
}

const PROTOCOL_OPTIONS = [
    { value: '', label: 'All Protocols' },
    { value: 'http', label: 'HTTP / HTTPS' },
    { value: 'tcp', label: 'Raw TCP' },
];

const PAGE_SIZE_OPTIONS = [
    { value: '8', label: '8 / page' },
    { value: '16', label: '16 / page' },
    { value: '24', label: '24 / page' },
];

function formatRelativeTime(ms: number): string {
    if (!ms) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'just now';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
}

function sourceLabel(source: string): string {
    switch (source.toLowerCase()) {
        case 'herd':
            return 'Herd / Valet';
        case 'docker':
            return 'Docker';
        case 'vite':
            return 'Vite';
        case 'port':
            return 'Port';
        default:
            return source;
    }
}

export function TunnelsView({
    tunnels,
    entries,
    paused,
    pausedCaptureScopes,
    pendingStarts,
    services,
    savedFolders,
    defaultRegion,
    draggingFolder,
    onOpenTunnelDetail,
    onOpenQuickShare,
    onShareFolder,
    onRemoveSavedFolder,
    onShareService,
    onStopTunnel,
    onStopAll,
    onRefreshServices,
    onShowQr,
}: TunnelsViewProps) {
    const [activeTab, setActiveTab] = useState<TunnelsTab>(
        tunnels.length > 0 || pendingStarts.length > 0 ? 'tunnels' : 'services',
    );
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [sharingServiceId, setSharingServiceId] = useState<string | null>(null);
    const [sharingFolderPath, setSharingFolderPath] = useState<string | null>(null);
    const [pickingFolder, setPickingFolder] = useState(false);
    const [stoppingId, setStoppingId] = useState<string | null>(null);
    const [stoppingAll, setStoppingAll] = useState(false);
    const [scanning, setScanning] = useState(false);

    // Local Services search, filter & pagination
    const [serviceQuery, setServiceQuery] = useState('');
    const [sourceFilter, setSourceFilter] = useState<string>('all');
    const [protocolFilter, setProtocolFilter] = useState<string>('');
    const [pageSize, setPageSize] = useState<number>(8);
    const [page, setPage] = useState<number>(1);

    // Saved Static Folders search
    const [folderQuery, setFolderQuery] = useState('');

    // Confirmation modals
    const [confirmStopAllOpen, setConfirmStopAllOpen] = useState(false);
    const [confirmRemoveFolder, setConfirmRemoveFolder] = useState<SavedStaticFolder | null>(null);
    const [removingFolder, setRemovingFolder] = useState(false);

    const onlineCount = tunnels.filter((t) => t.status === 'connected').length;
    const totalCount = tunnels.length;
    const onlinePct = totalCount > 0 ? Math.round((onlineCount / totalCount) * 100) : 0;

    // Map active tunnel by local_target for instant "Shared" badge on services & folders
    const activeByTarget = useMemo(() => {
        const map = new Map<string, ManagedTunnelSnapshot>();
        for (const t of tunnels) {
            if (t.local_target) {
                map.set(t.local_target.toLowerCase(), t);
            }
        }
        return map;
    }, [tunnels]);

    // Source counts for filter pills
    const sourceCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const s of services) {
            const key = s.source.toLowerCase();
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return counts;
    }, [services]);

    const availableSources = useMemo(() => {
        const ordered = ['herd', 'vite', 'docker', 'port'];
        const extra = [...sourceCounts.keys()].filter((k) => !ordered.includes(k));
        return [...ordered.filter((k) => sourceCounts.has(k)), ...extra];
    }, [sourceCounts]);

    const filteredServices = useMemo(() => {
        const q = serviceQuery.trim().toLowerCase();
        return services.filter((svc) => {
            if (sourceFilter !== 'all' && svc.source.toLowerCase() !== sourceFilter) return false;
            if (protocolFilter && svc.protocol.toLowerCase() !== protocolFilter) return false;
            if (!q) return true;
            return (
                svc.name.toLowerCase().includes(q) ||
                svc.target.toLowerCase().includes(q) ||
                svc.detail.toLowerCase().includes(q) ||
                svc.source.toLowerCase().includes(q) ||
                (svc.suggested_subdomain?.toLowerCase().includes(q) ?? false)
            );
        });
    }, [protocolFilter, serviceQuery, services, sourceFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredServices.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const pagedServices = useMemo(() => {
        const start = (currentPage - 1) * pageSize;
        return filteredServices.slice(start, start + pageSize);
    }, [currentPage, filteredServices, pageSize]);

    useEffect(() => {
        setPage(1);
    }, [serviceQuery, sourceFilter, protocolFilter, pageSize]);

    const filteredFolders = useMemo(() => {
        const q = folderQuery.trim().toLowerCase();
        if (!q) return savedFolders;
        return savedFolders.filter(
            (f) =>
                f.name.toLowerCase().includes(q) ||
                f.path.toLowerCase().includes(q) ||
                (f.subdomain?.toLowerCase().includes(q) ?? false),
        );
    }, [folderQuery, savedFolders]);

    async function handleCopy(id: string, text: string) {
        await copyToClipboard(text);
        setCopiedId(id);
        window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    }

    async function handlePickFolder() {
        const path = await pickFolderDialog('Select static folder to publish over HTTPS');
        if (!path) return;
        setPickingFolder(true);
        try {
            await onShareFolder(path);
        } finally {
            setPickingFolder(false);
        }
    }

    async function handleReshareSavedFolder(folder: SavedStaticFolder) {
        setSharingFolderPath(folder.path);
        try {
            await onShareFolder({
                name: folder.name || null,
                folder_path: folder.path,
                subdomain: folder.subdomain,
                domain: folder.domain,
                region: folder.region,
                spa: folder.spa,
                dir_listing: folder.dir_listing,
                basic_auth: folder.basic_auth,
                email_auth: folder.email_auth,
            });
        } finally {
            setSharingFolderPath(null);
        }
    }

    async function handleShare(svc: DiscoveredService) {
        setSharingServiceId(svc.id);
        try {
            await onShareService(svc);
        } finally {
            setSharingServiceId(null);
        }
    }

    async function handleStopSingle(id: string) {
        setStoppingId(id);
        try {
            await onStopTunnel(id);
        } finally {
            setStoppingId(null);
        }
    }

    async function handleConfirmStopAll() {
        setStoppingAll(true);
        try {
            await onStopAll();
            setConfirmStopAllOpen(false);
        } finally {
            setStoppingAll(false);
        }
    }

    async function handleConfirmRemoveFolder() {
        if (!confirmRemoveFolder) return;
        setRemovingFolder(true);
        try {
            await onRemoveSavedFolder(confirmRemoveFolder.path);
            setConfirmRemoveFolder(null);
        } finally {
            setRemovingFolder(false);
        }
    }

    async function handleScan() {
        setScanning(true);
        try {
            await onRefreshServices();
        } finally {
            setScanning(false);
        }
    }

    const activeTotal = tunnels.length + pendingStarts.length;

    return (
        <div>
            <PageHeader
                title="Tunnels"
                description="Manage local services, active multiplexed tunnels, and remembered static folder shares."
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="icon"
                            disabled={scanning}
                            aria-label="Rescan local services"
                            title="Rescan local services"
                            onClick={() => void handleScan()}
                        >
                            <RefreshCw className={`size-4 ${scanning ? 'animate-spin' : ''}`} />
                        </Button>
                        {tunnels.length > 0 && (
                            <Button
                                variant="outline"
                                size="default"
                                disabled={stoppingAll}
                                onClick={() => setConfirmStopAllOpen(true)}
                            >
                                {stoppingAll ? (
                                    <Loader2 className="size-4 animate-spin text-destructive" />
                                ) : (
                                    <Square className="size-3.5 text-destructive" />
                                )}
                                Stop All
                            </Button>
                        )}
                        <Button size="default" onClick={() => onOpenQuickShare()}>
                            <Plus className="size-4" />
                            New Tunnel
                        </Button>
                    </>
                }
            />

            <UnderlineTabs
                className="mb-6"
                value={activeTab}
                onChange={setActiveTab}
                tabs={[
                    {
                        key: 'tunnels',
                        label: 'Active Tunnels',
                        icon: <Radio className="size-4" />,
                        count: activeTotal,
                    },
                    {
                        key: 'services',
                        label: 'Local Services',
                        icon: <Server className="size-4" />,
                        count: services.length,
                    },
                    {
                        key: 'static',
                        label: 'Static Folder',
                        icon: <FolderUp className="size-4" />,
                        count: savedFolders.length,
                    },
                ]}
            />

            {/* Two-Column Openship Layout: Seamless List Card (Left) + Sticky Quick Info Rail (Right) */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_310px]">
                {/* LEFT COLUMN */}
                <div className="min-w-0 space-y-4">
                    {activeTab === 'tunnels' && (
                        <div className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-card">
                            {pendingStarts.map((pending) => (
                                <div
                                    key={pending.id}
                                    className="flex flex-wrap items-center gap-3.5 bg-foreground/[0.02] px-5 py-3.5"
                                >
                                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                                        <Loader2 className="size-[18px] animate-spin text-success" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                            <p className="truncate text-sm font-medium text-foreground">{pending.label}</p>
                                            <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                                                {pending.kind}
                                            </span>
                                        </div>
                                        <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                            {pending.target}
                                        </p>
                                    </div>
                                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-warning">
                                        <Loader2 className="size-3 animate-spin" />
                                        Starting tunnel…
                                    </span>
                                </div>
                            ))}

                            {activeTotal === 0 ? (
                                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                                    <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted">
                                        <Globe className="size-5 text-muted-foreground" />
                                    </div>
                                    <p className="text-sm font-medium text-foreground">No active tunnels</p>
                                    <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                        Create a new tunnel, share a static folder, or expose any detected local service in one click.
                                    </p>
                                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                                        <Button size="sm" onClick={() => onOpenQuickShare()}>
                                            <Plus className="size-3.5" />
                                            New Tunnel
                                        </Button>
                                        {services.length > 0 && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setActiveTab('services')}
                                            >
                                                Browse {services.length} Local Services
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                tunnels.map((tunnel) => {
                                    const primaryUrl = tunnel.public_urls[0] ?? '';
                                    const connected = tunnel.status === 'connected';
                                    const failed = tunnel.status === 'error';
                                    const isStopping = stoppingId === tunnel.id;
                                    const isTcp = tunnel.kind === 'tcp' || tunnel.kind === 'cli-tcp';
                                    const isRemoteCloud = tunnel.id.startsWith('cloud:');
                                    const scopeKey = getTunnelScopeKey(tunnel);
                                    const tunnelEntries =
                                        isTcp || isRemoteCloud
                                            ? []
                                            : entries.filter((e) => entryMatchesTunnel(e, tunnel));
                                    const err5xx = tunnelEntries.filter((e) => (e.status ?? 0) >= 500).length;
                                    const tunnelPaused =
                                        isTcp || isRemoteCloud
                                            ? 0
                                            : paused.filter((p) => pausedMatchesTunnel(p, tunnel)).length;
                                    const capturePaused = pausedCaptureScopes.has(scopeKey);

                                    return (
                                        <div
                                            key={tunnel.id}
                                            className={`group flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-foreground/[0.025] ${
                                                isStopping ? 'opacity-55' : ''
                                            }`}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => onOpenTunnelDetail(tunnel.id)}
                                                className="flex min-w-0 flex-1 basis-[220px] items-center gap-3 text-left"
                                                title={`Open ${tunnel.name} workspace`}
                                            >
                                                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted transition-colors group-hover:bg-primary/15">
                                                    {tunnel.kind === 'static' ? (
                                                        <FolderOpen className="size-[18px] text-foreground/75" />
                                                    ) : (
                                                        <Network className="size-[18px] text-foreground/75" />
                                                    )}
                                                </div>

                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                                                            {tunnel.name}
                                                        </p>
                                                        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                                                            {tunnel.kind}
                                                        </span>
                                                        {!isTcp && !isRemoteCloud && tunnelEntries.length > 0 && (
                                                            <span className="shrink-0 rounded-md bg-muted/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                                                {tunnelEntries.length} req
                                                            </span>
                                                        )}
                                                        {err5xx > 0 && (
                                                            <span className="shrink-0 rounded-md bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-destructive">
                                                                {err5xx} 5xx
                                                            </span>
                                                        )}
                                                        {tunnelPaused > 0 && (
                                                            <span className="shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-500">
                                                                {tunnelPaused} paused
                                                            </span>
                                                        )}
                                                        {capturePaused && (
                                                            <span className="shrink-0 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-500">
                                                                Capture paused
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="selectable mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                                        {primaryUrl || tunnel.local_target}
                                                    </p>
                                                    {primaryUrl && tunnel.local_target && (
                                                        <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground/70">
                                                            → {tunnel.local_target}
                                                        </p>
                                                    )}
                                                    {tunnel.last_error && (
                                                        <p className="mt-1 break-words text-xs text-destructive">
                                                            {tunnel.last_error}
                                                        </p>
                                                    )}
                                                </div>
                                            </button>

                                            <div className="flex shrink-0 items-center gap-2">
                                                <span className="hidden rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground sm:inline-flex">
                                                    {tunnel.region}
                                                </span>

                                                <span
                                                    className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${
                                                        isStopping
                                                            ? 'text-muted-foreground'
                                                            : connected
                                                              ? 'text-success'
                                                              : failed
                                                                ? 'text-destructive'
                                                                : 'text-warning'
                                                    }`}
                                                >
                                                    {isStopping ? (
                                                        <Loader2 className="size-3 animate-spin" />
                                                    ) : (
                                                        <span
                                                            className={`size-2.5 rounded-full border-2 ${
                                                                connected
                                                                    ? 'border-success-solid'
                                                                    : failed
                                                                      ? 'border-destructive'
                                                                      : 'border-warning animate-pulse'
                                                            }`}
                                                        />
                                                    )}
                                                    {isStopping ? 'Stopping…' : connected ? 'Online' : tunnel.status}
                                                </span>

                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => onOpenTunnelDetail(tunnel.id)}
                                                    title={`Open ${tunnel.name} workspace`}
                                                >
                                                    <Activity className="size-3.5" />
                                                    {isTcp || isRemoteCloud ? 'Open' : 'Inspect'}
                                                </Button>

                                                {primaryUrl && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        aria-label="Copy public URL"
                                                        title="Copy public URL"
                                                        onClick={() => void handleCopy(tunnel.id, primaryUrl)}
                                                    >
                                                        {copiedId === tunnel.id ? (
                                                            <Check className="size-3.5 text-success" />
                                                        ) : (
                                                            <Copy className="size-3.5" />
                                                        )}
                                                    </Button>
                                                )}

                                                <DropdownMenu>
                                                    <DropdownMenuTrigger
                                                        render={
                                                            <Button
                                                                variant="ghost"
                                                                size="icon-sm"
                                                                disabled={isStopping}
                                                                aria-label={`Actions for ${tunnel.name}`}
                                                            >
                                                                <MoreHorizontal className="size-4" />
                                                            </Button>
                                                        }
                                                    />
                                                    <DropdownMenuContent align="end">
                                                        <DropdownMenuItem onClick={() => onOpenTunnelDetail(tunnel.id)}>
                                                            <Activity className="size-4" />
                                                            Open Workspace
                                                        </DropdownMenuItem>
                                                        {!isTcp && !isRemoteCloud && (
                                                            <DropdownMenuItem
                                                                onClick={() =>
                                                                    onOpenTunnelDetail(tunnel.id, 'intercept')
                                                                }
                                                            >
                                                                <SlidersHorizontal className="size-4" />
                                                                Breakpoints &amp; Mocks
                                                            </DropdownMenuItem>
                                                        )}
                                                        <DropdownMenuSeparator />
                                                        {primaryUrl && (
                                                            <>
                                                                <DropdownMenuItem
                                                                    onClick={() => void handleCopy(tunnel.id, primaryUrl)}
                                                                >
                                                                    {copiedId === tunnel.id ? (
                                                                        <Check className="size-4 text-success" />
                                                                    ) : (
                                                                        <Copy className="size-4" />
                                                                    )}
                                                                    Copy public URL
                                                                </DropdownMenuItem>
                                                                <DropdownMenuItem
                                                                    onClick={() => void openExternalUrl(primaryUrl)}
                                                                >
                                                                    <ExternalLink className="size-4" />
                                                                    Open in browser
                                                                </DropdownMenuItem>
                                                                {tunnel.kind !== 'tcp' && tunnel.kind !== 'cli-tcp' && (
                                                                    <DropdownMenuItem onClick={() => onShowQr(primaryUrl)}>
                                                                        <QrCode className="size-4" />
                                                                        Show QR code
                                                                    </DropdownMenuItem>
                                                                )}
                                                                <DropdownMenuSeparator />
                                                            </>
                                                        )}
                                                        <DropdownMenuItem
                                                            variant="destructive"
                                                            onClick={() => void handleStopSingle(tunnel.id)}
                                                        >
                                                            <Square className="size-4" />
                                                            Stop tunnel
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}

                    {activeTab === 'services' && (
                        <div className="space-y-3">
                            {/* Search, Source Filter Pills & Protocol Filter Toolbar */}
                            <div className="space-y-2.5 rounded-2xl bg-card p-3.5">
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative min-w-[180px] flex-1">
                                        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                        <Input
                                            value={serviceQuery}
                                            onChange={(e) => setServiceQuery(e.target.value)}
                                            placeholder="Search local services, ports, or domains…"
                                            className="h-8 rounded-xl pl-8 pr-8 text-xs"
                                        />
                                        {serviceQuery && (
                                            <button
                                                type="button"
                                                aria-label="Clear search"
                                                onClick={() => setServiceQuery('')}
                                                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                            >
                                                <X className="size-3.5" />
                                            </button>
                                        )}
                                    </div>
                                    <AppSelect
                                        size="sm"
                                        value={protocolFilter}
                                        onValueChange={setProtocolFilter}
                                        options={PROTOCOL_OPTIONS}
                                        className="w-36"
                                        aria-label="Filter by protocol"
                                    />
                                    <AppSelect
                                        size="sm"
                                        value={String(pageSize)}
                                        onValueChange={(v) => setPageSize(Number(v) || 8)}
                                        options={PAGE_SIZE_OPTIONS}
                                        className="w-28"
                                        aria-label="Items per page"
                                    />
                                </div>

                                {availableSources.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <FilterGroup
                                            ariaLabel="Filter local services by source"
                                            value={sourceFilter}
                                            onValueChange={setSourceFilter}
                                            items={[
                                                { id: 'all', label: 'All', count: services.length },
                                                ...availableSources.map((src) => ({
                                                    id: src,
                                                    label: sourceLabel(src),
                                                    count: sourceCounts.get(src) ?? 0,
                                                })),
                                            ]}
                                        />
                                        {(serviceQuery || sourceFilter !== 'all' || protocolFilter) && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setServiceQuery('');
                                                    setSourceFilter('all');
                                                    setProtocolFilter('');
                                                }}
                                                className="ml-auto text-[11px] font-medium text-muted-foreground hover:text-foreground"
                                            >
                                                Reset filters
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Filtered & Paginated Local Services List */}
                            <div className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-card">
                                {filteredServices.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                                        <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted">
                                            <Server className="size-5 text-muted-foreground" />
                                        </div>
                                        <p className="text-sm font-medium text-foreground">
                                            {services.length === 0
                                                ? 'No local dev services detected'
                                                : 'No services match your filters'}
                                        </p>
                                        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                            {services.length === 0
                                                ? 'Start Vite, Laravel Herd/Valet, Next.js, or Docker containers, then click refresh.'
                                                : 'Try clearing your search query or switching source/protocol filters.'}
                                        </p>
                                    </div>
                                ) : (
                                    pagedServices.map((svc) => {
                                        const busy = sharingServiceId === svc.id;
                                        const liveTunnel = activeByTarget.get(svc.target.toLowerCase());
                                        const liveUrl = liveTunnel?.public_urls[0];
                                        const isHttp = svc.protocol.toLowerCase() === 'http';

                                        return (
                                            <div
                                                key={svc.id}
                                                className="group flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-foreground/[0.025]"
                                            >
                                                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                                                    <Zap className="size-[17px] text-foreground/75" />
                                                </div>

                                                <div className="min-w-0 flex-1 basis-[180px]">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <p className="truncate text-sm font-medium text-foreground">
                                                            {svc.name}
                                                        </p>
                                                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground">
                                                            {sourceLabel(svc.source)}
                                                        </span>
                                                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                                                            {svc.protocol}
                                                        </span>
                                                        {liveTunnel && (
                                                            <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                                                                Shared
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <p className="selectable mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                                        {svc.target}
                                                        {svc.detail && svc.detail !== svc.target ? ` · ${svc.detail}` : ''}
                                                    </p>
                                                </div>

                                                <div className="flex shrink-0 items-center gap-1.5">
                                                    {liveUrl ? (
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() => void handleCopy(`svc-url-${svc.id}`, liveUrl)}
                                                        >
                                                            {copiedId === `svc-url-${svc.id}` ? (
                                                                <Check className="size-3.5 text-success" />
                                                            ) : (
                                                                <Copy className="size-3.5" />
                                                            )}
                                                            {copiedId === `svc-url-${svc.id}` ? 'Copied' : 'Copy URL'}
                                                        </Button>
                                                    ) : (
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            disabled={busy}
                                                            onClick={() => void handleShare(svc)}
                                                        >
                                                            {busy ? (
                                                                <Loader2 className="size-3.5 animate-spin text-success" />
                                                            ) : (
                                                                <span className="size-2 rounded-full bg-success-solid" />
                                                            )}
                                                            <span>{busy ? 'Starting…' : 'Expose'}</span>
                                                            {!busy && <ArrowRight className="size-3.5 text-muted-foreground" />}
                                                        </Button>
                                                    )}

                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger
                                                            render={
                                                                <Button
                                                                    variant="ghost"
                                                                    size="icon-sm"
                                                                    aria-label={`Options for ${svc.name}`}
                                                                >
                                                                    <MoreHorizontal className="size-4" />
                                                                </Button>
                                                            }
                                                        />
                                                        <DropdownMenuContent align="end">
                                                            <DropdownMenuItem onClick={() => void handleShare(svc)}>
                                                                <Radio className="size-4" />
                                                                Quick expose
                                                            </DropdownMenuItem>
                                                            <DropdownMenuItem
                                                                onClick={() =>
                                                                    onOpenQuickShare({
                                                                        mode: svc.protocol === 'tcp' ? 'tcp' : 'http',
                                                                        name: svc.name,
                                                                        target: svc.target,
                                                                        subdomain: svc.suggested_subdomain ?? '',
                                                                    })
                                                                }
                                                            >
                                                                <SlidersHorizontal className="size-4" />
                                                                Configure…
                                                            </DropdownMenuItem>
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem
                                                                onClick={() => void handleCopy(`target-${svc.id}`, svc.target)}
                                                            >
                                                                <Copy className="size-4" />
                                                                Copy local target
                                                            </DropdownMenuItem>
                                                            {isHttp && (
                                                                <DropdownMenuItem
                                                                    onClick={() => void openExternalUrl(svc.target)}
                                                                >
                                                                    <ExternalLink className="size-4" />
                                                                    Open local URL
                                                                </DropdownMenuItem>
                                                            )}
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}

                                {/* Pagination Footer */}
                                {filteredServices.length > 0 && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/20 px-5 py-2.5 text-xs text-muted-foreground">
                                        <span className="tabular-nums">
                                            Showing {(currentPage - 1) * pageSize + 1}–
                                            {Math.min(currentPage * pageSize, filteredServices.length)} of{' '}
                                            {filteredServices.length}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                disabled={currentPage <= 1}
                                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                            >
                                                <ChevronLeft className="size-3.5" />
                                                Prev
                                            </Button>
                                            <span className="px-2 font-mono text-[11px] tabular-nums text-foreground">
                                                {currentPage} / {totalPages}
                                            </span>
                                            <Button
                                                variant="outline"
                                                size="xs"
                                                disabled={currentPage >= totalPages}
                                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                            >
                                                Next
                                                <ChevronRight className="size-3.5" />
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'static' && (
                        <div className="space-y-4">
                            {/* Drop / Pick Static Folder Card */}
                            <div
                                className={`rounded-2xl bg-card p-7 text-center transition-colors ${
                                    draggingFolder ? 'ring-2 ring-success-solid' : ''
                                }`}
                            >
                                <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted">
                                    {pickingFolder ? (
                                        <Loader2 className="size-5 animate-spin text-success" />
                                    ) : (
                                        <FolderUp className="size-5 text-foreground/80" />
                                    )}
                                </div>
                                <p className="text-sm font-medium text-foreground">
                                    {pickingFolder
                                        ? 'Starting static folder tunnel…'
                                        : draggingFolder
                                          ? 'Release folder to publish over HTTPS'
                                          : 'Drop any static build folder anywhere on this window'}
                                </p>
                                <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                                    Serves <code className="font-mono text-foreground/80">dist/</code>, Storybook, or plain
                                    HTML directly from Telpora&apos;s embedded Range/ETag/SPA server. Shared folders are
                                    remembered below for 1-click re-sharing.
                                </p>
                                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                                    <Button
                                        size="sm"
                                        disabled={pickingFolder}
                                        onClick={() => void handlePickFolder()}
                                    >
                                        {pickingFolder ? (
                                            <Loader2 className="size-3.5 animate-spin" />
                                        ) : (
                                            <FolderUp className="size-3.5" />
                                        )}
                                        {pickingFolder ? 'Publishing…' : 'Browse & Share Folder'}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={pickingFolder}
                                        onClick={() => onOpenQuickShare({ mode: 'static' })}
                                    >
                                        <SlidersHorizontal className="size-3.5" />
                                        Share with Options…
                                    </Button>
                                </div>
                            </div>

                            {/* Remembered Static Folders List */}
                            <div className="overflow-hidden rounded-2xl bg-card">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-5 py-3.5">
                                    <div>
                                        <h3 className="text-sm font-semibold text-foreground">
                                            Remembered Folders ({savedFolders.length})
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            Re-share previously published folders in one click or customize subdomain &amp; auth policies.
                                        </p>
                                    </div>
                                    {savedFolders.length > 3 && (
                                        <div className="relative w-52">
                                            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                            <Input
                                                value={folderQuery}
                                                onChange={(e) => setFolderQuery(e.target.value)}
                                                placeholder="Filter saved folders…"
                                                className="h-8 rounded-xl pl-8 text-xs"
                                            />
                                        </div>
                                    )}
                                </div>

                                {filteredFolders.length === 0 ? (
                                    <div className="px-6 py-10 text-center text-xs text-muted-foreground">
                                        {savedFolders.length === 0
                                            ? 'Folders you publish will automatically be saved here for instant 1-click sharing.'
                                            : 'No saved folders match your filter.'}
                                    </div>
                                ) : (
                                    <div className="divide-y divide-border/50">
                                        {filteredFolders.map((folder) => {
                                            const busy = sharingFolderPath === folder.path;
                                            const liveTunnel = tunnels.find(
                                                (t) =>
                                                    t.kind === 'static' &&
                                                    (t.local_target === folder.path || t.name === folder.name),
                                            );
                                            const liveUrl = liveTunnel?.public_urls[0];
                                            return (
                                                <div
                                                    key={folder.path}
                                                    className="flex flex-wrap items-center gap-3 px-5 py-3.5 transition-colors hover:bg-foreground/[0.025]"
                                                >
                                                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                                                        <FolderOpen className="size-[17px] text-foreground/75" />
                                                    </div>

                                                    <div className="min-w-0 flex-1 basis-[200px]">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <p className="truncate text-sm font-medium text-foreground">
                                                                {folder.name || folder.path.split(/[/\\]/).pop()}
                                                            </p>
                                                            {folder.subdomain && (
                                                                <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                                                    {folder.subdomain}
                                                                </span>
                                                            )}
                                                            {folder.spa && (
                                                                <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                                                    SPA
                                                                </span>
                                                            )}
                                                            {folder.dir_listing && (
                                                                <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                                                    Index
                                                                </span>
                                                            )}
                                                            {(folder.basic_auth || folder.email_auth.length > 0) && (
                                                                <span className="inline-flex items-center gap-0.5 rounded-md bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                                                    <Lock className="size-2.5" /> Auth
                                                                </span>
                                                            )}
                                                            {liveTunnel && (
                                                                <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                                                                    Live
                                                                </Badge>
                                                            )}
                                                        </div>
                                                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
                                                            <span className="selectable truncate">{folder.path}</span>
                                                            {folder.last_shared_at_ms > 0 && (
                                                                <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-muted-foreground/75">
                                                                    <Clock className="size-2.5" />
                                                                    {formatRelativeTime(folder.last_shared_at_ms)}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div className="flex shrink-0 items-center gap-1.5">
                                                        {liveUrl ? (
                                                            <Button
                                                                variant="secondary"
                                                                size="sm"
                                                                onClick={() =>
                                                                    void handleCopy(`folder-url-${folder.path}`, liveUrl)
                                                                }
                                                            >
                                                                {copiedId === `folder-url-${folder.path}` ? (
                                                                    <Check className="size-3.5 text-success" />
                                                                ) : (
                                                                    <Copy className="size-3.5" />
                                                                )}
                                                                Copy URL
                                                            </Button>
                                                        ) : (
                                                            <Button
                                                                variant="secondary"
                                                                size="sm"
                                                                disabled={busy}
                                                                onClick={() => void handleReshareSavedFolder(folder)}
                                                            >
                                                                {busy ? (
                                                                    <Loader2 className="size-3.5 animate-spin text-success" />
                                                                ) : (
                                                                    <FolderUp className="size-3.5 text-success" />
                                                                )}
                                                                {busy ? 'Sharing…' : 'Share'}
                                                            </Button>
                                                        )}

                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            onClick={() =>
                                                                onOpenQuickShare({
                                                                    mode: 'static',
                                                                    name: folder.name,
                                                                    folderPath: folder.path,
                                                                    subdomain: folder.subdomain ?? '',
                                                                    domain: folder.domain ?? '',
                                                                    region: folder.region ?? defaultRegion,
                                                                    spa: folder.spa,
                                                                    dirListing: folder.dir_listing,
                                                                    basicAuth: folder.basic_auth ?? '',
                                                                    emailAuth: folder.email_auth,
                                                                })
                                                            }
                                                        >
                                                            <SlidersHorizontal className="size-3.5" />
                                                            Options
                                                        </Button>

                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            aria-label={`Remove ${folder.name}`}
                                                            title="Remove from remembered folders"
                                                            onClick={() => setConfirmRemoveFolder(folder)}
                                                        >
                                                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* RIGHT COLUMN — Sticky Quick Info & Runtime Cards */}
                <div className="space-y-4 xl:sticky xl:top-6 xl:self-start">
                    <div className="rounded-2xl bg-card">
                        <div className="flex items-center gap-3 border-b border-border/50 px-5 py-4">
                            <div className="flex size-9 items-center justify-center rounded-xl bg-muted">
                                <Activity className="size-[18px] text-muted-foreground" />
                            </div>
                            <div>
                                <h2 className="text-[15px] font-semibold text-foreground">Quick Info</h2>
                                <p className="text-xs text-muted-foreground">Runtime overview</p>
                            </div>
                        </div>
                        <div className="space-y-5 p-5">
                            <div>
                                <div className="flex items-baseline justify-between">
                                    <div className="flex items-baseline gap-1.5">
                                        <span className="text-2xl font-semibold tabular-nums text-foreground">
                                            {onlineCount}
                                        </span>
                                        <span className="text-xs text-muted-foreground">/ {totalCount} Online</span>
                                    </div>
                                    <span className="text-xs text-muted-foreground tabular-nums">{onlinePct}%</span>
                                </div>
                                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                    <div
                                        className="h-full rounded-full bg-success-solid transition-all duration-300"
                                        style={{ width: `${onlinePct}%` }}
                                    />
                                </div>
                            </div>

                            <div className="space-y-2.5 border-t border-border/50 pt-4 text-xs">
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-2 text-muted-foreground">
                                        <Radio className="size-3.5" />
                                        Active Tunnels
                                    </span>
                                    <span className="font-medium tabular-nums text-foreground">{totalCount}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-2 text-muted-foreground">
                                        <Server className="size-3.5" />
                                        Local Services
                                    </span>
                                    <span className="font-medium tabular-nums text-foreground">{services.length}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-2 text-muted-foreground">
                                        <FolderOpen className="size-3.5" />
                                        Saved Folders
                                    </span>
                                    <span className="font-medium tabular-nums text-foreground">{savedFolders.length}</span>
                                </div>
                                <div className="flex items-center justify-between">
                                    <span className="flex items-center gap-2 text-muted-foreground">
                                        <Globe className="size-3.5" />
                                        Edge Region
                                    </span>
                                    <span className="font-mono font-medium text-foreground">{defaultRegion}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="rounded-2xl bg-card p-5">
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                                <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                                    <Terminal className="size-[18px] text-muted-foreground" />
                                </div>
                                <div className="min-w-0">
                                    <p className="truncate text-[14px] font-semibold text-foreground">
                                        Static &amp; Local Engine
                                    </p>
                                    <p className="truncate text-xs text-muted-foreground">
                                        WSS + Yamux unified daemon
                                    </p>
                                </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Rescan services"
                                    aria-label="Rescan services"
                                    onClick={() => void handleScan()}
                                >
                                    <RefreshCw className={`size-3.5 ${scanning ? 'animate-spin' : ''}`} />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    title="Browse static folder"
                                    aria-label="Browse static folder"
                                    onClick={() => void handlePickFolder()}
                                >
                                    <FolderUp className="size-3.5" />
                                </Button>
                            </div>
                        </div>
                        <div className="mt-4 flex items-center gap-2 border-t border-border/50 pt-3.5 text-xs text-muted-foreground">
                            <span className="size-2.5 shrink-0 rounded-full border-2 border-success-solid" />
                            <span>Drop any folder anywhere to share over HTTPS</span>
                        </div>
                    </div>
                </div>
            </div>

            <ConfirmDialog
                open={confirmStopAllOpen}
                onOpenChange={setConfirmStopAllOpen}
                title={`Stop all ${tunnels.length} active tunnel${tunnels.length === 1 ? '' : 's'}?`}
                description="Every active local and CLI tunnel will be disconnected immediately. Any in-flight HTTP requests or WebSocket sessions will drop."
                confirmLabel="Stop All Tunnels"
                busy={stoppingAll}
                onConfirm={handleConfirmStopAll}
            />

            <ConfirmDialog
                open={Boolean(confirmRemoveFolder)}
                onOpenChange={(open) => !open && setConfirmRemoveFolder(null)}
                title="Remove remembered folder?"
                description="This removes the shortcut and saved sharing options from Telpora. Your files on disk will not be touched."
                detail={
                    confirmRemoveFolder && (
                        <span className="block truncate font-mono text-[11px]">{confirmRemoveFolder.path}</span>
                    )
                }
                confirmLabel="Remove"
                busy={removingFolder}
                onConfirm={handleConfirmRemoveFolder}
            />
        </div>
    );
}
