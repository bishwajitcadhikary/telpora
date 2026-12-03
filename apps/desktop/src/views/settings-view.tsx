import {
    Check,
    Code2,
    Download,
    ExternalLink,
    KeyRound,
    LogOut,
    Play,
    Plus,
    RefreshCw,
    Terminal,
    Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input, Select, Textarea } from '@telpora/ui/input';
import { Switch } from '@telpora/ui/switch';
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

export function SettingsView({ settings, entries, onSettingsUpdated }: SettingsViewProps) {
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
                    setNotice('Signed in via Device Flow!');
                    const next = await settingsSave({ control_url: controlUrl });
                    onSettingsUpdated(next);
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
            onSettingsUpdated(next);
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleLogout() {
        await authLogout();
        setWhoami(null);
        setUsage(null);
        const next = await settingsSave({});
        onSettingsUpdated(next);
        setNotice('Signed out.');
    }

    async function updateDesktopPref<K extends keyof DesktopPreferences>(key: K, value: DesktopPreferences[K]) {
        const next = await settingsSave({
            desktop: {
                ...settings.desktop,
                [key]: value,
            },
        });
        onSettingsUpdated(next);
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

    return (
        <div className="space-y-4 pb-8">
            <div>
                <h1 className="text-base font-semibold tracking-tight">Settings, CLI &amp; Decoder Studio</h1>
                <p className="text-xs text-muted-foreground">
                    Account credentials (shared with `telpora` CLI), PATH auto-installer, OS behavior, and custom TOML webhook decoders.
                </p>
            </div>

            {notice && <div className="rounded-md border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs">{notice}</div>}
            {error && <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">{error}</div>}

            {/* Account & Authentication */}
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Account &amp; Workspace</CardTitle>
                        <CardDescription>Shared with `~/.config/telpora/config.toml` so CLI and Desktop stay signed in together.</CardDescription>
                    </div>
                    {settings.has_auth_token && (
                        <Button variant="outline" size="xs" onClick={() => void handleLogout()}>
                            <LogOut className="size-3" /> Sign Out
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex items-end gap-2">
                        <label className="flex-1 space-y-1">
                            <span className="text-[11px] text-muted-foreground">Control Plane URL</span>
                            <Input
                                value={controlUrl}
                                onChange={(e) => setControlUrl(e.target.value)}
                                className="font-mono"
                            />
                        </label>
                        <Button
                            variant="outline"
                            onClick={() => void settingsSave({ control_url: controlUrl }).then(onSettingsUpdated)}
                        >
                            Save URL
                        </Button>
                    </div>

                    {settings.has_auth_token ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-3">
                            <div className="space-y-0.5">
                                <div className="flex items-center gap-2">
                                    <Badge variant="success">Authenticated</Badge>
                                    <span className="text-xs font-semibold">{userObj?.name ?? 'Connected Account'}</span>
                                    {userObj?.email && <span className="text-xs text-muted-foreground">{userObj.email}</span>}
                                </div>
                                <p className="font-mono text-[11px] text-muted-foreground">
                                    Workspace: {wsObj?.name ?? 'Personal'} · Plan: {planObj?.name ?? 'Active'} · Token: {settings.auth_token_masked}
                                </p>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <p className="text-xs font-semibold">One-Click Browser Sign-In (Device Flow)</p>
                                    <p className="text-[11px] text-muted-foreground">Opens Telpora in your browser and automatically saves a scoped desktop token.</p>
                                </div>
                                <Button variant="accent" size="sm" onClick={() => void handleStartDeviceLogin()}>
                                    <ExternalLink className="size-3.5" /> Sign in via Browser
                                </Button>
                            </div>
                            {deviceSession && (
                                <div className="rounded border border-accent/40 bg-accent/10 p-2.5 text-xs">
                                    Code: <strong className="selectable font-mono text-sm">{deviceSession.user_code}</strong> · {deviceStatus}
                                </div>
                            )}
                            <div className="flex gap-2 border-t border-border pt-2.5">
                                <Input
                                    type="password"
                                    placeholder="Or paste an API token (tlp_live_…)"
                                    value={manualToken}
                                    onChange={(e) => setManualToken(e.target.value)}
                                    className="font-mono"
                                />
                                <Button variant="outline" size="sm" onClick={() => void handleManualSignIn()}>
                                    <KeyRound className="size-3.5" /> Connect Token
                                </Button>
                            </div>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Bundled CLI Auto-Installer */}
            <Card>
                <CardHeader>
                    <div className="flex items-center gap-2">
                        <Terminal className="size-4 text-accent" />
                        <div>
                            <CardTitle>Bundled `telpora` CLI in PATH</CardTitle>
                            <CardDescription>
                                Automatically installs the bundled `telpora` CLI onto PATH so terminal commands work immediately alongside the Desktop app.
                            </CardDescription>
                        </div>
                    </div>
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
                                ? 'Standalone CLI Detected'
                                : cli.state === 'not_installed'
                                  ? 'Not Linked'
                                  : 'Dev Build (Run build-sidecar.sh)'}
                    </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="font-mono text-[11px] text-muted-foreground">
                            {cli.state === 'installed' && `Linked at ${cli.link_path} → ${cli.target_path}`}
                            {cli.state === 'outdated' && `Outdated link at ${cli.link_path} — click Install / Reinstall to update`}
                            {cli.state === 'standalone_detected' && `Existing binary detected at ${cli.existing_path} (left untouched)`}
                            {cli.state === 'not_installed' && `Bundled binary ready at ${cli.bundled_path}`}
                            {cli.state === 'bundled_missing' && 'No bundled sidecar binary next to executable in dev mode.'}
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="accent"
                                size="xs"
                                onClick={() =>
                                    void cliInstall()
                                        .then((s) => {
                                            setCli(s);
                                            setNotice('Installed `telpora` CLI symlink onto PATH.');
                                        })
                                        .catch((e) => setError(String(e)))
                                }
                            >
                                Install / Reinstall CLI
                            </Button>
                            {cli.state === 'installed' && (
                                <Button
                                    variant="outline"
                                    size="xs"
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
                    <label className="flex items-center justify-between border-t border-border pt-2.5 text-xs">
                        <span>Auto-install bundled CLI onto PATH on first launch</span>
                        <Switch
                            checked={settings.desktop.auto_install_cli}
                            onCheckedChange={(v) => void updateDesktopPref('auto_install_cli', v)}
                        />
                    </label>
                </CardContent>
            </Card>

            {/* OS Behavior, Notifications & Appearance */}
            <Card>
                <CardHeader>
                    <CardTitle>Desktop Behavior, Notifications &amp; Appearance</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                        <span>Theme</span>
                        <Select
                            value={settings.desktop.theme}
                            onChange={(e) => void updateDesktopPref('theme', e.target.value as 'system' | 'light' | 'dark')}
                        >
                            <option value="system">System (Match OS)</option>
                            <option value="light">Light</option>
                            <option value="dark">Dark</option>
                        </Select>
                    </div>
                    <label className="flex items-center justify-between text-xs">
                        <span>Launch Telpora automatically at login</span>
                        <Switch
                            checked={settings.desktop.launch_at_login}
                            onCheckedChange={(v) => void updateDesktopPref('launch_at_login', v)}
                        />
                    </label>
                    <label className="flex items-center justify-between text-xs">
                        <span>Keep tunnels running in Menu Bar / Tray when closing main window</span>
                        <Switch
                            checked={settings.desktop.close_to_tray}
                            onCheckedChange={(v) => void updateDesktopPref('close_to_tray', v)}
                        />
                    </label>
                    <label className="flex items-center justify-between text-xs">
                        <span>Native OS notification on HTTP 5xx errors</span>
                        <Switch
                            checked={settings.desktop.notify_on_5xx}
                            onCheckedChange={(v) => void updateDesktopPref('notify_on_5xx', v)}
                        />
                    </label>
                    <label className="flex items-center justify-between text-xs">
                        <span>Native OS notification on unexpected tunnel disconnect</span>
                        <Switch
                            checked={settings.desktop.notify_on_disconnect}
                            onCheckedChange={(v) => void updateDesktopPref('notify_on_disconnect', v)}
                        />
                    </label>
                    <label className="flex items-center justify-between text-xs">
                        <span>Native OS notification when Cloud Webhook Inbox replays</span>
                        <Switch
                            checked={settings.desktop.notify_on_inbox_replay}
                            onCheckedChange={(v) => void updateDesktopPref('notify_on_inbox_replay', v)}
                        />
                    </label>
                </CardContent>
            </Card>

            {/* Custom TOML Webhook Decoder Studio */}
            <Card>
                <CardHeader>
                    <div className="flex items-center gap-2">
                        <Code2 className="size-4 text-accent" />
                        <div>
                            <CardTitle>Custom TOML Webhook Decoder Studio</CardTitle>
                            <CardDescription>
                                Inspect the 9 built-in decoders or author, live-test, and hot-reload custom `~/.config/telpora/decoders/*.toml` specs.
                            </CardDescription>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="grid grid-cols-12 gap-3">
                    <div className="col-span-4 space-y-1.5">
                        <Button
                            variant="outline"
                            size="xs"
                            className="w-full"
                            onClick={() => {
                                setSelectedDecoderStem('custom-provider');
                                setDecoderToml(SAMPLE_CUSTOM_DECODER);
                            }}
                        >
                            <Plus className="size-3" /> New Custom Decoder
                        </Button>
                        <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
                            {decoders.map((d) => (
                                <div
                                    key={`${d.source}-${d.id}`}
                                    className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-muted/50"
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedDecoderStem(d.id);
                                            setDecoderToml(d.raw_toml);
                                        }}
                                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                                    >
                                        <span
                                            className="size-2.5 shrink-0 rounded-full"
                                            style={{ backgroundColor: d.badge_color }}
                                        />
                                        <span className="truncate text-xs font-medium">{d.title}</span>
                                        <Badge variant="outline" className="text-[9px]">
                                            {d.is_builtin ? 'built-in' : 'custom'}
                                        </Badge>
                                    </button>
                                    {!d.is_builtin && (
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="size-6"
                                            onClick={() =>
                                                void decodersDelete(d.id).then(() => decodersList().then(setDecoders))
                                            }
                                        >
                                            <Trash2 className="size-3 text-muted-foreground" />
                                        </Button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="col-span-8 space-y-2.5">
                        <div className="flex items-center gap-2">
                            <Input
                                value={selectedDecoderStem}
                                onChange={(e) => setSelectedDecoderStem(e.target.value)}
                                placeholder="decoder-filename"
                                className="w-48 font-mono"
                            />
                            <Select
                                value={testEntryId}
                                onChange={(e) => setTestEntryId(e.target.value)}
                                className="flex-1 font-mono"
                            >
                                <option value="">Test against built-in sample payload</option>
                                {entries.slice(0, 20).map((e) => (
                                    <option key={e.id} value={e.id}>
                                        {e.method} {e.path}
                                    </option>
                                ))}
                            </Select>
                            <Button variant="outline" size="sm" onClick={() => void handleTestDecoder()}>
                                <Play className="size-3.5" /> Test
                            </Button>
                            <Button variant="accent" size="sm" onClick={() => void handleSaveDecoder()}>
                                <Check className="size-3.5" /> Save
                            </Button>
                        </div>
                        <Textarea
                            rows={11}
                            value={decoderToml}
                            onChange={(e) => setDecoderToml(e.target.value)}
                            className="font-mono text-[11px]"
                        />
                        {testOutput !== undefined && (
                            <div className="rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px]">
                                {testOutput ? (
                                    <pre className="whitespace-pre-wrap">{JSON.stringify(testOutput, null, 2)}</pre>
                                ) : (
                                    <span className="text-muted-foreground">Decoder valid, but did not match the tested request.</span>
                                )}
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* App & CLI Updater */}
            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Updates</CardTitle>
                        <CardDescription>Current desktop version: v{settings.app_version}</CardDescription>
                    </div>
                    <Button variant="outline" size="xs" onClick={() => void handleCheckUpdates()}>
                        <RefreshCw className="size-3" /> Check for Updates
                    </Button>
                </CardHeader>
                {updateInfo && (
                    <CardContent className="flex items-center justify-between text-xs">
                        <span>
                            {updateInfo.update_available && updateInfo.latest
                                ? `Version ${updateInfo.latest.latest_version} is available.`
                                : `You are up to date on v${updateInfo.current_version}.`}
                        </span>
                        {updateInfo.update_available && updateInfo.latest && (
                            <Button
                                variant="accent"
                                size="xs"
                                onClick={() => void openExternalUrl(updateInfo.latest!.release_url)}
                            >
                                <Download className="size-3" /> Download Release
                            </Button>
                        )}
                    </CardContent>
                )}
            </Card>
        </div>
    );
}
