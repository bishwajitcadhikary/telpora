import { listen } from '@tauri-apps/api/event';
import { appConfig } from '@telpora/shared/config';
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
    Download,
    ExternalLink,
    FlaskConical,
    FolderOpen,
    Globe,
    Inbox,
    Layers,
    LayoutDashboard,
    LogIn,
    LogOut,
    Megaphone,
    Moon,
    PauseCircle,
    Plus,
    Radio,
    RotateCcw,
    Settings,
    Shield,
    Sun,
    X,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { CommandPalette } from '@/components/command-palette';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
    type NotificationAction,
    NotificationBell,
    type NotificationItem,
} from '@/components/notification-center';
import { OnboardingWizard, type WizardStepId } from '@/components/onboarding-wizard';
import { QrModal } from '@/components/qr-modal';
import { QuickShareDialog, type QuickSharePreset } from '@/components/quick-share-dialog';
import { SonnerToaster } from '@/components/sonner-toaster';
import {
    appCheckUpdate,
    authLogout,
    authWhoami,
    breakpointsPaused,
    cloudAnnouncementsList,
    cloudTunnelDisconnect,
    cloudTunnelsList,
    copyToClipboard,
    inspectorList,
    inspectorPausedCaptures,
    inspectorReplay,
    inspectorSetCapturePaused,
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
import { DEMO_MODE_AVAILABLE, isDemoMode, onDemoModeChange, resetDemoData, setDemoMode } from '@/lib/demo-mode';
import { applyTheme, type ThemeMode, watchSystemTheme } from '@/lib/theme';
import {
    entryMatchesTunnel,
    findTunnelByScopeOrName,
    getTunnelScopeKey,
    pausedMatchesTunnel,
} from '@/lib/tunnel-scope';
import type {
    AppNotificationPayload,
    CloudAnnouncement,
    DesktopSettingsResponse,
    DiscoveredService,
    ManagedTunnelSnapshot,
    PausedRequest,
    StartStaticFolderRequest,
    TrafficEntry,
    TunnelDetailTab,
    UpdateCheckResult,
    WorkbenchViewId,
} from '@/lib/types';
import { AlertsView } from '@/views/alerts-view';
import { InboxView } from '@/views/inbox-view';
import { InspectorView } from '@/views/inspector-view';
import { InterceptView } from '@/views/intercept-view';
import { OverviewView } from '@/views/overview-view';
import { RegionsView } from '@/views/regions-view';
import { ResourcesView } from '@/views/resources-view';
import { SettingsView } from '@/views/settings-view';
import { StacksView } from '@/views/stacks-view';
import { TunnelDetailView } from '@/views/tunnel-detail-view';
import { type PendingTunnelStart, TunnelsView } from '@/views/tunnels-view';

const DEFAULT_SETTINGS: DesktopSettingsResponse = {
    control_url: appConfig.consoleUrl,
    default_region: appConfig.defaultRegion,
    default_domain: 'telpora.test',
    inspector_port: appConfig.inspectorPort,
    max_logged_requests: appConfig.maxLoggedRequests,
    has_auth_token: false,
    auth_token_masked: '',
    desktop: {
        launch_at_login: false,
        close_to_tray: true,
        auto_install_cli: true,
        notify_on_5xx: true,
        notify_on_disconnect: true,
        notify_on_inbox_replay: true,
        os_notifications: true,
        theme: 'system',
        onboarding_completed: true,
        recent_stack_paths: [],
        recent_static_folders: [],
    },
    app_version: '0.1.0',
};

interface AccountProfile {
    userName: string;
    userEmail: string;
    emailVerified: boolean;
    workspaceName: string;
    planName: string;
}

const DISMISSED_ANNOUNCEMENTS_KEY = 'telpora.dismissed_announcements';

function loadDismissedAnnouncementIds(): Set<number> {
    try {
        const raw = window.localStorage.getItem(DISMISSED_ANNOUNCEMENTS_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return new Set(parsed.map(Number).filter(Number.isFinite));
        }
    } catch {
        // ignore
    }
    return new Set();
}

type NavTransitionMode = 'fade' | 'forward' | 'back';

const VIEW_TRANSITION_VARIANTS = {
    enter: (mode: NavTransitionMode) =>
        mode === 'forward'
            ? { opacity: 0, x: 14, y: 0 }
            : mode === 'back'
              ? { opacity: 0, x: -14, y: 0 }
              : { opacity: 0, x: 0, y: 6 },
    center: { opacity: 1, x: 0, y: 0 },
    exit: (mode: NavTransitionMode) =>
        mode === 'forward'
            ? { opacity: 0, x: -10, y: 0 }
            : mode === 'back'
              ? { opacity: 0, x: 10, y: 0 }
              : { opacity: 0, x: 0, y: -4 },
};

export function WorkbenchApp() {
    const [history, setHistory] = useState<WorkbenchViewId[]>(['overview']);
    const [historyIdx, setHistoryIdx] = useState(0);
    const [navTransition, setNavTransition] = useState<NavTransitionMode>('fade');
    const activeView = history[historyIdx] ?? 'overview';

    const navigateTo = useCallback(
        (view: WorkbenchViewId) => {
            setNavTransition(view === 'tunnel-detail' ? 'forward' : 'fade');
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
        setNavTransition('back');
        setHistoryIdx((idx) => Math.max(0, idx - 1));
    }, []);

    const goForward = useCallback(() => {
        setNavTransition('forward');
        setHistoryIdx((idx) => Math.min(history.length - 1, idx + 1));
    }, [history.length]);

    const [consoleEpoch, setConsoleEpoch] = useState(0);
    const [demoMode, setDemoModeState] = useState<boolean>(() => isDemoMode());
    const [settings, setSettings] = useState<DesktopSettingsResponse>(DEFAULT_SETTINGS);
    const [profile, setProfile] = useState<AccountProfile | null>(null);
    const [announcements, setAnnouncements] = useState<CloudAnnouncement[]>([]);
    const [dismissedAnnouncementIds, setDismissedAnnouncementIds] = useState<Set<number>>(() =>
        loadDismissedAnnouncementIds(),
    );
    const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
    const [dismissedUpdateBanner, setDismissedUpdateBanner] = useState(false);
    const [localTunnels, setLocalTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [cloudTunnels, setCloudTunnels] = useState<ManagedTunnelSnapshot[]>([]);
    const [pendingStarts, setPendingStarts] = useState<PendingTunnelStart[]>([]);
    const [services, setServices] = useState<DiscoveredService[]>([]);
    const [entries, setEntries] = useState<TrafficEntry[]>([]);
    const [paused, setPaused] = useState<PausedRequest[]>([]);
    const [pausedCaptureScopes, setPausedCaptureScopes] = useState<Set<string>>(() => new Set());
    const [selectedTunnelId, setSelectedTunnelId] = useState<string | null>(null);
    const [tunnelDetailTab, setTunnelDetailTab] = useState<TunnelDetailTab>('inspector');
    const [focusEntryId, setFocusEntryId] = useState<string | null>(null);

    // Rich In-App Actionable Notification Center (history in Bell + live toasts via Sonner)
    const [notifications, setNotifications] = useState<NotificationItem[]>([]);

    // Modals & danger confirmations
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [quickShareOpen, setQuickShareOpen] = useState(false);
    const [quickSharePreset, setQuickSharePreset] = useState<QuickSharePreset>({});
    const [qrUrl, setQrUrl] = useState<string | null>(null);
    const [draggingFolder, setDraggingFolder] = useState(false);
    const [isDark, setIsDark] = useState(true);
    const [confirmSignOutOpen, setConfirmSignOutOpen] = useState(false);
    const [signingOut, setSigningOut] = useState(false);
    const [confirmStopAllOpen, setConfirmStopAllOpen] = useState(false);
    const [stoppingAll, setStoppingAll] = useState(false);
    const [wizardStep, setWizardStep] = useState<WizardStepId | null>(null);
    const [wizardDismissable, setWizardDismissable] = useState(false);
    const bootWizardCheckedRef = useRef(false);

    const pushNotification = useCallback(
        (input: {
            severity?: NotificationItem['severity'];
            title: string;
            body?: string;
            actions?: NotificationAction[];
            durationMs?: number;
        }) => {
            const id = `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            const severity = input.severity ?? 'info';
            const item: NotificationItem = {
                id,
                severity,
                title: input.title,
                body: input.body,
                createdAt: Date.now(),
                read: false,
                visibleToast: false,
                actions: input.actions,
            };
            setNotifications((prev) => [item, ...prev].slice(0, 40));

            const duration =
                input.durationMs ?? (severity === 'error' || severity === 'warning' ? 8000 : 4500);
            const primaryAction = input.actions?.[input.actions.length - 1];
            const secondaryAction = input.actions && input.actions.length > 1 ? input.actions[0] : undefined;

            const opts = {
                id,
                description: input.body,
                duration,
                action: primaryAction
                    ? {
                          label: primaryAction.label,
                          onClick: () => void primaryAction.run(),
                      }
                    : undefined,
                cancel: secondaryAction
                    ? {
                          label: secondaryAction.label,
                          onClick: () => void secondaryAction.run(),
                      }
                    : undefined,
            };

            if (severity === 'success') toast.success(input.title, opts);
            else if (severity === 'error') toast.error(input.title, opts);
            else if (severity === 'warning') toast.warning(input.title, opts);
            else toast.info(input.title, opts);

            return id;
        },
        [],
    );

    const tunnels = useMemo(() => {
        const localUrls = new Set(localTunnels.flatMap((t) => t.public_urls));
        const remoteOnly = cloudTunnels.filter((ct) => !ct.public_urls.some((u) => localUrls.has(u)));
        return [...localTunnels, ...remoteOnly];
    }, [localTunnels, cloudTunnels]);

    const tunnelsRef = useRef<ManagedTunnelSnapshot[]>(tunnels);
    useEffect(() => {
        tunnelsRef.current = tunnels;
    }, [tunnels]);

    const selectedTunnel = useMemo(
        () => tunnels.find((t) => t.id === selectedTunnelId) ?? null,
        [selectedTunnelId, tunnels],
    );

    const openTunnelDetail = useCallback(
        (tunnelId: string, initialTab?: TunnelDetailTab) => {
            const target = tunnelsRef.current.find((t) => t.id === tunnelId);
            setSelectedTunnelId(tunnelId);
            if (initialTab) {
                setTunnelDetailTab(initialTab);
            } else if (target && (target.kind === 'tcp' || target.kind === 'cli-tcp' || target.id.startsWith('cloud:'))) {
                setTunnelDetailTab('overview');
            } else {
                setTunnelDetailTab('inspector');
            }
            navigateTo('tunnel-detail');
        },
        [navigateTo],
    );

    // If the currently viewed tunnel stops externally, fall back cleanly to Tunnels list
    useEffect(() => {
        if (activeView === 'tunnel-detail' && selectedTunnelId && !selectedTunnel) {
            navigateTo('tunnels');
        }
    }, [activeView, navigateTo, selectedTunnel, selectedTunnelId]);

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

    const refreshInspector = useCallback(async () => {
        const [e, p, pausedScopes] = await Promise.all([
            inspectorList(),
            breakpointsPaused(),
            inspectorPausedCaptures().catch(() => [] as string[]),
        ]);
        setEntries(e);
        setPaused(p);
        setPausedCaptureScopes(new Set(pausedScopes));
    }, []);

    const handleToggleCapturePaused = useCallback(async (scopeKey: string, nextPaused: boolean) => {
        const scopes = await inspectorSetCapturePaused(scopeKey, nextPaused);
        setPausedCaptureScopes(new Set(scopes));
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
            const user = w?.user as { name?: string; email?: string; email_verified?: boolean } | undefined;
            const ws = w?.workspace as { name?: string } | undefined;
            const plan = w?.plan as { name?: string } | undefined;
            setProfile({
                userName: user?.name ?? 'Telpora User',
                userEmail: user?.email ?? '',
                emailVerified: user?.email_verified !== false,
                workspaceName: ws?.name ?? 'Personal Workspace',
                planName: plan?.name ?? 'Free',
            });
        } catch {
            setProfile(null);
        }
    }, []);

    const refreshAll = useCallback(async () => {
        const [cfg, t, s, e, p, pausedScopes] = await Promise.all([
            settingsGet(),
            tunnelsList(),
            servicesDiscover(),
            inspectorList(),
            breakpointsPaused(),
            inspectorPausedCaptures().catch(() => [] as string[]),
        ]);
        if (cfg?.desktop) {
            setSettings(cfg);
            applyTheme(cfg.desktop.theme);
            void refreshProfile(cfg.has_auth_token);
            void refreshCloudTunnels(cfg.has_auth_token);
            if (!bootWizardCheckedRef.current) {
                bootWizardCheckedRef.current = true;
                if (!cfg.has_auth_token) {
                    setWizardDismissable(false);
                    setWizardStep(cfg.desktop.onboarding_completed ? 'connect' : 'welcome');
                }
            }
        }
        setLocalTunnels(t);
        setServices(s);
        setEntries(e);
        setPaused(p);
        setPausedCaptureScopes(new Set(pausedScopes));
    }, [refreshProfile, refreshCloudTunnels]);

    useEffect(() => {
        void refreshAll();
    }, [refreshAll, demoMode]);

    // Fetch active Console announcements & check for client updates quietly
    useEffect(() => {
        let cancelled = false;
        cloudAnnouncementsList()
            .then((res) => {
                if (!cancelled && Array.isArray(res?.announcements)) {
                    setAnnouncements(res.announcements);
                }
            })
            .catch(() => {
                if (!cancelled) setAnnouncements([]);
            });
        appCheckUpdate()
            .then((res) => {
                if (!cancelled && res?.latest) {
                    setUpdateInfo(res);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [consoleEpoch, demoMode, settings.control_url, settings.has_auth_token]);

    const dismissAnnouncement = useCallback((id: number) => {
        setDismissedAnnouncementIds((prev) => {
            const next = new Set(prev);
            next.add(id);
            try {
                window.localStorage.setItem(DISMISSED_ANNOUNCEMENTS_KEY, JSON.stringify(Array.from(next)));
            } catch {
                // ignore
            }
            return next;
        });
    }, []);

    useEffect(() => {
        return onDemoModeChange((enabled) => {
            setDemoModeState(enabled);
            setSelectedTunnelId(null);
            setPendingStarts([]);
            setConsoleEpoch((e) => e + 1);
            if (activeView === 'tunnel-detail') {
                navigateTo('tunnels');
            }
        });
    }, [activeView, navigateTo]);

    const handleToggleDemoMode = useCallback(
        (enabled: boolean) => {
            setDemoMode(enabled);
            pushNotification({
                severity: 'info',
                title: enabled ? 'Demo Mode enabled' : 'Exited Demo Mode',
                body: enabled
                    ? 'Showing isolated sample data across all views. Your real daemon and tunnels are untouched.'
                    : 'Switched back to live Telpora runtime.',
                durationMs: 4000,
            });
        },
        [pushNotification],
    );

    const handleResetDemoData = useCallback(() => {
        resetDemoData();
        setSelectedTunnelId(null);
        setConsoleEpoch((e) => e + 1);
        void refreshAll();
        pushNotification({
            severity: 'success',
            title: 'Demo data reset',
            body: 'Restored all demo tunnels, traffic, rules, inbox deliveries, and cloud resources.',
            durationMs: 3000,
        });
    }, [pushNotification, refreshAll]);

    useEffect(() => {
        void refreshProfile(settings.has_auth_token);
        void refreshCloudTunnels(settings.has_auth_token);
        if (!settings.has_auth_token) return;
        const timer = window.setInterval(() => {
            void refreshCloudTunnels(true);
        }, 5000);
        return () => window.clearInterval(timer);
    }, [settings.has_auth_token, settings.control_url, refreshProfile, refreshCloudTunnels]);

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
        setSigningOut(true);
        try {
            await authLogout();
            const next = await settingsSave({});
            if (next?.desktop) {
                setSettings(next);
            } else {
                setSettings((prev) => ({ ...prev, has_auth_token: false, auth_token_masked: '' }));
            }
            setProfile(null);
            setCloudTunnels([]);
            setLocalTunnels([]);
            setConsoleEpoch((e) => e + 1);
            setConfirmSignOutOpen(false);
            setWizardDismissable(false);
            setWizardStep('connect');
            pushNotification({ severity: 'info', title: 'Signed out', body: 'Credentials cleared and active tunnels stopped.' });
        } catch (err) {
            pushNotification({ severity: 'error', title: 'Sign out failed', body: String(err) });
        } finally {
            setSigningOut(false);
        }
    }, [pushNotification]);

    const notifyTunnelStarted = useCallback(
        (started: ManagedTunnelSnapshot) => {
            const url = started.public_urls[0];
            const actions: NotificationAction[] = [
                {
                    label: 'Inspect',
                    variant: 'secondary',
                    run: () => openTunnelDetail(started.id),
                },
            ];
            if (url) {
                actions.push(
                    {
                        label: 'Copy URL',
                        variant: 'secondary',
                        run: async () => {
                            await copyToClipboard(url);
                            pushNotification({ severity: 'success', title: 'Copied URL', body: url, durationMs: 2500 });
                        },
                    },
                    {
                        label: 'Open',
                        variant: 'default',
                        run: () => openExternalUrl(url),
                    },
                );
            }
            pushNotification({
                severity: 'success',
                title: `Tunnel active: ${started.name}`,
                body: url || started.local_target,
                actions,
            });
        },
        [openTunnelDetail, pushNotification],
    );

    const handleShareFolder = useCallback(
        async (input: string | StartStaticFolderRequest) => {
            const req: StartStaticFolderRequest =
                typeof input === 'string' ? { folder_path: input, spa: true } : input;
            const folderName = req.name || req.folder_path.split(/[/\\]/).filter(Boolean).pop() || 'Static Folder';
            const pendingId = `pending-static-${Date.now()}`;

            setPendingStarts((prev) => [
                ...prev,
                { id: pendingId, label: folderName, target: req.folder_path, kind: 'static' },
            ]);
            navigateTo('tunnels');

            try {
                const started = await tunnelsStartStaticFolder(req);
                setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
                // Refresh settings so remembered recent_static_folders stays in sync immediately
                settingsGet()
                    .then((cfg) => {
                        if (cfg?.desktop) setSettings(cfg);
                    })
                    .catch(() => {});
                notifyTunnelStarted(started);
            } catch (err) {
                pushNotification({
                    severity: 'error',
                    title: `Failed sharing ${folderName}`,
                    body: String(err),
                });
            } finally {
                setPendingStarts((prev) => prev.filter((p) => p.id !== pendingId));
            }
        },
        [navigateTo, notifyTunnelStarted, pushNotification],
    );

    const handleRemoveSavedFolder = useCallback(
        async (path: string) => {
            const current = settings.desktop.recent_static_folders ?? [];
            const nextFolders = current.filter((f) => f.path !== path);
            const nextDesktop = { ...settings.desktop, recent_static_folders: nextFolders };
            setSettings((prev) => ({ ...prev, desktop: nextDesktop }));
            try {
                const saved = await settingsSave({ desktop: nextDesktop });
                if (saved?.desktop) setSettings(saved);
            } catch (err) {
                pushNotification({ severity: 'error', title: 'Could not remove folder', body: String(err) });
            }
        },
        [pushNotification, settings.desktop],
    );

    const handleShareService = useCallback(
        async (svc: DiscoveredService) => {
            const pendingId = `pending-svc-${svc.id}-${Date.now()}`;
            setPendingStarts((prev) => [
                ...prev,
                { id: pendingId, label: svc.name, target: svc.target, kind: svc.protocol },
            ]);
            navigateTo('tunnels');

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
                notifyTunnelStarted(started);
            } catch (err) {
                pushNotification({
                    severity: 'error',
                    title: `Could not expose ${svc.name}`,
                    body: String(err),
                });
            } finally {
                setPendingStarts((prev) => prev.filter((p) => p.id !== pendingId));
            }
        },
        [navigateTo, notifyTunnelStarted, pushNotification],
    );

    const handleStopTunnel = useCallback(
        async (id: string) => {
            if (id.startsWith('cloud:')) {
                const remoteId = id.slice('cloud:'.length);
                try {
                    await cloudTunnelDisconnect(remoteId);
                    setCloudTunnels((prev) => prev.filter((t) => t.id !== id));
                    pushNotification({ severity: 'info', title: 'Disconnected CLI tunnel' });
                } catch (err) {
                    pushNotification({ severity: 'error', title: 'Disconnect error', body: String(err) });
                }
                return;
            }
            await tunnelsStop(id);
            setLocalTunnels((prev) => prev.filter((t) => t.id !== id));
            pushNotification({ severity: 'info', title: 'Tunnel stopped', durationMs: 3000 });
        },
        [pushNotification],
    );

    const handleStopAll = useCallback(async () => {
        setStoppingAll(true);
        try {
            await tunnelsStopAll();
            setLocalTunnels([]);
            if (cloudTunnels.length > 0) {
                await Promise.allSettled(cloudTunnels.map((t) => cloudTunnelDisconnect(t.id.slice('cloud:'.length))));
                setCloudTunnels([]);
            }
            setConfirmStopAllOpen(false);
            pushNotification({ severity: 'info', title: 'Stopped all active tunnels' });
        } finally {
            setStoppingAll(false);
        }
    }, [cloudTunnels, pushNotification]);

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
        if (!isTauriRuntime() || demoMode) return;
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
            const l9 = await listen('settings://updated', () => {
                if (!cancelled) {
                    settingsGet()
                        .then((cfg) => {
                            if (cfg?.desktop) setSettings(cfg);
                        })
                        .catch(() => {});
                }
            });
            const l10 = await listen<AppNotificationPayload>('app://notification', (ev) => {
                if (cancelled) return;
                const payload = ev.payload;
                const actions: NotificationAction[] = [];

                if (payload.kind === 'breakpoint') {
                    actions.push({
                        label: 'Inspect & Mutate',
                        variant: 'default',
                        run: () => {
                            const matched = findTunnelByScopeOrName(tunnelsRef.current, {
                                scopeKey: payload.scope_key,
                                tunnelName: payload.tunnel_name,
                            });
                            if (matched) {
                                openTunnelDetail(matched.id, 'intercept');
                            } else {
                                navigateTo('intercept');
                            }
                        },
                    });
                } else if (payload.kind === 'http_5xx' && payload.entry_id) {
                    const entryId = payload.entry_id;
                    const matched = findTunnelByScopeOrName(tunnelsRef.current, {
                        scopeKey: payload.scope_key,
                        tunnelName: payload.tunnel_name,
                    });
                    actions.push({
                        label: 'Inspect',
                        variant: 'secondary',
                        run: () => {
                            setFocusEntryId(entryId);
                            if (matched) {
                                openTunnelDetail(matched.id, 'inspector');
                            } else {
                                navigateTo('inspector');
                            }
                        },
                    });
                    actions.push({
                        label: 'Replay',
                        variant: 'default',
                        run: async () => {
                            const created = await inspectorReplay(entryId);
                            setFocusEntryId(created.id);
                            void refreshInspector();
                            if (matched) {
                                openTunnelDetail(matched.id, 'inspector');
                            } else {
                                navigateTo('inspector');
                            }
                        },
                    });
                } else if (payload.kind === 'disconnect') {
                    actions.push({
                        label: 'View Tunnels',
                        variant: 'secondary',
                        run: () => navigateTo('tunnels'),
                    });
                } else if (payload.kind === 'inbox_replay') {
                    actions.push({
                        label: 'Open Inbox',
                        variant: 'secondary',
                        run: () => {
                            const matched = findTunnelByScopeOrName(tunnelsRef.current, {
                                subdomain: payload.subdomain,
                            });
                            if (matched) {
                                openTunnelDetail(matched.id, 'inbox');
                            } else {
                                navigateTo('inbox');
                            }
                        },
                    });
                }

                pushNotification({
                    severity: payload.severity,
                    title: payload.title,
                    body: payload.body,
                    actions: actions.length > 0 ? actions : undefined,
                });
            });

            unlisteners.push(l1, l2, l3, l4, l5, l6, l7, l8, l9, l10);
        }

        void setupListeners();
        return () => {
            cancelled = true;
            for (const unlisten of unlisteners) unlisten();
        };
    }, [demoMode, handleShareFolder, navigateTo, openTunnelDetail, pushNotification, refreshInspector]);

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
                {
                    id: 'overview',
                    label: 'Overview',
                    icon: <LayoutDashboard />,
                    active: activeView === 'overview',
                    onSelect: () => navigateTo('overview'),
                },
                {
                    id: 'tunnels',
                    label: 'Tunnels',
                    icon: <Radio />,
                    badge: tunnels.length + pendingStarts.length,
                    active: activeView === 'tunnels',
                    onSelect: () => navigateTo('tunnels'),
                },
                {
                    id: 'stacks',
                    label: 'Stacks',
                    icon: <Layers />,
                    active: activeView === 'stacks',
                    onSelect: () => navigateTo('stacks'),
                },
            ],
        },
        ...(tunnels.length > 0
            ? [
                  {
                      title: 'Active Tunnels',
                      items: tunnels.slice(0, 8).map((t) => {
                          const isTcp = t.kind === 'tcp' || t.kind === 'cli-tcp';
                          const isRemote = t.id.startsWith('cloud:');
                          const reqCount =
                              isTcp || isRemote ? 0 : entries.filter((e) => entryMatchesTunnel(e, t)).length;
                          const pCount =
                              isTcp || isRemote ? 0 : paused.filter((p) => pausedMatchesTunnel(p, t)).length;
                          return {
                              id: `tunnel-${t.id}`,
                              label: t.name,
                              icon:
                                  t.kind === 'static' ? (
                                      <FolderOpen />
                                  ) : isTcp ? (
                                      <Radio />
                                  ) : (
                                      <Globe />
                                  ),
                              badge: pCount > 0 ? pCount : reqCount > 0 ? reqCount : undefined,
                              active: activeView === 'tunnel-detail' && selectedTunnelId === t.id,
                              onSelect: () => openTunnelDetail(t.id),
                          };
                      }),
                  },
              ]
            : []),
        {
            title: 'Global Debug',
            items: [
                {
                    id: 'inspector',
                    label: 'All Traffic',
                    icon: <Activity />,
                    badge: entries.length,
                    active: activeView === 'inspector',
                    onSelect: () => navigateTo('inspector'),
                },
                {
                    id: 'intercept',
                    label: 'All Intercept',
                    icon: <PauseCircle />,
                    badge: paused.length,
                    active: activeView === 'intercept',
                    onSelect: () => navigateTo('intercept'),
                },
                {
                    id: 'inbox',
                    label: 'Inbox',
                    icon: <Inbox />,
                    active: activeView === 'inbox',
                    onSelect: () => navigateTo('inbox'),
                },
            ],
        },
        {
            title: 'Infrastructure',
            items: [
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

    const visibleAnnouncements = useMemo(
        () =>
            announcements.filter(
                (a) => a.block_below_min_version || !dismissedAnnouncementIds.has(a.id),
            ),
        [announcements, dismissedAnnouncementIds],
    );

    const showUpdateBanner = Boolean(
        updateInfo?.update_available &&
            updateInfo.latest &&
            (!dismissedUpdateBanner || updateInfo.latest.block_below_min_version),
    );

    const hasTopBanners =
        (DEMO_MODE_AVAILABLE && demoMode) ||
        visibleAnnouncements.length > 0 ||
        showUpdateBanner ||
        Boolean(settings.has_auth_token && profile && !profile.emailVerified);

    if (wizardStep) {
        return (
            <>
                <AnimatePresence mode="wait">
                    <OnboardingWizard
                        key={`wizard-${wizardStep}`}
                        settings={settings}
                        initialStep={wizardStep}
                        onCancel={wizardDismissable ? () => setWizardStep(null) : undefined}
                        onComplete={(updated) => {
                            setSettings(updated);
                            applyTheme(updated.desktop.theme);
                            setWizardStep(null);
                            setConsoleEpoch((e) => e + 1);
                            void refreshAll();
                        }}
                    />
                </AnimatePresence>
                <SonnerToaster isDark={isDark} />
            </>
        );
    }

    return (
        <>
            <AppShell
                desktopTitlebar
                brandName="Telpora"
                onBrandClick={() => navigateTo('overview')}
                topBanner={
                    hasTopBanners ? (
                        <div className="flex flex-col">
                            {DEMO_MODE_AVAILABLE && demoMode && (
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/12 px-4 py-1.5 text-xs text-foreground">
                                    <div className="flex items-center gap-2">
                                        <FlaskConical className="size-3.5 shrink-0 text-amber-500" />
                                        <span className="font-semibold text-amber-500">Demo Mode</span>
                                        <span className="text-muted-foreground">
                                            Sample data active — your real tunnels, settings, and account stay untouched.
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-6 gap-1 px-2 text-[11px]"
                                            onClick={() => {
                                                setWizardDismissable(true);
                                                setWizardStep('welcome');
                                            }}
                                        >
                                            Preview Wizard
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="h-6 gap-1 px-2 text-[11px]"
                                            onClick={handleResetDemoData}
                                        >
                                            <RotateCcw className="size-3" />
                                            Reset Data
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-6 px-2.5 text-[11px]"
                                            onClick={() => handleToggleDemoMode(false)}
                                        >
                                            Exit Demo
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {visibleAnnouncements.map((ann) => (
                                <div
                                    key={ann.id}
                                    className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${
                                        ann.block_below_min_version
                                            ? 'border-destructive/30 bg-destructive/12 text-foreground'
                                            : 'border-sky-500/25 bg-sky-500/10 text-foreground'
                                    }`}
                                >
                                    <div className="flex min-w-0 flex-1 items-center gap-2">
                                        <Megaphone
                                            className={`size-3.5 shrink-0 ${
                                                ann.block_below_min_version ? 'text-destructive' : 'text-sky-400'
                                            }`}
                                        />
                                        <span className="shrink-0 font-semibold">{ann.title}</span>
                                        <span className="truncate text-muted-foreground" title={ann.message}>
                                            {ann.message}
                                        </span>
                                        {ann.min_client_version && (
                                            <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                                                v{ann.min_client_version}+
                                            </Badge>
                                        )}
                                    </div>
                                    {!ann.block_below_min_version && (
                                        <button
                                            type="button"
                                            aria-label={`Dismiss announcement ${ann.title}`}
                                            onClick={() => dismissAnnouncement(ann.id)}
                                            className="rounded-md p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                                        >
                                            <X className="size-3.5" />
                                        </button>
                                    )}
                                </div>
                            ))}

                            {showUpdateBanner && updateInfo?.latest && (
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-1.5 text-xs text-foreground">
                                    <div className="flex items-center gap-2">
                                        <Download className="size-3.5 shrink-0 text-emerald-500" />
                                        <span className="font-semibold">
                                            Telpora v{updateInfo.latest.version} available
                                        </span>
                                        <span className="text-muted-foreground">
                                            {updateInfo.latest.block_below_min_version
                                                ? `Minimum required version is v${updateInfo.latest.min_client_version}. Please upgrade.`
                                                : `You are running v${updateInfo.current_version}.`}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        {updateInfo.latest.release_url && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-6 px-2 text-[11px]"
                                                onClick={() => void openExternalUrl(updateInfo.latest!.release_url)}
                                            >
                                                View Release
                                            </Button>
                                        )}
                                        {!updateInfo.latest.block_below_min_version && (
                                            <button
                                                type="button"
                                                aria-label="Dismiss update banner"
                                                onClick={() => setDismissedUpdateBanner(true)}
                                                className="rounded-md p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                                            >
                                                <X className="size-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}

                            {settings.has_auth_token && profile && !profile.emailVerified && (
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-500/10 px-4 py-1.5 text-xs text-foreground">
                                    <span className="text-muted-foreground">
                                        Verify your email address (<strong>{profile.userEmail}</strong>) to unlock all
                                        Console features.
                                    </span>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-6 px-2 text-[11px]"
                                        onClick={() =>
                                            void openExternalUrl(
                                                `${settings.control_url.replace(/\/$/, '')}/verify-email`,
                                            )
                                        }
                                    >
                                        Verify Email
                                    </Button>
                                </div>
                            )}
                        </div>
                    ) : undefined
                }
                sections={sections}
                canGoBack={historyIdx > 0}
                canGoForward={historyIdx < history.length - 1}
                onGoBack={goBack}
                onGoForward={goForward}
                isDark={isDark}
                onToggleTheme={() => void handleToggleTheme()}
                titlebarEnd={
                    <div className="flex items-center gap-1.5">
                        {paused.length > 0 && (
                            <button
                                type="button"
                                onClick={() => navigateTo('intercept')}
                                className="rounded-full bg-warning/15 px-2.5 py-0.5 text-[11px] font-medium text-warning transition-colors hover:bg-warning/25"
                            >
                                {paused.length} paused
                            </button>
                        )}
                        <NotificationBell
                            items={notifications}
                            onMarkAllRead={() =>
                                setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                            }
                            onClearAll={() => setNotifications([])}
                            onDismissItem={(id) =>
                                setNotifications((prev) => prev.filter((n) => n.id !== id))
                            }
                        />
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
                                <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() => setConfirmSignOutOpen(true)}
                                >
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
                <MotionConfig reducedMotion="user">
                    <AnimatePresence mode="wait" initial={false} custom={navTransition}>
                        <motion.div
                            key={activeView === 'tunnel-detail' ? `tunnel-detail:${selectedTunnelId ?? ''}` : activeView}
                            custom={navTransition}
                            variants={VIEW_TRANSITION_VARIANTS}
                            initial="enter"
                            animate="center"
                            exit="exit"
                            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                            className="h-full min-h-0"
                        >
                            {activeView === 'overview' && (
                    <OverviewView
                        key={`overview-${consoleEpoch}`}
                        tunnels={tunnels}
                        services={services}
                        entries={entries}
                        paused={paused}
                        settings={settings}
                        profile={profile}
                        onNavigate={navigateTo}
                        onOpenTunnelDetail={(id) => openTunnelDetail(id)}
                        onInspectEntry={(entryId) => {
                            setFocusEntryId(entryId);
                            navigateTo('inspector');
                        }}
                        onReplayEntry={(id) => {
                            void inspectorReplay(id).then((created) => {
                                setFocusEntryId(created.id);
                                void refreshInspector();
                                navigateTo('inspector');
                                pushNotification({
                                    severity: 'info',
                                    title: 'Replayed request',
                                    body: `${created.method} ${created.path} → HTTP ${created.status ?? '—'}`,
                                });
                            });
                        }}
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
                        onRefreshAll={() => void refreshAll()}
                    />
                )}
                {activeView === 'tunnels' && (
                    <TunnelsView
                        tunnels={tunnels}
                        entries={entries}
                        paused={paused}
                        pausedCaptureScopes={pausedCaptureScopes}
                        pendingStarts={pendingStarts}
                        services={services}
                        savedFolders={settings.desktop.recent_static_folders ?? []}
                        defaultRegion={settings.default_region}
                        draggingFolder={draggingFolder}
                        onOpenTunnelDetail={openTunnelDetail}
                        onOpenQuickShare={(preset) => {
                            setQuickSharePreset(preset ?? {});
                            setQuickShareOpen(true);
                        }}
                        onShareFolder={handleShareFolder}
                        onRemoveSavedFolder={handleRemoveSavedFolder}
                        onShareService={handleShareService}
                        onStopTunnel={handleStopTunnel}
                        onStopAll={handleStopAll}
                        onRefreshServices={refreshServices}
                        onShowQr={setQrUrl}
                    />
                )}
                {activeView === 'tunnel-detail' && selectedTunnel && (
                    <div className="h-[calc(100dvh-96px)] min-h-[520px]">
                        <TunnelDetailView
                            tunnel={selectedTunnel}
                            allTunnels={tunnels}
                            activeTab={tunnelDetailTab}
                            onTabChange={setTunnelDetailTab}
                            onBack={() => navigateTo('tunnels')}
                            onSelectTunnel={(id) => openTunnelDetail(id)}
                            entries={entries}
                            paused={paused}
                            capturePaused={pausedCaptureScopes.has(getTunnelScopeKey(selectedTunnel))}
                            focusEntryId={focusEntryId}
                            onClearFocusEntry={() => setFocusEntryId(null)}
                            onEntriesChanged={() => void refreshInspector()}
                            onPausedChanged={setPaused}
                            onToggleCapturePaused={handleToggleCapturePaused}
                            onStopTunnel={handleStopTunnel}
                            onShowQr={setQrUrl}
                            onEditTunnel={(t) => {
                                setQuickSharePreset({
                                    mode:
                                        t.kind === 'tcp'
                                            ? 'tcp'
                                            : t.kind === 'static'
                                              ? 'static'
                                              : 'http',
                                    target: t.kind === 'static' ? undefined : t.local_target,
                                    folderPath: t.kind === 'static' ? t.local_target : undefined,
                                    name: t.name,
                                    subdomain: t.subdomain ?? undefined,
                                });
                                setQuickShareOpen(true);
                            }}
                        />
                    </div>
                )}
                {activeView === 'inspector' && (
                    <InspectorView
                        entries={entries}
                        tunnels={tunnels}
                        onOpenTunnelDetail={(id) => openTunnelDetail(id, 'inspector')}
                        focusEntryId={focusEntryId}
                        onClearFocusEntry={() => setFocusEntryId(null)}
                        onEntriesChanged={() => void refreshInspector()}
                    />
                )}
                {activeView === 'intercept' && (
                    <InterceptView
                        pausedFromEvents={paused}
                        onPausedChanged={setPaused}
                        tunnels={tunnels}
                        onOpenTunnelDetail={(id) => openTunnelDetail(id, 'intercept')}
                    />
                )}
                {activeView === 'inbox' && <InboxView key={`inbox-${consoleEpoch}`} />}
                {activeView === 'stacks' && (
                    <StacksView
                        recentPaths={settings.desktop.recent_stack_paths}
                        activeTunnels={tunnels}
                        services={services}
                        onStackStarted={(started) => {
                            setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
                            notifyTunnelStarted(started);
                        }}
                        onRecentPathsChanged={() => {
                            settingsGet()
                                .then((cfg) => {
                                    if (cfg?.desktop) setSettings(cfg);
                                })
                                .catch(() => {});
                        }}
                    />
                )}
                {activeView === 'resources' && <ResourcesView key={`resources-${consoleEpoch}`} />}
                {activeView === 'alerts' && <AlertsView key={`alerts-${consoleEpoch}`} />}
                {activeView === 'regions' && (
                    <RegionsView
                        key={`regions-${consoleEpoch}`}
                        selectedRegion={settings.default_region}
                        onRegionChanged={(region) => setSettings((s) => ({ ...s, default_region: region }))}
                    />
                )}
                {activeView === 'settings' && (
                    <SettingsView
                        key={`settings-${consoleEpoch}`}
                        settings={settings}
                        entries={entries}
                        demoMode={DEMO_MODE_AVAILABLE && demoMode}
                        onToggleDemoMode={DEMO_MODE_AVAILABLE ? handleToggleDemoMode : undefined}
                        onResetDemoData={DEMO_MODE_AVAILABLE ? handleResetDemoData : undefined}
                        onOpenWizard={(step = 'welcome') => {
                            setWizardDismissable(true);
                            setWizardStep(step);
                        }}
                        onSettingsUpdated={setSettings}
                        onSignedOut={() => {
                            setProfile(null);
                            setCloudTunnels([]);
                            setLocalTunnels([]);
                            setConsoleEpoch((e) => e + 1);
                            setWizardDismissable(false);
                            setWizardStep('connect');
                        }}
                    />
                )}
                        </motion.div>
                    </AnimatePresence>
                </MotionConfig>
            </AppShell>

            <QuickShareDialog
                key={`${quickSharePreset.mode ?? 'http'}-${quickSharePreset.target ?? ''}-${quickSharePreset.folderPath ?? ''}-${quickShareOpen ? 'open' : 'closed'}`}
                open={quickShareOpen}
                onOpenChange={setQuickShareOpen}
                defaultRegion={settings.default_region}
                preset={quickSharePreset}
                onStarted={(started) => {
                    setLocalTunnels((prev) => [...prev.filter((t) => t.id !== started.id), started]);
                    settingsGet()
                        .then((cfg) => {
                            if (cfg?.desktop) setSettings(cfg);
                        })
                        .catch(() => {});
                    navigateTo('tunnels');
                    notifyTunnelStarted(started);
                }}
            />

            <CommandPalette
                open={paletteOpen}
                onOpenChange={setPaletteOpen}
                tunnels={tunnels}
                services={services}
                entries={entries}
                demoMode={DEMO_MODE_AVAILABLE && demoMode}
                onToggleDemoMode={DEMO_MODE_AVAILABLE ? handleToggleDemoMode : undefined}
                onOpenWizard={() => {
                    setWizardDismissable(true);
                    setWizardStep('welcome');
                }}
                onNavigate={navigateTo}
                onOpenTunnelDetail={(id) => openTunnelDetail(id)}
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
                    pushNotification({ severity: 'success', title: 'Copied URL', body: url, durationMs: 2500 });
                }}
                onStopAll={() => setConfirmStopAllOpen(true)}
                onReplayEntry={(id) => {
                    void inspectorReplay(id).then((created) => {
                        setFocusEntryId(created.id);
                        void refreshInspector();
                        navigateTo('inspector');
                        pushNotification({ severity: 'info', title: 'Replayed 5xx request', body: `${created.method} ${created.path}` });
                    });
                }}
            />

            <QrModal url={qrUrl} onClose={() => setQrUrl(null)} />

            <SonnerToaster isDark={isDark} />

            <ConfirmDialog
                open={confirmSignOutOpen}
                onOpenChange={setConfirmSignOutOpen}
                title="Sign out of Telpora?"
                description="This removes your saved API token from Desktop and CLI and stops all active tunnels."
                confirmLabel="Sign out"
                busy={signingOut}
                onConfirm={handleAccountSignOut}
            />

            <ConfirmDialog
                open={confirmStopAllOpen}
                onOpenChange={setConfirmStopAllOpen}
                title={`Stop all ${tunnels.length} active tunnels?`}
                description="Every active local and CLI tunnel will disconnect immediately."
                confirmLabel="Stop All Tunnels"
                busy={stoppingAll}
                onConfirm={handleStopAll}
            />
        </>
    );
}
