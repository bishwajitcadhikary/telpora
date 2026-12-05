import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
    Check,
    Copy,
    FolderUp,
    LayoutDashboard,
    LogIn,
    Plus,
    QrCode,
    RefreshCw,
    Square,
    Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { QrModal } from '@/components/qr-modal';
import { onDemoModeChange } from '@/lib/demo-mode';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { TelporaMark } from '@telpora/ui/app-shell';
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
    const [authChecked, setAuthChecked] = useState(false);
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const isAuthenticatedRef = useRef(false);
    const [tunnels, setTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [services, setServices] = useState<DiscoveredService[]>([]);
    const [regionBadge, setRegionBadge] = useState<string>('auto');
    const [usageSummary, setUsageSummary] = useState<{ plan: string; usedMb: number; limitMb: number } | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [qrUrl, setQrUrl] = useState<string | null>(null);
    const [draggingFolder, setDraggingFolder] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [sharingFolder, setSharingFolder] = useState(false);
    const [statusNote, setStatusNote] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        let authed = isAuthenticatedRef.current;
        try {
            const cfg = await settingsGet();
            setTheme(cfg.desktop.theme);
            applyTheme(cfg.desktop.theme);
            setRegionBadge(cfg.default_region);
            authed = Boolean(cfg.has_auth_token);
            isAuthenticatedRef.current = authed;
            setIsAuthenticated(authed);
        } catch {
            // Keep prior auth state on transient read error
        } finally {
            setAuthChecked(true);
        }

        if (!authed) {
            setTunnels([]);
            setServices([]);
            setUsageSummary(null);
            setStatusNote(null);
            setDraggingFolder(false);
            return;
        }

        try {
            const [t, s] = await Promise.all([tunnelsList(), servicesDiscover()]);
            setTunnels(t);
            setServices(s);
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
        let unlistenSettings: (() => void) | null = null;
        let unlistenTrayOpened: (() => void) | null = null;
        let unlistenDrop: (() => void) | null = null;

        subscribeEvent<ManagedTunnelSnapshot[]>('tunnels://updated', (updated) => {
            if (isAuthenticatedRef.current) {
                setTunnels(updated);
            }
        }).then((fn) => {
            unlistenTunnels = fn;
        });

        subscribeEvent('settings://updated', () => {
            void refresh();
        }).then((fn) => {
            unlistenSettings = fn;
        });

        subscribeEvent('tray://opened', () => {
            void refresh();
        }).then((fn) => {
            unlistenTrayOpened = fn;
        });

        const handleWindowFocus = () => {
            void refresh();
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                void refresh();
            }
        };
        window.addEventListener('focus', handleWindowFocus);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        const unlistenDemo = onDemoModeChange(() => {
            void refresh();
        });

        if (isTauriRuntime()) {
            getCurrentWebview()
                .onDragDropEvent((event) => {
                    if (!isAuthenticatedRef.current) {
                        setDraggingFolder(false);
                        return;
                    }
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
            unlistenSettings?.();
            unlistenTrayOpened?.();
            unlistenDrop?.();
            unlistenDemo();
            window.removeEventListener('focus', handleWindowFocus);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [refresh]);

    async function handleShareStaticFolder(folderPath: string) {
        setSharingFolder(true);
        setStatusNote(`Sharing ${folderPath.split(/[/\\]/).pop()}…`);
        try {
            const started = await tunnelsStartStaticFolder({ folder_path: folderPath, spa: true });
            setTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
            setStatusNote(`Shared ${started.name}`);
            window.setTimeout(() => setStatusNote(null), 2200);
        } catch (err) {
            setStatusNote(String(err));
        } finally {
            setSharingFolder(false);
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
        <div className="flex h-screen flex-col overflow-hidden rounded-2xl border border-border/60 bg-background text-foreground">
            {/* Tray Header */}
            <div className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-2.5">
                    <TelporaMark className="h-5 w-9" />
                    <span className="text-sm font-semibold tracking-tight">Telpora</span>
                    {isAuthenticated && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {regionBadge}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon-sm" onClick={() => void refresh()} title="Refresh">
                        <RefreshCw className="size-3.5" />
                    </Button>
                    <Button variant="default" size="xs" onClick={() => void windowOpenWorkbench()}>
                        <LayoutDashboard className="size-3" /> Workbench
                    </Button>
                </div>
            </div>

            {!authChecked ? (
                <div className="flex flex-1 items-center justify-center px-4 text-xs text-muted-foreground">
                    Checking session…
                </div>
            ) : !isAuthenticated ? (
                <div className="flex flex-1 flex-col items-center justify-center px-5 pb-6 text-center">
                    <div className="w-full rounded-2xl border border-border/60 bg-card px-5 py-7">
                        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-xl border border-border/60 bg-background">
                            <TelporaMark className="h-6 w-10 text-foreground" />
                        </div>
                        <h2 className="text-sm font-semibold tracking-tight text-foreground">
                            Sign in to Telpora
                        </h2>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                            Connect your account in Workbench to expose local services, manage tunnels, and inspect
                            traffic.
                        </p>
                        <Button
                            variant="default"
                            size="sm"
                            className="mt-5 w-full"
                            onClick={() => void windowOpenWorkbench()}
                        >
                            <LogIn className="size-3.5" /> Sign in in Workbench
                        </Button>
                        <p className="mt-3 text-[11px] text-muted-foreground">
                            Or run <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">telpora login</code> in terminal
                        </p>
                    </div>
                </div>
            ) : (
                <>
                    {/* Body */}
                    <div className="flex-1 space-y-3 overflow-y-auto px-3.5 pb-3">
                {statusNote && (
                    <div className="rounded-xl bg-card px-3 py-2 text-[11px] text-foreground">
                        {statusNote}
                    </div>
                )}

                {/* Active Tunnels */}
                <section className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                        <span className="text-[10.5px] font-semibold tracking-widest text-muted-foreground/70 uppercase">
                            Active Tunnels ({tunnels.length})
                        </span>
                        <button
                            type="button"
                            onClick={() => void windowOpenWorkbench()}
                            className="flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-success hover:opacity-80"
                        >
                            <Plus className="size-3" /> New
                        </button>
                    </div>

                    {tunnels.length === 0 ? (
                        <div className="rounded-2xl bg-card px-4 py-5 text-center text-xs text-muted-foreground">
                            No active tunnels. Expose a local service below or drop a folder.
                        </div>
                    ) : (
                        <div className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-card">
                            {tunnels.map((t) => {
                                const url = t.public_urls[0] ?? t.local_target;
                                return (
                                    <div key={t.id} className="px-3.5 py-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-2">
                                                <span
                                                    className={`size-2 shrink-0 rounded-full border-2 ${
                                                        t.status === 'connected'
                                                            ? 'border-success-solid'
                                                            : t.status === 'error'
                                                              ? 'border-destructive'
                                                              : 'border-warning'
                                                    }`}
                                                />
                                                <span className="truncate text-xs font-medium">{t.name}</span>
                                                <Badge variant="secondary" className="px-1.5 py-0 font-mono text-[9px] uppercase">
                                                    {t.kind}
                                                </Badge>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-0.5">
                                                <Button
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    onClick={() => void handleCopy(t.id, url)}
                                                    title="Copy public URL"
                                                >
                                                    {copiedId === t.id ? (
                                                        <Check className="size-3 text-success" />
                                                    ) : (
                                                        <Copy className="size-3" />
                                                    )}
                                                </Button>
                                                {t.kind !== 'tcp' && t.public_urls[0] && (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-xs"
                                                        onClick={() => setQrUrl(t.public_urls[0])}
                                                        title="QR Code"
                                                    >
                                                        <QrCode className="size-3" />
                                                    </Button>
                                                )}
                                                <Button
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    className="text-destructive hover:bg-destructive/10"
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
                    <span className="px-1 text-[10.5px] font-semibold tracking-widest text-muted-foreground/70 uppercase">
                        Local Services
                    </span>
                    {services.length === 0 ? (
                        <p className="px-1 text-[11px] text-muted-foreground">No listening dev servers detected yet.</p>
                    ) : (
                        <div className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-card">
                            {services.slice(0, 5).map((svc) => (
                                <div
                                    key={svc.id}
                                    className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                                >
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            <Zap className="size-3 shrink-0 text-muted-foreground" />
                                            <span className="truncate text-xs font-medium">{svc.name}</span>
                                        </div>
                                        <p className="truncate font-mono text-[10px] text-muted-foreground">{svc.target}</p>
                                    </div>
                                    <Button
                                        variant="secondary"
                                        size="xs"
                                        disabled={busyId === svc.id}
                                        onClick={() => void handleShareService(svc)}
                                    >
                                        {busyId === svc.id ? '…' : 'Expose'}
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* Drag-and-Drop Static Folder Strip */}
                <button
                    type="button"
                    disabled={sharingFolder}
                    onClick={() => void handlePickFolder()}
                    className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl px-3.5 py-3 text-xs transition-colors disabled:opacity-60 ${
                        draggingFolder
                            ? 'bg-success/15 text-foreground ring-1 ring-success-solid'
                            : 'bg-card text-muted-foreground hover:text-foreground'
                    }`}
                >
                    <FolderUp className="size-4 text-success" />
                    <span>
                        {sharingFolder
                            ? 'Publishing static folder…'
                            : draggingFolder
                              ? 'Release to publish folder live'
                              : 'Drop or pick a static folder'}
                    </span>
                </button>
            </div>

            {/* Footer Quota Strip */}
            <div className="border-t border-border/50 bg-card px-4 py-2.5">
                {usageSummary ? (
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-foreground">{usageSummary.plan} Plan</span>
                            <span className="font-mono text-muted-foreground tabular-nums">
                                {usageSummary.usedMb} MB
                                {usageSummary.limitMb > 0 ? ` / ${usageSummary.limitMb} MB` : ' · Unlimited'}
                            </span>
                        </div>
                        {usageSummary.limitMb > 0 && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-success-solid transition-all" style={{ width: `${quotaPercent}%` }} />
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Connected</span>
                        <button
                            type="button"
                            onClick={() => void windowOpenWorkbench()}
                            className="cursor-pointer font-medium text-success hover:underline"
                        >
                            Open Workbench →
                        </button>
                    </div>
                )}
            </div>

            <QrModal url={qrUrl} onClose={() => setQrUrl(null)} />
                </>
            )}
        </div>
    );
}
