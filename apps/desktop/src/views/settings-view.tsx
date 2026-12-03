import { formatBytes } from '@telpora/shared/format';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { NativeSelect as Select } from '@telpora/ui/native-select';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import { Textarea } from '@telpora/ui/textarea';
import {
    Bell,
    Check,
    Code2,
    Download,
    ExternalLink,
    Globe,
    KeyRound,
    LogOut,
    Palette,
    Play,
    Plus,
    RefreshCw,
    SlidersHorizontal,
    Sparkles,
    Terminal,
    Trash2,
    User,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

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
    decodersDelete,
    decodersList,
    decodersSave,
    decodersTest,
    openExternalUrl,
    settingsSave,
} from '@/lib/tauri';
import type {
    CliInstallStatus,
    DecodedWebhook,
    DecoderSummary,
    DesktopPreferences,
    DesktopSettingsResponse,
    DeviceCodeSession,
    TrafficEntry,
    UpdateCheckResult,
} from '@/lib/types';

type SettingsSectionId = 'account' | 'appearance' | 'cli' | 'decoders' | 'updates';

interface SettingsViewProps {
    settings: DesktopSettingsResponse;
    entries: TrafficEntry[];
    onSettingsUpdated: (next: DesktopSettingsResponse) => void;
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
                {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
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

/** Miniature live theme preview card (Openship AppearanceSetting pattern) */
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
    { id: 'cli', label: 'CLI & Runtime', icon: <Terminal className="size-4" /> },
    { id: 'decoders', label: 'Decoders', icon: <Code2 className="size-4" /> },
    { id: 'updates', label: 'Updates', icon: <Download className="size-4" /> },
];

export function SettingsView({ settings, entries, onSettingsUpdated }: SettingsViewProps) {
    const [section, setSection] = useState<SettingsSectionId>('account');
    const [controlUrl, setControlUrl] = useState(settings.control_url);
    const [manualToken, setManualToken] = useState('');
    const [whoami, setWhoami] = useState<Record<string, unknown> | null>(null);
    const [usage, setUsage] = useState<Record<string, unknown> | null>(null);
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

    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const loadExtras = useCallback(async () => {
        const [c, d] = await Promise.all([cliStatus(), decodersList()]);
        setCli(c);
        setDecoders(d);

        if (settings.has_auth_token) {
            authWhoami().then(setWhoami).catch(() => setWhoami(null));
            cloudUsage().then(setUsage).catch(() => setUsage(null));
        } else {
            setWhoami(null);
            setUsage(null);
        }
    }, [settings.has_auth_token]);

    useEffect(() => {
        void loadExtras();
        return () => {
            if (pollRef.current) window.clearInterval(pollRef.current);
        };
    }, [loadExtras]);

    async function handleStartDeviceLogin() {
        setError(null);
        setDeviceStatus('Initiating browser login…');
        try {
            const session = await authStartDeviceFlow(controlUrl);
            setDeviceSession(session);
            setDeviceStatus(`Waiting for approval of code ${session.user_code}…`);
            await openExternalUrl(session.verification_uri_complete);

            if (pollRef.current) window.clearInterval(pollRef.current);
            pollRef.current = window.setInterval(async () => {
                const res = await authPollDeviceFlow(session.device_code, controlUrl);
                if (res.status === 'approved') {
                    if (pollRef.current) window.clearInterval(pollRef.current);
                    setDeviceSession(null);
                    setDeviceStatus(null);
                    setNotice('Signed in via Device Flow.');
                    const next = await settingsSave({ control_url: controlUrl });
                    if (next?.desktop) onSettingsUpdated(next);
                } else if (res.status === 'denied' || res.status === 'expired' || res.status === 'error') {
                    if (pollRef.current) window.clearInterval(pollRef.current);
                    setDeviceSession(null);
                    setError(res.status === 'error' ? res.message : `Device flow ${res.status}.`);
                }
            }, Math.max(2000, session.interval * 1000));
        } catch (err) {
            setError(String(err));
            setDeviceStatus(null);
        }
    }

    async function handleManualSignIn() {
        if (!manualToken.trim()) return;
        setError(null);
        try {
            const w = await authSetToken(manualToken.trim(), controlUrl);
            setWhoami(w);
            setManualToken('');
            setNotice('API token verified and saved to ~/.config/telpora/config.toml.');
            const next = await settingsSave({ control_url: controlUrl });
            if (next?.desktop) onSettingsUpdated(next);
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleLogout() {
        await authLogout();
        setWhoami(null);
        setUsage(null);
        const next = await settingsSave({});
        if (next?.desktop) {
            onSettingsUpdated(next);
        } else {
            onSettingsUpdated({ ...settings, has_auth_token: false, auth_token_masked: '' });
        }
        setNotice('Signed out.');
    }

    async function updateDesktopPref<K extends keyof DesktopPreferences>(key: K, value: DesktopPreferences[K]) {
        const nextDesktop = {
            ...settings.desktop,
            [key]: value,
        };
        const next = await settingsSave({ desktop: nextDesktop });
        onSettingsUpdated(next?.desktop ? next : { ...settings, desktop: nextDesktop });
    }

    async function handleSaveDecoder() {
        setError(null);
        try {
            const saved = await decodersSave(selectedDecoderStem, decoderToml);
            setNotice(`Saved custom decoder "${saved.title}" and hot-reloaded Inspector.`);
            setDecoders(await decodersList());
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleTestDecoder() {
        setError(null);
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
        }
    }

    async function handleCheckUpdates() {
        const res = await appCheckUpdate();
        setUpdateInfo(res);
    }

    const userObj = whoami?.user as { name?: string; email?: string } | undefined;
    const wsObj = (whoami?.workspace ?? usage?.workspace) as { name?: string; slug?: string } | undefined;
    const planObj = (whoami?.plan ?? usage?.plan) as { name?: string } | undefined;
    const bwUsed = Number(usage?.monthly_bandwidth_used ?? 0);
    const bwLimit = Number((usage?.limits as { monthly_bandwidth_bytes?: number } | undefined)?.monthly_bandwidth_bytes ?? 0);
    const bwPct = bwLimit > 0 ? Math.min(100, Math.round((bwUsed / bwLimit) * 100)) : 0;

    return (
        <div className="pb-10">
            <PageHeader
                title="Settings"
                description="Manage your cloud connection, appearance, bundled CLI, and custom webhook decoders."
            />

            {notice && (
                <div className="mb-5 flex items-center justify-between rounded-2xl bg-success/10 px-4 py-3 text-xs font-medium text-success">
                    <span>{notice}</span>
                    <button type="button" onClick={() => setNotice(null)} className="opacity-70 hover:opacity-100">
                        Dismiss
                    </button>
                </div>
            )}
            {error && (
                <div className="mb-5 flex items-center justify-between rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">
                    <span>{error}</span>
                    <button type="button" onClick={() => setError(null)} className="opacity-70 hover:opacity-100">
                        Dismiss
                    </button>
                </div>
            )}

            {/* Openship Two-Pane Settings Layout */}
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
                            <SectionCard
                                icon={<User className="size-[18px]" />}
                                title="Account & Workspace"
                                description="Credentials stay synced with ~/.config/telpora/config.toml across Desktop and CLI."
                                action={
                                    settings.has_auth_token ? (
                                        <Button variant="outline" size="sm" onClick={() => void handleLogout()}>
                                            <LogOut className="size-3.5" />
                                            Sign out
                                        </Button>
                                    ) : undefined
                                }
                            >
                                <div className="space-y-5">
                                    <div className="flex flex-wrap items-end gap-2.5">
                                        <label className="min-w-[240px] flex-1 space-y-1.5">
                                            <span className="text-xs font-medium text-muted-foreground">
                                                Control Plane URL
                                            </span>
                                            <Input
                                                value={controlUrl}
                                                onChange={(e) => setControlUrl(e.target.value)}
                                                className="font-mono text-xs"
                                            />
                                        </label>
                                        <Button
                                            variant="secondary"
                                            onClick={() =>
                                                void settingsSave({ control_url: controlUrl }).then((next) => {
                                                    if (next?.desktop) onSettingsUpdated(next);
                                                    setNotice('Saved Control Plane URL.');
                                                })
                                            }
                                        >
                                            Save URL
                                        </Button>
                                    </div>

                                    {settings.has_auth_token ? (
                                        <div className="space-y-4 rounded-xl bg-background/70 p-4">
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <div className="flex items-center gap-3">
                                                    <span className="flex size-10 items-center justify-center rounded-full bg-foreground/[0.08] text-sm font-semibold text-foreground">
                                                        {(userObj?.name ?? 'T')[0]?.toUpperCase()}
                                                    </span>
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <p className="text-sm font-semibold text-foreground">
                                                                {userObj?.name ?? 'Connected Account'}
                                                            </p>
                                                            <Badge variant="success">Authenticated</Badge>
                                                        </div>
                                                        <p className="mt-0.5 text-xs text-muted-foreground">
                                                            {userObj?.email ?? settings.control_url} ·{' '}
                                                            {wsObj?.name ?? 'Personal'} ({planObj?.name ?? 'Active'})
                                                        </p>
                                                    </div>
                                                </div>
                                                {settings.auth_token_masked && (
                                                    <span className="rounded-lg bg-muted px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
                                                        {settings.auth_token_masked}
                                                    </span>
                                                )}
                                            </div>

                                            {usage && (
                                                <div className="border-t border-border/50 pt-3.5">
                                                    <div className="flex items-center justify-between text-xs">
                                                        <span className="text-muted-foreground">Monthly Bandwidth</span>
                                                        <span className="font-mono font-medium tabular-nums text-foreground">
                                                            {formatBytes(bwUsed, true)}
                                                            {bwLimit > 0 ? ` / ${formatBytes(bwLimit, true)}` : ' · Unlimited'}
                                                        </span>
                                                    </div>
                                                    {bwLimit > 0 && (
                                                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                                            <div
                                                                className="h-full rounded-full bg-success-solid transition-all"
                                                                style={{ width: `${bwPct}%` }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="space-y-4 rounded-xl bg-background/70 p-4">
                                            <div className="flex flex-wrap items-center justify-between gap-3">
                                                <div>
                                                    <p className="text-sm font-medium text-foreground">
                                                        One-Click Browser Sign-In
                                                    </p>
                                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                                        Authorize via OAuth Device Flow to mint a scoped token for Desktop and CLI.
                                                    </p>
                                                </div>
                                                <Button onClick={() => void handleStartDeviceLogin()}>
                                                    <ExternalLink className="size-4" />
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
                                                <Button variant="secondary" onClick={() => void handleManualSignIn()}>
                                                    <KeyRound className="size-3.5" />
                                                    Connect Token
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </SectionCard>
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
                                description="Control startup behavior, menu bar lifecycle, and native OS alerts."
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
                                        description="Show a native notification whenever a tunneled local app returns a 5xx response."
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
                                </div>
                            </SectionCard>
                        </>
                    )}

                    {section === 'cli' && (
                        <>
                            <SectionCard
                                icon={<Terminal className="size-[18px]" />}
                                title="Bundled telpora CLI"
                                description="Link the embedded CLI binary onto PATH so terminal commands share config and tokens."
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
                                        <p className="font-mono text-xs text-muted-foreground">
                                            {cli.state === 'installed' && `Linked at ${cli.link_path} → ${cli.target_path}`}
                                            {cli.state === 'outdated' && `Outdated link at ${cli.link_path}`}
                                            {cli.state === 'standalone_detected' &&
                                                `Existing binary at ${cli.existing_path} (left untouched)`}
                                            {cli.state === 'not_installed' && `Bundled binary ready at ${cli.bundled_path}`}
                                            {cli.state === 'bundled_missing' &&
                                                'Run ./scripts/build-sidecar.sh to stage the bundled binary.'}
                                        </p>
                                        <div className="flex items-center gap-2">
                                            <Button
                                                size="sm"
                                                onClick={() =>
                                                    void cliInstall()
                                                        .then((s) => {
                                                            setCli(s);
                                                            setNotice('Installed telpora CLI symlink onto PATH.');
                                                        })
                                                        .catch((e) => setError(String(e)))
                                                }
                                            >
                                                Install / Reinstall
                                            </Button>
                                            {cli.state === 'installed' && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() =>
                                                        void cliUninstall()
                                                            .then((s) => {
                                                                setCli(s);
                                                                setNotice('Removed Desktop-managed CLI symlink.');
                                                            })
                                                            .catch((e) => setError(String(e)))
                                                    }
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
                                title="Local Runtime"
                                description="Active defaults read from ~/.config/telpora/config.toml."
                            >
                                <div className="divide-y divide-border/50 text-xs">
                                    <div className="flex items-center justify-between py-3 first:pt-0">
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
                                        <span className="text-muted-foreground">Ring Buffer Capacity</span>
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
                            title="Webhook Decoder Studio"
                            description="Inspect built-in decoders or author, live-test, and hot-reload custom TOML decoders."
                            action={
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                        setSelectedDecoderStem('custom-provider');
                                        setDecoderToml(SAMPLE_CUSTOM_DECODER);
                                    }}
                                >
                                    <Plus className="size-3.5" />
                                    New Decoder
                                </Button>
                            }
                        >
                            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                                <div className="xl:col-span-4">
                                    <div className="max-h-80 divide-y divide-border/50 overflow-y-auto rounded-xl bg-background/70">
                                        {decoders.map((d) => {
                                            const active = selectedDecoderStem === d.id;
                                            return (
                                                <div
                                                    key={`${d.source}-${d.id}`}
                                                    className={`flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                                                        active ? 'bg-foreground/[0.06]' : 'hover:bg-foreground/[0.03]'
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedDecoderStem(d.id);
                                                            setDecoderToml(d.raw_toml);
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
                                                        <Badge variant="secondary" className="text-[10px]">
                                                            {d.is_builtin ? 'built-in' : 'custom'}
                                                        </Badge>
                                                    </button>
                                                    {!d.is_builtin && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-xs"
                                                            onClick={() =>
                                                                void decodersDelete(d.id).then(() =>
                                                                    decodersList().then(setDecoders),
                                                                )
                                                            }
                                                        >
                                                            <Trash2 className="size-3.5 text-muted-foreground" />
                                                        </Button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="space-y-3 xl:col-span-8">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Input
                                            value={selectedDecoderStem}
                                            onChange={(e) => setSelectedDecoderStem(e.target.value)}
                                            placeholder="decoder-filename"
                                            className="w-44 font-mono text-xs"
                                        />
                                        <Select
                                            value={testEntryId}
                                            onChange={(e) => setTestEntryId(e.target.value)}
                                            className="min-w-[180px] flex-1 font-mono"
                                        >
                                            <option value="">Built-in sample payload</option>
                                            {entries.slice(0, 20).map((e) => (
                                                <option key={e.id} value={e.id}>
                                                    {e.method} {e.path}
                                                </option>
                                            ))}
                                        </Select>
                                        <Button variant="secondary" size="sm" onClick={() => void handleTestDecoder()}>
                                            <Play className="size-3.5" />
                                            Test
                                        </Button>
                                        <Button size="sm" onClick={() => void handleSaveDecoder()}>
                                            <Check className="size-3.5" />
                                            Save
                                        </Button>
                                    </div>

                                    <Textarea
                                        rows={11}
                                        value={decoderToml}
                                        onChange={(e) => setDecoderToml(e.target.value)}
                                        className="font-mono text-xs"
                                    />

                                    {testOutput !== undefined && (
                                        <div className="rounded-xl bg-background/80 p-3.5 font-mono text-xs">
                                            {testOutput ? (
                                                <pre className="overflow-x-auto whitespace-pre-wrap text-foreground">
                                                    {JSON.stringify(testOutput, null, 2)}
                                                </pre>
                                            ) : (
                                                <span className="text-muted-foreground">
                                                    Decoder is valid, but did not match the tested request.
                                                </span>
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
                                <Button variant="secondary" size="sm" onClick={() => void handleCheckUpdates()}>
                                    <RefreshCw className="size-3.5" />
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
        </div>
    );
}
