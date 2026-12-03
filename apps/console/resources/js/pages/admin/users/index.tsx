import { Head, router } from '@inertiajs/react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AdminLayout } from '@/layouts/admin-layout';

interface AdminUserRow {
    id: number;
    name: string;
    email: string;
    role: string;
    email_verified: boolean;
    two_factor_enabled: boolean;
    suspended_at: string | null;
    suspended_reason: string | null;
    created_at: string;
}

interface Props {
    users: AdminUserRow[];
    search: string;
}

export default function AdminUsersIndex({ users, search }: Props) {
    const [q, setQ] = useState(search);

    return (
        <AdminLayout
            title="Users"
            description="Search accounts, suspend abusers (auto-disconnecting active tunnels), or start an audited impersonation session."
        >
            <Head title="Users — Admin" />

            <form
                className="flex max-w-md items-center gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    router.get('/admin/users', { q }, { preserveState: true });
                }}
            >
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name or email..." />
                <Button type="submit" size="sm">
                    Search
                </Button>
            </form>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Accounts ({users.length})</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                                <tr>
                                    <th className="py-2 pr-4">User</th>
                                    <th className="py-2 pr-4">Role</th>
                                    <th className="py-2 pr-4">Security</th>
                                    <th className="py-2 pr-4">Status</th>
                                    <th className="py-2 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {users.map((u) => (
                                    <tr key={u.id}>
                                        <td className="py-2.5 pr-4">
                                            <p className="font-medium">{u.name}</p>
                                            <p className="font-mono text-xs text-muted-foreground">{u.email}</p>
                                        </td>
                                        <td className="py-2.5 pr-4">
                                            <Badge variant="outline" className="font-mono text-xs">
                                                {u.role}
                                            </Badge>
                                        </td>
                                        <td className="py-2.5 pr-4 text-xs text-muted-foreground">
                                            {u.email_verified ? 'Verified' : 'Unverified'} ·{' '}
                                            {u.two_factor_enabled ? '2FA On' : '2FA Off'}
                                        </td>
                                        <td className="py-2.5 pr-4">
                                            {u.suspended_at ? (
                                                <Badge variant="destructive">Suspended</Badge>
                                            ) : (
                                                <Badge variant="secondary">Active</Badge>
                                            )}
                                        </td>
                                        <td className="py-2.5 text-right">
                                            <div className="flex justify-end gap-2">
                                                {u.role !== 'super_admin' && !u.suspended_at && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() => router.post(`/admin/users/${u.id}/impersonate`)}
                                                    >
                                                        Impersonate
                                                    </Button>
                                                )}
                                                {u.suspended_at ? (
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        onClick={() => router.post(`/admin/users/${u.id}/unsuspend`)}
                                                    >
                                                        Unsuspend
                                                    </Button>
                                                ) : (
                                                    u.role !== 'super_admin' && (
                                                        <Button
                                                            size="sm"
                                                            variant="destructive"
                                                            onClick={() =>
                                                                router.post(`/admin/users/${u.id}/suspend`, {
                                                                    reason: 'Suspended by administrator.',
                                                                })
                                                            }
                                                        >
                                                            Suspend
                                                        </Button>
                                                    )
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>
        </AdminLayout>
    );
}
