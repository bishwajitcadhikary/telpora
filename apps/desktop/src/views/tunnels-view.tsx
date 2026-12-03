import {
    Check,
    Copy,
    ExternalLink,
    FolderUp,
    Globe,
    Network,
    Plus,
    QrCode,
    RefreshCw,
    Square,
    Zap,
} from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { copyToClipboard, openExternalUrl, pickFolderDialog } from '@/lib/tauri';
import type { DiscoveredService, ManagedTunnelSnapshot } from '@/lib/types';

interface TunnelsViewProps {
    tunnels: ManagedTunnelSnapshot[];
    services: DiscoveredService[];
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
    draggingFolder,
    onOpenQuickShare,
    onShareFolder,
    onShareService,
    onStopTunnel,
    onStopAll,
    onRefreshServices,
    onShowQr,
}: TunnelsViewProps) {
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [sharingServiceId, setSharingServiceId] = useState<string | null>(null);
    const [scanning, setScanning] = useState(false);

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
        <div className="space-y-5">
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-base font-semibold tracking-tight">Tunnels &amp; Local Services</h1>
                    <p className="text-xs text-muted-foreground">
                        Expose localhost HTTP, WebSockets, raw TCP ports, or static build folders through Telpora edge nodes.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {tunnels.length > 0 && (
                        <Button variant="outline" size="sm" onClick={() => void onStopAll()}>
                            <Square className="size-3 text-destructive" /> Stop All ({tunnels.length})
                        </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => void handlePickFolder()}>
                        <FolderUp className="size-3.5 text-accent" /> Share Folder
                    </Button>
                    <Button variant="accent" size="sm" onClick={() => onOpenQuickShare()}>
                        <Plus className="size-3.5" /> New Tunnel
                    </Button>
                </div>
            </div>

            {/* Active Tunnels */}
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Active Tunnels</CardTitle>
                        <CardDescription>Live multiplexed WSS + Yamux connections managed by this desktop app.</CardDescription>
                    </div>
                    <Badge variant={tunnels.some((t) => t.status === 'connected') ? 'success' : 'secondary'}>
                        {tunnels.filter((t) => t.status === 'connected').length} online / {tunnels.length} total
                    </Badge>
                </CardHeader>
                <CardContent className="p-0">
                    {tunnels.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
                            <Globe className="size-7 text-muted-foreground/50" />
                            <p className="text-xs font-medium text-foreground">No active tunnels</p>
                            <p className="max-w-sm text-xs text-muted-foreground">
                                Click <strong>New Tunnel</strong>, share a detected local service below, or drop any folder into the dropzone.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-border">
                            {tunnels.map((tunnel) => {
                                const primaryUrl = tunnel.public_urls[0] ?? '';
                                return (
                                    <div key={tunnel.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className={`size-2 rounded-full ${
                                                        tunnel.status === 'connected'
                                                            ? 'bg-accent shadow-[0_0_8px_var(--brand-signal)]'
                                                            : tunnel.status === 'error'
                                                              ? 'bg-destructive'
                                                              : 'bg-amber-500'
                                                    }`}
                                                />
                                                <span className="text-xs font-semibold text-foreground">{tunnel.name}</span>
                                                <Badge variant="outline" className="font-mono text-[10px] uppercase">
                                                    {tunnel.kind}
                                                </Badge>
                                                <Badge
                                                    variant={
                                                        tunnel.status === 'connected'
                                                            ? 'success'
                                                            : tunnel.status === 'error'
                                                              ? 'destructive'
                                                              : 'warning'
                                                    }
                                                >
                                                    {tunnel.status}
                                                </Badge>
                                                <span className="font-mono text-[11px] text-muted-foreground">{tunnel.region}</span>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                                                {tunnel.public_urls.length > 0 ? (
                                                    tunnel.public_urls.map((url) => (
                                                        <span
                                                            key={url}
                                                            className="selectable rounded bg-muted px-1.5 py-0.5 text-[11px] text-foreground"
                                                        >
                                                            {url}
                                                        </span>
                                                    ))
                                                ) : (
                                                    <span className="text-[11px] text-muted-foreground">Connecting to edge…</span>
                                                )}
                                                <span className="text-[11px] text-muted-foreground">→ {tunnel.local_target}</span>
                                            </div>

                                            {tunnel.motd && (
                                                <p className="text-[11px] text-muted-foreground">{tunnel.motd}</p>
                                            )}
                                            {tunnel.last_error && (
                                                <p className="text-[11px] text-destructive">{tunnel.last_error}</p>
                                            )}
                                        </div>

                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {primaryUrl && (
                                                <>
                                                    <Button
                                                        variant="outline"
                                                        size="xs"
                                                        onClick={() => void handleCopy(tunnel.id, primaryUrl)}
                                                    >
                                                        {copiedId === tunnel.id ? (
                                                            <Check className="size-3 text-accent" />
                                                        ) : (
                                                            <Copy className="size-3" />
                                                        )}
                                                        {copiedId === tunnel.id ? 'Copied' : 'Copy'}
                                                    </Button>
                                                    {tunnel.kind !== 'tcp' && (
                                                        <>
                                                            <Button
                                                                variant="outline"
                                                                size="xs"
                                                                onClick={() => onShowQr(primaryUrl)}
                                                            >
                                                                <QrCode className="size-3" /> QR
                                                            </Button>
                                                            <Button
                                                                variant="outline"
                                                                size="xs"
                                                                onClick={() => void openExternalUrl(primaryUrl)}
                                                            >
                                                                <ExternalLink className="size-3" /> Open
                                                            </Button>
                                                        </>
                                                    )}
                                                </>
                                            )}
                                            <Button
                                                variant="destructive"
                                                size="xs"
                                                onClick={() => void onStopTunnel(tunnel.id)}
                                            >
                                                <Square className="size-3" /> Stop
                                            </Button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Drag-and-Drop Static Folder Zone */}
            <button
                type="button"
                onClick={() => void handlePickFolder()}
                className={`flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg border-2 border-dashed px-5 py-4 text-left transition-colors ${
                    draggingFolder
                        ? 'border-accent bg-accent/12'
                        : 'border-border bg-card/70 hover:border-accent/60 hover:bg-muted/30'
                }`}
            >
                <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-lg bg-accent/15 text-accent">
                        <FolderUp className="size-4" />
                    </div>
                    <div>
                        <p className="text-xs font-semibold text-foreground">
                            {draggingFolder ? 'Drop folder now to publish immediately' : 'Drag & drop any static folder here'}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            Serves `dist/`, Storybook, or static HTML directly from Telpora’s embedded Range/ETag/SPA server — no external HTTP server required.
                        </p>
                    </div>
                </div>
                <span className="shrink-0 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
                    Browse Folder
                </span>
            </button>

            {/* Auto-Detected Local Services */}
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Detected Local Services</CardTitle>
                        <CardDescription>
                            Scans Laravel Herd / Valet sites, Docker containers, Vite servers, and open localhost dev ports.
                        </CardDescription>
                    </div>
                    <Button variant="outline" size="xs" disabled={scanning} onClick={() => void handleScan()}>
                        <RefreshCw className={`size-3 ${scanning ? 'animate-spin' : ''}`} /> Rescan
                    </Button>
                </CardHeader>
                <CardContent className="p-0">
                    {services.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                            No running local servers found. Start a dev server (e.g. `:3000`, `:5173`, `:8000`, Docker, Herd) and click Rescan.
                        </div>
                    ) : (
                        <div className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0">
                            {services.map((svc) => (
                                <div
                                    key={svc.id}
                                    className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 odd:sm:border-r"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            {svc.protocol === 'tcp' ? (
                                                <Network className="size-3.5 shrink-0 text-amber-500" />
                                            ) : (
                                                <Zap className="size-3.5 shrink-0 text-accent" />
                                            )}
                                            <span className="truncate text-xs font-semibold text-foreground">{svc.name}</span>
                                            <Badge variant="outline" className="font-mono text-[10px] uppercase">
                                                {svc.source}
                                            </Badge>
                                        </div>
                                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                            {svc.target} · {svc.detail}
                                        </p>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                        <Button
                                            variant="ghost"
                                            size="xs"
                                            onClick={() =>
                                                onOpenQuickShare({
                                                    mode: svc.protocol === 'tcp' ? 'tcp' : 'http',
                                                    target: svc.target,
                                                    subdomain: svc.suggested_subdomain ?? '',
                                                })
                                            }
                                        >
                                            Configure
                                        </Button>
                                        <Button
                                            variant="accent"
                                            size="xs"
                                            disabled={sharingServiceId === svc.id}
                                            onClick={() => void handleShare(svc)}
                                        >
                                            {sharingServiceId === svc.id ? 'Starting…' : 'Share'}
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
