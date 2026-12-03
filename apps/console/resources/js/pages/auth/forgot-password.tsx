import { Head, Link, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { AuthLayout } from '@/layouts/auth-layout';

export default function ForgotPassword() {
    const form = useForm({
        email: '',
    });

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        form.post('/forgot-password');
    }

    return (
        <>
            <Head title="Reset password — Telpora" />
            <AuthLayout
                title="Reset your password"
                description="Enter your account email and we will send a 60-minute reset link."
                footer={
                    <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
                        Back to sign in
                    </Link>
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

                    <Button type="submit" className="w-full" disabled={form.processing}>
                        {form.processing ? 'Sending link...' : 'Send reset link'}
                    </Button>
                </form>
            </AuthLayout>
        </>
    );
}
