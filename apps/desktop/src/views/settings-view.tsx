import { formatBytes } from '@telpora/shared/format';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import {
    Activity,
    Bell,
    Check,
    CheckCircle2,
    Code2,
    Copy,
    Cpu,
    Download,
    ExternalLink,
    FlaskConical,
    Globe,
    KeyRound,
    Loader2,
    LogOut,
    Palette,
    Play,
    Plus,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    Terminal,
    Trash2,
    User,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { AiMcpSettingsPanel } from '@/components/ai-mcp-settings-panel';
import { AppSelect } from '@/components/app-select';
import { CodeEditor } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
    appCheckUpdate,
    authLogout,
    authPollDeviceFlow,
    authSetToken,
    authStartDeviceFlow,
    authWhoami,
    cliInstall,
    cliStatus,
    cliUninstall,
    cloudUsage,
    copyToClipboard,
    daemonInfo,
    decodersDelete,
    decodersList,
    decodersSave,
    decodersTest,
    openExternalUrl,
    settingsSave,
} from '@/lib/tauri';
import type {
    CliInstallStatus,
    DaemonRuntimeInfo,
    DecodedWebhook,
    DecoderSummary,
    DesktopPreferences,
    DesktopSettingsResponse,
    DeviceCodeSession,
    TrafficEntry,
    UpdateCheckResult,
} from '@/lib/types';

type SettingsSectionId = 'account' | 'appearance' | 'ai' | 'cli' | 'decoders' | 'updates';

interface SettingsViewProps {
    settings: DesktopSettingsResponse;
    entries: TrafficEntry[];
    demoMode?: boolean;
    onToggleDemoMode?: (enabled: boolean) => void;
    onResetDemoData?: () => void;
    onOpenWizard?: (step?: 'welcome' | 'connect') => void;
    onSettingsUpdated: (next: DesktopSettingsResponse) => void;
    onSignedOut?: () => void;
}

const SAMPLE_CUSTOM_DECODER = `id = "acme-billing"
title = "Acme Billing"
badge_color = "#0ea5e9"

[match]
headers_present = ["x-acme-signature"]
path_prefix = "/webhooks"

[extract]
event_label_json_path = "$.event"
id_json_path = "$.id"

[[extract.summary_fields]]
label = "Customer"
json_path = "$.data.customer_email"
`;

function formatUptime(secs: number): string {
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hrs < 24) return `${hrs}h ${remMins}m`;
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
}

function SectionCard({
    icon,
    title,
    description,
    action,
    children,
}: {
    icon: ReactNode;
    title: string;
    description?: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="overflow-hidden rounded-2xl bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                        {icon}
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>
                        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
                    </div>
                </div>
                {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
            </div>
            <div className="p-5">{children}</div>
        </section>
    );
}

function ToggleRow({
    title,
    description,
    checked,
    onCheckedChange,
}: {
    title: string;
    description: string;
    checked: boolean;
    onCheckedChange: (next: boolean) => void;
}) {
    return (
        <label className="flex cursor-pointer items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
            <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
            </div>
            <Switch checked={checked} onCheckedChange={onCheckedChange} />
        </label>
    );
}

function QuotaTile({ label, used, limit }: { label: string; used: number; limit: number | null | undefined }) {
    const hasLimit = typeof limit === 'number' && limit > 0;
    const pct = hasLimit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    return (
        <div className="rounded-xl border border-border/60 bg-background/60 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
            <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-lg font-semibold tabular-nums text-foreground">{used}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {hasLimit ? `/ ${limit}` : 'Unlimited'}
                </span>
            </div>
            {hasLimit && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                        className={`h-full rounded-full transition-all ${
                            pct >= 90 ? 'bg-destructive' : pct >= 75 ? 'bg-amber-500' : 'bg-success-solid'
                        }`}
                        style={{ width: `${Math.max(used > 0 ? 6 : 0, pct)}%` }}
                    />
                </div>
            )}
        </div>
    );
}

function ThemeMiniPreview({ mode }: { mode: 'light' | 'dark' }) {
    const isLight = mode === 'light';
    const bg = isLight ? '#f9f9f9' : '#101010';
    const card = isLight ? '#ffffff' : '#181818';
    const ink = isLight ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.9)';
    const bar = isLight ? 'rgba(0,0,0,0.14)' : 'rgba(255,255,255,0.16)';
    const barSoft = isLight ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.08)';
    const cta = isLight ? '#18181b' : '#c7e589';

    return (
        <div
            aria-hidden="true"
            style={{ backgroundColor: bg }}
            className="flex h-24 gap-2 overflow-hidden rounded-lg p-2.5"
        >
            <div style={{ backgroundColor: card }} className="flex w-[28%] shrink-0 flex-col justify-between rounded-md p-1.5">
                <div className="space-y-1.5">
                    <span style={{ backgroundColor: ink }} className="block size-2 rounded-full" />
                    <span style={{ backgroundColor: bar }} className="block h-1.5 w-full rounded-full" />
                    <span style={{ backgroundColor: barSoft }} className="block h-1 w-3/4 rounded-full" />
                    <span style={{ backgroundColor: barSoft }} className="block h-1 w-4/5 rounded-full" />
                </div>
                <span style={{ backgroundColor: cta }} className="block h-2 w-full rounded-sm" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2 py-0.5">
                <div className="flex items-center justify-between">
                    <span style={{ backgroundColor: ink }} className="h-1.5 w-14 rounded-full opacity-70" />
                    <span style={{ backgroundColor: ink }} className="h-2.5 w-8 rounded-full" />
                </div>
                <div className="grid flex-1 grid-cols-3 gap-1.5">
                    <span style={{ backgroundColor: card }} className="col-span-2 rounded-md" />
                    <span style={{ backgroundColor: card }} className="rounded-md" />
                </div>
            </div>
        </div>
    );
}

const SETTINGS_NAV: { id: SettingsSectionId; label: string; icon: ReactNode }[] = [
    { id: 'account', label: 'Account', icon: <User className="size-4" /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette className="size-4" /> },
    { id: 'ai', label: 'AI & MCP', icon: <Sparkles className="size-4" /> },
    { id: 'cli', label: 'CLI & Runtime', icon: <Terminal className="size-4" /> },
    { id: 'decoders', label: 'Decoders', icon: <Code2 className="size-4" /> },
    { id: 'updates', label: 'Updates', icon: <Download className="size-4" /> },
];

export function SettingsView({
    settings,
    entries,
    demoMode = false,
    onToggleDemoMode,
    onResetDemoData,
    onOpenWizard,
    onSettingsUpdated,
    onSignedOut,
}: SettingsViewProps) {
    const [section, setSection] = useState<SettingsSectionId>('account');
    const [manualToken, setManualToken] = useState('');
    const [whoami, setWhoami] = useState<Record<string, unknown> | null>(null);
    const [usage, setUsage] = useState<Record<string, unknown> | null>(null);
    const [daemon, setDaemon] = useState<DaemonRuntimeInfo | null>(null);
    const [refreshingAccount, setRefreshingAccount] = useState(false);
    const [deviceSession, setDeviceSession] = useState<DeviceCodeSession | null>(null);
    const [deviceStatus, setDeviceStatus] = useState<string | null>(null);
    const pollRef = useRef<number | null>(null);

    const [cli, setCli] = useState<CliInstallStatus>({ state: 'bundled_missing' });
    const [decoders, setDecoders] = useState<DecoderSummary[]>([]);
    const [selectedDecoderStem, setSelectedDecoderStem] = useState('acme-billing');
    const [decoderToml, setDecoderToml] = useState(SAMPLE_CUSTOM_DECODER);
    const [testEntryId, setTestEntryId] = useState('');
    const [testOutput, setTestOutput] = useState<DecodedWebhook | null | undefined>(undefined);
    const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);

    const [busyAction, setBusyAction] = useState<string | null>(null);
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Confirmation dialogs for dangerous actions
    const [confirmSignOut, setConfirmSignOut] = useState(false);
    const [confirmUnlinkCli, setConfirmUnlinkCli] = useState(false);
    const [confirmDeleteDecoder, setConfirmDeleteDecoder] = useState<DecoderSummary | null>(null);

    const loadExtras = useCallback(async () => {
        setRefreshingAccount(true);
        try {
            const [c, d, dInfo] = await Promise.all([
                cliStatus(),
                decodersList(),
                daemonInfo().catch(() => null),
            ]);
            setCli(c);
            setDecoders(d);
            setDaemon(dInfo);

            if (settings.has_auth_token) {
                const [w, u] = await Promise.all([
                    authWhoami().catch(() => null),
                    cloudUsage().catch(() => null),
                ]);
                setWhoami(w);
                setUsage(u);
            } else {
                setWhoami(null);
                setUsage(null);
            }
        } finally {
            setRefreshingAccount(false);
        }
    }, [settings.has_auth_token, settings.control_url]);

    useEffect(() => {
        void loadExtras();
        return () => {
            if (pollRef.current) window.clearInterval(pollRef.current);
        };
    }, [loadExtras]);

    async function handleCopyText(key: string, val: string) {
        await copyToClipboard(val);
        setCopiedKey(key);
        window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1400);
    }

    async function handleStartDeviceLogin() {
        setError(null);
        setBusyAction('device-login');
        setDeviceStatus('Initiating browser login…');
        try {
            const targetUrl = settings.control_url;
            const session = await authStartDeviceFlow(targetUrl);
            setDeviceSession(session);
            setDeviceStatus(`Waiting for approval of code ${session.user_code}…`);
            await openExternalUrl(session.verification_uri_complete);

            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = window.setInterval(async () => {
                const res = await authPollDeviceFlow(session.device_code, targetUrl);
                if (res.status === 'approved') {
                    if (pollRef.current) window.clearInterval(pollRef.current);
                    setDeviceSession(null);
                    setDeviceStatus(null);
                    toast.success('Signed in via Device Flow');
                    const next = await settingsSave({ control_url: targetUrl });
                    if (next?.desktop) onSettingsUpdated(next);
                } else if (res.status === 'denied' || res.status === 'expired' || res.status === 'error') {
                    if (pollRef.current) window.clearInterval(pollRef.current);
                    setDeviceSession(null);
                    const msg = res.status === 'error' ? res.message : `Device flow ${res.status}.`;
                    setError(msg);
                    toast.error('Sign-in failed', { description: msg });
                }
            }, Math.max(2000, session.interval * 1000));
        } catch (err) {
            setError(String(err));
            toast.error('Device login failed', { description: String(err) });
            setDeviceStatus(null);
        } finally {
            setBusyAction(null);
        }
    }

    async function handleManualSignIn() {
        if (!manualToken.trim()) return;
        setError(null);
        setBusyAction('manual-signin');
        try {
            const w = await authSetToken(manualToken.trim(), settings.control_url);
            setWhoami(w);
            setManualToken('');
            toast.success('API token verified and saved');
            const next = await settingsSave({ control_url: settings.control_url });
            if (next?.desktop) onSettingsUpdated(next);
        } catch (err) {
            setError(String(err));
            toast.error('Token verification failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmSignOut() {
        setBusyAction('signout');
        try {
            await authLogout();
            setWhoami(null);
            setUsage(null);
            const next = await settingsSave({});
            if (next?.desktop) {
                onSettingsUpdated(next);
            } else {
                onSettingsUpdated({ ...settings, has_auth_token: false, auth_token_masked: '' });
            }
            setConfirmSignOut(false);
            toast.info('Signed out and stopped active tunnels');
            onSignedOut?.();
        } catch (err) {
            setError(String(err));
            toast.error('Sign out failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function updateDesktopPref<K extends keyof DesktopPreferences>(key: K, value: DesktopPreferences[K]) {
        const nextDesktop = {
            ...settings.desktop,
            [key]: value,
        };
        const next = await settingsSave({ desktop: nextDesktop });
        onSettingsUpdated(next?.desktop ? next : { ...settings, desktop: nextDesktop });
    }

    async function handleInstallCli() {
        setBusyAction('cli-install');
        setError(null);
        try {
            const s = await cliInstall();
            setCli(s);
            toast.success('Installed telpora CLI symlink onto PATH');
        } catch (e) {
            setError(String(e));
            toast.error('CLI install failed', { description: String(e) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmUnlinkCli() {
        setBusyAction('cli-unlink');
        setError(null);
        try {
            const s = await cliUninstall();
            setCli(s);
            setConfirmUnlinkCli(false);
            toast.info('Removed Desktop-managed CLI symlink');
        } catch (e) {
            setError(String(e));
            toast.error('CLI unlink failed', { description: String(e) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleSaveDecoder() {
        setError(null);
        setBusyAction('save-decoder');
        try {
            const saved = await decodersSave(selectedDecoderStem, decoderToml);
            toast.success(`Saved custom decoder "${saved.title}"`, {
                description: 'Inspector reloaded with updated decoder.',
            });
            setDecoders(await decodersList());
        } catch (err) {
            setError(String(err));
            toast.error('Failed to save decoder', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmDeleteDecoder() {
        if (!confirmDeleteDecoder) return;
        setBusyAction('del-decoder');
        try {
            await decodersDelete(confirmDeleteDecoder.id);
            setDecoders(await decodersList());
            const deletedTitle = confirmDeleteDecoder.title;
            setConfirmDeleteDecoder(null);
            toast.success(`Deleted custom decoder "${deletedTitle}"`);
        } catch (err) {
            setError(String(err));
            toast.error('Failed to delete decoder', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleTestDecoder() {
        setError(null);
        setBusyAction('test-decoder');
        try {
            const res = await decodersTest({
                rawToml: decoderToml,
                entryId: testEntryId || null,
                path: '/webhooks/acme',
                headers: [['x-acme-signature', 'sig_123']],
                body: '{"id":"evt_42","event":"invoice.paid","data":{"customer_email":"ops@acme.dev"}}',
            });
            setTestOutput(res);
        } catch (err) {
            setError(String(err));
        } finally {
            setBusyAction(null);
        }
    }

    async function handleCheckUpdates() {
        setBusyAction('check-updates');
        try {
            const res = await appCheckUpdate();
            setUpdateInfo(res);
        } finally {
            setBusyAction(null);
        }
    }

    const userObj = whoami?.user as
        | { id?: number; name?: string; email?: string; role?: string; email_verified?: boolean }
        | undefined;
    const wsObj = (whoami?.workspace ?? usage?.workspace) as
        | { id?: number; name?: string; slug?: string; is_personal?: boolean }
        | undefined;
    const planObj = (whoami?.plan ?? usage?.plan) as { name?: string; slug?: string } | undefined;
    const tokenObj = whoami?.token as
        | { name?: string; prefix?: string; scopes?: string[]; expires_at?: string | null; last_used_at?: string | null }
        | undefined;
    const limitsObj = (usage?.limits ?? whoami?.limits) as
        | {
              max_tunnels?: number;
              max_reserved_subdomains?: number;
              max_custom_domains?: number;
              max_tcp_ports?: number;
              monthly_bandwidth_bytes?: number;
          }
        | undefined;

    const bwUsed = Number(usage?.monthly_bandwidth_used ?? 0);
    const bwLimit = Number(limitsObj?.monthly_bandwidth_bytes ?? 0);
    const bwPct = bwLimit > 0 ? Math.min(100, Math.round((bwUsed / bwLimit) * 100)) : 0;
    const monthlyRequests = Number(usage?.monthly_request_count ?? 0);

    const testEntryOptions = useMemo(
        () => [
            { value: '', label: 'Built-in sample payload' },
            ...entries.slice(0, 25).map((e) => ({
                value: e.id,
                label: `${e.method} ${e.path}`,
                description: `${e.status ?? e.kind} · ${new Date(e.started_at_ms).toLocaleTimeString()}`,
            })),
        ],
        [entries],
    );

    return (
        <div className="pb-10">
            <PageHeader
                title="Settings"
                description="Manage your account, appearance, background service, CLI, AI integrations, and webhook decoders."
            />

            {error && (
                <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">
                    <span className="break-words">{error}</span>
                    <button type="button" onClick={() => setError(null)} className="shrink-0 opacity-70 hover:opacity-100">
                        Dismiss
                    </button>
                </div>
            )}

            {/* Two-Pane Settings Layout */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[212px_minmax(0,1fr)]">
                {/* Left Settings Category Rail */}
                <aside className="lg:sticky lg:top-6 lg:self-start">
                    <nav className="flex gap-1 overflow-x-auto rounded-2xl bg-card p-2 lg:flex-col">
                        {SETTINGS_NAV.map((item) => {
                            const active = section === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setSection(item.id)}
                                    className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors ${
                                        active
                                            ? 'bg-foreground/[0.08] text-foreground'
                                            : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
                                    }`}
                                >
                                    {item.icon}
                                    <span>{item.label}</span>
                                </button>
                            );
                        })}
                    </nav>
                </aside>

                {/* Right Content Column */}
                <div className="min-w-0 space-y-5">
                    {section === 'account' && (
                        <>
                            {/* Account Identity, Workspace & Token Details */}
                            <SectionCard
                                icon={<User className="size-[18px]" />}
                                title="Account & Workspace"
                                description="Identity, workspace membership, and API token shared between Desktop and CLI."
                                action={
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            onClick={() => void openExternalUrl(settings.control_url)}
                                        >
                                            <ExternalLink className="size-3.5" />
                                            Open Console
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={refreshingAccount}
                                            onClick={() => void loadExtras()}
                                        >
                                            <RefreshCw className={`size-3.5 ${refreshingAccount ? 'animate-spin' : ''}`} />
                                            Refresh
                                        </Button>
                                        {settings.has_auth_token && (
                                            <Button
                                                variant="destructive"
                                                size="sm"
                                                onClick={() => setConfirmSignOut(true)}
                                            >
                                                <LogOut className="size-3.5" />
                                                Sign out
                                            </Button>
                                        )}
                                    </div>
                                }
                            >
                                {settings.has_auth_token ? (
                                    <div className="space-y-4">
                                        {/* Identity Hero */}
                                        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/60 bg-background/70 p-4">
                                            <div className="flex min-w-0 items-center gap-3.5">
                                                <span className="relative flex size-12 shrink-0 items-center justify-center rounded-2xl bg-foreground/[0.08] text-base font-semibold text-foreground">
                                                    {(userObj?.name ?? 'T')
                                                        .split(' ')
                                                        .map((w) => w[0])
                                                        .join('')
                                                        .slice(0, 2)
                                                        .toUpperCase()}
                                                    <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-card bg-success-solid" />
                                                </span>
                                                <div className="min-w-0">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <p className="truncate text-sm font-semibold text-foreground">
                                                            {userObj?.name ?? 'Connected Account'}
                                                        </p>
                                                        {planObj?.name && (
                                                            <Badge variant="success" className="text-[10px]">
                                                                {planObj.name}
                                                            </Badge>
                                                        )}
                                                        {userObj?.role && (
                                                            <Badge variant="outline" className="font-mono text-[10px] uppercase">
                                                                {userObj.role}
                                                            </Badge>
                                                        )}
                                                        {userObj?.email_verified && (
                                                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                                                                <CheckCircle2 className="size-3" /> Verified
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="selectable mt-0.5 truncate text-xs text-muted-foreground">
                                                        {userObj?.email ?? settings.control_url}
                                                    </p>
                                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                                        <span>
                                                            Workspace:{' '}
                                                            <strong className="font-medium text-foreground">
                                                                {wsObj?.name ?? 'Personal'}
                                                            </strong>
                                                        </span>
                                                        {wsObj?.slug && (
                                                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                                                                @{wsObj.slug}
                                                            </code>
                                                        )}
                                                        {wsObj?.is_personal !== undefined && (
                                                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                                                                {wsObj.is_personal ? 'Personal' : 'Team'}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() =>
                                                        void openExternalUrl(
                                                            `${settings.control_url.replace(/\/$/, '')}/teams/settings`,
                                                        )
                                                    }
                                                >
                                                    <ExternalLink className="size-3.5" />
                                                    Team &amp; Workspaces
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() =>
                                                        void openExternalUrl(
                                                            `${settings.control_url.replace(/\/$/, '')}/settings/security`,
                                                        )
                                                    }
                                                >
                                                    <ShieldCheck className="size-3.5" />
                                                    2FA &amp; Passkeys
                                                </Button>
                                            </div>
                                        </div>

                                        {/* Active API Token Metadata */}
                                        <div className="rounded-xl border border-border/60 bg-background/70 p-4 space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <ShieldCheck className="size-4 text-success" />
                                                    <span className="text-xs font-semibold text-foreground">
                                                        {tokenObj?.name ? `API Token: ${tokenObj.name}` : 'Active API Session'}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {(tokenObj?.prefix || settings.auth_token_masked) && (
                                                        <code className="selectable rounded-lg bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground">
                                                            {tokenObj?.prefix ? `${tokenObj.prefix}…` : settings.auth_token_masked}
                                                        </code>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                                                <span>
                                                    Console:{' '}
                                                    <span className="selectable font-mono text-foreground">
                                                        {settings.control_url}
                                                    </span>
                                                </span>
                                                <span>
                                                    Expires:{' '}
                                                    <span className="font-mono text-foreground">
                                                        {tokenObj?.expires_at
                                                            ? new Date(tokenObj.expires_at).toLocaleDateString()
                                                            : 'Never'}
                                                    </span>
                                                </span>
                                                {tokenObj?.last_used_at && (
                                                    <span>
                                                        Last used:{' '}
                                                        <span className="font-mono text-foreground">
                                                            {new Date(tokenObj.last_used_at).toLocaleString()}
                                                        </span>
                                                    </span>
                                                )}
                                            </div>
                                            {Array.isArray(tokenObj?.scopes) && tokenObj.scopes.length > 0 && (
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                                                        Scopes:
                                                    </span>
                                                    {tokenObj.scopes.map((sc) => (
                                                        <Badge key={sc} variant="secondary" className="font-mono text-[10px]">
                                                            {sc}
                                                        </Badge>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        {/* Plan Quotas & Usage Breakdown */}
                                        {(usage || limitsObj) && (
                                            <div className="space-y-3">
                                                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                                    <QuotaTile
                                                        label="Active Tunnels"
                                                        used={Number(usage?.active_tunnel_count ?? 0)}
                                                        limit={limitsObj?.max_tunnels}
                                                    />
                                                    <QuotaTile
                                                        label="Subdomains"
                                                        used={Number(usage?.reserved_subdomain_count ?? 0)}
                                                        limit={limitsObj?.max_reserved_subdomains}
                                                    />
                                                    <QuotaTile
                                                        label="Custom Domains"
                                                        used={Number(usage?.custom_domain_count ?? 0)}
                                                        limit={limitsObj?.max_custom_domains}
                                                    />
                                                    <QuotaTile
                                                        label="TCP Ports"
                                                        used={Number(usage?.static_tcp_port_count ?? 0)}
                                                        limit={limitsObj?.max_tcp_ports}
                                                    />
                                                </div>

                                                <div className="rounded-xl border border-border/60 bg-background/60 p-3.5">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                        <span className="flex items-center gap-1.5 text-muted-foreground">
                                                            <Activity className="size-3.5" />
                                                            Monthly Bandwidth
                                                            {monthlyRequests > 0 && (
                                                                <span className="font-mono text-[11px] text-muted-foreground/80">
                                                                    ({monthlyRequests.toLocaleString()} requests)
                                                                </span>
                                                            )}
                                                        </span>
                                                        <span className="font-mono font-medium tabular-nums text-foreground">
                                                            {formatBytes(bwUsed, true)}
                                                            {bwLimit > 0 ? ` / ${formatBytes(bwLimit, true)}` : ' · Unlimited'}
                                                        </span>
                                                    </div>
                                                    {bwLimit > 0 && (
                                                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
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
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <div className="space-y-4 rounded-xl border border-border/60 bg-background/70 p-4">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-medium text-foreground">
                                                    One-Click Browser Sign-In
                                                </p>
                                                <p className="mt-0.5 text-xs text-muted-foreground">
                                                    Authorize against{' '}
                                                    <code className="font-mono text-foreground">{settings.control_url}</code>{' '}
                                                    via OAuth Device Flow.
                                                </p>
                                            </div>
                                            <Button
                                                disabled={busyAction === 'device-login'}
                                                onClick={() => void handleStartDeviceLogin()}
                                            >
                                                {busyAction === 'device-login' ? (
                                                    <Loader2 className="size-4 animate-spin" />
                                                ) : (
                                                    <ExternalLink className="size-4" />
                                                )}
                                                Sign in via Browser
                                            </Button>
                                        </div>

                                        {deviceSession && (
                                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-success/10 px-4 py-3 text-xs text-success">
                                                <span>
                                                    Verification Code:{' '}
                                                    <strong className="selectable font-mono text-sm">
                                                        {deviceSession.user_code}
                                                    </strong>
                                                </span>
                                                <span>{deviceStatus}</span>
                                            </div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-2 border-t border-border/50 pt-4">
                                            <Input
                                                type="password"
                                                placeholder="Or paste an API token (tlp_live_…)"
                                                value={manualToken}
                                                onChange={(e) => setManualToken(e.target.value)}
                                                className="min-w-[220px] flex-1 font-mono text-xs"
                                            />
                                            <Button
                                                variant="secondary"
                                                size="default"
                                                disabled={busyAction === 'manual-signin' || !manualToken.trim()}
                                                onClick={() => void handleManualSignIn()}
                                            >
                                                {busyAction === 'manual-signin' ? (
                                                    <Loader2 className="size-4 animate-spin" />
                                                ) : (
                                                    <KeyRound className="size-4" />
                                                )}
                                                Connect Token
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </SectionCard>

                            {/* Background Service Status */}
                            {daemon && (
                                <SectionCard
                                    icon={<Cpu className="size-[18px]" />}
                                    title="Background Service"
                                    description="Keeps tunnels, live traffic, and rules synced between the Desktop app and CLI."
                                    action={
                                        <Badge variant={daemon.connected ? 'success' : 'destructive'}>
                                            {daemon.connected
                                                ? daemon.mode.startsWith('remote') || daemon.mode.startsWith('external')
                                                    ? 'Running · Shared'
                                                    : 'Running'
                                                : 'Stopped'}
                                        </Badge>
                                    }
                                >
                                    <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                                        <div className="rounded-xl border border-border/60 bg-background/60 p-3 space-y-1.5">
                                            <div className="flex justify-between">
                                                <span className="text-muted-foreground">Process PID</span>
                                                <span className="font-mono font-medium">{daemon.pid ?? '—'}</span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted-foreground">Uptime</span>
                                                <span className="font-mono font-medium tabular-nums">
                                                    {formatUptime(daemon.uptime_secs)}
                                                </span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-muted-foreground">Version</span>
                                                <span className="font-mono font-medium">
                                                    v{daemon.version ?? settings.app_version}
                                                </span>
                                            </div>
                                            {daemon.inspector_url && (
                                                <div className="flex items-center justify-between pt-1">
                                                    <span className="text-muted-foreground">Web Inspector</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => void openExternalUrl(daemon.inspector_url!)}
                                                        className="inline-flex items-center gap-1 font-mono text-success hover:underline"
                                                    >
                                                        {daemon.inspector_url}
                                                        <ExternalLink className="size-3" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        <div className="rounded-xl border border-border/60 bg-background/60 p-3 space-y-2">
                                            {[
                                                { key: 'sock', label: 'Socket Path', val: daemon.socket_path },
                                                { key: 'cfg', label: 'Config File', val: daemon.config_path },
                                                { key: 'log', label: 'Log File', val: daemon.log_path },
                                            ].map((item) => (
                                                <div key={item.key} className="flex items-center justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <span className="block text-[10px] text-muted-foreground">
                                                            {item.label}
                                                        </span>
                                                        <span className="selectable block truncate font-mono text-[11px] text-foreground">
                                                            {item.val || '—'}
                                                        </span>
                                                    </div>
                                                    {item.val && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            onClick={() => void handleCopyText(item.key, item.val)}
                                                            title={`Copy ${item.label}`}
                                                        >
                                                            {copiedKey === item.key ? (
                                                                <Check className="size-3 text-success" />
                                                            ) : (
                                                                <Copy className="size-3" />
                                                            )}
                                                        </Button>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </SectionCard>
                            )}
                        </>
                    )}

                    {section === 'appearance' && (
                        <>
                            <SectionCard
                                icon={<Palette className="size-[18px]" />}
                                title="Appearance"
                                description="Choose how Telpora looks across Desktop and tray views."
                            >
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    {(
                                        [
                                            { id: 'light', label: 'Light' },
                                            { id: 'dark', label: 'Dark' },
                                            { id: 'system', label: 'System' },
                                        ] as const
                                    ).map((opt) => {
                                        const selected = settings.desktop.theme === opt.id;
                                        return (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => void updateDesktopPref('theme', opt.id)}
                                                className={`rounded-xl p-2.5 text-left transition-colors ${
                                                    selected
                                                        ? 'bg-foreground/[0.08] ring-1 ring-foreground/20'
                                                        : 'bg-background/60 hover:bg-foreground/[0.04]'
                                                }`}
                                            >
                                                {opt.id === 'system' ? (
                                                    <div className="relative overflow-hidden rounded-lg">
                                                        <ThemeMiniPreview mode="light" />
                                                        <div className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
                                                            <ThemeMiniPreview mode="dark" />
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <ThemeMiniPreview mode={opt.id} />
                                                )}
                                                <div className="mt-2.5 flex items-center justify-between px-1 text-sm font-medium text-foreground">
                                                    <span>{opt.label}</span>
                                                    <Check className={`size-4 ${selected ? 'opacity-100' : 'opacity-0'}`} />
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </SectionCard>

                            <SectionCard
                                icon={<Bell className="size-[18px]" />}
                                title="Behavior & Notifications"
                                description="Control startup behavior, menu bar lifecycle, and actionable alerts."
                            >
                                <div className="divide-y divide-border/50">
                                    <ToggleRow
                                        title="Launch at login"
                                        description="Start Telpora quietly in the background when you sign in to your computer."
                                        checked={settings.desktop.launch_at_login}
                                        onCheckedChange={(v) => void updateDesktopPref('launch_at_login', v)}
                                    />
                                    <ToggleRow
                                        title="Keep running in Menu Bar / Tray"
                                        description="Closing the main window hides it to the tray without disconnecting active tunnels."
                                        checked={settings.desktop.close_to_tray}
                                        onCheckedChange={(v) => void updateDesktopPref('close_to_tray', v)}
                                    />
                                    <ToggleRow
                                        title="HTTP 5xx error alerts"
                                        description="Show an actionable notification with Inspect & Replay whenever a tunneled local app returns 5xx."
                                        checked={settings.desktop.notify_on_5xx}
                                        onCheckedChange={(v) => void updateDesktopPref('notify_on_5xx', v)}
                                    />
                                    <ToggleRow
                                        title="Tunnel disconnect alerts"
                                        description="Notify when a live tunnel loses edge connectivity unexpectedly."
                                        checked={settings.desktop.notify_on_disconnect}
                                        onCheckedChange={(v) => void updateDesktopPref('notify_on_disconnect', v)}
                                    />
                                    <ToggleRow
                                        title="Inbox replay alerts"
                                        description="Notify when queued offline webhooks finish replaying into your local service."
                                        checked={settings.desktop.notify_on_inbox_replay}
                                        onCheckedChange={(v) => void updateDesktopPref('notify_on_inbox_replay', v)}
                                    />
                                    <ToggleRow
                                        title="Background OS notifications"
                                        description="Send native OS banners when Telpora is minimized or unfocused (in-app actionable notifications always appear when open)."
                                        checked={settings.desktop.os_notifications ?? true}
                                        onCheckedChange={(v) => void updateDesktopPref('os_notifications', v)}
                                    />
                                </div>
                            </SectionCard>

                            {onToggleDemoMode && (
                                <SectionCard
                                    icon={<FlaskConical className="size-[18px] text-amber-500" />}
                                    title="Demo Mode"
                                    description="Explore Telpora with sample tunnels, traffic, and cloud data without touching your real account."
                                    action={
                                        <div className="flex flex-wrap items-center gap-2">
                                            {onOpenWizard && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => onOpenWizard('welcome')}
                                                >
                                                    <Sparkles className="size-3.5" />
                                                    Preview Setup Wizard
                                                </Button>
                                            )}
                                            {demoMode && onResetDemoData ? (
                                                <Button variant="outline" size="sm" onClick={onResetDemoData}>
                                                    <RotateCcw className="size-3.5" />
                                                    Reset Demo Data
                                                </Button>
                                            ) : (
                                                <Badge variant={demoMode ? 'warning' : 'secondary'}>
                                                    {demoMode ? 'Active' : 'Off'}
                                                </Badge>
                                            )}
                                        </div>
                                    }
                                >
                                    <div className="divide-y divide-border/50">
                                        <ToggleRow
                                            title="Enable Demo Mode"
                                            description="Uses sample data only. Your real tunnels, settings, and account stay untouched."
                                            checked={demoMode}
                                            onCheckedChange={onToggleDemoMode}
                                        />
                                    </div>
                                </SectionCard>
                            )}
                        </>
                    )}

                    {section === 'ai' && <AiMcpSettingsPanel />}

                    {section === 'cli' && (
                        <>
                            <SectionCard
                                icon={<Terminal className="size-[18px]" />}
                                title="Command Line (CLI)"
                                description="Install the telpora command in your terminal so CLI and Desktop share sessions and settings."
                                action={
                                    <Badge
                                        variant={
                                            cli.state === 'installed'
                                                ? 'success'
                                                : cli.state === 'standalone_detected'
                                                  ? 'secondary'
                                                  : 'warning'
                                        }
                                    >
                                        {cli.state === 'installed'
                                            ? 'Installed'
                                            : cli.state === 'outdated'
                                              ? 'Update Available'
                                              : cli.state === 'standalone_detected'
                                                ? 'Standalone CLI'
                                                : cli.state === 'not_installed'
                                                  ? 'Not Linked'
                                                  : 'Dev Mode'}
                                    </Badge>
                                }
                            >
                                <div className="space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-background/70 p-4">
                                        <p className="min-w-0 flex-1 break-all font-mono text-xs text-muted-foreground">
                                            {cli.state === 'installed' && `Linked at ${cli.link_path} → ${cli.target_path}`}
                                            {cli.state === 'outdated' && `Outdated link at ${cli.link_path}`}
                                            {cli.state === 'standalone_detected' &&
                                                `Existing binary at ${cli.existing_path} (left untouched)`}
                                            {cli.state === 'not_installed' && `Bundled binary ready at ${cli.bundled_path}`}
                                            {cli.state === 'bundled_missing' &&
                                                'Run ./scripts/build-sidecar.sh to stage the bundled binary.'}
                                        </p>
                                        <div className="flex shrink-0 items-center gap-2">
                                            <Button
                                                size="sm"
                                                disabled={busyAction === 'cli-install'}
                                                onClick={() => void handleInstallCli()}
                                            >
                                                {busyAction === 'cli-install' && (
                                                    <Loader2 className="size-3.5 animate-spin" />
                                                )}
                                                Install / Reinstall
                                            </Button>
                                            {cli.state === 'installed' && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => setConfirmUnlinkCli(true)}
                                                >
                                                    Unlink
                                                </Button>
                                            )}
                                        </div>
                                    </div>

                                    <div className="divide-y divide-border/50">
                                        <ToggleRow
                                            title="Auto-install CLI on first launch"
                                            description="Automatically ensure the telpora command is available in your shell PATH."
                                            checked={settings.desktop.auto_install_cli}
                                            onCheckedChange={(v) => void updateDesktopPref('auto_install_cli', v)}
                                        />
                                    </div>
                                </div>
                            </SectionCard>

                            <SectionCard
                                icon={<SlidersHorizontal className="size-[18px]" />}
                                title="Local Configuration"
                                description="Active defaults read from ~/.config/telpora/config.toml."
                            >
                                <div className="divide-y divide-border/50 text-xs">
                                    <div className="flex items-center justify-between py-3 first:pt-0">
                                        <span className="text-muted-foreground">Console URL</span>
                                        <span className="selectable font-mono font-medium text-foreground">
                                            {settings.control_url}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between py-3">
                                        <span className="text-muted-foreground">Default Region</span>
                                        <span className="font-mono font-medium text-foreground">
                                            {settings.default_region}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between py-3">
                                        <span className="text-muted-foreground">Local Inspector Port</span>
                                        <span className="font-mono font-medium tabular-nums text-foreground">
                                            {settings.inspector_port}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between py-3 last:pb-0">
                                        <span className="text-muted-foreground">Request History Limit</span>
                                        <span className="font-mono font-medium tabular-nums text-foreground">
                                            {settings.max_logged_requests} requests
                                        </span>
                                    </div>
                                </div>
                            </SectionCard>
                        </>
                    )}

                    {section === 'decoders' && (
                        <SectionCard
                            icon={<Code2 className="size-[18px]" />}
                            title="Webhook Decoders"
                            description="View built-in webhook parsers or create and test your own TOML decoders."
                            action={
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        setSelectedDecoderStem('custom-provider');
                                        setDecoderToml(SAMPLE_CUSTOM_DECODER);
                                        setTestOutput(undefined);
                                    }}
                                >
                                    <Plus className="size-3.5" />
                                    New Decoder
                                </Button>
                            }
                        >
                            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                                <div className="min-w-0 xl:col-span-4">
                                    <div className="max-h-96 divide-y divide-border/50 overflow-y-auto rounded-xl border border-border/60 bg-background/70">
                                        {decoders.map((d) => {
                                            const active = selectedDecoderStem === d.id;
                                            return (
                                                <div
                                                    key={`${d.source}-${d.id}`}
                                                    className={`flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                                                        active ? 'bg-foreground/[0.08]' : 'hover:bg-foreground/[0.03]'
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedDecoderStem(d.id);
                                                            setDecoderToml(d.raw_toml);
                                                            setTestOutput(undefined);
                                                        }}
                                                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                                                    >
                                                        <span
                                                            className="size-2.5 shrink-0 rounded-full"
                                                            style={{ backgroundColor: d.badge_color }}
                                                        />
                                                        <span className="truncate text-xs font-medium text-foreground">
                                                            {d.title}
                                                        </span>
                                                        <Badge variant="secondary" className="shrink-0 text-[10px]">
                                                            {d.is_builtin ? 'built-in' : 'custom'}
                                                        </Badge>
                                                    </button>
                                                    {!d.is_builtin && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            aria-label={`Delete ${d.title}`}
                                                            onClick={() => setConfirmDeleteDecoder(d)}
                                                        >
                                                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                        </Button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="min-w-0 space-y-3 xl:col-span-8">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Input
                                            value={selectedDecoderStem}
                                            onChange={(e) => setSelectedDecoderStem(e.target.value)}
                                            placeholder="decoder-filename"
                                            className="h-8 w-40 font-mono text-xs"
                                        />
                                        <AppSelect
                                            size="sm"
                                            value={testEntryId}
                                            onValueChange={setTestEntryId}
                                            options={testEntryOptions}
                                            className="min-w-[180px] flex-1 font-mono"
                                            aria-label="Test request payload"
                                        />
                                        <Button
                                            variant="secondary"
                                            size="sm"
                                            disabled={busyAction === 'test-decoder'}
                                            onClick={() => void handleTestDecoder()}
                                        >
                                            {busyAction === 'test-decoder' ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : (
                                                <Play className="size-3.5" />
                                            )}
                                            Test
                                        </Button>
                                        <Button
                                            size="sm"
                                            disabled={busyAction === 'save-decoder'}
                                            onClick={() => void handleSaveDecoder()}
                                        >
                                            {busyAction === 'save-decoder' ? (
                                                <Loader2 className="size-3.5 animate-spin" />
                                            ) : (
                                                <Check className="size-3.5" />
                                            )}
                                            Save
                                        </Button>
                                    </div>

                                    <CodeEditor
                                        label={`${selectedDecoderStem || 'decoder'}.toml`}
                                        value={decoderToml}
                                        onChange={setDecoderToml}
                                        language="toml"
                                        minHeight="240px"
                                        maxHeight="380px"
                                    />

                                    {testOutput !== undefined && (
                                        <div>
                                            {testOutput ? (
                                                <CodeEditor
                                                    label="Decoded Webhook Output"
                                                    value={JSON.stringify(testOutput, null, 2)}
                                                    language="json"
                                                    readOnly
                                                    minHeight="100px"
                                                    maxHeight="220px"
                                                />
                                            ) : (
                                                <div className="rounded-xl border border-border/60 bg-background/80 p-3.5 text-xs text-muted-foreground">
                                                    Decoder TOML is valid, but did not match the tested request.
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </SectionCard>
                    )}

                    {section === 'updates' && (
                        <SectionCard
                            icon={<Sparkles className="size-[18px]" />}
                            title="Software Updates"
                            description={`Telpora Desktop v${settings.app_version}`}
                            action={
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={busyAction === 'check-updates'}
                                    onClick={() => void handleCheckUpdates()}
                                >
                                    <RefreshCw
                                        className={`size-3.5 ${busyAction === 'check-updates' ? 'animate-spin' : ''}`}
                                    />
                                    Check for Updates
                                </Button>
                            }
                        >
                            {updateInfo ? (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-background/70 p-4 text-xs">
                                    <div className="flex items-center gap-2.5">
                                        <span className="size-2.5 rounded-full border-2 border-success-solid" />
                                        <span className="font-medium text-foreground">
                                            {updateInfo.update_available && updateInfo.latest
                                                ? `Version ${updateInfo.latest.latest_version} is available.`
                                                : `You are up to date on v${updateInfo.current_version}.`}
                                        </span>
                                    </div>
                                    {updateInfo.update_available && updateInfo.latest && (
                                        <Button
                                            size="sm"
                                            onClick={() => void openExternalUrl(updateInfo.latest!.release_url)}
                                        >
                                            <Download className="size-3.5" />
                                            Download Release
                                        </Button>
                                    )}
                                </div>
                            ) : (
                                <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                                    <Globe className="size-4" />
                                    <span>Checks GitHub releases for signed Telpora Desktop and CLI updates.</span>
                                </div>
                            )}
                        </SectionCard>
                    )}
                </div>
            </div>

            {/* Danger Confirmations */}
            <ConfirmDialog
                open={confirmSignOut}
                onOpenChange={setConfirmSignOut}
                title="Sign out of Telpora?"
                description="This removes your saved API token from Desktop and CLI and disconnects all active tunnels."
                confirmLabel="Sign out"
                busy={busyAction === 'signout'}
                onConfirm={handleConfirmSignOut}
            />

            <ConfirmDialog
                open={confirmUnlinkCli}
                onOpenChange={setConfirmUnlinkCli}
                title="Unlink bundled telpora CLI?"
                description="This removes the Desktop-managed symlink from your PATH. You can reinstall it anytime."
                confirmLabel="Unlink CLI"
                busy={busyAction === 'cli-unlink'}
                onConfirm={handleConfirmUnlinkCli}
            />

            <ConfirmDialog
                open={Boolean(confirmDeleteDecoder)}
                onOpenChange={(open) => !open && setConfirmDeleteDecoder(null)}
                title={`Delete custom decoder "${confirmDeleteDecoder?.title ?? ''}"?`}
                description="This deletes the custom TOML decoder file and reloads the Inspector registry."
                confirmLabel="Delete Decoder"
                busy={busyAction === 'del-decoder'}
                onConfirm={handleConfirmDeleteDecoder}
            />
        </div>
    );
}
