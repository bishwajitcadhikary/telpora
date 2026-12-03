import { Check, Copy, Globe, Key, Network, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@telpora/ui/dialog';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Textarea } from '@telpora/ui/textarea';
import { Switch } from '@telpora/ui/switch';
import { UnderlineTabs } from '@telpora/ui/underline-tabs';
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
} from '@/lib/tauri';

const DEFAULT_VALID_SCOPES = ['tunnel:http', 'tunnel:tcp', 'inbox:read', 'inbox:replay'];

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

export function ResourcesView() {
    const [tab, setTab] = useState<'subdomains' | 'domains' | 'tcp' | 'tokens'>('subdomains');
    const [subdomains, setSubdomains] = useState<SubdomainItem[]>([]);
    const [domains, setDomains] = useState<DomainItem[]>([]);
    const [ports, setPorts] = useState<TcpPortItem[]>([]);
    const [tokens, setTokens] = useState<TokenItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    // Forms
    const [newSub, setNewSub] = useState('');
    const [newDomain, setNewDomain] = useState('');
    const [tcpRegion, setTcpRegion] = useState('');
    const [tcpLabel, setTcpLabel] = useState('');
    const [availableScopes, setAvailableScopes] = useState<string[]>(DEFAULT_VALID_SCOPES);
    const [tokenName, setTokenName] = useState('');
    const [tokenScopes, setTokenScopes] = useState<string[]>([...DEFAULT_VALID_SCOPES]);
    const [tokenDays, setTokenDays] = useState('90');
    const [tokenSubs, setTokenSubs] = useState('');
    const [mintedPlainToken, setMintedPlainToken] = useState<string | null>(null);
    const [copiedToken, setCopiedToken] = useState(false);

    // Custom 404 HTML dialog
    const [editingDomain, setEditingDomain] = useState<DomainItem | null>(null);
    const [errorHtml, setErrorHtml] = useState('');

    const refresh = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [s, d, p, t] = await Promise.all([
                cloudSubdomainsList(),
                cloudDomainsList(),
                cloudTcpPortsList(),
                cloudTokensList(),
            ]);
            setSubdomains((s.subdomains as SubdomainItem[]) ?? []);
            setDomains((d.domains as DomainItem[]) ?? []);
            setPorts((p.ports as TcpPortItem[]) ?? []);
            setTokens((t.tokens as TokenItem[]) ?? []);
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
        try {
            await cloudSubdomainsCreate(newSub.trim());
            setNewSub('');
            setNotice('Reserved subdomain.');
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleToggleInbox(item: SubdomainItem, enabled: boolean) {
        setError(null);
        try {
            await cloudSubdomainsToggleInbox(item.id, enabled);
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleAddDomain() {
        if (!newDomain.trim()) return;
        setError(null);
        try {
            await cloudDomainsCreate(newDomain.trim());
            setNewDomain('');
            setNotice('Custom domain added. Configure the CNAME/TXT record and click Verify.');
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleSaveErrorHtml() {
        if (!editingDomain) return;
        setError(null);
        try {
            await cloudDomainsUpdateErrorPage(editingDomain.id, errorHtml.trim() || null);
            setEditingDomain(null);
            setNotice('Saved custom 404 error page.');
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleAllocateTcp() {
        setError(null);
        try {
            await cloudTcpPortsAllocate(tcpRegion.trim() || null, tcpLabel.trim() || null);
            setTcpLabel('');
            setNotice('Allocated static TCP port.');
            await refresh();
        } catch (err) {
            setError(String(err));
        }
    }

    async function handleMintToken() {
        if (!tokenName.trim()) return;
        setError(null);
        try {
            const res = await cloudTokensCreate(
                tokenName.trim(),
                tokenScopes,
                tokenDays.trim() ? Number.parseInt(tokenDays, 10) : null,
                tokenSubs.trim() || null,
            );
            setMintedPlainToken(String(res.plain_token ?? ''));
            setTokenName('');
            setTokenSubs('');
            await refresh();
        } catch (err) {
            setError(String(err));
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
                        variant="ghost"
                        size="icon"
                        disabled={loading}
                        aria-label="Refresh resources"
                        onClick={() => void refresh()}
                    >
                        <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
                    </Button>
                }
            />

            {notice && <div className="mb-5 rounded-2xl bg-success/10 px-4 py-3 text-xs font-medium text-success">{notice}</div>}
            {error && <div className="mb-5 rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">{error}</div>}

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
                <div>
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Reserved Subdomains</CardTitle>
                                <CardDescription>Lock permanent subdomains and toggle offline Inbox capture.</CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="flex gap-2">
                                <Input
                                    placeholder="e.g. billing-webhooks"
                                    value={newSub}
                                    onChange={(e) => setNewSub(e.target.value)}
                                    className="font-mono"
                                />
                                <Button variant="default" onClick={() => void handleAddSubdomain()}>
                                    <Plus className="size-3.5" /> Reserve
                                </Button>
                            </div>
                            <div className="divide-y divide-border rounded-md border border-border">
                                {subdomains.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">No reserved subdomains yet.</p>
                                ) : (
                                    subdomains.map((s) => (
                                        <div key={s.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                                            <span className="font-mono text-xs font-semibold">{s.subdomain}</span>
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
                                                    size="icon"
                                                    onClick={() =>
                                                        void cloudSubdomainsDelete(s.id)
                                                            .then(refresh)
                                                            .catch((e) => setError(String(e)))
                                                    }
                                                >
                                                    <Trash2 className="size-3.5 text-muted-foreground" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Custom Domains */}
            {tab === 'domains' && (
                <div>
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Custom Domains &amp; On-Demand TLS</CardTitle>
                                <CardDescription>Bring your own hostname with automatic Caddy TLS certificates and custom offline 404 pages.</CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="flex gap-2">
                                <Input
                                    placeholder="hooks.acme.dev"
                                    value={newDomain}
                                    onChange={(e) => setNewDomain(e.target.value)}
                                    className="font-mono"
                                />
                                <Button variant="default" onClick={() => void handleAddDomain()}>
                                    <Plus className="size-3.5" /> Add Domain
                                </Button>
                            </div>
                            <div className="divide-y divide-border rounded-md border border-border">
                                {domains.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">No custom domains configured.</p>
                                ) : (
                                    domains.map((d) => (
                                        <div key={d.id} className="space-y-1.5 px-3 py-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-mono text-xs font-semibold">{d.domain}</span>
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
                                                        onClick={() =>
                                                            void cloudDomainsVerify(d.id)
                                                                .then(refresh)
                                                                .catch((e) => setError(String(e)))
                                                        }
                                                    >
                                                        Verify DNS
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        onClick={() =>
                                                            void cloudDomainsDelete(d.id)
                                                                .then(refresh)
                                                                .catch((e) => setError(String(e)))
                                                        }
                                                    >
                                                        <Trash2 className="size-3.5 text-muted-foreground" />
                                                    </Button>
                                                </div>
                                            </div>
                                            <p className="selectable font-mono text-[10px] text-muted-foreground">
                                                TXT `_telpora-verify.{d.domain}` = `{d.verification_token}`
                                            </p>
                                        </div>
                                    ))
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Static TCP Ports */}
            {tab === 'tcp' && (
                <div>
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Static TCP Ports</CardTitle>
                                <CardDescription>Allocate stable public TCP endpoints for Postgres, SSH, Redis, or game servers.</CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="grid grid-cols-12 gap-2">
                                <Input
                                    placeholder="Label (e.g. Staging Postgres)"
                                    value={tcpLabel}
                                    onChange={(e) => setTcpLabel(e.target.value)}
                                    className="col-span-6"
                                />
                                <Input
                                    placeholder="Region (optional)"
                                    value={tcpRegion}
                                    onChange={(e) => setTcpRegion(e.target.value)}
                                    className="col-span-4 font-mono"
                                />
                                <Button variant="default" className="col-span-2" onClick={() => void handleAllocateTcp()}>
                                    <Plus className="size-3.5" /> Allocate
                                </Button>
                            </div>
                            <div className="divide-y divide-border rounded-md border border-border">
                                {ports.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">No static TCP ports allocated.</p>
                                ) : (
                                    ports.map((p) => (
                                        <div key={p.id} className="flex items-center justify-between px-3 py-2.5">
                                            <div className="flex items-center gap-2">
                                                <Badge variant="success" className="font-mono">:{p.port}</Badge>
                                                <span className="text-xs font-medium">{p.label ?? 'Static Port'}</span>
                                                <span className="font-mono text-[11px] text-muted-foreground">{p.region}</span>
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                onClick={() =>
                                                    void cloudTcpPortsDelete(p.id)
                                                        .then(refresh)
                                                        .catch((e) => setError(String(e)))
                                                }
                                            >
                                                <Trash2 className="size-3.5 text-muted-foreground" />
                                            </Button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Scoped API Tokens */}
            {tab === 'tokens' && (
                <div className="space-y-4">
                    {mintedPlainToken && (
                        <div className="flex items-center justify-between gap-3 rounded-lg border border-brand-accent bg-brand-accent/12 p-3">
                            <div className="min-w-0">
                                <p className="text-xs font-semibold">Copy your new API token now — it won’t be shown again:</p>
                                <code className="selectable mt-1 block truncate font-mono text-xs">{mintedPlainToken}</code>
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
                                <CardDescription>Issue least-privilege tokens restricted by scope, subdomain, and expiration.</CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="grid grid-cols-12 gap-2">
                                <Input
                                    placeholder="Token name (e.g. GitHub Actions CI)"
                                    value={tokenName}
                                    onChange={(e) => setTokenName(e.target.value)}
                                    className="col-span-5"
                                />
                                <Input
                                    placeholder="Allowed subdomains (optional)"
                                    value={tokenSubs}
                                    onChange={(e) => setTokenSubs(e.target.value)}
                                    className="col-span-3 font-mono"
                                />
                                <Input
                                    type="number"
                                    placeholder="Expires days"
                                    value={tokenDays}
                                    onChange={(e) => setTokenDays(e.target.value)}
                                    className="col-span-2 font-mono"
                                />
                                <Button variant="default" className="col-span-2" onClick={() => void handleMintToken()}>
                                    <Plus className="size-3.5" /> Issue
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
                                            className={`cursor-pointer rounded border px-2 py-0.5 font-mono text-[11px] ${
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

                            <div className="divide-y divide-border rounded-md border border-border">
                                {tokens.length === 0 ? (
                                    <p className="py-6 text-center text-xs text-muted-foreground">No API tokens found.</p>
                                ) : (
                                    tokens.map((t) => (
                                        <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                                            <div className="space-y-0.5">
                                                <div className="flex items-center gap-2">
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
                                                    onClick={() =>
                                                        void cloudTokensDelete(t.id)
                                                            .then(refresh)
                                                            .catch((e) => setError(String(e)))
                                                    }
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

            <Dialog open={Boolean(editingDomain)} onOpenChange={(open) => !open && setEditingDomain(null)}>
                <DialogContent className="max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Custom Offline 404 HTML — {editingDomain?.domain}</DialogTitle>
                    </DialogHeader>
                    <Textarea
                        rows={8}
                        value={errorHtml}
                        onChange={(e) => setErrorHtml(e.target.value)}
                        placeholder="<h1>Service offline — check back shortly</h1>"
                        className="font-mono text-[11px]"
                    />
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setEditingDomain(null)}>Cancel</Button>
                        <Button variant="default" onClick={() => void handleSaveErrorHtml()}>Save HTML</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
