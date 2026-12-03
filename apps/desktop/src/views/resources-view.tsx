import { Check, Copy, Globe, Key, Loader2, Network, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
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
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import { UnderlineTabs } from '@telpora/ui/underline-tabs';
import { CodeEditor } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { SearchableSelect, type SearchableSelectOption } from '@/components/searchable-select';
import { SubdomainMultiSelect } from '@/components/subdomain-multi-select';
import {
    cloudDomainsCreate,
    cloudDomainsDelete,
    cloudDomainsList,
    cloudDomainsUpdateErrorPage,
    cloudDomainsVerify,
    cloudSubdomainsCreate,
    cloudSubdomainsDelete,
    cloudSubdomainsList,
    cloudSubdomainsToggleInbox,
    cloudTcpPortsAllocate,
    cloudTcpPortsDelete,
    cloudTcpPortsList,
    cloudTokensCreate,
    cloudTokensDelete,
    cloudTokensList,
    copyToClipboard,
    regionsProbe,
} from '@/lib/tauri';
import type { ProbedRegionsPayload } from '@/lib/types';

const DEFAULT_VALID_SCOPES = ['tunnel:http', 'tunnel:tcp', 'inbox:read', 'inbox:replay', 'mcp:read', 'mcp:write'];

interface SubdomainItem {
    id: number;
    subdomain: string;
    webhook_inbox_enabled?: boolean;
}

interface DomainItem {
    id: number;
    domain: string;
    verification_token: string;
    dns_status: string;
    verified_at: string | null;
    error_page_html: string | null;
}

interface TcpPortItem {
    id: number;
    port: number;
    region: string;
    label: string | null;
}

interface TokenItem {
    id: number;
    name: string;
    token_prefix: string;
    scopes: string[];
    expires_at: string | null;
    last_used_at: string | null;
    revoked_at: string | null;
}

type ConfirmAction =
    | { kind: 'subdomain'; item: SubdomainItem }
    | { kind: 'domain'; item: DomainItem }
    | { kind: 'tcp'; item: TcpPortItem }
    | { kind: 'token'; item: TokenItem };

export function ResourcesView() {
    const [tab, setTab] = useState<'subdomains' | 'domains' | 'tcp' | 'tokens'>('subdomains');
    const [subdomains, setSubdomains] = useState<SubdomainItem[]>([]);
    const [domains, setDomains] = useState<DomainItem[]>([]);
    const [ports, setPorts] = useState<TcpPortItem[]>([]);
    const [tokens, setTokens] = useState<TokenItem[]>([]);
    const [probedRegions, setProbedRegions] = useState<ProbedRegionsPayload | null>(null);
    const [loading, setLoading] = useState(false);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Forms
    const [newSub, setNewSub] = useState('');
    const [newDomain, setNewDomain] = useState('');
    const [tcpRegion, setTcpRegion] = useState('');
    const [tcpLabel, setTcpLabel] = useState('');
    const [availableScopes, setAvailableScopes] = useState<string[]>(DEFAULT_VALID_SCOPES);
    const [tokenName, setTokenName] = useState('');
    const [tokenScopes, setTokenScopes] = useState<string[]>([...DEFAULT_VALID_SCOPES]);
    const [tokenDays, setTokenDays] = useState('90');
    const [tokenSubs, setTokenSubs] = useState<string[]>([]);
    const [mintedPlainToken, setMintedPlainToken] = useState<string | null>(null);
    const [copiedToken, setCopiedToken] = useState(false);

    // Custom 404 HTML dialog
    const [editingDomain, setEditingDomain] = useState<DomainItem | null>(null);
    const [errorHtml, setErrorHtml] = useState('');

    // Danger confirmations
    const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);

    const regionOptions = useMemo<SearchableSelectOption[]>(() => {
        const list: SearchableSelectOption[] = [
            {
                value: '',
                label: 'Auto (Lowest Latency)',
                description: 'Automatically pick the fastest healthy edge region',
            },
        ];
        const regions = probedRegions?.regions ?? [];
        for (const r of regions) {
            list.push({
                value: r.info.id,
                label: r.info.label || r.info.id,
                description: r.info.id,
                badge: r.rtt_ms != null ? `${r.rtt_ms}ms` : undefined,
                keywords: `${r.info.id} ${r.info.label ?? ''}`,
            });
        }
        return list;
    }, [probedRegions]);

    const subdomainSuggestions = useMemo(() => subdomains.map((s) => s.subdomain), [subdomains]);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [s, d, p, t, r] = await Promise.all([
                cloudSubdomainsList(),
                cloudDomainsList(),
                cloudTcpPortsList(),
                cloudTokensList(),
                regionsProbe().catch(() => null),
            ]);
            setSubdomains((s.subdomains as SubdomainItem[]) ?? []);
            setDomains((d.domains as DomainItem[]) ?? []);
            setPorts((p.ports as TcpPortItem[]) ?? []);
            setTokens((t.tokens as TokenItem[]) ?? []);
            if (r) setProbedRegions(r);
            if (Array.isArray(t.valid_scopes) && t.valid_scopes.length > 0) {
                setAvailableScopes(t.valid_scopes as string[]);
            }
        } catch (err) {
            setError(String(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    async function handleAddSubdomain() {
        if (!newSub.trim()) return;
        setError(null);
        setBusyKey('add-sub');
        try {
            await cloudSubdomainsCreate(newSub.trim());
            setNewSub('');
            toast.success('Reserved subdomain');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Failed to reserve subdomain', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    async function handleToggleInbox(item: SubdomainItem, enabled: boolean) {
        setError(null);
        try {
            await cloudSubdomainsToggleInbox(item.id, enabled);
            toast.success(enabled ? `Webhook Inbox enabled for ${item.subdomain}` : `Webhook Inbox disabled for ${item.subdomain}`);
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Failed to update Webhook Inbox', { description: String(err) });
        }
    }

    async function handleAddDomain() {
        if (!newDomain.trim()) return;
        setError(null);
        setBusyKey('add-domain');
        try {
            await cloudDomainsCreate(newDomain.trim());
            setNewDomain('');
            toast.success('Custom domain added', {
                description: 'Configure the CNAME/TXT record and click Verify.',
            });
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Failed to add custom domain', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    async function handleVerifyDomain(id: number) {
        setError(null);
        setBusyKey(`verify-${id}`);
        try {
            await cloudDomainsVerify(id);
            toast.success('DNS verification completed');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('DNS verification failed', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    async function handleSaveErrorHtml() {
        if (!editingDomain) return;
        setError(null);
        setBusyKey('save-html');
        try {
            await cloudDomainsUpdateErrorPage(editingDomain.id, errorHtml.trim() || null);
            setEditingDomain(null);
            toast.success('Saved custom 404 error page');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Failed to save error page', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    async function handleAllocateTcp() {
        setError(null);
        setBusyKey('add-tcp');
        try {
            await cloudTcpPortsAllocate(tcpRegion.trim() || null, tcpLabel.trim() || null);
            setTcpLabel('');
            toast.success('Allocated static TCP port');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Failed to allocate TCP port', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    async function handleMintToken() {
        if (!tokenName.trim()) return;
        setError(null);
        setBusyKey('add-token');
        try {
            const res = await cloudTokensCreate(
                tokenName.trim(),
                tokenScopes,
                tokenDays.trim() ? Number.parseInt(tokenDays, 10) : null,
                tokenSubs.length > 0 ? tokenSubs.join(',') : null,
            );
            setMintedPlainToken(String(res.plain_token ?? res.plain_text_token ?? ''));
            setTokenName('');
            setTokenSubs([]);
            toast.success('API token created');
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Failed to create API token', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    async function handleConfirmDanger() {
        if (!confirmAction) return;
        setBusyKey('confirm-del');
        setError(null);
        try {
            switch (confirmAction.kind) {
                case 'subdomain':
                    await cloudSubdomainsDelete(confirmAction.item.id);
                    toast.success(`Released subdomain "${confirmAction.item.subdomain}"`);
                    break;
                case 'domain':
                    await cloudDomainsDelete(confirmAction.item.id);
                    toast.success(`Deleted custom domain "${confirmAction.item.domain}"`);
                    break;
                case 'tcp':
                    await cloudTcpPortsDelete(confirmAction.item.id);
                    toast.success(`Released TCP port :${confirmAction.item.port}`);
                    break;
                case 'token':
                    await cloudTokensDelete(confirmAction.item.id);
                    toast.success(`Revoked API token "${confirmAction.item.name}"`);
                    break;
            }
            setConfirmAction(null);
            await refresh();
        } catch (err) {
            setError(String(err));
            toast.error('Action failed', { description: String(err) });
        } finally {
            setBusyKey(null);
        }
    }

    function toggleScope(scope: string) {
        setTokenScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
    }

    return (
        <div>
            <PageHeader
                title="Resources"
                description="Manage reserved subdomains, custom domains with On-Demand TLS, static TCP ports, and scoped API tokens."
                actions={
                    <Button
                        variant="outline"
                        size="icon"
                        disabled={loading}
                        aria-label="Refresh resources"
                        onClick={() => void refresh()}
                    >
                        <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                    </Button>
                }
            />

            {error && (
                <div className="mb-5 rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">
                    {error}
                </div>
            )}

            <UnderlineTabs
                className="mb-6"
                value={tab}
                onChange={setTab}
                tabs={[
                    { key: 'subdomains', label: 'Subdomains', icon: <Globe className="size-4" />, count: subdomains.length },
                    { key: 'domains', label: 'Custom Domains', icon: <Shield className="size-4" />, count: domains.length },
                    { key: 'tcp', label: 'TCP Ports', icon: <Network className="size-4" />, count: ports.length },
                    {
                        key: 'tokens',
                        label: 'API Tokens',
                        icon: <Key className="size-4" />,
                        count: tokens.filter((t) => !t.revoked_at).length,
                    },
                ]}
            />

            {/* Reserved Subdomains */}
            {tab === 'subdomains' && (
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Reserved Subdomains</CardTitle>
                            <CardDescription>Lock permanent subdomains and toggle offline Inbox capture.</CardDescription>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            <Input
                                placeholder="e.g. billing-webhooks"
                                value={newSub}
                                onChange={(e) => setNewSub(e.target.value)}
                                className="min-w-[180px] flex-1 font-mono"
                            />
                            <Button
                                variant="default"
                                size="default"
                                disabled={busyKey === 'add-sub' || !newSub.trim()}
                                onClick={() => void handleAddSubdomain()}
                            >
                                {busyKey === 'add-sub' ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <Plus className="size-4" />
                                )}
                                Reserve
                            </Button>
                        </div>
                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                            {subdomains.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    No reserved subdomains yet.
                                </p>
                            ) : (
                                subdomains.map((s) => (
                                    <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                                        <span className="selectable font-mono text-xs font-semibold">{s.subdomain}</span>
                                        <div className="flex items-center gap-3">
                                            <label className="flex items-center gap-2 text-xs text-muted-foreground">
                                                <Switch
                                                    checked={Boolean(s.webhook_inbox_enabled)}
                                                    onCheckedChange={(v) => void handleToggleInbox(s, v)}
                                                />
                                                Cloud Inbox
                                            </label>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Delete ${s.subdomain}`}
                                                onClick={() => setConfirmAction({ kind: 'subdomain', item: s })}
                                            >
                                                <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                            </Button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Custom Domains */}
            {tab === 'domains' && (
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Custom Domains &amp; On-Demand TLS</CardTitle>
                            <CardDescription>
                                Bring your own hostname with automatic Caddy TLS certificates and custom offline 404 pages.
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            <Input
                                placeholder="hooks.acme.dev"
                                value={newDomain}
                                onChange={(e) => setNewDomain(e.target.value)}
                                className="min-w-[180px] flex-1 font-mono"
                            />
                            <Button
                                variant="default"
                                size="default"
                                disabled={busyKey === 'add-domain' || !newDomain.trim()}
                                onClick={() => void handleAddDomain()}
                            >
                                {busyKey === 'add-domain' ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <Plus className="size-4" />
                                )}
                                Add Domain
                            </Button>
                        </div>
                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                            {domains.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    No custom domains configured.
                                </p>
                            ) : (
                                domains.map((d) => (
                                    <div key={d.id} className="space-y-1.5 px-3.5 py-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="selectable font-mono text-xs font-semibold">{d.domain}</span>
                                                <Badge variant={d.dns_status === 'verified' ? 'success' : 'warning'}>
                                                    DNS: {d.dns_status}
                                                </Badge>
                                                <Badge variant={d.dns_status === 'verified' ? 'success' : 'outline'}>
                                                    TLS: {d.dns_status === 'verified' ? 'On-Demand Active' : 'Pending DNS'}
                                                </Badge>
                                            </div>
                                            <div className="flex items-center gap-1.5">
                                                <Button
                                                    variant="outline"
                                                    size="xs"
                                                    onClick={() => {
                                                        setEditingDomain(d);
                                                        setErrorHtml(d.error_page_html ?? '');
                                                    }}
                                                >
                                                    Custom 404
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    size="xs"
                                                    disabled={busyKey === `verify-${d.id}`}
                                                    onClick={() => void handleVerifyDomain(d.id)}
                                                >
                                                    {busyKey === `verify-${d.id}` && (
                                                        <Loader2 className="size-3 animate-spin" />
                                                    )}
                                                    Verify DNS
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={`Delete ${d.domain}`}
                                                    onClick={() => setConfirmAction({ kind: 'domain', item: d })}
                                                >
                                                    <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                </Button>
                                            </div>
                                        </div>
                                        <p className="selectable break-all font-mono text-[10px] text-muted-foreground">
                                            TXT `_telpora-verify.{d.domain}` = `{d.verification_token}`
                                        </p>
                                    </div>
                                ))
                            )}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Static TCP Ports */}
            {tab === 'tcp' && (
                <Card>
                    <CardHeader>
                        <div>
                            <CardTitle>Static TCP Ports</CardTitle>
                            <CardDescription>
                                Allocate stable public TCP endpoints for Postgres, SSH, Redis, or game servers.
                            </CardDescription>
                        </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            <Input
                                placeholder="Label (e.g. Staging Postgres)"
                                value={tcpLabel}
                                onChange={(e) => setTcpLabel(e.target.value)}
                                className="min-w-[180px] flex-1"
                            />
                            <SearchableSelect
                                value={tcpRegion}
                                onValueChange={setTcpRegion}
                                options={regionOptions}
                                placeholder="Auto (Lowest Latency)"
                                searchPlaceholder="Search regions…"
                                className="w-56"
                                aria-label="Select region for TCP port"
                            />
                            <Button
                                variant="default"
                                size="default"
                                disabled={busyKey === 'add-tcp'}
                                onClick={() => void handleAllocateTcp()}
                            >
                                {busyKey === 'add-tcp' ? (
                                    <Loader2 className="size-4 animate-spin" />
                                ) : (
                                    <Plus className="size-4" />
                                )}
                                Allocate
                            </Button>
                        </div>
                        <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                            {ports.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    No static TCP ports allocated.
                                </p>
                            ) : (
                                ports.map((p) => (
                                    <div key={p.id} className="flex items-center justify-between px-3.5 py-2.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Badge variant="success" className="font-mono">
                                                :{p.port}
                                            </Badge>
                                            <span className="text-xs font-medium">{p.label ?? 'Static Port'}</span>
                                            <span className="font-mono text-[11px] text-muted-foreground">
                                                {p.region}
                                            </span>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={`Release port ${p.port}`}
                                            onClick={() => setConfirmAction({ kind: 'tcp', item: p })}
                                        >
                                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                        </Button>
                                    </div>
                                ))
                            )}
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Scoped API Tokens */}
            {tab === 'tokens' && (
                <div className="space-y-4">
                    {mintedPlainToken && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/40 bg-success/10 p-3.5">
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold">
                                    Copy your new API token now — it won&apos;t be shown again:
                                </p>
                                <code className="selectable mt-1 block truncate font-mono text-xs">
                                    {mintedPlainToken}
                                </code>
                            </div>
                            <Button
                                variant="default"
                                size="sm"
                                onClick={() => {
                                    void copyToClipboard(mintedPlainToken);
                                    setCopiedToken(true);
                                    window.setTimeout(() => setCopiedToken(false), 1600);
                                }}
                            >
                                {copiedToken ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                                {copiedToken ? 'Copied' : 'Copy'}
                            </Button>
                        </div>
                    )}

                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Scoped API Tokens</CardTitle>
                                <CardDescription>
                                    Issue least-privilege tokens restricted by scope, subdomain, and expiration.
                                </CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                                <Input
                                    placeholder="Token name (e.g. GitHub Actions CI)"
                                    value={tokenName}
                                    onChange={(e) => setTokenName(e.target.value)}
                                    className="min-w-[180px] flex-1"
                                />
                                <SubdomainMultiSelect
                                    values={tokenSubs}
                                    onValuesChange={setTokenSubs}
                                    suggestions={subdomainSuggestions}
                                    placeholder="Allowed subdomains (all)"
                                    className="w-60"
                                />
                                <Input
                                    type="number"
                                    placeholder="Days"
                                    value={tokenDays}
                                    onChange={(e) => setTokenDays(e.target.value)}
                                    className="w-24 font-mono"
                                />
                                <Button
                                    variant="default"
                                    size="default"
                                    disabled={busyKey === 'add-token' || !tokenName.trim()}
                                    onClick={() => void handleMintToken()}
                                >
                                    {busyKey === 'add-token' ? (
                                        <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                        <Plus className="size-4" />
                                    )}
                                    Issue
                                </Button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                                {availableScopes.map((sc) => {
                                    const active = tokenScopes.includes(sc);
                                    return (
                                        <button
                                            key={sc}
                                            type="button"
                                            onClick={() => toggleScope(sc)}
                                            className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                                                active
                                                    ? 'border-brand-accent bg-brand-accent/15 text-foreground'
                                                    : 'border-border bg-card text-muted-foreground'
                                            }`}
                                        >
                                            {sc}
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                {tokens.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">
                                        No API tokens found.
                                    </p>
                                ) : (
                                    tokens.map((t) => (
                                        <div
                                            key={t.id}
                                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                                        >
                                            <div className="min-w-0 space-y-0.5">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-xs font-semibold">{t.name}</span>
                                                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                                                        {t.token_prefix}…
                                                    </code>
                                                    {t.revoked_at && <Badge variant="destructive">Revoked</Badge>}
                                                </div>
                                                <p className="font-mono text-[10px] text-muted-foreground">
                                                    Scopes: {(t.scopes ?? []).join(', ')}
                                                </p>
                                            </div>
                                            {!t.revoked_at && (
                                                <Button
                                                    variant="ghost"
                                                    size="xs"
                                                    className="text-destructive hover:bg-destructive/10"
                                                    onClick={() => setConfirmAction({ kind: 'token', item: t })}
                                                >
                                                    Revoke
                                                </Button>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Custom 404 HTML Modal with CodeMirror */}
            <Dialog open={Boolean(editingDomain)} onOpenChange={(open) => !open && setEditingDomain(null)}>
                <DialogContent className="max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Custom Offline 404 HTML — {editingDomain?.domain}</DialogTitle>
                        <DialogDescription>
                            Served by Telpora Edge whenever this custom domain has no active tunnel connected.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogBody>
                        <CodeEditor
                            value={errorHtml}
                            onChange={setErrorHtml}
                            language="html"
                            minHeight="240px"
                            maxHeight="420px"
                            placeholder="<h1>Service offline — check back shortly</h1>"
                        />
                    </DialogBody>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEditingDomain(null)}>
                            Cancel
                        </Button>
                        <Button
                            variant="default"
                            disabled={busyKey === 'save-html'}
                            onClick={() => void handleSaveErrorHtml()}
                        >
                            {busyKey === 'save-html' && <Loader2 className="size-4 animate-spin" />}
                            Save HTML
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <ConfirmDialog
                open={Boolean(confirmAction)}
                onOpenChange={(open) => !open && setConfirmAction(null)}
                title={
                    confirmAction?.kind === 'subdomain'
                        ? `Release subdomain "${confirmAction.item.subdomain}"?`
                        : confirmAction?.kind === 'domain'
                          ? `Delete custom domain "${confirmAction.item.domain}"?`
                          : confirmAction?.kind === 'tcp'
                            ? `Release static TCP port :${confirmAction.item.port}?`
                            : confirmAction?.kind === 'token'
                              ? `Revoke API token "${confirmAction.item.name}"?`
                              : 'Confirm action'
                }
                description={
                    confirmAction?.kind === 'token'
                        ? 'Any CLI sessions, CI workflows, or Desktop instances using this token will lose access immediately.'
                        : 'This cloud resource will be removed from your workspace immediately.'
                }
                confirmLabel={confirmAction?.kind === 'token' ? 'Revoke Token' : 'Delete'}
                busy={busyKey === 'confirm-del'}
                onConfirm={handleConfirmDanger}
            />
        </div>
    );
}
