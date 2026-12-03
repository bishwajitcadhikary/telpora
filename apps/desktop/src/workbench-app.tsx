import { listen } from '@tauri-apps/api/event';
import { AppShell, type AppShellNavSection } from '@telpora/ui/app-shell';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import {
    Activity,
    Bell,
    Check,
    ChevronsUpDown,
    Command,
    ExternalLink,
    Globe,
    Inbox,
    Layers,
    LogIn,
    LogOut,
    Moon,
    PauseCircle,
    Plus,
    Radio,
    Settings,
    Shield,
    Sun,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { CommandPalette } from '@/components/command-palette';
import { QrModal } from '@/components/qr-modal';
import { QuickShareDialog } from '@/components/quick-share-dialog';
import {
    authLogout,
    authWhoami,
    breakpointsPaused,
    cloudTunnelDisconnect,
    cloudTunnelsList,
    copyToClipboard,
    inspectorList,
    inspectorReplay,
    isTauriRuntime,
    openExternalUrl,
    pickFolderDialog,
    servicesDiscover,
    settingsGet,
    settingsSave,
    tunnelsList,
    tunnelsStartHttp,
    tunnelsStartStaticFolder,
    tunnelsStartTcp,
    tunnelsStop,
    tunnelsStopAll,
} from '@/lib/tauri';
import { applyTheme, type ThemeMode, watchSystemTheme } from '@/lib/theme';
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
    default_domain: 'telpora.test',
    inspector_port: 4040,
    max_logged_requests: 500,
    has_auth_token: false,
    auth_token_masked: '',
    desktop: {
        launch_at_login: false,
        close_to_tray: true,
        auto_install_cli: true,
        notify_on_5xx: true,
        notify_on_disconnect: true,
        notify_on_inbox_replay: true,
        theme: 'system',
        recent_stack_paths: [],
    },
    app_version: '0.1.0',
};

interface AccountProfile {
    userName: string;
    userEmail: string;
    workspaceName: string;
    planName: string;
}

export function WorkbenchApp() {
    const [history, setHistory] = useState<WorkbenchViewId[]>(['tunnels']);
    const [historyIdx, setHistoryIdx] = useState(0);
    const activeView = history[historyIdx] ?? 'tunnels';

    const navigateTo = useCallback(
        (view: WorkbenchViewId) => {
            setHistory((prev) => {
                const cur = prev[historyIdx];
                if (cur === view) return prev;
                const next = [...prev.slice(0, historyIdx + 1), view];
                setHistoryIdx(next.length - 1);
                return next;
            });
        },
        [historyIdx],
    );

    const goBack = useCallback(() => {
        setHistoryIdx((idx) => Math.max(0, idx - 1));
    }, []);

    const goForward = useCallback(() => {
        setHistoryIdx((idx) => Math.min(history.length - 1, idx + 1));
    }, [history.length]);

    const [settings, setSettings] = useState<DesktopSettingsResponse>(DEFAULT_SETTINGS);
    const [profile, setProfile] = useState<AccountProfile | null>(null);
    const [localTunnels, setLocalTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [cloudTunnels, setCloudTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [services, setServices] = useState<DiscoveredService[]>([]);
    const [entries, setEntries] = useState<TrafficEntry[]>([]);
    const [paused, setPaused] = useState<PausedRequest[]>([]);

    const tunnels = useMemo(() => {
        const localUrls = new Set(localTunnels.flatMap((t) => t.public_urls));
        const remoteOnly = cloudTunnels.filter((ct) => !ct.public_urls.some((u) => localUrls.has(u)));
        return [...localTunnels, ...remoteOnly];
    }, [localTunnels, cloudTunnels]);

    const refreshCloudTunnels = useCallback(async (hasToken: boolean) => {
        if (!hasToken) {
            setCloudTunnels([]);
            return;
        }
        try {
            const res = await cloudTunnelsList();
            const rows = Array.isArray(res?.tunnels) ? res.tunnels : [];
            const mapped: ManagedTunnelSnapshot[] = rows
                .map((row) => {
                    const id = String(row.id ?? '');
                    const protocol = String(row.protocol ?? 'http');
                    const publicUrl = String(row.public_url ?? '');
                    const subdomain = row.subdomain ? String(row.subdomain) : '';
                    const localTarget = String(row.local_target ?? '');
                    const region = String(row.region ?? 'default');
                    const connectedAt = row.connected_at ? Date.parse(String(row.connected_at)) : Date.now();
                    return {
                        id: `cloud:${id}`,
                        name: subdomain || localTarget || 'CLI Tunnel',
                        kind: protocol === 'tcp' ? 'cli-tcp' : 'cli',
                        status: 'connected',
                        region,
                        public_urls: publicUrl ? [publicUrl] : [],
                        local_target: localTarget,
                        motd: null,
                        last_error: null,
                        started_at_ms: Number.isFinite(connectedAt) ? connectedAt : Date.now(),
                    };
                })
                .filter((t) => t.id !== 'cloud:');
            setCloudTunnels(mapped);
        } catch {
            // Keep last known cloud tunnels on transient network errors
        }
    }, []);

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
    const [isDark, setIsDark] = useState(true);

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

    const refreshProfile = useCallback(async (hasToken: boolean) => {
        if (!hasToken) {
            setProfile(null);
            return;
        }
        try {
            const w = await authWhoami();
            const user = w?.user as { name?: string; email?: string } | undefined;
            const ws = w?.workspace as { name?: string } | undefined;
            const plan = w?.plan as { name?: string } | undefined;
            setProfile({
                userName: user?.name ?? 'Telpora User',
                userEmail: user?.email ?? '',
                workspaceName: ws?.name ?? 'Personal Workspace',
                planName: plan?.name ?? 'Free',
            });
        } catch {
            setProfile(null);
        }
    }, []);

    const refreshAll = useCallback(async () => {
        const [cfg, t, s, e, p] = await Promise.all([
            settingsGet(),
            tunnelsList(),
            servicesDiscover(),
            inspectorList(),
            breakpointsPaused(),
        ]);
        if (cfg?.desktop) {
            setSettings(cfg);
            applyTheme(cfg.desktop.theme);
            void refreshProfile(cfg.has_auth_token);
            void refreshCloudTunnels(cfg.has_auth_token);
        }
        setLocalTunnels(t);
        setServices(s);
        setEntries(e);
        setPaused(p);
    }, [refreshProfile, refreshCloudTunnels]);

    useEffect(() => {
        void refreshAll();
    }, [refreshAll]);

    useEffect(() => {
        void refreshProfile(settings.has_auth_token);
        void refreshCloudTunnels(settings.has_auth_token);
        if (!settings.has_auth_token) return;
        const timer = window.setInterval(() => {
            void refreshCloudTunnels(true);
        }, 5000);
        return () => window.clearInterval(timer);
    }, [settings.has_auth_token, refreshProfile, refreshCloudTunnels]);

    useEffect(() => {
        const themeMode: ThemeMode = settings?.desktop?.theme ?? 'system';
        applyTheme(themeMode);
        setIsDark(document.documentElement.classList.contains('dark'));
        return watchSystemTheme(() => {
            applyTheme(themeMode);
            setIsDark(document.documentElement.classList.contains('dark'));
            return themeMode;
        });
    }, [settings?.desktop?.theme]);

    const handleToggleTheme = useCallback(async () => {
        const nextTheme: ThemeMode = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
        const nextDesktop = { ...settings.desktop, theme: nextTheme };
        applyTheme(nextTheme);
        setIsDark(nextTheme === 'dark');
        setSettings((prev) => ({ ...prev, desktop: nextDesktop }));
        try {
            const saved = await settingsSave({ desktop: nextDesktop });
            if (saved?.desktop) setSettings(saved);
        } catch {
            // Keep optimistic local toggle in preview mode
        }
    }, [settings.desktop]);

    const handleAccountSignOut = useCallback(async () => {
        try {
            await authLogout();
            const next = await settingsSave({});
            if (next?.desktop) {
                setSettings(next);
            } else {
                setSettings((prev) => ({ ...prev, has_auth_token: false, auth_token_masked: '' }));
            }
            setProfile(null);
            flash('Signed out.');
        } catch (err) {
            flash(String(err));
        }
    }, [flash]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'k' || (e.shiftKey && e.key.toLowerCase() === 't'))) {
                e.preventDefault();
                setPaletteOpen((open) => !open);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    useEffect(() => {
        if (!isTauriRuntime()) return;
        let cancelled = false;
        const unlisteners: (() => void)[] = [];

        async function setupListeners() {
            const l1 = await listen<ManagedTunnelSnapshot[]>('tunnels://updated', (ev) => {
                if (!cancelled) setLocalTunnels(ev.payload);
            });
            const l2 = await listen<unknown>('inspector://event', () => {
                if (!cancelled) void refreshInspector();
            });
            const l3 = await listen<unknown>('inspector://breakpoint-hit', () => {
                if (!cancelled) void refreshInspector();
            });
            const l4 = await listen<string>('telpora:navigate', (ev) => {
                if (!cancelled) navigateTo(ev.payload as WorkbenchViewId);
            });
            const l5 = await listen('app://open-command-palette', () => {
                if (!cancelled) setPaletteOpen(true);
            });
            const l6 = await listen<{ paths?: string[] }>('tauri://drag-drop', (ev) => {
                setDraggingFolder(false);
                const firstPath = ev.payload?.paths?.[0];
                if (firstPath && !cancelled) {
                    void handleShareFolder(firstPath);
                }
            });
            const l7 = await listen('tauri://drag-enter', () => setDraggingFolder(true));
            const l8 = await listen('tauri://drag-leave', () => setDraggingFolder(false));
            unlisteners.push(l1, l2, l3, l4, l5, l6, l7, l8);
        }

        void setupListeners();
        return () => {
            cancelled = true;
            for (const unlisten of unlisteners) unlisten();
        };
    }, [flash, navigateTo, refreshInspector]);

    async function handleShareFolder(folderPath: string) {
        try {
            const started = await tunnelsStartStaticFolder({ folder_path: folderPath, spa: true });
            setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
            navigateTo('tunnels');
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
            setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
            navigateTo('tunnels');
            flash(`Started tunnel for ${svc.name}`);
        } catch (err) {
            flash(String(err));
        }
    }

    async function handleStopTunnel(id: string) {
        if (id.startsWith('cloud:')) {
            const remoteId = id.slice('cloud:'.length);
            try {
                await cloudTunnelDisconnect(remoteId);
                setCloudTunnels((prev) => prev.filter((t) => t.id !== id));
                flash('Disconnected CLI tunnel.');
            } catch (err) {
                flash(`Disconnect error: ${String(err)}`);
            }
            return;
        }
        await tunnelsStop(id);
        setLocalTunnels((prev) => prev.filter((t) => t.id !== id));
    }

    async function handleStopAll() {
        await tunnelsStopAll();
        setLocalTunnels([]);
        if (cloudTunnels.length > 0) {
            await Promise.allSettled(cloudTunnels.map((t) => cloudTunnelDisconnect(t.id.slice('cloud:'.length))));
            setCloudTunnels([]);
        }
        flash('Stopped all active tunnels.');
    }

    const displayName = profile?.workspaceName ?? (settings.has_auth_token ? 'Telpora Workspace' : 'Local Runtime');
    const displaySub =
        profile?.userEmail || (settings.has_auth_token ? `${settings.default_region} · Connected` : 'Sign in to sync cloud');
    const initials = (profile?.userName ?? displayName)
        .split(' ')
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

    const sections: AppShellNavSection[] = [
        {
            items: [
                { id: 'tunnels', label: 'Tunnels', icon: <Radio />, badge: tunnels.length, active: activeView === 'tunnels', onSelect: () => navigateTo('tunnels') },
                { id: 'inspector', label: 'Inspector', icon: <Activity />, badge: entries.length, active: activeView === 'inspector', onSelect: () => navigateTo('inspector') },
                { id: 'intercept', label: 'Intercept', icon: <PauseCircle />, badge: paused.length, active: activeView === 'intercept', onSelect: () => navigateTo('intercept') },
                { id: 'stacks', label: 'Stacks', icon: <Layers />, active: activeView === 'stacks', onSelect: () => navigateTo('stacks') },
            ],
        },
        {
            title: 'Infrastructure',
            items: [
                { id: 'inbox', label: 'Inbox', icon: <Inbox />, active: activeView === 'inbox', onSelect: () => navigateTo('inbox') },
                { id: 'resources', label: 'Resources', icon: <Shield />, active: activeView === 'resources', onSelect: () => navigateTo('resources') },
                { id: 'alerts', label: 'Alerts', icon: <Bell />, active: activeView === 'alerts', onSelect: () => navigateTo('alerts') },
                { id: 'regions', label: 'Regions', icon: <Globe />, active: activeView === 'regions', onSelect: () => navigateTo('regions') },
            ],
        },
        {
            title: 'Settings',
            items: [
                { id: 'settings', label: 'Settings', icon: <Settings />, active: activeView === 'settings', onSelect: () => navigateTo('settings') },
            ],
        },
    ];

    return (
        <>
            <AppShell
                desktopTitlebar
                brandName="Telpora"
                onBrandClick={() => navigateTo('tunnels')}
                sections={sections}
                canGoBack={historyIdx > 0}
                canGoForward={historyIdx < history.length - 1}
                onGoBack={goBack}
                onGoForward={goForward}
                isDark={isDark}
                onToggleTheme={() => void handleToggleTheme()}
                titlebarEnd={
                    <div className="flex items-center gap-2">
                        {paused.length > 0 && (
                            <button
                                type="button"
                                onClick={() => navigateTo('intercept')}
                                className="rounded-full bg-warning/15 px-2.5 py-0.5 text-[11px] font-medium text-warning transition-colors hover:bg-warning/25"
                            >
                                {paused.length} paused
                            </button>
                        )}
                        {toast && (
                            <span className="rounded-full bg-card px-3 py-1 text-[11px] font-medium text-foreground">
                                {toast}
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={() => setPaletteOpen(true)}
                            title="Quick Command (⌘K)"
                            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                        >
                            <Command className="size-3" />
                            <span className="font-mono text-[10px]">⌘K</span>
                        </button>
                    </div>
                }
                cta={(collapsed) => (
                    <Button
                        variant="accent"
                        title={collapsed ? 'New Tunnel' : undefined}
                        aria-label="New Tunnel"
                        className={`h-10 justify-center rounded-xl text-[13.5px] ${collapsed ? 'w-11 px-0' : 'w-full gap-2'}`}
                        onClick={() => {
                            setQuickSharePreset({});
                            setQuickShareOpen(true);
                        }}
                    >
                        <Plus className="size-4 shrink-0" />
                        {!collapsed && <span>New Tunnel</span>}
                    </Button>
                )}
                accountSection={(collapsed) => (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <button
                                    type="button"
                                    title={collapsed ? displayName : undefined}
                                    className={`group flex items-center rounded-xl py-1.5 text-left transition-colors hover:bg-foreground/[0.06] ${
                                        collapsed ? 'justify-center px-1.5' : 'w-full gap-2.5 px-2'
                                    }`}
                                >
                                    <span className="relative flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08] text-xs font-semibold text-foreground">
                                        {initials}
                                        {settings.has_auth_token && (
                                            <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card bg-success-solid" />
                                        )}
                                    </span>
                                    {!collapsed && (
                                        <>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[13px] font-medium leading-tight text-foreground">
                                                    {displayName}
                                                </span>
                                                <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                                                    {displaySub}
                                                </span>
                                            </span>
                                            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                                        </>
                                    )}
                                </button>
                            }
                        />
                        <DropdownMenuContent
                            align="start"
                            side={collapsed ? 'right' : 'top'}
                            sideOffset={8}
                            className="w-64"
                        >
                            <DropdownMenuGroup>
                                <DropdownMenuLabel className="py-2">
                                    <div className="flex items-center gap-2.5">
                                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08] text-xs font-semibold text-foreground">
                                            {initials}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5">
                                                <span className="truncate text-[13px] font-semibold text-foreground">
                                                    {profile?.userName ?? displayName}
                                                </span>
                                                {profile?.planName && (
                                                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                                        {profile.planName}
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="truncate font-mono text-[11px] font-normal text-muted-foreground">
                                                {profile?.userEmail || settings.control_url}
                                            </p>
                                        </div>
                                        {settings.has_auth_token && <Check className="size-3.5 shrink-0 text-success" />}
                                    </div>
                                </DropdownMenuLabel>
                            </DropdownMenuGroup>

                            <DropdownMenuSeparator />

                            <DropdownMenuItem onClick={() => navigateTo('settings')}>
                                <Settings className="size-4" />
                                <span>Account &amp; Settings</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => navigateTo('resources')}>
                                <Shield className="size-4" />
                                <span>Cloud Resources</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => navigateTo('regions')}>
                                <Globe className="size-4" />
                                <span className="flex-1">Edge Region</span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                    {settings.default_region}
                                </span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void handleToggleTheme()}>
                                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
                                <span>{isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void openExternalUrl(settings.control_url)}>
                                <ExternalLink className="size-4" />
                                <span>Open Web Console</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator />

                            {settings.has_auth_token ? (
                                <DropdownMenuItem variant="destructive" onClick={() => void handleAccountSignOut()}>
                                    <LogOut className="size-4" />
                                    <span>Sign out</span>
                                </DropdownMenuItem>
                            ) : (
                                <DropdownMenuItem onClick={() => navigateTo('settings')}>
                                    <LogIn className="size-4" />
                                    <span>Sign in via Browser…</span>
                                </DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            >
                {activeView === 'tunnels' && (
                    <TunnelsView
                        tunnels={tunnels}
                        services={services}
                        defaultRegion={settings.default_region}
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
                            setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started])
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
            </AppShell>

            <QuickShareDialog
                key={`${quickSharePreset.mode ?? 'http'}-${quickSharePreset.target ?? ''}-${quickShareOpen ? 'open' : 'closed'}`}
                open={quickShareOpen}
                onOpenChange={setQuickShareOpen}
                defaultRegion={settings.default_region}
                initialMode={quickSharePreset.mode ?? 'http'}
                initialTarget={quickSharePreset.target ?? '3000'}
                initialSubdomain={quickSharePreset.subdomain ?? ''}
                onStarted={(started) => {
                    setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
                    navigateTo('tunnels');
                    flash(`Started ${started.name}`);
                }}
            />

            <CommandPalette
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                tunnels={tunnels}
                services={services}
                entries={entries}
                onNavigate={navigateTo}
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
                        navigateTo('inspector');
                        flash('Replayed 5xx request.');
                    });
                }}
            />

            <QrModal url={qrUrl} onClose={() => setQrUrl(null)} />
        </>
    );
}
