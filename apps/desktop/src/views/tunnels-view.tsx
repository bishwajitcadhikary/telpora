import { Button } from '@telpora/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import { PageHeader } from '@telpora/ui/page-header';
import { UnderlineTabs } from '@telpora/ui/underline-tabs';
import {
    Activity,
    ArrowRight,
    Check,
    Copy,
    ExternalLink,
    FolderUp,
    Globe,
    MoreHorizontal,
    Network,
    Plus,
    QrCode,
    Radio,
    RefreshCw,
    Server,
    SlidersHorizontal,
    Square,
    Terminal,
    Zap,
} from 'lucide-react';
import { useState } from 'react';

import { copyToClipboard, openExternalUrl, pickFolderDialog } from '@/lib/tauri';
import type { DiscoveredService, ManagedTunnelSnapshot } from '@/lib/types';

type TunnelsTab = 'tunnels' | 'services' | 'static';

interface TunnelsViewProps {
    tunnels: ManagedTunnelSnapshot[];
    services: DiscoveredService[];
    defaultRegion: string;
    draggingFolder: boolean;
    onOpenQuickShare: (preset?: { mode?: 'http' | 'tcp' | 'static'; target?: string; subdomain?: string }) => void;
    onShareFolder: (folderPath: string) => Promise<void>;
    onShareService: (svc: DiscoveredService) => Promise<void>;
    onStopTunnel: (id: string) => Promise<void>;
    onStopAll: () => Promise<void>;
    onRefreshServices: () => Promise<void>;
    onShowQr: (url: string) => void;
}

export function TunnelsView({
    tunnels,
    services,
    defaultRegion,
    draggingFolder,
    onOpenQuickShare,
    onShareFolder,
    onShareService,
    onStopTunnel,
    onStopAll,
    onRefreshServices,
    onShowQr,
}: TunnelsViewProps) {
    const [activeTab, setActiveTab] = useState<TunnelsTab>(tunnels.length > 0 ? 'tunnels' : 'services');
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [sharingServiceId, setSharingServiceId] = useState<string | null>(null);
    const [scanning, setScanning] = useState(false);

    const onlineCount = tunnels.filter((t) => t.status === 'connected').length;
    const totalCount = tunnels.length;
    const onlinePct = totalCount > 0 ? Math.round((onlineCount / totalCount) * 100) : 0;

    async function handleCopy(id: string, url: string) {
        await copyToClipboard(url);
        setCopiedId(id);
        window.setTimeout(() => setCopiedId(null), 1500);
    }

    async function handlePickFolder() {
        const path = await pickFolderDialog('Select static folder to publish over HTTPS');
        if (path) {
            await onShareFolder(path);
        }
    }

    async function handleShare(svc: DiscoveredService) {
        setSharingServiceId(svc.id);
        try {
            await onShareService(svc);
            setActiveTab('tunnels');
        } finally {
            setSharingServiceId(null);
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

    return (
        <div>
            <PageHeader
                title="Tunnels"
                description="Manage local services, active multiplexed tunnels, and static folder shares."
                actions={
                    <>
                        <Button
                            variant="ghost"
                            size="icon"
                            disabled={scanning}
                            aria-label="Rescan local services"
                            title="Rescan local services"
                            onClick={() => void handleScan()}
                        >
                            <RefreshCw className={`size-4 ${scanning ? 'animate-spin' : ''}`} />
                        </Button>
                        {tunnels.length > 0 && (
                            <Button variant="outline" size="sm" onClick={() => void onStopAll()}>
                                <Square className="size-3 text-destructive" />
                                Stop All
                            </Button>
                        )}
                        <Button onClick={() => onOpenQuickShare()}>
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
                        count: tunnels.length,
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
                    },
                ]}
            />

            {/* Two-Column Openship Layout: Seamless List Card (Left) + Sticky Quick Info Rail (Right) */}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                {/* LEFT COLUMN */}
                <div className="min-w-0">
                    {activeTab === 'tunnels' && (
                        <div className="divide-y divide-border/50 rounded-2xl bg-card">
                            {tunnels.length === 0 ? (
                                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                                    <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted">
                                        <Globe className="size-5 text-muted-foreground" />
                                    </div>
                                    <p className="text-sm font-medium text-foreground">No active tunnels</p>
                                    <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                        Create a new tunnel or expose any detected local service in one click.
                                    </p>
                                    <div className="mt-5 flex items-center gap-2">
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
                                    return (
                                        <div
                                            key={tunnel.id}
                                            className="group flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-foreground/[0.025]"
                                        >
                                            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                                                <Network className="size-[18px] text-foreground/75" />
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-2">
                                                    <p className="truncate text-sm font-medium text-foreground">
                                                        {tunnel.name}
                                                    </p>
                                                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                                                        {tunnel.kind}
                                                    </span>
                                                </div>
                                                <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                                    {primaryUrl || tunnel.local_target}
                                                </p>
                                                {tunnel.last_error && (
                                                    <p className="mt-1 text-xs text-destructive">{tunnel.last_error}</p>
                                                )}
                                            </div>

                                            <span className="hidden rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground sm:inline-flex">
                                                {tunnel.region}
                                            </span>

                                            <span
                                                className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${
                                                    connected
                                                        ? 'text-success'
                                                        : failed
                                                          ? 'text-destructive'
                                                          : 'text-warning'
                                                }`}
                                            >
                                                <span
                                                    className={`size-2.5 rounded-full border-2 ${
                                                        connected
                                                            ? 'border-success-solid'
                                                            : failed
                                                              ? 'border-destructive'
                                                              : 'border-warning animate-pulse'
                                                    }`}
                                                />
                                                {connected ? 'Online' : tunnel.status}
                                            </span>

                                            <DropdownMenu>
                                                <DropdownMenuTrigger
                                                    render={
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            aria-label={`Actions for ${tunnel.name}`}
                                                        >
                                                            <MoreHorizontal className="size-4" />
                                                        </Button>
                                                    }
                                                />
                                                <DropdownMenuContent align="end">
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
                                                            <DropdownMenuItem onClick={() => onShowQr(primaryUrl)}>
                                                                <QrCode className="size-4" />
                                                                Show QR code
                                                            </DropdownMenuItem>
                                                            <DropdownMenuSeparator />
                                                        </>
                                                    )}
                                                    <DropdownMenuItem
                                                        variant="destructive"
                                                        onClick={() => void onStopTunnel(tunnel.id)}
                                                    >
                                                        <Square className="size-4" />
                                                        Stop tunnel
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}

                    {activeTab === 'services' && (
                        <div className="divide-y divide-border/50 rounded-2xl bg-card">
                            {services.length === 0 ? (
                                <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                                    <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-muted">
                                        <Server className="size-5 text-muted-foreground" />
                                    </div>
                                    <p className="text-sm font-medium text-foreground">No local dev services detected</p>
                                    <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                                        Start Vite, Laravel Herd/Valet, Next.js, or Docker containers, then click refresh.
                                    </p>
                                </div>
                            ) : (
                                services.map((svc) => {
                                    const busy = sharingServiceId === svc.id;
                                    return (
                                        <div
                                            key={svc.id}
                                            className="group flex items-center gap-3.5 px-5 py-3.5 transition-colors hover:bg-foreground/[0.025]"
                                        >
                                            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                                                <Zap className="size-[17px] text-foreground/75" />
                                            </div>

                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-medium text-foreground">
                                                    {svc.name}
                                                </p>
                                                <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                                    {svc.target}
                                                </p>
                                            </div>

                                            <span className="hidden rounded-md bg-muted px-2 py-0.5 text-xs uppercase text-muted-foreground sm:inline-flex">
                                                {svc.source}
                                            </span>

                                            <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => void handleShare(svc)}
                                                className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-success transition-opacity hover:opacity-80 disabled:opacity-50"
                                            >
                                                <span className="size-2.5 rounded-full border-2 border-success-solid" />
                                                <span>{busy ? 'Starting…' : 'Expose'}</span>
                                                <ArrowRight className="size-3.5 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                                            </button>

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
                                                                target: svc.target,
                                                                subdomain: svc.suggested_subdomain ?? '',
                                                            })
                                                        }
                                                    >
                                                        <SlidersHorizontal className="size-4" />
                                                        Configure policies…
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    )}

                    {activeTab === 'static' && (
                        <div
                            className={`rounded-2xl bg-card p-8 text-center transition-colors ${
                                draggingFolder ? 'ring-2 ring-success-solid' : ''
                            }`}
                        >
                            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted">
                                <FolderUp className="size-5 text-foreground/80" />
                            </div>
                            <p className="text-sm font-medium text-foreground">
                                {draggingFolder
                                    ? 'Release folder to publish over HTTPS'
                                    : 'Drop any static build folder anywhere on this window'}
                            </p>
                            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                                Serves <code className="font-mono text-foreground/80">dist/</code>, Storybook, or plain
                                HTML directly from Telpora&apos;s embedded Range/ETag/SPA server with zero external HTTP
                                server required.
                            </p>
                            <div className="mt-5">
                                <Button size="sm" onClick={() => void handlePickFolder()}>
                                    <FolderUp className="size-3.5" />
                                    Browse Folder
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* RIGHT COLUMN — Sticky Quick Info & Runtime Cards (Exact Openship Geometry) */}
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
                                        <span className="text-xs text-muted-foreground">
                                            / {totalCount} Online
                                        </span>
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
                                        WSS + Yamux multiplexed runtime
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
        </div>
    );
}
