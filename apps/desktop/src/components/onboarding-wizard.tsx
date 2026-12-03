import { TelporaMark } from '@telpora/ui/app-shell';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { Switch } from '@telpora/ui/switch';
import {
    Activity,
    ArrowLeft,
    ArrowRight,
    Check,
    CheckCircle2,
    Copy,
    ExternalLink,
    Globe,
    KeyRound,
    Loader2,
    Monitor,
    Moon,
    Plug,
    Server,
    Sparkles,
    Sun,
    Terminal,
    Zap,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
    aiMcpClientInstall,
    aiMcpClientsDetect,
    authPollDeviceFlow,
    authSetToken,
    authStartDeviceFlow,
    authWhoami,
    cliInstall,
    cliStatus,
    copyToClipboard,
    openExternalUrl,
    settingsSave,
} from '@/lib/tauri';
import { applyTheme, type ThemeMode } from '@/lib/theme';
import type {
    CliInstallStatus,
    DesktopSettingsResponse,
    DeviceCodeSession,
    McpClientStatus,
} from '@/lib/types';

const viteEnv = (import.meta as ImportMeta & { env?: { VITE_TELPORA_CLOUD_URL?: string } }).env;
export const MAIN_CLOUD_URL = viteEnv?.VITE_TELPORA_CLOUD_URL?.trim().replace(/\/$/, '') || 'https://telpora.qzz.io';

export type WizardStepId = 'welcome' | 'connect' | 'setup' | 'ready';
const STEPS: WizardStepId[] = ['welcome', 'connect', 'setup', 'ready'];

interface OnboardingWizardProps {
    settings: DesktopSettingsResponse;
    initialStep?: WizardStepId;
    onComplete: (updated: DesktopSettingsResponse) => void;
    onCancel?: () => void;
}

const STEP_SPRING = {
    type: 'spring' as const,
    stiffness: 360,
    damping: 32,
    mass: 0.85,
};

const stepVariants = {
    enter: (dir: number) => ({
        x: dir >= 0 ? 32 : -32,
        opacity: 0,
        filter: 'blur(2px)',
    }),
    center: {
        x: 0,
        opacity: 1,
        filter: 'blur(0px)',
    },
    exit: (dir: number) => ({
        x: dir >= 0 ? -32 : 32,
        opacity: 0,
        filter: 'blur(2px)',
    }),
};

export function OnboardingWizard({
    settings,
    initialStep = 'welcome',
    onComplete,
    onCancel,
}: OnboardingWizardProps) {
    const [stepIndex, setStepIndex] = useState(() => Math.max(0, STEPS.indexOf(initialStep)));
    const [direction, setDirection] = useState(1);

    // Step 2: Connect state (Main Cloud default; Self-Hosted low-emphasis disclosure)
    const [selfHostedOpen, setSelfHostedOpen] = useState(false);
    const [selfHostedUrl, setSelfHostedUrl] = useState(
        settings.control_url && settings.control_url !== MAIN_CLOUD_URL ? settings.control_url : '',
    );
    const [usingSelfHosted, setUsingSelfHosted] = useState(false);
    const [tokenMode, setTokenMode] = useState(false);
    const [tokenInput, setTokenInput] = useState('');
    const [deviceSession, setDeviceSession] = useState<DeviceCodeSession | null>(null);
    const [copiedCode, setCopiedCode] = useState(false);
    const [authBusy, setAuthBusy] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);
    const [connectedAccount, setConnectedAccount] = useState<{
        name: string;
        email: string;
        workspace: string;
        serverUrl: string;
    } | null>(null);
    const pollTimerRef = useRef<number | null>(null);

    // Step 3: Quick Setup state
    const [theme, setTheme] = useState<ThemeMode>(settings.desktop.theme);
    const [launchAtLogin, setLaunchAtLogin] = useState(settings.desktop.launch_at_login);
    const [closeToTray, setCloseToTray] = useState(settings.desktop.close_to_tray);
    const [installCli, setInstallCli] = useState(true);
    const [cliInfo, setCliInfo] = useState<CliInstallStatus | null>(null);
    const [detectedMcp, setDetectedMcp] = useState<McpClientStatus[]>([]);
    const [connectDetectedMcp, setConnectDetectedMcp] = useState(true);
    const [applyingSetup, setApplyingSetup] = useState(false);
    const [finishing, setFinishing] = useState(false);

    const activeStep = STEPS[stepIndex] ?? 'welcome';
    const targetServerUrl = useMemo(() => {
        if (usingSelfHosted) {
            return selfHostedUrl.trim().replace(/\/$/, '');
        }
        return MAIN_CLOUD_URL;
    }, [selfHostedUrl, usingSelfHosted]);

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current !== null) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => stopPolling();
    }, [stopPolling]);

    // Preload CLI & MCP client detection in the background for Step 3
    useEffect(() => {
        void cliStatus()
            .then((st) => {
                setCliInfo(st);
                if (st.state === 'installed' || st.state === 'standalone_detected') {
                    setInstallCli(false);
                }
            })
            .catch(() => undefined);

        void aiMcpClientsDetect()
            .then((list) => {
                if (Array.isArray(list)) {
                    setDetectedMcp(list.filter((c) => c.detected && !c.installed));
                }
            })
            .catch(() => undefined);
    }, []);

    // If user is already signed in when opening the wizard, populate connected state
    useEffect(() => {
        if (!settings.has_auth_token) return;
        void authWhoami()
            .then((res) => {
                const user = res.user as { name?: string; email?: string } | undefined;
                const ws = res.workspace as { name?: string } | undefined;
                if (user?.name || user?.email) {
                    setConnectedAccount({
                        name: user.name ?? 'Connected Account',
                        email: user.email ?? '',
                        workspace: ws?.name ?? 'Personal',
                        serverUrl: settings.control_url,
                    });
                }
            })
            .catch(() => undefined);
    }, [settings.control_url, settings.has_auth_token]);

    const goToStep = useCallback(
        (nextIndex: number) => {
            const clamped = Math.max(0, Math.min(STEPS.length - 1, nextIndex));
            setDirection(clamped >= stepIndex ? 1 : -1);
            setStepIndex(clamped);
        },
        [stepIndex],
    );

    const handleNext = useCallback(() => {
        goToStep(stepIndex + 1);
    }, [goToStep, stepIndex]);

    const handleBack = useCallback(() => {
        stopPolling();
        setDeviceSession(null);
        goToStep(stepIndex - 1);
    }, [goToStep, stepIndex, stopPolling]);

    // Allow pressing Enter on Welcome / Ready to advance
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== 'Enter') return;
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
            if (activeStep === 'welcome') {
                e.preventDefault();
                handleNext();
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeStep, handleNext]);

    async function hydrateConnectedAccount(serverUrl: string) {
        try {
            const res = await authWhoami();
            const user = res.user as { name?: string; email?: string } | undefined;
            const ws = res.workspace as { name?: string } | undefined;
            setConnectedAccount({
                name: user?.name ?? 'Connected Account',
                email: user?.email ?? '',
                workspace: ws?.name ?? 'Personal',
                serverUrl,
            });
        } catch {
            setConnectedAccount({
                name: 'Connected Account',
                email: '',
                workspace: 'Personal',
                serverUrl,
            });
        }
    }

    async function handleStartDeviceSignIn(serverUrl: string) {
        const normalized = serverUrl.trim().replace(/\/$/, '');
        if (!normalized.startsWith('https://') && !normalized.startsWith('http://')) {
            setAuthError('Server URL must start with https:// or http://');
            return;
        }
        stopPolling();
        setAuthError(null);
        setAuthBusy(true);
        try {
            const session = await authStartDeviceFlow(normalized);
            if (!session?.user_code || !session?.device_code) {
                throw new Error('Server did not return a valid verification code.');
            }
            setDeviceSession(session);
            const verifyUrl = session.verification_uri_complete || session.verification_uri;
            if (verifyUrl) {
                void openExternalUrl(verifyUrl).catch(() => {
                    toast.info('Could not open browser automatically', {
                        description: 'Click "Open Browser Again" or copy the verification code.',
                    });
                });
            }

            const intervalMs = Math.max(2, session.interval || 3) * 1000;
            pollTimerRef.current = window.setInterval(() => {
                void authPollDeviceFlow(session.device_code, normalized)
                    .then(async (poll) => {
                        if (poll.status === 'approved') {
                            stopPolling();
                            setDeviceSession(null);
                            await hydrateConnectedAccount(normalized);
                            toast.success('Signed in to Telpora');
                        } else if (poll.status === 'denied' || poll.status === 'expired') {
                            stopPolling();
                            setDeviceSession(null);
                            setAuthError(
                                poll.status === 'denied'
                                    ? 'Sign-in request was denied in the browser.'
                                    : 'Verification code expired. Please try again.',
                            );
                        } else if (poll.status === 'error') {
                            stopPolling();
                            setDeviceSession(null);
                            setAuthError(poll.message);
                        }
                    })
                    .catch(() => {
                        // Keep polling on transient network errors
                    });
            }, intervalMs);
        } catch (err) {
            setAuthError(String(err));
        } finally {
            setAuthBusy(false);
        }
    }

    async function handleTokenSignIn() {
        const token = tokenInput.trim();
        if (!token) return;
        const normalized = targetServerUrl;
        if (!normalized.startsWith('https://') && !normalized.startsWith('http://')) {
            setAuthError('Server URL must start with https:// or http://');
            return;
        }
        setAuthError(null);
        setAuthBusy(true);
        try {
            await authSetToken(token, normalized);
            setTokenInput('');
            setTokenMode(false);
            await hydrateConnectedAccount(normalized);
            toast.success('Signed in with API token');
        } catch (err) {
            setAuthError(String(err));
        } finally {
            setAuthBusy(false);
        }
    }

    function handleThemeSelect(next: ThemeMode) {
        setTheme(next);
        applyTheme(next);
    }

    async function handleApplySetupAndContinue() {
        setApplyingSetup(true);
        try {
            await settingsSave({
                desktop: {
                    ...settings.desktop,
                    theme,
                    launch_at_login: launchAtLogin,
                    close_to_tray: closeToTray,
                    auto_install_cli: installCli || settings.desktop.auto_install_cli,
                },
            });

            if (installCli && cliInfo?.state === 'not_installed') {
                await cliInstall().catch(() => undefined);
            }

            if (connectDetectedMcp && detectedMcp.length > 0) {
                await Promise.allSettled(detectedMcp.map((c) => aiMcpClientInstall(c.id, false)));
            }

            handleNext();
        } catch (err) {
            toast.error('Could not save preferences', { description: String(err) });
        } finally {
            setApplyingSetup(false);
        }
    }

    async function handleFinish() {
        setFinishing(true);
        try {
            const updated = await settingsSave({
                desktop: {
                    ...settings.desktop,
                    theme,
                    launch_at_login: launchAtLogin,
                    close_to_tray: closeToTray,
                    onboarding_completed: true,
                },
            });
            onComplete(updated);
        } catch {
            onComplete({
                ...settings,
                desktop: {
                    ...settings.desktop,
                    theme,
                    launch_at_login: launchAtLogin,
                    close_to_tray: closeToTray,
                    onboarding_completed: true,
                },
            });
        } finally {
            setFinishing(false);
        }
    }

    const progressPct = ((stepIndex + 1) / STEPS.length) * 100;

    return (
        <MotionConfig reducedMotion="user">
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="relative flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground"
            >
                {/* Ambient radial brand glow */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                >
                    <div
                        className="absolute -top-36 left-1/2 h-[420px] w-[680px] -translate-x-1/2 rounded-full opacity-20 blur-3xl dark:opacity-15"
                        style={{
                            background:
                                'radial-gradient(circle, var(--brand-accent) 0%, transparent 70%)',
                        }}
                    />
                </div>

                {/* Native Window Drag Bar */}
                <div
                    data-tauri-drag-region
                    className="relative z-10 flex h-11 shrink-0 items-center justify-between px-4"
                >
                    <div className="w-20" data-tauri-drag-region />
                    <div className="flex items-center gap-2 text-xs text-muted-foreground" data-tauri-drag-region>
                        <span>
                            Step {stepIndex + 1} of {STEPS.length}
                        </span>
                    </div>
                    <div className="flex w-20 justify-end">
                        {onCancel && (
                            <Button variant="ghost" size="xs" onClick={onCancel}>
                                Close
                            </Button>
                        )}
                    </div>
                </div>

                {/* Centered Wizard Card */}
                <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-5 pb-8">
                    <motion.div
                        layout
                        transition={STEP_SPRING}
                        className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-border/70 bg-card/95 shadow-2xl backdrop-blur-xl"
                    >
                        {/* Smooth Animated Top Progress Bar */}
                        <div className="h-1 w-full bg-muted/60">
                            <motion.div
                                className="h-full bg-primary"
                                initial={false}
                                animate={{ width: `${progressPct}%` }}
                                transition={STEP_SPRING}
                            />
                        </div>

                        {/* Step Body */}
                        <div className="p-7 sm:p-8">
                            <AnimatePresence mode="wait" custom={direction}>
                                {activeStep === 'welcome' && (
                                    <motion.div
                                        key="welcome"
                                        custom={direction}
                                        variants={stepVariants}
                                        initial="enter"
                                        animate="center"
                                        exit="exit"
                                        transition={STEP_SPRING}
                                        className="space-y-6 text-center"
                                    >
                                        <motion.div
                                            initial={{ scale: 0.88, opacity: 0 }}
                                            animate={{ scale: 1, opacity: 1 }}
                                            transition={{ ...STEP_SPRING, delay: 0.05 }}
                                            className="mx-auto flex size-16 items-center justify-center rounded-2xl border border-border/70 bg-background/80 shadow-sm"
                                        >
                                            <TelporaMark className="h-8 w-12 text-foreground" />
                                        </motion.div>

                                        <div className="space-y-2">
                                            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                                                Share local apps in seconds
                                            </h1>
                                            <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
                                                Instant HTTPS &amp; TCP tunnels, live traffic inspection, and AI
                                                debugging — synced seamlessly between Desktop and CLI.
                                            </p>
                                        </div>

                                        <div className="grid grid-cols-3 gap-2.5 pt-1 text-left">
                                            {[
                                                {
                                                    icon: <Zap className="size-4 text-primary" />,
                                                    title: 'Fast Tunnels',
                                                    desc: 'HTTPS, TCP & static sites',
                                                },
                                                {
                                                    icon: <Activity className="size-4 text-primary" />,
                                                    title: 'Live Inspector',
                                                    desc: 'Replay, diff & breakpoints',
                                                },
                                                {
                                                    icon: <Sparkles className="size-4 text-primary" />,
                                                    title: 'AI & MCP',
                                                    desc: 'Connect your coding agent',
                                                },
                                            ].map((item, idx) => (
                                                <motion.div
                                                    key={item.title}
                                                    initial={{ y: 8, opacity: 0 }}
                                                    animate={{ y: 0, opacity: 1 }}
                                                    transition={{ ...STEP_SPRING, delay: 0.08 + idx * 0.05 }}
                                                    className="rounded-2xl border border-border/60 bg-background/60 p-3"
                                                >
                                                    <div className="mb-1.5">{item.icon}</div>
                                                    <p className="text-xs font-semibold text-foreground">{item.title}</p>
                                                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                                                        {item.desc}
                                                    </p>
                                                </motion.div>
                                            ))}
                                        </div>

                                        <div className="pt-2">
                                            <Button
                                                variant="default"
                                                size="lg"
                                                className="w-full gap-2"
                                                onClick={handleNext}
                                            >
                                                Get Started
                                                <ArrowRight className="size-4" />
                                            </Button>
                                        </div>
                                    </motion.div>
                                )}

                                {activeStep === 'connect' && (
                                    <motion.div
                                        key="connect"
                                        custom={direction}
                                        variants={stepVariants}
                                        initial="enter"
                                        animate="center"
                                        exit="exit"
                                        transition={STEP_SPRING}
                                        className="space-y-5"
                                    >
                                        <div className="space-y-1.5">
                                            <div className="flex items-center gap-2">
                                                <h2 className="text-xl font-semibold tracking-tight text-foreground">
                                                    Connect to Telpora
                                                </h2>
                                                {usingSelfHosted && (
                                                    <Badge variant="outline" className="text-[10px]">
                                                        Self-Hosted
                                                    </Badge>
                                                )}
                                            </div>
                                            <p className="text-xs leading-relaxed text-muted-foreground">
                                                {usingSelfHosted
                                                    ? 'Sign in to your self-hosted Telpora server to start sharing tunnels.'
                                                    : 'Sign in with your Telpora account to start sharing tunnels, custom domains, and webhook inbox.'}
                                            </p>
                                        </div>

                                        {authError && (
                                            <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-xs font-medium text-destructive">
                                                {authError}
                                            </div>
                                        )}

                                        {/* Connected State */}
                                        {connectedAccount ? (
                                            <motion.div
                                                initial={{ scale: 0.96, opacity: 0 }}
                                                animate={{ scale: 1, opacity: 1 }}
                                                transition={STEP_SPRING}
                                                className="rounded-2xl border border-success/35 bg-success/10 p-4"
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success">
                                                        <CheckCircle2 className="size-5" />
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="truncate text-sm font-semibold text-foreground">
                                                            {connectedAccount.name}
                                                        </p>
                                                        <p className="truncate text-xs text-muted-foreground">
                                                            {connectedAccount.email
                                                                ? `${connectedAccount.email} · ${connectedAccount.workspace}`
                                                                : connectedAccount.workspace}
                                                        </p>
                                                    </div>
                                                    <Badge variant="success" className="shrink-0">
                                                        Connected
                                                    </Badge>
                                                </div>
                                            </motion.div>
                                        ) : deviceSession ? (
                                            /* Active Browser Device Flow Verification Code */
                                            <motion.div
                                                initial={{ y: 10, opacity: 0 }}
                                                animate={{ y: 0, opacity: 1 }}
                                                transition={STEP_SPRING}
                                                className="space-y-4 rounded-2xl border border-border/70 bg-background/70 p-5 text-center"
                                            >
                                                <div className="space-y-1">
                                                    <p className="text-xs font-medium text-muted-foreground">
                                                        Confirm this code in your browser
                                                    </p>
                                                    <div className="mt-2 inline-flex items-center gap-2 rounded-xl border border-border/80 bg-card px-4 py-2.5">
                                                        <span className="selectable font-mono text-xl font-bold tracking-widest text-foreground">
                                                            {deviceSession.user_code}
                                                        </span>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            aria-label="Copy verification code"
                                                            onClick={() => {
                                                                void copyToClipboard(deviceSession.user_code);
                                                                setCopiedCode(true);
                                                                toast.success('Copied verification code');
                                                                window.setTimeout(() => setCopiedCode(false), 1500);
                                                            }}
                                                        >
                                                            {copiedCode ? (
                                                                <Check className="size-3.5 text-success" />
                                                            ) : (
                                                                <Copy className="size-3.5" />
                                                            )}
                                                        </Button>
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
                                                    <Loader2 className="size-3.5 animate-spin text-primary" />
                                                    <span>Waiting for browser approval…</span>
                                                </div>

                                                <div className="flex items-center justify-center gap-2">
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() =>
                                                            void openExternalUrl(
                                                                deviceSession.verification_uri_complete ||
                                                                    deviceSession.verification_uri,
                                                            )
                                                        }
                                                    >
                                                        <ExternalLink className="size-3.5" />
                                                        Open Browser Again
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => {
                                                            stopPolling();
                                                            setDeviceSession(null);
                                                        }}
                                                    >
                                                        Cancel
                                                    </Button>
                                                </div>
                                            </motion.div>
                                        ) : (
                                            /* Primary Sign-In Action */
                                            <div className="space-y-3">
                                                {!usingSelfHosted ? (
                                                    <div className="rounded-2xl border border-border/70 bg-background/60 p-5 space-y-4">
                                                        <div className="flex items-center gap-3">
                                                            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                                                                <Globe className="size-5" />
                                                            </div>
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-sm font-semibold text-foreground">
                                                                    Telpora Cloud
                                                                </p>
                                                                <p className="truncate font-mono text-[11px] text-muted-foreground">
                                                                    {MAIN_CLOUD_URL.replace(/^https?:\/\//, '')}
                                                                </p>
                                                            </div>
                                                            <Badge variant="secondary" className="text-[10px]">
                                                                Recommended
                                                            </Badge>
                                                        </div>

                                                        <Button
                                                            variant="default"
                                                            size="lg"
                                                            className="w-full gap-2"
                                                            disabled={authBusy}
                                                            onClick={() => void handleStartDeviceSignIn(MAIN_CLOUD_URL)}
                                                        >
                                                            {authBusy ? (
                                                                <Loader2 className="size-4 animate-spin" />
                                                            ) : (
                                                                <ExternalLink className="size-4" />
                                                            )}
                                                            Sign in to Telpora
                                                        </Button>
                                                    </div>
                                                ) : (
                                                    <div className="rounded-2xl border border-border/70 bg-background/60 p-4 space-y-3">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                                                <Server className="size-3.5 text-muted-foreground" />
                                                                Self-Hosted Server
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setUsingSelfHosted(false);
                                                                    setSelfHostedOpen(false);
                                                                    setAuthError(null);
                                                                }}
                                                                className="text-[11px] font-medium text-primary hover:underline"
                                                            >
                                                                Use Telpora Cloud instead
                                                            </button>
                                                        </div>
                                                        <Input
                                                            type="url"
                                                            value={selfHostedUrl}
                                                            onChange={(e) => setSelfHostedUrl(e.target.value)}
                                                            placeholder="https://console.yourdomain.com"
                                                            className="font-mono text-xs"
                                                        />
                                                        <Button
                                                            variant="default"
                                                            size="default"
                                                            className="w-full gap-2"
                                                            disabled={authBusy || !selfHostedUrl.trim()}
                                                            onClick={() => void handleStartDeviceSignIn(selfHostedUrl)}
                                                        >
                                                            {authBusy ? (
                                                                <Loader2 className="size-4 animate-spin" />
                                                            ) : (
                                                                <ExternalLink className="size-4" />
                                                            )}
                                                            Sign in to Server
                                                        </Button>
                                                    </div>
                                                )}

                                                {/* Subtle Secondary Disclosures: API Token & Self-Hosted */}
                                                <div className="space-y-2 pt-1">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => setTokenMode((v) => !v)}
                                                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                                                        >
                                                            <KeyRound className="size-3" />
                                                            {tokenMode ? 'Hide API token input' : 'Sign in with an API token'}
                                                        </button>

                                                        {!usingSelfHosted && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setSelfHostedOpen((v) => !v)}
                                                                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground/80 transition-colors hover:text-foreground"
                                                            >
                                                                Using a self-hosted server?
                                                            </button>
                                                        )}
                                                    </div>

                                                    {/* Smooth Token Input Disclosure */}
                                                    <AnimatePresence initial={false}>
                                                        {tokenMode && (
                                                            <motion.div
                                                                initial={{ height: 0, opacity: 0 }}
                                                                animate={{ height: 'auto', opacity: 1 }}
                                                                exit={{ height: 0, opacity: 0 }}
                                                                transition={{ duration: 0.2 }}
                                                                className="overflow-hidden"
                                                            >
                                                                <div className="flex gap-2 pt-1">
                                                                    <Input
                                                                        type="password"
                                                                        value={tokenInput}
                                                                        onChange={(e) => setTokenInput(e.target.value)}
                                                                        onKeyDown={(e) => {
                                                                            if (e.key === 'Enter') {
                                                                                void handleTokenSignIn();
                                                                            }
                                                                        }}
                                                                        placeholder="Paste API token (tlp_…)"
                                                                        className="flex-1 font-mono text-xs"
                                                                    />
                                                                    <Button
                                                                        variant="secondary"
                                                                        size="default"
                                                                        disabled={authBusy || !tokenInput.trim()}
                                                                        onClick={() => void handleTokenSignIn()}
                                                                    >
                                                                        Connect
                                                                    </Button>
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>

                                                    {/* Low-Emphasis Self-Hosted Disclosure */}
                                                    <AnimatePresence initial={false}>
                                                        {selfHostedOpen && !usingSelfHosted && (
                                                            <motion.div
                                                                initial={{ height: 0, opacity: 0 }}
                                                                animate={{ height: 'auto', opacity: 1 }}
                                                                exit={{ height: 0, opacity: 0 }}
                                                                transition={{ duration: 0.2 }}
                                                                className="overflow-hidden"
                                                            >
                                                                <div className="mt-1 flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 p-2.5">
                                                                    <Input
                                                                        type="url"
                                                                        value={selfHostedUrl}
                                                                        onChange={(e) => setSelfHostedUrl(e.target.value)}
                                                                        placeholder="https://console.yourdomain.com"
                                                                        className="h-8 flex-1 font-mono text-xs"
                                                                    />
                                                                    <Button
                                                                        variant="outline"
                                                                        size="sm"
                                                                        disabled={!selfHostedUrl.trim()}
                                                                        onClick={() => {
                                                                            setUsingSelfHosted(true);
                                                                            setSelfHostedOpen(false);
                                                                            setAuthError(null);
                                                                        }}
                                                                    >
                                                                        Use Server
                                                                    </Button>
                                                                </div>
                                                            </motion.div>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                            </div>
                                        )}

                                        {/* Footer Navigation */}
                                        <div className="flex items-center justify-between pt-2">
                                            <Button variant="ghost" size="sm" onClick={handleBack}>
                                                <ArrowLeft className="size-3.5" />
                                                Back
                                            </Button>
                                            <Button
                                                variant="default"
                                                size="sm"
                                                disabled={!connectedAccount}
                                                onClick={handleNext}
                                            >
                                                Continue
                                                <ArrowRight className="size-3.5" />
                                            </Button>
                                        </div>
                                    </motion.div>
                                )}

                                {activeStep === 'setup' && (
                                    <motion.div
                                        key="setup"
                                        custom={direction}
                                        variants={stepVariants}
                                        initial="enter"
                                        animate="center"
                                        exit="exit"
                                        transition={STEP_SPRING}
                                        className="space-y-5"
                                    >
                                        <div className="space-y-1">
                                            <h2 className="text-xl font-semibold tracking-tight text-foreground">
                                                Personalize your workspace
                                            </h2>
                                            <p className="text-xs text-muted-foreground">
                                                Pick your look and defaults. You can change any of these later in
                                                Settings.
                                            </p>
                                        </div>

                                        {/* Live Theme Picker */}
                                        <div className="space-y-2">
                                            <span className="text-xs font-medium text-muted-foreground">Appearance</span>
                                            <div className="grid grid-cols-3 gap-2.5">
                                                {(
                                                    [
                                                        { id: 'light', label: 'Light', icon: <Sun className="size-4" /> },
                                                        { id: 'dark', label: 'Dark', icon: <Moon className="size-4" /> },
                                                        {
                                                            id: 'system',
                                                            label: 'System',
                                                            icon: <Monitor className="size-4" />,
                                                        },
                                                    ] as const
                                                ).map((opt) => {
                                                    const selected = theme === opt.id;
                                                    return (
                                                        <button
                                                            key={opt.id}
                                                            type="button"
                                                            onClick={() => handleThemeSelect(opt.id)}
                                                            className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium transition-all ${
                                                                selected
                                                                    ? 'border-primary bg-primary/10 text-foreground shadow-xs'
                                                                    : 'border-border/70 bg-background/60 text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                                                            }`}
                                                        >
                                                            {opt.icon}
                                                            {opt.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>

                                        {/* Quick Toggles */}
                                        <div className="divide-y divide-border/60 rounded-2xl border border-border/70 bg-background/60 px-4">
                                            {cliInfo?.state !== 'installed' &&
                                                cliInfo?.state !== 'standalone_detected' && (
                                                    <div className="flex items-center justify-between gap-3 py-3">
                                                        <div className="flex items-start gap-2.5">
                                                            <Terminal className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                                            <div>
                                                                <p className="text-xs font-medium text-foreground">
                                                                    Install <code className="font-mono">telpora</code>{' '}
                                                                    CLI
                                                                </p>
                                                                <p className="text-[11px] text-muted-foreground">
                                                                    Add the command-line tool to your shell PATH.
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <Switch checked={installCli} onCheckedChange={setInstallCli} />
                                                    </div>
                                                )}

                                            <div className="flex items-center justify-between gap-3 py-3">
                                                <div>
                                                    <p className="text-xs font-medium text-foreground">
                                                        Launch at login
                                                    </p>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        Start Telpora quietly in the background on sign-in.
                                                    </p>
                                                </div>
                                                <Switch checked={launchAtLogin} onCheckedChange={setLaunchAtLogin} />
                                            </div>

                                            <div className="flex items-center justify-between gap-3 py-3">
                                                <div>
                                                    <p className="text-xs font-medium text-foreground">
                                                        Keep running in Menu Bar / Tray
                                                    </p>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        Closing the window keeps active tunnels alive.
                                                    </p>
                                                </div>
                                                <Switch checked={closeToTray} onCheckedChange={setCloseToTray} />
                                            </div>

                                            {detectedMcp.length > 0 && (
                                                <div className="flex items-center justify-between gap-3 py-3">
                                                    <div className="flex items-start gap-2.5">
                                                        <Plug className="mt-0.5 size-4 shrink-0 text-primary" />
                                                        <div>
                                                            <p className="text-xs font-medium text-foreground">
                                                                Connect MCP to{' '}
                                                                {detectedMcp.map((c) => c.name).join(', ')}
                                                            </p>
                                                            <p className="text-[11px] text-muted-foreground">
                                                                Let your AI coding tools inspect traffic &amp; manage
                                                                tunnels.
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <Switch
                                                        checked={connectDetectedMcp}
                                                        onCheckedChange={setConnectDetectedMcp}
                                                    />
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex items-center justify-between pt-2">
                                            <Button variant="ghost" size="sm" onClick={handleBack}>
                                                <ArrowLeft className="size-3.5" />
                                                Back
                                            </Button>
                                            <Button
                                                variant="default"
                                                size="sm"
                                                disabled={applyingSetup}
                                                onClick={() => void handleApplySetupAndContinue()}
                                            >
                                                {applyingSetup && <Loader2 className="size-3.5 animate-spin" />}
                                                Continue
                                                <ArrowRight className="size-3.5" />
                                            </Button>
                                        </div>
                                    </motion.div>
                                )}

                                {activeStep === 'ready' && (
                                    <motion.div
                                        key="ready"
                                        custom={direction}
                                        variants={stepVariants}
                                        initial="enter"
                                        animate="center"
                                        exit="exit"
                                        transition={STEP_SPRING}
                                        className="space-y-6 text-center"
                                    >
                                        <motion.div
                                            initial={{ scale: 0.75, opacity: 0 }}
                                            animate={{ scale: 1, opacity: 1 }}
                                            transition={{ ...STEP_SPRING, delay: 0.06 }}
                                            className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-success/15 text-success"
                                        >
                                            <CheckCircle2 className="size-8" />
                                        </motion.div>

                                        <div className="space-y-1.5">
                                            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                                                You&apos;re all set
                                            </h2>
                                            <p className="mx-auto max-w-sm text-sm text-muted-foreground">
                                                Telpora is ready. Share your first local app, inspect live requests, or
                                                press <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">⌘K</kbd>{' '}
                                                anytime.
                                            </p>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-center gap-2">
                                            <Badge variant={connectedAccount ? 'success' : 'secondary'}>
                                                {connectedAccount ? `Signed in · ${connectedAccount.name}` : 'Offline Mode'}
                                            </Badge>
                                            <Badge variant="outline" className="capitalize">
                                                Theme: {theme}
                                            </Badge>
                                            {(installCli || cliInfo?.state === 'installed') && (
                                                <Badge variant="outline">CLI Ready</Badge>
                                            )}
                                            {connectDetectedMcp && detectedMcp.length > 0 && (
                                                <Badge variant="outline">
                                                    MCP Connected ({detectedMcp.length})
                                                </Badge>
                                            )}
                                        </div>

                                        <div className="pt-2">
                                            <Button
                                                variant="default"
                                                size="lg"
                                                className="w-full gap-2"
                                                disabled={finishing}
                                                onClick={() => void handleFinish()}
                                            >
                                                {finishing && <Loader2 className="size-4 animate-spin" />}
                                                Open Telpora
                                                <ArrowRight className="size-4" />
                                            </Button>
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                    </motion.div>
                </div>
            </motion.div>
        </MotionConfig>
    );
}
