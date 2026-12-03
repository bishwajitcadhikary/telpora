import { Head, Link, router } from '@inertiajs/react';

import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { AppLayout } from '@/layouts/app-layout';

interface Props {
    token: string;
    valid: boolean;
    workspaceName: string | null;
    role: string | null;
    email: string | null;
}

export default function TeamInvitationPage({ token, valid, workspaceName, role, email }: Props) {
    return (
        <AppLayout title="Workspace Invitation" description="Review your pending Telpora team invitation.">
            <Head title="Workspace Invitation" />

            <Card className="max-w-lg">
                {valid ? (
                    <>
                        <CardHeader>
                            <CardTitle>Join {workspaceName}</CardTitle>
                            <CardDescription>
                                Invited as <strong>{role}</strong> ({email}).
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="flex items-center gap-3">
                            <Button onClick={() => router.post(`/teams/invitations/${token}/accept`)}>
                                Accept Invitation
                            </Button>
                            <Button variant="outline" render={<Link href="/dashboard" />} nativeButton={false}>
                                Decline
                            </Button>
                        </CardContent>
                    </>
                ) : (
                    <>
                        <CardHeader>
                            <CardTitle>Invitation Unavailable</CardTitle>
                            <CardDescription>
                                This invitation link is invalid, expired, or has already been accepted.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <Button variant="outline" render={<Link href="/dashboard" />} nativeButton={false}>
                                Return to Dashboard
                            </Button>
                        </CardContent>
                    </>
                )}
            </Card>
        </AppLayout>
    );
}
