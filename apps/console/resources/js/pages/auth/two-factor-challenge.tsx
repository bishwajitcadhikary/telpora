import { Head, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { AuthLayout } from '@/layouts/auth-layout';

export default function TwoFactorChallenge() {
    const form = useForm({ code: '' });

    const submit = (e: FormEvent) => {
        e.preventDefault();
        form.post('/two-factor-challenge');
    };

    return (
        <AuthLayout
            title="Two-factor challenge"
            description="Enter the 6-digit code from your authenticator app or one of your 8-character recovery codes."
        >
            <Head title="Two-Factor Challenge" />
            <form onSubmit={submit} className="space-y-4">
                <div className="space-y-1.5">
                    <label htmlFor="code" className="text-xs font-medium text-foreground">
                        Authentication or recovery code
                    </label>
                    <Input
                        id="code"
                        value={form.data.code}
                        onChange={(e) => form.setData('code', e.target.value)}
                        placeholder="123456 or XXXX-XXXX"
                        autoComplete="one-time-code"
                        autoFocus
                    />
                    {form.errors.code ? <p className="text-xs text-destructive">{form.errors.code}</p> : null}
                </div>
                <Button type="submit" className="w-full" disabled={form.processing}>
                    {form.processing ? 'Verifying...' : 'Verify & Sign In'}
                </Button>
            </form>
        </AuthLayout>
    );
}
