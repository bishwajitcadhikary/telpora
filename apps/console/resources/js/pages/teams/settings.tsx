import { Head, router, useForm } from '@inertiajs/react';
import { Trash2, UserPlus, Users } from 'lucide-react';
import type { FormEvent } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AppLayout } from '@/layouts/app-layout';
import type { Plan, Workspace } from '@/types/models';

interface TeamMemberView {
    id: number;
    user_id: number;
    name: string;
    email: string;
    role: string;
    is_owner: boolean;
}

interface InvitationRow {
    id: number;
    email: string;
    role: string;
    expires_at: string;
}

interface Props {
    workspace: Workspace;
    plan: Plan;
    members: TeamMemberView[];
    invitations: InvitationRow[];
    canManage: boolean;
}

export default function TeamSettings({ workspace, plan, members, invitations, canManage }: Props) {
    const teamForm = useForm({ name: '' });
    const inviteForm = useForm({ email: '', role: 'member' });

    const submitCreateTeam = (e: FormEvent) => {
        e.preventDefault();
        teamForm.post('/teams', { onSuccess: () => teamForm.reset() });
    };

    const submitInvite = (e: FormEvent) => {
        e.preventDefault();
        inviteForm.post(`/teams/${workspace.id}/invitations`, {
            onSuccess: () => inviteForm.reset(),
        });
    };

    return (
        <AppLayout title="Team & Workspaces" description={`Active workspace: ${workspace.name} (${plan.name} plan)`}>
            <Head title="Team Settings" />

            <div className="space-y-6">
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Users className="size-4" />
                            Create a New Team Workspace
                        </CardTitle>
                        <CardDescription>
                            Share reserved subdomains, custom domains, TCP ports, and Cloud Webhook Inbox across your
                            team.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <form onSubmit={submitCreateTeam} className="flex flex-wrap items-center gap-2">
                            <Input
                                value={teamForm.data.name}
                                onChange={(e) => teamForm.setData('name', e.target.value)}
                                placeholder="Acme Engineering"
                                className="max-w-xs"
                            />
                            <Button type="submit" size="sm" disabled={teamForm.processing}>
                                Create Team
                            </Button>
                        </form>
                    </CardContent>
                </Card>

                {canManage ? (
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <UserPlus className="size-4" />
                                Invite Team Member
                            </CardTitle>
                            <CardDescription>Send a signed email invitation valid for 7 days.</CardDescription>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={submitInvite} className="flex flex-wrap items-center gap-2">
                                <Input
                                    type="email"
                                    value={inviteForm.data.email}
                                    onChange={(e) => inviteForm.setData('email', e.target.value)}
                                    placeholder="teammate@acme.dev"
                                    className="max-w-xs"
                                />
                                <select
                                    value={inviteForm.data.role}
                                    onChange={(e) => inviteForm.setData('role', e.target.value)}
                                    className="h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                                >
                                    <option value="member">Member</option>
                                    <option value="admin">Admin</option>
                                </select>
                                <Button type="submit" size="sm" disabled={inviteForm.processing}>
                                    Send Invite
                                </Button>
                            </form>
                            {inviteForm.errors.email ? (
                                <p className="mt-2 text-xs text-destructive">{inviteForm.errors.email}</p>
                            ) : null}
                        </CardContent>
                    </Card>
                ) : null}

                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Workspace Members ({members.length})</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="divide-y divide-border rounded-md border border-border">
                            {members.map((m) => (
                                <div
                                    key={m.id}
                                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                                >
                                    <div>
                                        <p className="text-sm font-medium">{m.name}</p>
                                        <p className="text-xs text-muted-foreground">{m.email}</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Badge variant="secondary">{m.role}</Badge>
                                        {canManage && !m.is_owner ? (
                                            <>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    onClick={() =>
                                                        router.patch(`/teams/${workspace.id}/members/${m.id}`, {
                                                            role: m.role === 'admin' ? 'member' : 'admin',
                                                        })
                                                    }
                                                >
                                                    Make {m.role === 'admin' ? 'Member' : 'Admin'}
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() =>
                                                        router.delete(`/teams/${workspace.id}/members/${m.id}`)
                                                    }
                                                >
                                                    <Trash2 className="size-3.5 text-destructive" />
                                                </Button>
                                            </>
                                        ) : null}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </CardContent>
                </Card>

                {invitations.length > 0 ? (
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Pending Invitations ({invitations.length})</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="divide-y divide-border rounded-md border border-border">
                                {invitations.map((inv) => (
                                    <div key={inv.id} className="flex items-center justify-between px-3 py-2 text-sm">
                                        <div>
                                            <span className="font-medium">{inv.email}</span>
                                            <Badge variant="outline" className="ml-2">
                                                {inv.role}
                                            </Badge>
                                        </div>
                                        {canManage ? (
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() =>
                                                    router.delete(`/teams/${workspace.id}/invitations/${inv.id}`)
                                                }
                                            >
                                                Revoke
                                            </Button>
                                        ) : null}
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                ) : null}
            </div>
        </AppLayout>
    );
}
