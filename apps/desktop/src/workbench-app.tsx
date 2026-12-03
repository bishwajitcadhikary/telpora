import { getCurrentWebview } from '@tauri-apps/api/webview';
import {
    Activity,
    Bell,
    Command,
    Globe,
    Inbox,
    Layers,
    PauseCircle,
    Plus,
    Radio,
    Settings,
    Shield,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { CommandPalette } from '@/components/command-palette';
import { QrModal } from '@/components/qr-modal';
import { QuickShareDialog } from '@/components/quick-share-dialog';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    breakpointsPaused,
    copyToClipboard,
    inspectorList,
    inspectorReplay,
    isTauriRuntime,
    pickFolderDialog,
    servicesDiscover,
    settingsGet,
    subscribeEvent,
    tunnelsList,
    tunnelsStartHttp,
    tunnelsStartStaticFolder,
    tunnelsStartTcp,
    tunnelsStop,
    tunnelsStopAll,
} from '@/lib/tauri';
import { applyTheme, watchSystemTheme, type ThemeMode } from '@/lib/theme';
import type {
    DesktopSettingsResponse,
    DiscoveredService,
    ManagedTunnelSnapshot,
    PausedRequest,
    TrafficEntry,
    WorkbenchViewId,
} from '@/lib/types';
import { AlertsView } from '@/views/alerts-view';
import { InboxView } from '@/views/inbox-view';
import { InspectorView } from '@/views/inspector-view';
import { InterceptView } from '@/views/intercept-view';
import { RegionsView } from '@/views/regions-view';
import { ResourcesView } from '@/views/resources-view';
import { SettingsView } from '@/views/settings-view';
import { StacksView } from '@/views/stacks-view';
import { TunnelsView } from '@/views/tunnels-view';

const DEFAULT_SETTINGS: DesktopSettingsResponse = {
    control_url: 'https://telpora.io',
    default_region: 'auto',
    default_domain: '',
    inspector_port: 4040,
    max_logged_requests: 500,
    has_auth_token: false,
    auth_token_masked: '',
    desktop: {
        auto_install_cli: true,
        launch_at_login: false,
        close_to_tray: true,
        notify_on_5xx: true,
        notify_on_disconnect: true,
        notify_on_inbox_replay: true,
        theme: 'system',
        recent_stack_paths: [],
    },
    app_version: '0.1.0',
};

export function WorkbenchApp() {
    const [activeView, setActiveView] = useState<WorkbenchViewId>('tunnels');
    const [settings, setSettings] = useState<DesktopSettingsResponse>(DEFAULT_SETTINGS);
    const [tunnels, setTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [services, setServices] = useState<DiscoveredService[]>([]);
    const [entries, setEntries] = useState<TrafficEntry[]>([]);
    const [paused, setPaused] = useState<PausedRequest[]>([]);

    const [paletteOpen, setPaletteOpen] = useState(false);
    const [quickShareOpen, setQuickShareOpen] = useState(false);
    const [quickSharePreset, setQuickSharePreset] = useState<{
        mode?: 'http' | 'tcp' | 'static';
        target?: string;
        subdomain?: string;
    }>({});
    const [qrUrl, setQrUrl] = useState<string | null>(null);
    const [draggingFolder, setDraggingFolder] = useState(false);
    const [toast, setToast] = useState<string | null>(null);

    const flash = useCallback((msg: string) => {
        setToast(msg);
        window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
    }, []);

    const refreshInspector = useCallback(async () => {
        const [e, p] = await Promise.all([inspectorList(), breakpointsPaused()]);
        setEntries(e);
        setPaused(p);
    }, []);

    const refreshServices = useCallback(async () => {
        const discovered = await servicesDiscover();
        setServices(discovered);
    }, []);

    const refreshAll = useCallback(async () => {
        const [cfg, t, s, e, p] = await Promise.all([
            settingsGet(),
            tunnelsList(),
            servicesDiscover(),
            inspectorList(),
            breakpointsPaused(),
        ]);
        setSettings(cfg);
        applyTheme(cfg.desktop.theme);
        setTunnels(t);
        setServices(s);
        setEntries(e);
        setPaused(p);
    }, []);

    useEffect(() => {
        void refreshAll();
    }, [refreshAll]);

    useEffect(() => {
        const themeMode: ThemeMode = settings.desktop.theme;
        applyTheme(themeMode);
        return watchSystemTheme(() => themeMode);
    }, [settings.desktop.theme]);

    // Global keyboard shortcut Cmd+K / Cmd+Shift+T inside window + Tauri event bridges
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'k' || (e.shiftKey && e.key.toLowerCase() === 't'))) {
                e.preventDefault();
                setPaletteOpen((open) => !open);
            }
        };
        window.addEventListener('keydown', onKeyDown);

        const unlisteners: (() => void)[] = [];
        void subscribeEvent<ManagedTunnelSnapshot[]>('tunnels://updated', (updated) => {
            setTunnels(updated);
        }).then((u) => unlisteners.push(u));

        void subscribeEvent('inspector://event', () => {
            void refreshInspector();
        }).then((u) => unlisteners.push(u));

        void subscribeEvent<PausedRequest>('inspector://breakpoint-hit', (hit) => {
            setPaused((prev) => [...prev.filter((x) => x.id !== hit.id), hit]);
            flash(`Breakpoint paused: ${hit.method} ${hit.path}`);
        }).then((u) => unlisteners.push(u));

        void subscribeEvent('app://open-command-palette', () => {
            setPaletteOpen(true);
        }).then((u) => unlisteners.push(u));

        if (isTauriRuntime()) {
            void getCurrentWebview()
                .onDragDropEvent((event) => {
                    if (event.payload.type === 'enter' || event.payload.type === 'over') {
                        setDraggingFolder(true);
                    } else if (event.payload.type === 'leave') {
                        setDraggingFolder(false);
                    } else if (event.payload.type === 'drop') {
                        setDraggingFolder(false);
                        const path = event.payload.paths[0];
                        if (path) {
                            void handleShareFolder(path);
                        }
                    }
                })
                .then((u) => unlisteners.push(u));
        }

        return () => {
            window.removeEventListener('keydown', onKeyDown);
            for (const u of unlisteners) u();
        };
    }, [flash, refreshInspector]);

    async function handleShareFolder(folderPath: string) {
        try {
            const started = await tunnelsStartStaticFolder({ folder_path: folderPath, spa: true });
            setTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
            setActiveView('tunnels');
            flash(`Sharing folder ${started.name}`);
        } catch (err) {
            flash(`Folder share error: ${String(err)}`);
        }
    }

    async function handleShareService(svc: DiscoveredService) {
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
            setActiveView('tunnels');
            flash(`Started tunnel for ${svc.name}`);
        } catch (err) {
            flash(String(err));
        }
    }

    async function handleStopTunnel(id: string) {
        await tunnelsStop(id);
        setTunnels((prev) => prev.filter((t) => t.id !== id));
    }

    async function handleStopAll() {
        await tunnelsStopAll();
        setTunnels([]);
        flash('Stopped all active tunnels.');
    }

    const navGroups: {
        title: string;
        items: { id: WorkbenchViewId; label: string; icon: React.ReactNode; badge?: number }[];
    }[] = [
        {
            title: 'Local Runtime',
            items: [
                { id: 'tunnels', label: 'Tunnels', icon: <Radio className="size-3.5" />, badge: tunnels.length },
                { id: 'inspector', label: 'Live Inspector', icon: <Activity className="size-3.5" />, badge: entries.length },
                { id: 'intercept', label: 'Breakpoints & Mocks', icon: <PauseCircle className="size-3.5" />, badge: paused.length },
                { id: 'stacks', label: 'Stacks (TOML)', icon: <Layers className="size-3.5" /> },
            ],
        },
        {
            title: 'Cloud Platform',
            items: [
                { id: 'inbox', label: 'Webhook Inbox', icon: <Inbox className="size-3.5" /> },
                { id: 'resources', label: 'Cloud Resources', icon: <Shield className="size-3.5" /> },
                { id: 'alerts', label: 'Alerts', icon: <Bell className="size-3.5" /> },
                { id: 'regions', label: 'Regions & RTT', icon: <Globe className="size-3.5" /> },
            ],
        },
        {
            title: 'System',
            items: [{ id: 'settings', label: 'Settings & Decoders', icon: <Settings className="size-3.5" /> }],
        },
    ];

    return (
        <div className="flex h-screen w-screen overflow-hidden bg-background/90 text-foreground">
            {/* Native Translucent Sidebar (macOS Vibrancy / Windows Mica) */}
            <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-sidebar backdrop-blur-2xl">
                {/* macOS Traffic Lights Drag Header */}
                <div
                    data-tauri-drag-region
                    className="flex h-11 shrink-0 items-center justify-end gap-2 border-b border-border/60 pr-3 pl-20"
                >
                    <span className="size-2 rounded-full bg-accent shadow-[0_0_8px_var(--brand-signal)]" />
                    <span className="text-xs font-semibold tracking-tight">Telpora</span>
                </div>

                {/* Quick Share & Command Palette Triggers */}
                <div className="space-y-1.5 p-2.5">
                    <Button
                        variant="accent"
                        size="sm"
                        className="w-full justify-start"
                        onClick={() => {
                            setQuickSharePreset({});
                            setQuickShareOpen(true);
                        }}
                    >
                        <Plus className="size-3.5" /> Share Local Service
                    </Button>
                    <button
                        type="button"
                        onClick={() => setPaletteOpen(true)}
                        className="flex w-full cursor-pointer items-center justify-between rounded-md border border-border bg-card/70 px-2.5 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
                    >
                        <span className="flex items-center gap-1.5">
                            <Command className="size-3" /> Quick Command
                        </span>
                        <kbd className="font-mono text-[10px]">⌘K</kbd>
                    </button>
                </div>

                {/* Navigation Groups */}
                <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-1">
                    {navGroups.map((group) => (
                        <div key={group.title} className="space-y-0.5">
                            <p className="px-2 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                                {group.title}
                            </p>
                            {group.items.map((item) => {
                                const active = activeView === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setActiveView(item.id)}
                                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                            active
                                                ? 'bg-accent/15 text-foreground'
                                                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                                        }`}
                                    >
                                        <span className="flex items-center gap-2">
                                            <span className={active ? 'text-accent' : ''}>{item.icon}</span>
                                            <span>{item.label}</span>
                                        </span>
                                        {item.badge != null && item.badge > 0 && (
                                            <Badge
                                                variant={item.id === 'intercept' ? 'warning' : 'secondary'}
                                                className="px-1.5 py-0 font-mono text-[10px]"
                                            >
                                                {item.badge}
                                            </Badge>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    ))}
                </nav>

                {/* Sidebar Status Footer */}
                <div className="border-t border-border/70 px-3 py-2.5 text-[11px]">
                    <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground">
                            {settings.has_auth_token ? 'Cloud Connected' : 'Not Signed In'}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {settings.default_region}
                        </span>
                    </div>
                    {!settings.has_auth_token && (
                        <button
                            type="button"
                            onClick={() => setActiveView('settings')}
                            className="mt-1 cursor-pointer text-[11px] font-medium text-accent hover:underline"
                        >
                            Sign in with Device Flow →
                        </button>
                    )}
                </div>
            </aside>

            {/* Main Content Area */}
            <div className="flex min-w-0 flex-1 flex-col bg-background">
                {/* Top Drag Titlebar */}
                <header
                    data-tauri-drag-region
                    className="flex h-11 shrink-0 items-center justify-between border-b border-border px-5"
                >
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono text-[11px] uppercase">{activeView}</span>
                        {paused.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setActiveView('intercept')}
                                className="cursor-pointer rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300"
                            >
                                {paused.length} request paused in breakpoint →
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        {toast && (
                            <span className="rounded-md border border-accent/30 bg-accent/12 px-2.5 py-1 text-[11px] text-foreground">
                                {toast}
                            </span>
                        )}
                        <span className="font-mono text-[11px] text-muted-foreground">v{settings.app_version}</span>
                    </div>
                </header>

                {/* Active View Workspace */}
                <main className="min-h-0 flex-1 overflow-y-auto p-5">
                    {activeView === 'tunnels' && (
                        <TunnelsView
                            tunnels={tunnels}
                            services={services}
                            draggingFolder={draggingFolder}
                            onOpenQuickShare={(preset) => {
                                setQuickSharePreset(preset ?? {});
                                setQuickShareOpen(true);
                            }}
                            onShareFolder={handleShareFolder}
                            onShareService={handleShareService}
                            onStopTunnel={handleStopTunnel}
                            onStopAll={handleStopAll}
                            onRefreshServices={refreshServices}
                            onShowQr={setQrUrl}
                        />
                    )}
                    {activeView === 'inspector' && (
                        <InspectorView entries={entries} onEntriesChanged={() => void refreshInspector()} />
                    )}
                    {activeView === 'intercept' && (
                        <InterceptView pausedFromEvents={paused} onPausedChanged={setPaused} />
                    )}
                    {activeView === 'inbox' && <InboxView />}
                    {activeView === 'stacks' && (
                        <StacksView
                            recentPaths={settings.desktop.recent_stack_paths}
                            activeTunnels={tunnels}
                            onStackStarted={(started) =>
                                setTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started])
                            }
                        />
                    )}
                    {activeView === 'resources' && <ResourcesView />}
                    {activeView === 'alerts' && <AlertsView />}
                    {activeView === 'regions' && (
                        <RegionsView
                            selectedRegion={settings.default_region}
                            onRegionChanged={(region) => setSettings((s) => ({ ...s, default_region: region }))}
                        />
                    )}
                    {activeView === 'settings' && (
                        <SettingsView settings={settings} entries={entries} onSettingsUpdated={setSettings} />
                    )}
                </main>
            </div>

            {/* Global Modals */}
            <QuickShareDialog
                key={`${quickSharePreset.mode ?? 'http'}-${quickSharePreset.target ?? ''}-${quickShareOpen ? 'open' : 'closed'}`}
                open={quickShareOpen}
                onOpenChange={setQuickShareOpen}
                defaultRegion={settings.default_region}
                initialMode={quickSharePreset.mode ?? 'http'}
                initialTarget={quickSharePreset.target ?? '3000'}
                initialSubdomain={quickSharePreset.subdomain ?? ''}
                onStarted={(started) => {
                    setTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
                    setActiveView('tunnels');
                    flash(`Started ${started.name}`);
                }}
            />

            <CommandPalette
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                tunnels={tunnels}
                services={services}
                entries={entries}
                onNavigate={setActiveView}
                onOpenQuickShare={() => {
                    setQuickSharePreset({});
                    setQuickShareOpen(true);
                }}
                onShareFolder={() => {
                    void pickFolderDialog('Select static folder to publish').then((p) => {
                        if (p) void handleShareFolder(p);
                    });
                }}
                onShareService={(svc) => void handleShareService(svc)}
                onCopyUrl={(url) => {
                    void copyToClipboard(url);
                    flash(`Copied ${url}`);
                }}
                onStopAll={() => void handleStopAll()}
                onReplayEntry={(id) => {
                    void inspectorReplay(id).then(() => {
                        void refreshInspector();
                        setActiveView('inspector');
                        flash('Replayed 5xx request.');
                    });
                }}
            />

            <QrModal url={qrUrl} onClose={() => setQrUrl(null)} />
        </div>
    );
}
