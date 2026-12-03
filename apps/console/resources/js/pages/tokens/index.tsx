import { Head, router, useForm, usePage } from '@inertiajs/react';
import { Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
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
    DialogTrigger,
} from '@telpora/ui/dialog';
import { Input } from '@telpora/ui/input';
import { toast as toastManager } from '@telpora/ui/toast';
import { AppLayout } from '@/layouts/app-layout';
import type { ApiToken, Plan, SharedPageProps, Workspace } from '@/types/models';

interface Props {
    workspace: Workspace;
    plan: Plan;
    tokens: ApiToken[];
    validScopes: string[];
}

export default function TokensIndex({ workspace, tokens, validScopes }: Props) {
    const { flash } = usePage<SharedPageProps>();
    const newToken = typeof flash?.newToken === 'string' ? flash.newToken : null;

    const [open, setOpen] = useState(false);
    const [copiedNew, setCopiedNew] = useState(false);

    const form = useForm({
        name: '',
        scopes: ['tunnel:http', 'tunnel:tcp'],
        expires_in_days: '',
        allowed_subdomains: '',
    });

    function toggleScope(scope: string) {
        const exists = form.data.scopes.includes(scope);
        const next = exists ? form.data.scopes.filter((s) => s !== scope) : [...form.data.scopes, scope];
        form.setData('scopes', next);
    }

    function handleCreate(event: FormEvent) {
        event.preventDefault();
        form.transform((data) => ({
            name: data.name,
            scopes: data.scopes,
            expires_in_days: data.expires_in_days ? Number(data.expires_in_days) : null,
            allowed_subdomains: data.allowed_subdomains || null,
        }));
        form.post('/tokens', {
            onSuccess: () => {
                setOpen(false);
                form.reset();
            },
        });
    }

    function copyNewToken() {
        if (!newToken) return;
        void navigator.clipboard?.writeText(newToken);
        setCopiedNew(true);
        toastManager.add({
            title: 'API token copied',
            description: 'Store it safely or run telpora token set <token>.',
            type: 'success',
        });
        window.setTimeout(() => setCopiedNew(false), 1800);
    }

    function revokeToken(token: ApiToken) {
        router.delete(`/tokens/${token.id}`);
    }

    return (
        <>
            <Head title="API Tokens — Telpora" />
            <AppLayout
                title="API Tokens"
                description={`Scoped credentials for ${workspace.name}. Raw tokens are displayed once and stored only as SHA-256 hashes.`}
                actions={
                    <Dialog open={open} onOpenChange={setOpen}>
                        <DialogTrigger
                            render={
                                <Button size="sm">
                                    <Plus className="size-4" />
                                    New token
                                </Button>
                            }
                        />
                        <DialogContent>
                            <DialogHeader>
                                <DialogTitle>Create scoped API token</DialogTitle>
                                <DialogDescription>
                                    Create a dedicated credential for a workstation, CI pipeline, or staging script.
                                </DialogDescription>
                            </DialogHeader>

                            <form onSubmit={handleCreate} className="space-y-4">
                                <div className="space-y-1.5">
                                    <label htmlFor="token-name" className="block text-sm font-medium text-foreground">
                                        Token name
                                    </label>
                                    <Input
                                        id="token-name"
                                        required
                                        value={form.data.name}
                                        onChange={(event) => form.setData('name', event.target.value)}
                                        placeholder="MacBook Pro CLI"
                                    />
                                    {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                                </div>

                                <div className="space-y-2">
                                    <span className="block text-sm font-medium text-foreground">Scopes</span>
                                    <div className="grid grid-cols-2 gap-2">
                                        {validScopes.map((scope) => {
                                            const checked = form.data.scopes.includes(scope);
                                            return (
                                                <label
                                                    key={scope}
                                                    className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-xs select-none"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        onChange={() => toggleScope(scope)}
                                                        className="size-3.5 accent-primary"
                                                    />
                                                    {scope}
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="expires-days"
                                            className="block text-sm font-medium text-foreground"
                                        >
                                            Expires in (days)
                                        </label>
                                        <Input
                                            id="expires-days"
                                            type="number"
                                            min={1}
                                            max={365}
                                            value={form.data.expires_in_days}
                                            onChange={(event) => form.setData('expires_in_days', event.target.value)}
                                            placeholder="Never"
                                        />
                                    </div>

                                    <div className="space-y-1.5">
                                        <label
                                            htmlFor="allowed-subdomains"
                                            className="block text-sm font-medium text-foreground"
                                        >
                                            Allowed subdomains
                                        </label>
                                        <Input
                                            id="allowed-subdomains"
                                            value={form.data.allowed_subdomains}
                                            onChange={(event) => form.setData('allowed_subdomains', event.target.value)}
                                            placeholder="staging, preview"
                                        />
                                    </div>
                                </div>

                                <DialogFooter>
                                    <DialogClose
                                        render={
                                            <Button type="button" variant="outline" size="sm">
                                                Cancel
                                            </Button>
                                        }
                                    />
                                    <Button type="submit" size="sm" disabled={form.processing}>
                                        {form.processing ? 'Creating...' : 'Create token'}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </DialogContent>
                    </Dialog>
                }
            >
                {newToken && (
                    <Card className="border-emerald-500/40 bg-emerald-500/5">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm">Copy your new API token now</CardTitle>
                            <CardDescription>
                                For your security, this plaintext token cannot be retrieved again once you leave this
                                page.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3.5 py-2.5 font-mono text-xs">
                                <code className="break-all">{newToken}</code>
                                <Button variant="outline" size="sm" onClick={copyNewToken} className="shrink-0">
                                    {copiedNew ? (
                                        <Check className="size-3.5 text-emerald-600" />
                                    ) : (
                                        <Copy className="size-3.5" />
                                    )}
                                    {copiedNew ? 'Copied' : 'Copy'}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                )}

                <Card>
                    <CardHeader className="border-b border-border pb-4">
                        <CardTitle className="text-base">Workspace tokens</CardTitle>
                        <CardDescription>
                            Revoking a token immediately blocks new CLI connections using that credential.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                        {tokens.length === 0 ? (
                            <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                                <KeyRound className="size-7 text-muted-foreground" />
                                <p className="text-sm font-medium text-foreground">No API tokens yet</p>
                                <p className="text-xs text-muted-foreground">
                                    Create a token above or run <code className="font-mono">telpora login</code> from
                                    your terminal.
                                </p>
                            </div>
                        ) : (
                            <div className="divide-y divide-border">
                                {tokens.map((token) => {
                                    const revoked = Boolean(token.revoked_at);
                                    const expired = Boolean(
                                        token.expires_at && new Date(token.expires_at) <= new Date(),
                                    );
                                    return (
                                        <div
                                            key={token.id}
                                            className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                                        >
                                            <div className="space-y-1.5">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm font-medium text-foreground">
                                                        {token.name}
                                                    </span>
                                                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                                                        {token.token_prefix}…
                                                    </code>
                                                    {revoked ? (
                                                        <Badge variant="destructive">Revoked</Badge>
                                                    ) : expired ? (
                                                        <Badge variant="warning">Expired</Badge>
                                                    ) : (
                                                        <Badge variant="success">Active</Badge>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {token.scopes.map((scope) => (
                                                        <Badge
                                                            key={scope}
                                                            variant="outline"
                                                            className="font-mono text-[10px]"
                                                        >
                                                            {scope}
                                                        </Badge>
                                                    ))}
                                                    {token.last_used_ip && (
                                                        <span className="pl-2 font-mono text-[11px] text-muted-foreground">
                                                            Last IP: {token.last_used_ip}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            {!revoked && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    onClick={() => revokeToken(token)}
                                                    className="text-destructive hover:bg-destructive/10"
                                                >
                                                    <Trash2 className="size-3.5" />
                                                    Revoke
                                                </Button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </AppLayout>
        </>
    );
}
