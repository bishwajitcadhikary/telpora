import { ChevronDown, ChevronRight, FolderOpen, Globe, Loader2, Network, Plus, Shield, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@telpora/ui/button';
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@telpora/ui/dialog';
import { Input } from '@telpora/ui/input';
import { Switch } from '@telpora/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { AppSelect } from '@/components/app-select';
import { HeaderKvEditor, type KeyValueRow, rowsToPairs } from '@/components/header-kv-editor';
import { pickFolderDialog, tunnelsStartHttp, tunnelsStartStaticFolder, tunnelsStartTcp } from '@/lib/tauri';
import type { ManagedTunnelSnapshot } from '@/lib/types';

export interface QuickSharePreset {
    mode?: 'http' | 'tcp' | 'static';
    name?: string;
    target?: string;
    subdomain?: string;
    domain?: string;
    region?: string;
    folderPath?: string;
    spa?: boolean;
    dirListing?: boolean;
    basicAuth?: string;
    emailAuth?: string[];
}

interface QuickShareDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defaultRegion?: string;
    preset?: QuickSharePreset;
    onStarted: (tunnel: ManagedTunnelSnapshot) => void;
}

const IP_PRESETS = ['stripe', 'github', 'cloudflare', 'shopify', 'slack'];

const HOST_HEADER_OPTIONS = [
    { value: 'rewrite', label: 'Rewrite to target host (recommended)' },
    { value: 'preserve', label: 'Preserve public Host header' },
];

export function QuickShareDialog({
    open,
    onOpenChange,
    defaultRegion = 'auto',
    preset,
    onStarted,
}: QuickShareDialogProps) {
    const [mode, setMode] = useState<'http' | 'tcp' | 'static'>(preset?.mode ?? 'http');
    const [name, setName] = useState(preset?.name ?? '');
    const [target, setTarget] = useState(preset?.target ?? '3000');
    const [subdomain, setSubdomain] = useState(preset?.subdomain ?? '');
    const [domain, setDomain] = useState(preset?.domain ?? '');
    const [region, setRegion] = useState(preset?.region || defaultRegion);
    const [tcpPort, setTcpPort] = useState('');
    const [folderPath, setFolderPath] = useState(preset?.folderPath ?? '');
    const [spa, setSpa] = useState(preset?.spa ?? true);
    const [dirListing, setDirListing] = useState(preset?.dirListing ?? false);

    // Advanced HTTP & Edge Policies
    const [showPolicies, setShowPolicies] = useState(
        Boolean(preset?.basicAuth || (preset?.emailAuth && preset.emailAuth.length > 0)),
    );
    const [hostHeader, setHostHeader] = useState('rewrite');
    const [preventCors, setPreventCors] = useState(false);
    const [replayInbox, setReplayInbox] = useState(true);
    const [basicAuth, setBasicAuth] = useState(preset?.basicAuth ?? '');
    const [bearerToken, setBearerToken] = useState('');
    const [emailAuth, setEmailAuth] = useState((preset?.emailAuth ?? []).join(', '));
    const [allowIps, setAllowIps] = useState('');
    const [denyIps, setDenyIps] = useState('');
    const [allowPresets, setAllowPresets] = useState<string[]>([]);
    const [verifyWebhook, setVerifyWebhook] = useState('');
    const [rateLimit, setRateLimit] = useState('');
    const [maxBody, setMaxBody] = useState('');
    const [reqHeaderRows, setReqHeaderRows] = useState<KeyValueRow[]>([]);
    const [respHeaderRows, setRespHeaderRows] = useState<KeyValueRow[]>([]);
    const [routes, setRoutes] = useState<{ prefix: string; target: string }[]>([]);

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    function splitCsv(raw: string): string[] {
        return raw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    }

    function togglePreset(p: string) {
        setAllowPresets((prev) => (prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p]));
    }

    async function handlePickFolder() {
        const picked = await pickFolderDialog('Select static folder to publish');
        if (picked) {
            setFolderPath(picked);
            if (!name.trim()) {
                const base = picked.split(/[/\\]/).filter(Boolean).pop();
                if (base) setName(base);
            }
        }
    }

    async function handleSubmit() {
        setSubmitting(true);
        setError(null);
        try {
            let started: ManagedTunnelSnapshot;
            if (mode === 'http') {
                if (!target.trim()) {
                    throw new Error('Enter a local port or target URL (e.g. 3000 or http://myapp.test).');
                }
                started = await tunnelsStartHttp({
                    name: name.trim() || null,
                    target: target.trim(),
                    subdomain: subdomain.trim() || null,
                    domain: domain.trim() || null,
                    region: region.trim() || null,
                    host_header: hostHeader,
                    prevent_cors: preventCors,
                    replay_inbox: replayInbox,
                    basic_auth: basicAuth.trim() || null,
                    bearer_token: bearerToken.trim() || null,
                    email_auth: splitCsv(emailAuth),
                    allow_ips: splitCsv(allowIps),
                    deny_ips: splitCsv(denyIps),
                    allow_presets: allowPresets,
                    verify_webhook: verifyWebhook.trim() || null,
                    rate_limit: rateLimit.trim() ? Number.parseInt(rateLimit, 10) : null,
                    max_body: maxBody.trim() || null,
                    request_headers: rowsToPairs(reqHeaderRows).map(([k, v]) => `${k}: ${v}`),
                    response_headers: rowsToPairs(respHeaderRows).map(([k, v]) => `${k}: ${v}`),
                    routes: routes
                        .filter((r) => r.prefix.trim() && r.target.trim())
                        .map((r) => [r.prefix.trim(), r.target.trim()]),
                });
            } else if (mode === 'tcp') {
                if (!target.trim()) {
                    throw new Error('Enter a local TCP target (e.g. 5432 or 127.0.0.1:22).');
                }
                started = await tunnelsStartTcp({
                    name: name.trim() || null,
                    target: target.trim(),
                    port: tcpPort.trim() ? Number.parseInt(tcpPort, 10) : null,
                    region: region.trim() || null,
                    allow_ips: splitCsv(allowIps),
                    deny_ips: splitCsv(denyIps),
                });
            } else {
                if (!folderPath.trim()) {
                    throw new Error('Select a local folder to publish.');
                }
                started = await tunnelsStartStaticFolder({
                    name: name.trim() || null,
                    folder_path: folderPath.trim(),
                    subdomain: subdomain.trim() || null,
                    domain: domain.trim() || null,
                    region: region.trim() || null,
                    spa,
                    dir_listing: dirListing,
                    basic_auth: basicAuth.trim() || null,
                    email_auth: splitCsv(emailAuth),
                });
            }
            onStarted(started);
            onOpenChange(false);
        } catch (err) {
            setError(String(err));
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Share Local Service</DialogTitle>
                    <DialogDescription>
                        Expose an HTTP server, raw TCP port, or static folder with optional edge security policies.
                    </DialogDescription>
                </DialogHeader>

                <DialogBody className="space-y-4">
                    <Tabs value={mode} onValueChange={(v) => setMode(v as 'http' | 'tcp' | 'static')}>
                        <TabsList className="grid w-full grid-cols-3">
                            <TabsTrigger value="http">
                                <Globe className="size-3.5" /> HTTP / WS
                            </TabsTrigger>
                            <TabsTrigger value="tcp">
                                <Network className="size-3.5" /> Raw TCP
                            </TabsTrigger>
                            <TabsTrigger value="static">
                                <FolderOpen className="size-3.5" /> Static Folder
                            </TabsTrigger>
                        </TabsList>

                        <div className="mt-3.5 space-y-3">
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                <label className="space-y-1">
                                    <span className="text-[11px] font-medium text-muted-foreground">Display Name (optional)</span>
                                    <Input
                                        placeholder="e.g. Billing API"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                    />
                                </label>
                                <label className="space-y-1">
                                    <span className="text-[11px] font-medium text-muted-foreground">Edge Region</span>
                                    <Input
                                        placeholder="auto, us-east, eu-west..."
                                        value={region}
                                        onChange={(e) => setRegion(e.target.value)}
                                        className="font-mono"
                                    />
                                </label>
                            </div>

                            <TabsContent value="http" className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs">
                                    <span className="text-muted-foreground">
                                        Exposing a local Streamable HTTP / SSE MCP server?
                                    </span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        onClick={() => {
                                            const rand = Array.from(crypto.getRandomValues(new Uint8Array(12)))
                                                .map((b) => b.toString(16).padStart(2, '0'))
                                                .join('');
                                            setPreventCors(true);
                                            setBearerToken(`tlp_mcp_${rand}`);
                                            setShowPolicies(true);
                                            if (!name.trim()) setName('local-mcp-server');
                                            toast.success('Applied MCP Server preset', {
                                                description: 'Enabled CORS preflight handling and generated a Bearer token.',
                                            });
                                        }}
                                    >
                                        <Sparkles className="size-3 text-amber-500" />
                                        Apply MCP Server Preset
                                    </Button>
                                </div>
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">Local Target</span>
                                        <Input
                                            placeholder="3000 or http://myapp.test"
                                            value={target}
                                            onChange={(e) => setTarget(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">Subdomain (optional)</span>
                                        <Input
                                            placeholder="my-app"
                                            value={subdomain}
                                            onChange={(e) => setSubdomain(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                </div>
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">Custom Domain (optional)</span>
                                        <Input
                                            placeholder="hooks.acme.dev"
                                            value={domain}
                                            onChange={(e) => setDomain(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                    <div className="space-y-1">
                                        <span className="block text-[11px] font-medium text-muted-foreground">Host Header Mode</span>
                                        <AppSelect
                                            value={hostHeader}
                                            onValueChange={setHostHeader}
                                            options={HOST_HEADER_OPTIONS}
                                            aria-label="Host Header Mode"
                                        />
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-5 pt-1">
                                    <label className="flex items-center gap-2 text-xs">
                                        <Switch checked={replayInbox} onCheckedChange={setReplayInbox} />
                                        <span>Auto-replay Cloud Webhook Inbox</span>
                                    </label>
                                    <label className="flex items-center gap-2 text-xs">
                                        <Switch checked={preventCors} onCheckedChange={setPreventCors} />
                                        <span>Prevent CORS preflight errors</span>
                                    </label>
                                </div>
                            </TabsContent>

                            <TabsContent value="tcp" className="space-y-3">
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">Local TCP Target</span>
                                        <Input
                                            placeholder="5432 or 127.0.0.1:22"
                                            value={target}
                                            onChange={(e) => setTarget(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">
                                            Reserved Public Port (optional)
                                        </span>
                                        <Input
                                            placeholder="Auto-assign"
                                            value={tcpPort}
                                            onChange={(e) => setTcpPort(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                </div>
                            </TabsContent>

                            <TabsContent value="static" className="space-y-3">
                                <div className="space-y-1">
                                    <span className="text-[11px] font-medium text-muted-foreground">Local Folder</span>
                                    <div className="flex gap-2">
                                        <Input
                                            placeholder="/Users/you/project/dist"
                                            value={folderPath}
                                            onChange={(e) => setFolderPath(e.target.value)}
                                            className="min-w-0 flex-1 font-mono"
                                        />
                                        <Button type="button" variant="outline" size="default" onClick={() => void handlePickFolder()}>
                                            <FolderOpen className="size-4" /> Browse
                                        </Button>
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">Subdomain (optional)</span>
                                        <Input
                                            placeholder="preview-build"
                                            value={subdomain}
                                            onChange={(e) => setSubdomain(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                    <label className="space-y-1">
                                        <span className="text-[11px] font-medium text-muted-foreground">Custom Domain (optional)</span>
                                        <Input
                                            placeholder="demo.acme.dev"
                                            value={domain}
                                            onChange={(e) => setDomain(e.target.value)}
                                            className="font-mono"
                                        />
                                    </label>
                                </div>
                                <div className="flex flex-wrap items-center gap-5 pt-1">
                                    <label className="flex items-center gap-2 text-xs">
                                        <Switch checked={spa} onCheckedChange={setSpa} />
                                        <span>SPA fallback (index.html)</span>
                                    </label>
                                    <label className="flex items-center gap-2 text-xs">
                                        <Switch checked={dirListing} onCheckedChange={setDirListing} />
                                        <span>Directory listing</span>
                                    </label>
                                </div>
                            </TabsContent>

                            {/* Collapsible Edge Policies & Routing */}
                            <div className="rounded-xl border border-border/80 bg-muted/30">
                                <button
                                    type="button"
                                    onClick={() => setShowPolicies((s) => !s)}
                                    className="flex w-full cursor-pointer items-center justify-between px-3.5 py-2.5 text-xs font-medium text-foreground"
                                >
                                    <span className="flex items-center gap-2">
                                        <Shield className="size-3.5 text-success" />
                                        Edge Security Policies, Headers &amp; Path Routing
                                    </span>
                                    {showPolicies ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                                </button>

                                {showPolicies && (
                                    <div className="space-y-3 border-t border-border/70 p-3.5">
                                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Allow IP CIDRs (comma-sep)</span>
                                                <Input
                                                    placeholder="203.0.113.0/24, 10.0.0.1"
                                                    value={allowIps}
                                                    onChange={(e) => setAllowIps(e.target.value)}
                                                    className="font-mono"
                                                />
                                            </label>
                                            <label className="space-y-1">
                                                <span className="text-[11px] text-muted-foreground">Deny IP CIDRs</span>
                                                <Input
                                                    placeholder="198.51.100.0/24"
                                                    value={denyIps}
                                                    onChange={(e) => setDenyIps(e.target.value)}
                                                    className="font-mono"
                                                />
                                            </label>
                                        </div>

                                        {mode !== 'tcp' && (
                                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                                <label className="space-y-1">
                                                    <span className="text-[11px] text-muted-foreground">Basic Auth (user:pass)</span>
                                                    <Input
                                                        placeholder="demo:secret"
                                                        value={basicAuth}
                                                        onChange={(e) => setBasicAuth(e.target.value)}
                                                        className="font-mono"
                                                    />
                                                </label>
                                                <label className="space-y-1">
                                                    <span className="text-[11px] text-muted-foreground">Email OTP Allowlist</span>
                                                    <Input
                                                        placeholder="client@acme.com, *@frolax.io"
                                                        value={emailAuth}
                                                        onChange={(e) => setEmailAuth(e.target.value)}
                                                        className="font-mono"
                                                    />
                                                </label>
                                            </div>
                                        )}

                                        {mode === 'http' && (
                                            <>
                                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                                    <label className="space-y-1">
                                                        <span className="text-[11px] text-muted-foreground">Bearer Token Gate</span>
                                                        <Input
                                                            placeholder="secret-token"
                                                            value={bearerToken}
                                                            onChange={(e) => setBearerToken(e.target.value)}
                                                            className="font-mono"
                                                        />
                                                    </label>
                                                    <label className="space-y-1">
                                                        <span className="text-[11px] text-muted-foreground">Webhook HMAC Verify</span>
                                                        <Input
                                                            placeholder="stripe:whsec_... or github:secret"
                                                            value={verifyWebhook}
                                                            onChange={(e) => setVerifyWebhook(e.target.value)}
                                                            className="font-mono"
                                                        />
                                                    </label>
                                                </div>

                                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                                    <label className="space-y-1">
                                                        <span className="text-[11px] text-muted-foreground">Rate Limit (req / min)</span>
                                                        <Input
                                                            placeholder="120"
                                                            value={rateLimit}
                                                            onChange={(e) => setRateLimit(e.target.value)}
                                                            className="font-mono"
                                                        />
                                                    </label>
                                                    <label className="space-y-1">
                                                        <span className="text-[11px] text-muted-foreground">Max Body Size</span>
                                                        <Input
                                                            placeholder="5MB"
                                                            value={maxBody}
                                                            onChange={(e) => setMaxBody(e.target.value)}
                                                            className="font-mono"
                                                        />
                                                    </label>
                                                </div>

                                                <div className="space-y-1.5">
                                                    <span className="text-[11px] text-muted-foreground">Provider IP Presets</span>
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {IP_PRESETS.map((p) => {
                                                            const active = allowPresets.includes(p);
                                                            return (
                                                                <button
                                                                    key={p}
                                                                    type="button"
                                                                    onClick={() => togglePreset(p)}
                                                                    className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                                                        active
                                                                            ? 'border-brand-accent bg-brand-accent/15 text-foreground'
                                                                            : 'border-border bg-card text-muted-foreground hover:text-foreground'
                                                                    }`}
                                                                >
                                                                    {p}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>

                                                <HeaderKvEditor
                                                    title="Inject Request Headers"
                                                    rows={reqHeaderRows}
                                                    onChange={setReqHeaderRows}
                                                />

                                                <HeaderKvEditor
                                                    title="Inject Response Headers"
                                                    rows={respHeaderRows}
                                                    onChange={setRespHeaderRows}
                                                    presets={[
                                                        { label: '+ Frame-Options', key: 'X-Frame-Options', value: 'SAMEORIGIN' },
                                                        { label: '+ CORS *', key: 'Access-Control-Allow-Origin', value: '*' },
                                                    ]}
                                                />

                                                <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                                            Path-Prefix Routes ({routes.length})
                                                        </span>
                                                        <Button
                                                            type="button"
                                                            variant="secondary"
                                                            size="xs"
                                                            onClick={() =>
                                                                setRoutes((r) => [...r, { prefix: '/api', target: '4000' }])
                                                            }
                                                        >
                                                            <Plus className="size-3" /> Add Route
                                                        </Button>
                                                    </div>
                                                    {routes.map((route, idx) => (
                                                        <div key={idx} className="flex items-center gap-2">
                                                            <Input
                                                                placeholder="/api"
                                                                value={route.prefix}
                                                                onChange={(e) =>
                                                                    setRoutes((prev) =>
                                                                        prev.map((item, i) =>
                                                                            i === idx ? { ...item, prefix: e.target.value } : item,
                                                                        ),
                                                                    )
                                                                }
                                                                className="h-8 w-28 font-mono text-xs"
                                                            />
                                                            <Input
                                                                placeholder="http://127.0.0.1:4000"
                                                                value={route.target}
                                                                onChange={(e) =>
                                                                    setRoutes((prev) =>
                                                                        prev.map((item, i) =>
                                                                            i === idx ? { ...item, target: e.target.value } : item,
                                                                        ),
                                                                    )
                                                                }
                                                                className="h-8 min-w-0 flex-1 font-mono text-xs"
                                                            />
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="icon-xs"
                                                                onClick={() => setRoutes((prev) => prev.filter((_, i) => i !== idx))}
                                                            >
                                                                <Trash2 className="size-3.5 text-muted-foreground" />
                                                            </Button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </Tabs>

                    {error && (
                        <p className="rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                            {error}
                        </p>
                    )}
                </DialogBody>

                <DialogFooter>
                    <Button variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button variant="default" disabled={submitting} onClick={() => void handleSubmit()}>
                        {submitting && <Loader2 className="size-4 animate-spin" />}
                        {submitting ? 'Starting Tunnel…' : 'Start Tunnel'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
