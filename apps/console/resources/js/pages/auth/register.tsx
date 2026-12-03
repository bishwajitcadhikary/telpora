import { Head, Link, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { AuthLayout } from '@/layouts/auth-layout';

interface Props {
    oauthGithub?: boolean;
    oauthGoogle?: boolean;
}

export default function Register({ oauthGithub = false, oauthGoogle = false }: Props) {
    const form = useForm({
        name: '',
        email: '',
        password: '',
        password_confirmation: '',
    });

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        form.post('/register', {
            onFinish: () => form.reset('password', 'password_confirmation'),
        });
    }

    return (
        <>
            <Head title="Create account — Telpora" />
            <AuthLayout
                title="Create your Telpora account"
                description="A personal workspace on the Free plan is provisioned automatically."
                footer={
                    <>
                        Already have an account?{' '}
                        <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
                            Sign in
                        </Link>
                    </>
                }
            >
                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label htmlFor="name" className="block text-sm font-medium text-foreground">
                            Full name
                        </label>
                        <Input
                            id="name"
                            type="text"
                            autoComplete="name"
                            required
                            value={form.data.name}
                            onChange={(event) => form.setData('name', event.target.value)}
                            placeholder="Ada Lovelace"
                        />
                        {form.errors.name && <p className="text-xs text-destructive">{form.errors.name}</p>}
                    </div>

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
                            placeholder="ada@company.com"
                        />
                        {form.errors.email && <p className="text-xs text-destructive">{form.errors.email}</p>}
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="password" className="block text-sm font-medium text-foreground">
                            Password
                        </label>
                        <Input
                            id="password"
                            type="password"
                            autoComplete="new-password"
                            required
                            value={form.data.password}
                            onChange={(event) => form.setData('password', event.target.value)}
                        />
                        {form.errors.password && <p className="text-xs text-destructive">{form.errors.password}</p>}
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="password_confirmation" className="block text-sm font-medium text-foreground">
                            Confirm password
                        </label>
                        <Input
                            id="password_confirmation"
                            type="password"
                            autoComplete="new-password"
                            required
                            value={form.data.password_confirmation}
                            onChange={(event) => form.setData('password_confirmation', event.target.value)}
                        />
                    </div>

                    <Button type="submit" className="w-full" disabled={form.processing}>
                        {form.processing ? 'Creating account...' : 'Create account'}
                    </Button>
                </form>

                {(oauthGithub || oauthGoogle) && (
                    <>
                        <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                            <span className="h-px flex-1 bg-border" />
                            <span>or sign up with</span>
                            <span className="h-px flex-1 bg-border" />
                        </div>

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
                    </>
                )}
            </AuthLayout>
        </>
    );
}
