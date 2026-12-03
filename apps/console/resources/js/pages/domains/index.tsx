import { Head, router, useForm } from '@inertiajs/react';
import { Check, Code2, Copy, Globe2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@telpora/ui/dialog';
import { Input } from '@telpora/ui/input';
import { toast as toastManager } from '@telpora/ui/toast';
import { AppLayout } from '@/layouts/app-layout';
import type { CustomDomain, EffectiveLimits, Plan, Workspace } from '@/types/models';

interface Props {
    workspace: Workspace;
    plan: Plan;
    limits: EffectiveLimits;
    domains: CustomDomain[];
    tunnelDomain: string;
}

function statusBadgeVariant(status: string): 'success' | 'destructive' | 'secondary' {
    if (status === 'verified') return 'success';
    if (status === 'failed') return 'destructive';
    return 'secondary';
}

export default function DomainsIndex({ workspace, plan, limits, domains, tunnelDomain }: Props) {
    const [copiedKey, setCopiedKey] = useState<string | null>(null);
    const [editingDomain, setEditingDomain] = useState<CustomDomain | null>(null);

    const createForm = useForm({
        domain: '',
    });

    const errorPageForm = useForm({
        error_page_html: '',
    });

    const canAddMore = limits.max_custom_domains < 0 || domains.length < limits.max_custom_domains;

    function handleAddDomain(event: FormEvent) {
        event.preventDefault();
        createForm.post('/domains', {
            onSuccess: () => createForm.reset(),
        });
    }

    function openErrorPageEditor(item: CustomDomain) {
        setEditingDomain(item);
        errorPageForm.setData('error_page_html', item.error_page_html ?? '');
    }

    function handleSaveErrorPage(event: FormEvent) {
        event.preventDefault();
        if (!editingDomain) return;
        errorPageForm.patch(`/domains/${editingDomain.id}`, {
            onSuccess: () => setEditingDomain(null),
        });
    }

    function handleVerify(item: CustomDomain) {
        router.post(`/domains/${item.id}/verify`);
    }

    function handleRemove(item: CustomDomain) {
        router.delete(`/domains/${item.id}`);
    }

    function copyText(key: string, value: string, label: string) {
        void navigator.clipboard?.writeText(value);
        setCopiedKey(key);
        toastManager.add({
            title: `${label} copied`,
            description: value,
            type: 'success',
        });
        window.setTimeout(() => setCopiedKey(null), 1800);
    }

    return (
        <>
            <Head title="Custom Domains — Telpora" />
            <AppLayout
                title="Custom Domains"
                description={`Connect your own domains with automatic DNS verification and Caddy On-Demand HTTPS for ${workspace.name}.`}
                actions={
                    <Badge variant="outline" className="font-mono text-xs tabular-nums">
                        {domains.length} / {limits.max_custom_domains < 0 ? '∞' : limits.max_custom_domains} used
                    </Badge>
                }
            >
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Plus className="size-4 text-primary" />
                            Add a custom domain
                        </CardTitle>
                        <CardDescription>
                            Point your domain&rsquo;s CNAME to <code className="font-mono text-xs">{tunnelDomain}</code>{' '}
                            and add the TXT verification record to enable automatic TLS.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        {limits.max_custom_domains === 0 ? (
                            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-5 text-sm text-muted-foreground">
                                Your <strong className="text-foreground">{plan.name}</strong> plan does not include
                                custom domains. Upgrade to Pro to connect branded tunnel domains.
                            </div>
                        ) : (
                            <form onSubmit={handleAddDomain} className="space-y-3">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                    <div className="flex-1">
                                        <Input
                                            id="domain"
                                            name="domain"
                                            placeholder="tunnels.yourcompany.com"
                                            value={createForm.data.domain}
                                            onChange={(event) => createForm.setData('domain', event.target.value)}
                                            disabled={!canAddMore || createForm.processing}
                                            className="font-mono"
                                            required
                                        />
                                        {createForm.errors.domain && (
                                            <p className="mt-1.5 text-xs text-destructive">
                                                {createForm.errors.domain}
                                            </p>
                                        )}
                                    </div>
                                    <Button type="submit" disabled={!canAddMore || createForm.processing}>
                                        <Plus className="size-4" />
                                        {createForm.processing ? 'Adding…' : 'Add domain'}
                                    </Button>
                                </div>
                                {!canAddMore && (
                                    <p className="text-xs text-muted-foreground">
                                        Custom domain limit reached ({limits.max_custom_domains}). Remove a domain below
                                        to add another.
                                    </p>
                                )}
                            </form>
                        )}
                    </CardContent>
                </Card>

                <div className="mt-6 space-y-4">
                    {domains.length === 0 ? (
                        <Card>
                            <CardContent className="p-6 text-center text-sm text-muted-foreground">
                                No custom domains configured yet. Add a domain above to serve tunnels on your own brand
                                with automatic HTTPS certificates.
                            </CardContent>
                        </Card>
                    ) : (
                        domains.map((item) => {
                            const txtHost = `_telpora-verify.${item.domain}`;
                            return (
                                <Card key={item.id}>
                                    <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div className="space-y-1">
                                            <CardTitle className="flex items-center gap-2 font-mono text-base">
                                                <Globe2 className="size-4 text-primary" />
                                                {item.domain}
                                                <Badge variant={statusBadgeVariant(item.dns_status)}>
                                                    {item.dns_status}
                                                </Badge>
                                            </CardTitle>
                                            <CardDescription>
                                                {item.dns_status === 'verified'
                                                    ? `Verified · Ready for telpora share --domain ${item.domain}`
                                                    : (item.dns_failure_reason ??
                                                      'Waiting for DNS propagation. Add both records below and click Verify DNS.')}
                                            </CardDescription>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button variant="outline" size="sm" onClick={() => handleVerify(item)}>
                                                <RefreshCw className="size-3.5" />
                                                Verify DNS
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() => openErrorPageEditor(item)}
                                            >
                                                <Code2 className="size-3.5" />
                                                404 HTML
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-destructive hover:text-destructive"
                                                onClick={() => handleRemove(item)}
                                            >
                                                <Trash2 className="size-3.5" />
                                                Remove
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent className="space-y-2.5">
                                        <div className="grid gap-2.5 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
                                            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="space-y-0.5">
                                                    <span className="font-semibold text-foreground">
                                                        1. CNAME Record
                                                    </span>
                                                    <p className="font-mono text-muted-foreground">
                                                        {item.domain} &rarr; {tunnelDomain}
                                                    </p>
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() =>
                                                        copyText(`cname-${item.id}`, tunnelDomain, 'CNAME target')
                                                    }
                                                >
                                                    {copiedKey === `cname-${item.id}` ? (
                                                        <Check className="size-3.5 text-emerald-600" />
                                                    ) : (
                                                        <Copy className="size-3.5" />
                                                    )}
                                                    Copy target
                                                </Button>
                                            </div>

                                            <div className="border-t border-border/60 pt-2.5">
                                                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                                                    <div className="space-y-0.5">
                                                        <span className="font-semibold text-foreground">
                                                            2. TXT Verification Record
                                                        </span>
                                                        <p className="font-mono text-muted-foreground">
                                                            Host: {txtHost}
                                                        </p>
                                                        <p className="font-mono text-foreground">
                                                            Value: {item.verification_token}
                                                        </p>
                                                    </div>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() =>
                                                            copyText(
                                                                `txt-${item.id}`,
                                                                item.verification_token,
                                                                'TXT token',
                                                            )
                                                        }
                                                    >
                                                        {copiedKey === `txt-${item.id}` ? (
                                                            <Check className="size-3.5 text-emerald-600" />
                                                        ) : (
                                                            <Copy className="size-3.5" />
                                                        )}
                                                        Copy token
                                                    </Button>
                                                </div>
                                            </div>
                                        </div>
                                    </CardContent>
                                </Card>
                            );
                        })
                    )}
                </div>

                <Dialog open={editingDomain !== null} onOpenChange={(open) => !open && setEditingDomain(null)}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>Custom Offline 404 Page</DialogTitle>
                            <DialogDescription>
                                Rendered when no tunnel is active on{' '}
                                <span className="font-mono">{editingDomain?.domain}</span>. Use{' '}
                                <code className="font-mono">%%subdomain%%</code> to interpolate the requested subdomain.
                            </DialogDescription>
                        </DialogHeader>
                        <form onSubmit={handleSaveErrorPage} className="space-y-4">
                            <textarea
                                id="error_page_html"
                                name="error_page_html"
                                rows={8}
                                value={errorPageForm.data.error_page_html}
                                onChange={(event) => errorPageForm.setData('error_page_html', event.target.value)}
                                placeholder="<h1>%%subdomain%% is currently offline</h1>"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                            <DialogFooter>
                                <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
                                <Button type="submit" disabled={errorPageForm.processing}>
                                    {errorPageForm.processing ? 'Saving…' : 'Save 404 HTML'}
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            </AppLayout>
        </>
    );
}
