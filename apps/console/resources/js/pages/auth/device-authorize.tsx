import { Head, useForm } from '@inertiajs/react';
import { ShieldCheck, Terminal } from 'lucide-react';
import type { FormEvent } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AppLayout } from '@/layouts/app-layout';
import type { Plan, Workspace } from '@/types/models';

interface Props {
    prefilledCode: string;
    workspace: Workspace;
    plan: Plan;
}

export default function DeviceAuthorize({ prefilledCode, workspace, plan }: Props) {
    const form = useForm({
        user_code: prefilledCode,
        decision: 'approve',
    });

    function submitDecision(decision: 'approve' | 'deny') {
        form.transform((data) => ({ ...data, decision }));
        form.post('/device');
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();
        submitDecision('approve');
    }

    return (
        <>
            <Head title="Authorize CLI device — Telpora" />
            <AppLayout
                title="Authorize CLI device"
                description="Confirm the code shown in your terminal to mint a scoped CLI token for this workspace."
            >
                <div className="max-w-lg">
                    <Card>
                        <CardHeader>
                            <div className="flex items-center justify-between gap-2">
                                <CardTitle className="flex items-center gap-2">
                                    <Terminal className="size-4 text-muted-foreground" />
                                    Device verification
                                </CardTitle>
                                <Badge variant="outline" className="font-mono text-xs">
                                    {plan.name}
                                </Badge>
                            </div>
                            <CardDescription>
                                Authorizing for workspace{' '}
                                <span className="font-medium text-foreground">{workspace.name}</span>.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={handleSubmit} className="space-y-5">
                                <div className="space-y-1.5">
                                    <label htmlFor="user_code" className="block text-sm font-medium text-foreground">
                                        Verification code
                                    </label>
                                    <Input
                                        id="user_code"
                                        type="text"
                                        required
                                        maxLength={16}
                                        value={form.data.user_code}
                                        onChange={(event) =>
                                            form.setData('user_code', event.target.value.toUpperCase())
                                        }
                                        placeholder="ABCD-EFGH"
                                        className="font-mono text-base tracking-widest uppercase"
                                    />
                                    {form.errors.user_code && (
                                        <p className="text-xs text-destructive">{form.errors.user_code}</p>
                                    )}
                                </div>

                                <div className="rounded-md border border-border bg-muted/50 px-3.5 py-3 text-xs text-muted-foreground">
                                    <div className="flex items-center gap-2 font-medium text-foreground">
                                        <ShieldCheck className="size-4 text-emerald-600" />
                                        Token scopes granted on approval
                                    </div>
                                    <p className="mt-1 font-mono">tunnel:http, tunnel:tcp, inbox:read, inbox:replay</p>
                                </div>

                                <div className="flex items-center gap-3">
                                    <Button type="submit" disabled={form.processing} className="flex-1">
                                        {form.processing ? 'Authorizing...' : 'Approve device'}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        disabled={form.processing}
                                        onClick={() => submitDecision('deny')}
                                    >
                                        Deny
                                    </Button>
                                </div>
                            </form>
                        </CardContent>
                    </Card>
                </div>
            </AppLayout>
        </>
    );
}
