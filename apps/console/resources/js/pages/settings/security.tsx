import { Head, router, useForm } from '@inertiajs/react';
import { KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import type { FormEvent } from 'react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AppLayout } from '@/layouts/app-layout';
import { registerPasskeyInBrowser } from '@/lib/webauthn';

interface SocialAccount {
    id: number;
    provider: string;
    email: string | null;
}

interface PasskeyRow {
    id: number;
    name: string;
    sign_count: number;
    last_used_at: string | null;
    created_at: string;
}

interface Props {
    twoFactorEnabled: boolean;
    pendingOtpauth: string | null;
    freshRecoveryCodes: string[] | null;
    socialAccounts: SocialAccount[];
    passkeys: PasskeyRow[];
    oauthGithub: boolean;
    oauthGoogle: boolean;
    hasPassword: boolean;
}

export default function SecuritySettings({
    twoFactorEnabled,
    pendingOtpauth,
    freshRecoveryCodes,
    socialAccounts,
    passkeys,
    oauthGithub,
    oauthGoogle,
}: Props) {
    const confirmForm = useForm({ code: '' });
    const [passkeyName, setPasskeyName] = useState('');
    const [passkeyBusy, setPasskeyBusy] = useState(false);
    const [passkeyError, setPasskeyError] = useState<string | null>(null);
    const [editingPasskeyId, setEditingPasskeyId] = useState<number | null>(null);
    const [editingPasskeyName, setEditingPasskeyName] = useState('');

    const submitConfirm = (e: FormEvent) => {
        e.preventDefault();
        confirmForm.post('/settings/security/two-factor/confirm', {
            onSuccess: () => confirmForm.reset(),
        });
    };

    const handleRegisterPasskey = async (e: FormEvent) => {
        e.preventDefault();
        setPasskeyError(null);
        setPasskeyBusy(true);
        try {
            await registerPasskeyInBrowser(passkeyName);
            setPasskeyName('');
            router.reload({ only: ['passkeys'] });
        } catch (err) {
            setPasskeyError(err instanceof Error ? err.message : 'Passkey registration failed.');
        } finally {
            setPasskeyBusy(false);
        }
    };

    return (
        <AppLayout
            title="Account Security"
            description="Manage Two-Factor Authentication (TOTP), WebAuthn Passkeys, and connected OAuth providers."
        >
            <Head title="Security Settings" />

            <div className="space-y-6">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between gap-4">
                        <div>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <ShieldCheck className="size-4 text-accent" />
                                Two-Factor Authentication (TOTP)
                            </CardTitle>
                            <CardDescription>
                                Protect your account with a 6-digit authenticator app code and 8 single-use recovery
                                codes.
                            </CardDescription>
                        </div>
                        <Badge variant={twoFactorEnabled ? 'default' : 'outline'}>
                            {twoFactorEnabled ? 'Enabled' : 'Disabled'}
                        </Badge>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {!twoFactorEnabled && !pendingOtpauth ? (
                            <Button size="sm" onClick={() => router.post('/settings/security/two-factor/provision')}>
                                Enable Two-Factor Authentication
                            </Button>
                        ) : null}

                        {!twoFactorEnabled && pendingOtpauth ? (
                            <form onSubmit={submitConfirm} className="space-y-3 rounded-md border border-border p-4">
                                <p className="text-xs text-muted-foreground">
                                    Add this provisioning URI to your authenticator app (1Password, Authy, Google
                                    Authenticator):
                                </p>
                                <code className="block break-all rounded bg-muted p-2 font-mono text-xs">
                                    {pendingOtpauth}
                                </code>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Input
                                        value={confirmForm.data.code}
                                        onChange={(e) => confirmForm.setData('code', e.target.value)}
                                        placeholder="6-digit code"
                                        className="max-w-[200px] font-mono"
                                    />
                                    <Button type="submit" size="sm" disabled={confirmForm.processing}>
                                        Confirm 2FA
                                    </Button>
                                </div>
                                {confirmForm.errors.code ? (
                                    <p className="text-xs text-destructive">{confirmForm.errors.code}</p>
                                ) : null}
                            </form>
                        ) : null}

                        {twoFactorEnabled ? (
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => router.post('/settings/security/two-factor/recovery-codes')}
                                >
                                    Regenerate Recovery Codes
                                </Button>
                                <Button
                                    size="sm"
                                    variant="destructive"
                                    onClick={() => router.delete('/settings/security/two-factor')}
                                >
                                    Disable 2FA
                                </Button>
                            </div>
                        ) : null}

                        {freshRecoveryCodes && freshRecoveryCodes.length > 0 ? (
                            <div className="rounded-md border border-border bg-muted/40 p-4">
                                <p className="mb-2 text-xs font-semibold">
                                    Save these single-use recovery codes now — they will not be shown again:
                                </p>
                                <div className="grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-4">
                                    {freshRecoveryCodes.map((code) => (
                                        <span key={code} className="rounded bg-card px-2 py-1 text-center">
                                            {code}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        ) : null}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <KeyRound className="size-4" />
                            Passkeys (WebAuthn)
                        </CardTitle>
                        <CardDescription>
                            Passwordless sign-in backed by Touch ID, Face ID, Windows Hello, or hardware security keys.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <form onSubmit={handleRegisterPasskey} className="flex flex-wrap items-center gap-2">
                            <Input
                                value={passkeyName}
                                onChange={(e) => setPasskeyName(e.target.value)}
                                placeholder="Passkey label (e.g. MacBook Touch ID)"
                                className="max-w-xs"
                            />
                            <Button type="submit" size="sm" disabled={passkeyBusy}>
                                {passkeyBusy ? 'Registering...' : 'Register Passkey'}
                            </Button>
                        </form>
                        {passkeyError && <p className="text-xs text-destructive">{passkeyError}</p>}

                        {passkeys.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No passkeys registered yet.</p>
                        ) : (
                            <div className="divide-y divide-border rounded-md border border-border">
                                {passkeys.map((pk) => (
                                    <div
                                        key={pk.id}
                                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                                    >
                                        {editingPasskeyId === pk.id ? (
                                            <form
                                                className="flex flex-1 items-center gap-2"
                                                onSubmit={(e) => {
                                                    e.preventDefault();
                                                    router.patch(
                                                        `/settings/security/passkeys/${pk.id}`,
                                                        { name: editingPasskeyName },
                                                        { onSuccess: () => setEditingPasskeyId(null) },
                                                    );
                                                }}
                                            >
                                                <Input
                                                    value={editingPasskeyName}
                                                    onChange={(e) => setEditingPasskeyName(e.target.value)}
                                                    className="h-8 max-w-xs"
                                                />
                                                <Button type="submit" size="sm">
                                                    Save
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => setEditingPasskeyId(null)}
                                                >
                                                    Cancel
                                                </Button>
                                            </form>
                                        ) : (
                                            <div>
                                                <p className="font-medium">{pk.name}</p>
                                                <p className="text-xs text-muted-foreground">
                                                    Uses: {pk.sign_count} · Added {pk.created_at}
                                                </p>
                                            </div>
                                        )}
                                        <div className="flex items-center gap-1">
                                            {editingPasskeyId !== pk.id && (
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => {
                                                        setEditingPasskeyId(pk.id);
                                                        setEditingPasskeyName(pk.name);
                                                    }}
                                                >
                                                    Rename
                                                </Button>
                                            )}
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => router.delete(`/settings/security/passkeys/${pk.id}`)}
                                            >
                                                <Trash2 className="size-3.5 text-destructive" />
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Connected OAuth Accounts</CardTitle>
                        <CardDescription>Link GitHub or Google for single-click sign-in.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                            {oauthGithub ? (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    render={<a href="/auth/oauth/github/redirect" />}
                                    nativeButton={false}
                                >
                                    Link GitHub
                                </Button>
                            ) : null}
                            {oauthGoogle ? (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    render={<a href="/auth/oauth/google/redirect" />}
                                    nativeButton={false}
                                >
                                    Link Google
                                </Button>
                            ) : null}
                        </div>
                        {socialAccounts.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No OAuth providers linked yet.</p>
                        ) : (
                            <div className="divide-y divide-border rounded-md border border-border">
                                {socialAccounts.map((acc) => (
                                    <div key={acc.id} className="flex items-center justify-between px-3 py-2 text-sm">
                                        <div>
                                            <span className="font-medium capitalize">{acc.provider}</span>
                                            {acc.email ? (
                                                <span className="ml-2 text-xs text-muted-foreground">{acc.email}</span>
                                            ) : null}
                                        </div>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => router.delete(`/settings/security/oauth/${acc.id}`)}
                                        >
                                            Unlink
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>
        </AppLayout>
    );
}
