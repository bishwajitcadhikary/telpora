import { Head, router, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Button } from '@telpora/ui/button';
import { AuthLayout } from '@/layouts/auth-layout';

interface Props {
    email: string;
    verified: boolean;
}

export default function VerifyEmail({ email, verified }: Props) {
    const form = useForm({});

    function handleResend(event: FormEvent) {
        event.preventDefault();
        form.post('/email/verification-notification');
    }

    return (
        <>
            <Head title="Verify email — Telpora" />
            <AuthLayout title="Verify your email address" description={`We sent a verification link to ${email}.`}>
                <div className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                        {verified
                            ? 'Your email address is already verified.'
                            : 'Open the link in your inbox to activate tunnel creation and CLI login.'}
                    </p>

                    <form onSubmit={handleResend} className="flex flex-col gap-2">
                        <Button type="submit" className="w-full" disabled={form.processing || verified}>
                            {form.processing ? 'Sending...' : 'Resend verification email'}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            className="w-full"
                            onClick={() => router.post('/logout')}
                        >
                            Sign out
                        </Button>
                    </form>
                </div>
            </AuthLayout>
        </>
    );
}
