import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
    Check,
    Copy,
    FolderUp,
    LayoutDashboard,
    Plus,
    QrCode,
    RefreshCw,
    Square,
    Zap,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { QrModal } from '@/components/qr-modal';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    cloudUsage,
    copyToClipboard,
    isTauriRuntime,
    pickFolderDialog,
    regionsProbe,
    servicesDiscover,
    settingsGet,
    subscribeEvent,
    tunnelsList,
    tunnelsStartHttp,
    tunnelsStartStaticFolder,
    tunnelsStartTcp,
    tunnelsStop,
    windowOpenWorkbench,
} from '@/lib/tauri';
import { applyTheme, watchSystemTheme, type ThemeMode } from '@/lib/theme';
import type { DiscoveredService, ManagedTunnelSnapshot } from '@/lib/types';

export function TrayApp() {
    const [theme, setTheme] = useState<ThemeMode>('system');
    const [tunnels, setTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [services, setServices] = useState<DiscoveredService[]>([]);
    const [regionBadge, setRegionBadge] = useState<string>('auto');
    const [usageSummary, setUsageSummary] = useState<{ plan: string; usedMb: number; limitMb: number } | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [qrUrl, setQrUrl] = useState<string | null>(null);
    const [draggingFolder, setDraggingFolder] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [statusNote, setStatusNote] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        try {
            const [t, s, cfg] = await Promise.all([tunnelsList(), servicesDiscover(), settingsGet()]);
            setTunnels(t);
            setServices(s);
            setTheme(cfg.desktop.theme);
            applyTheme(cfg.desktop.theme);
            setRegionBadge(cfg.default_region);
        } catch {
            // Keep prior state
        }

        regionsProbe()
            .then((r) => {
                const fastest = r.regions.find((x) => x.rtt_ms != null);
                if (fastest) {
                    setRegionBadge(`${fastest.info.id} · ${fastest.rtt_ms}ms`);
                }
            })
            .catch(() => {});

        cloudUsage()
            .then((u) => {
                const plan = (u.plan as { name?: string } | undefined)?.name ?? 'Free';
                const usedBytes = Number(u.monthly_bandwidth_used ?? 0);
                const limitBytes = Number((u.limits as { monthly_bandwidth_bytes?: number } | undefined)?.monthly_bandwidth_bytes ?? 0);
                setUsageSummary({
                    plan,
                    usedMb: Math.round(usedBytes / (1024 * 1024)),
                    limitMb: limitBytes > 0 ? Math.round(limitBytes / (1024 * 1024)) : 0,
                });
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        applyTheme(theme);
        return watchSystemTheme(() => theme);
    }, [theme]);

    useEffect(() => {
        void refresh();
        let unlistenTunnels: (() => void) | null = null;
        let unlistenDrop: (() => void) | null = null;

        subscribeEvent<ManagedTunnelSnapshot[]>('tunnels://updated', (updated) => {
            setTunnels(updated);
        }).then((fn) => {
            unlistenTunnels = fn;
        });

        if (isTauriRuntime()) {
            getCurrentWebview()
                .onDragDropEvent((event) => {
                    if (event.payload.type === 'enter' || event.payload.type === 'over') {
                        setDraggingFolder(true);
                    } else if (event.payload.type === 'leave') {
                        setDraggingFolder(false);
                    } else if (event.payload.type === 'drop') {
                        setDraggingFolder(false);
                        const path = event.payload.paths[0];
                        if (path) {
                            void handleShareStaticFolder(path);
                        }
                    }
                })
                .then((fn) => {
                    unlistenDrop = fn;
                });
        }

        return () => {
            unlistenTunnels?.();
            unlistenDrop?.();
        };
    }, [refresh]);

    async function handleShareStaticFolder(folderPath: string) {
        setStatusNote(`Sharing ${folderPath.split('/').pop()}…`);
        try {
            const started = await tunnelsStartStaticFolder({ folder_path: folderPath, spa: true });
            setTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
            setStatusNote(null);
        } catch (err) {
            setStatusNote(String(err));
        }
    }

    async function handleShareService(svc: DiscoveredService) {
        setBusyId(svc.id);
        setStatusNote(null);
        try {
            const started =
                svc.protocol === 'tcp'
                    ? await tunnelsStartTcp({ name: svc.name, target: svc.target })
                    : await tunnelsStartHttp({
                          name: svc.name,
                          target: svc.target,
                          subdomain: svc.suggested_subdomain,
                          replay_inbox: true,
                      });
            setTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
        } catch (err) {
            setStatusNote(String(err));
        } finally {
            setBusyId(null);
        }
    }

    async function handleCopy(id: string, url: string) {
        await copyToClipboard(url);
        setCopiedId(id);
        window.setTimeout(() => setCopiedId(null), 1500);
    }

    async function handlePickFolder() {
        const path = await pickFolderDialog('Pick folder to publish');
        if (path) {
            await handleShareStaticFolder(path);
        }
    }

    const quotaPercent =
        usageSummary && usageSummary.limitMb > 0
            ? Math.min(100, Math.round((usageSummary.usedMb / usageSummary.limitMb) * 100))
            : 0;

    return (
        <div className="flex h-screen flex-col overflow-hidden rounded-xl border border-border bg-popover text-foreground backdrop-blur-2xl">
            {/* Tray Header */}
            <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                    <span
                        className={`size-2 rounded-full ${
                            tunnels.some((t) => t.status === 'connected') ? 'bg-accent shadow-[0_0_8px_var(--brand-signal)]' : 'bg-muted-foreground/50'
                        }`}
                    />
                    <span className="text-xs font-semibold tracking-tight">Telpora</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {regionBadge}
                    </span>
                </div>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => void refresh()} title="Refresh">
                        <RefreshCw className="size-3.5" />
                    </Button>
                    <Button variant="accent" size="xs" onClick={() => void windowOpenWorkbench()}>
                        <LayoutDashboard className="size-3" /> Workbench
                    </Button>
                </div>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-3 overflow-y-auto p-3">
                {statusNote && (
                    <div className="rounded-md border border-border bg-muted px-2.5 py-1.5 text-[11px] text-foreground">
                        {statusNote}
                    </div>
                )}

                {/* Active Tunnels */}
                <section className="space-y-1.5">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                            Active Tunnels ({tunnels.length})
                        </span>
                        <button
                            type="button"
                            onClick={() => void windowOpenWorkbench()}
                            className="flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-accent hover:underline"
                        >
                            <Plus className="size-3" /> New
                        </button>
                    </div>

                    {tunnels.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-border bg-card/50 px-3 py-4 text-center text-xs text-muted-foreground">
                            No tunnels running. Share a detected service below or drop a folder.
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {tunnels.map((t) => {
                                const url = t.public_urls[0] ?? t.local_target;
                                return (
                                    <div key={t.id} className="rounded-lg border border-border bg-card/90 p-2.5 shadow-2xs">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-1.5">
                                                <span
                                                    className={`size-1.5 shrink-0 rounded-full ${
                                                        t.status === 'connected'
                                                            ? 'bg-accent'
                                                            : t.status === 'error'
                                                              ? 'bg-destructive'
                                                              : 'bg-amber-500'
                                                    }`}
                                                />
                                                <span className="truncate text-xs font-medium">{t.name}</span>
                                                <Badge variant="outline" className="px-1.5 py-0 font-mono text-[9px] uppercase">
                                                    {t.kind}
                                                </Badge>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-0.5">
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-6"
                                                    onClick={() => void handleCopy(t.id, url)}
                                                    title="Copy public URL"
                                                >
                                                    {copiedId === t.id ? (
                                                        <Check className="size-3 text-accent" />
                                                    ) : (
                                                        <Copy className="size-3" />
                                                    )}
                                                </Button>
                                                {t.kind !== 'tcp' && t.public_urls[0] && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-6"
                                                        onClick={() => setQrUrl(t.public_urls[0])}
                                                        title="QR Code"
                                                    >
                                                        <QrCode className="size-3" />
                                                    </Button>
                                                )}
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="size-6 text-destructive hover:bg-destructive/10"
                                                    onClick={() => void tunnelsStop(t.id)}
                                                    title="Stop tunnel"
                                                >
                                                    <Square className="size-3" />
                                                </Button>
                                            </div>
                                        </div>
                                        <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">{url}</p>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* Detected Local Services */}
                <section className="space-y-1.5">
                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Detected Local Services
                    </span>
                    {services.length === 0 ? (
                        <p className="px-1 text-[11px] text-muted-foreground">No listening dev servers detected yet.</p>
                    ) : (
                        <div className="space-y-1">
                            {services.slice(0, 5).map((svc) => (
                                <div
                                    key={svc.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card/70 px-2.5 py-2"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <Zap className="size-3 shrink-0 text-amber-500" />
                                            <span className="truncate text-xs font-medium">{svc.name}</span>
                                        </div>
                                        <p className="truncate text-[10px] text-muted-foreground">{svc.detail}</p>
                                    </div>
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        disabled={busyId === svc.id}
                                        onClick={() => void handleShareService(svc)}
                                    >
                                        {busyId === svc.id ? '…' : 'Share'}
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* Drag-and-Drop Static Folder Strip */}
                <button
                    type="button"
                    onClick={() => void handlePickFolder()}
                    className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-3 text-xs transition-colors ${
                        draggingFolder
                            ? 'border-accent bg-accent/15 text-foreground'
                            : 'border-border bg-muted/40 text-muted-foreground hover:border-accent/60 hover:text-foreground'
                    }`}
                >
                    <FolderUp className="size-4 text-accent" />
                    <span>{draggingFolder ? 'Release to publish folder live' : 'Drop a folder here or click to share static site'}</span>
                </button>
            </div>

            {/* Footer Quota Strip */}
            <div className="border-t border-border bg-muted/40 px-3.5 py-2">
                {usageSummary ? (
                    <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-foreground">{usageSummary.plan} Plan</span>
                            <span className="font-mono text-muted-foreground tabular-nums">
                                {usageSummary.usedMb} MB
                                {usageSummary.limitMb > 0 ? ` / ${usageSummary.limitMb} MB` : ' (Unlimited)'}
                            </span>
                        </div>
                        {usageSummary.limitMb > 0 && (
                            <div className="h-1 w-full overflow-hidden rounded-full bg-border">
                                <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${quotaPercent}%` }} />
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Not signed in</span>
                        <button
                            type="button"
                            onClick={() => void windowOpenWorkbench()}
                            className="cursor-pointer font-medium text-accent hover:underline"
                        >
                            Sign in →
                        </button>
                    </div>
                )}
            </div>

            <QrModal url={qrUrl} onClose={() => setQrUrl(null)} />
        </div>
    );
}
