import { Head, Link, router, useForm } from '@inertiajs/react';
import { KeyRound } from 'lucide-react';
import type { FormEvent } from 'react';
import { useState } from 'react';

import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { AuthLayout } from '@/layouts/auth-layout';
import { loginWithPasskeyInBrowser } from '@/lib/webauthn';

interface Props {
    oauthGithub?: boolean;
    oauthGoogle?: boolean;
}

export default function Login({ oauthGithub = false, oauthGoogle = false }: Props) {
    const form = useForm({
        email: '',
        password: '',
        remember: false,
    });
    const [passkeyBusy, setPasskeyBusy] = useState(false);
    const [passkeyError, setPasskeyError] = useState<string | null>(null);

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        form.post('/login', {
            onFinish: () => form.reset('password'),
        });
    }

    async function handlePasskeySignIn() {
        setPasskeyError(null);
        if (!form.data.email.trim()) {
            setPasskeyError('Enter your email address above to sign in with a passkey.');
            return;
        }
        setPasskeyBusy(true);
        try {
            const redirect = await loginWithPasskeyInBrowser(form.data.email.trim());
            router.visit(redirect);
        } catch (err) {
            setPasskeyError(err instanceof Error ? err.message : 'Passkey sign-in failed.');
        } finally {
            setPasskeyBusy(false);
        }
    }

    return (
        <>
            <Head title="Sign in — Telpora" />
            <AuthLayout
                title="Sign in to Telpora"
                description="Manage your workspaces, tunnels, and scoped CLI tokens."
                footer={
                    <>
                        Need an account?{' '}
                        <Link href="/register" className="font-medium text-foreground underline underline-offset-4">
                            Create one
                        </Link>
                    </>
                }
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label htmlFor="email" className="block text-sm font-medium text-foreground">
                            Email
                        </label>
                        <Input
                            id="email"
                            type="email"
                            autoComplete="email"
                            required
                            value={form.data.email}
                            onChange={(event) => form.setData('email', event.target.value)}
                            placeholder="you@company.com"
                        />
                        {form.errors.email && <p className="text-xs text-destructive">{form.errors.email}</p>}
                    </div>

                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <label htmlFor="password" className="block text-sm font-medium text-foreground">
                                Password
                            </label>
                            <Link
                                href="/forgot-password"
                                className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                            >
                                Forgot password?
                            </Link>
                        </div>
                        <Input
                            id="password"
                            type="password"
                            autoComplete="current-password"
                            required
                            value={form.data.password}
                            onChange={(event) => form.setData('password', event.target.value)}
                        />
                        {form.errors.password && <p className="text-xs text-destructive">{form.errors.password}</p>}
                    </div>

                    <label className="flex items-center gap-2 text-sm text-muted-foreground select-none">
                        <input
                            type="checkbox"
                            checked={form.data.remember}
                            onChange={(event) => form.setData('remember', event.target.checked)}
                            className="size-4 rounded border-input accent-primary"
                        />
                        Keep me signed in
                    </label>

                    <Button type="submit" className="w-full" disabled={form.processing}>
                        {form.processing ? 'Signing in...' : 'Sign in'}
                    </Button>
                </form>

                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" />
                    <span>or continue with</span>
                    <span className="h-px flex-1 bg-border" />
                </div>

                <div className="space-y-2.5">
                    <Button
                        type="button"
                        variant="outline"
                        className="w-full gap-2"
                        disabled={passkeyBusy}
                        onClick={handlePasskeySignIn}
                    >
                        <KeyRound className="size-4" />
                        {passkeyBusy ? 'Waiting for passkey...' : 'Sign in with a Passkey'}
                    </Button>
                    {passkeyError && <p className="text-xs text-destructive">{passkeyError}</p>}

                    {(oauthGithub || oauthGoogle) && (
                        <div
                            className={oauthGithub && oauthGoogle ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}
                        >
                            {oauthGithub && (
                                <Button
                                    variant="outline"
                                    className="w-full"
                                    nativeButton={false}
                                    render={<a href="/auth/oauth/github/redirect" />}
                                >
                                    GitHub
                                </Button>
                            )}
                            {oauthGoogle && (
                                <Button
                                    variant="outline"
                                    className="w-full"
                                    nativeButton={false}
                                    render={<a href="/auth/oauth/google/redirect" />}
                                >
                                    Google
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </AuthLayout>
        </>
    );
}
