import { Head, router } from '@inertiajs/react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AdminLayout } from '@/layouts/admin-layout';

interface AuditRow {
    id: number;
    actor_email: string | null;
    impersonator_email: string | null;
    action: string;
    target_type: string | null;
    target_id: string | null;
    metadata: Record<string, unknown>;
    ip_address: string | null;
    created_at: string;
}

interface Props {
    logs: AuditRow[];
    search: string;
    page: number;
    totalPages: number;
    total: number;
}

export default function AdminAuditLogsIndex({ logs, search, page, totalPages, total }: Props) {
    const [q, setQ] = useState(search);

    return (
        <AdminLayout
            title="Immutable Audit Log"
            description="Append-only security trail recording actor, impersonator, action, target, metadata, and timestamp."
        >
            <Head title="Audit Logs — Admin" />

            <form
                className="flex max-w-md items-center gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    router.get('/admin/audit-logs', { q, page: 1 }, { preserveState: true });
                }}
            >
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by action or target..." />
                <Button type="submit" size="sm">
                    Filter
                </Button>
            </form>

            <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                    <CardTitle className="text-base">
                        Events ({total}) — Page {page} of {totalPages}
                    </CardTitle>
                    <div className="flex gap-2">
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={page <= 1}
                            onClick={() => router.get('/admin/audit-logs', { q, page: page - 1 })}
                        >
                            Previous
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={page >= totalPages}
                            onClick={() => router.get('/admin/audit-logs', { q, page: page + 1 })}
                        >
                            Next
                        </Button>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="border-b border-border uppercase text-muted-foreground">
                                <tr>
                                    <th className="py-2 pr-3">Time</th>
                                    <th className="py-2 pr-3">Action</th>
                                    <th className="py-2 pr-3">Actor / Impersonator</th>
                                    <th className="py-2 pr-3">Target</th>
                                    <th className="py-2">Metadata</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border font-mono">
                                {logs.map((log) => (
                                    <tr key={log.id}>
                                        <td className="py-2 pr-3 text-muted-foreground">{log.created_at}</td>
                                        <td className="py-2 pr-3 font-semibold">{log.action}</td>
                                        <td className="py-2 pr-3">
                                            <div>{log.actor_email ?? 'system'}</div>
                                            {log.impersonator_email && (
                                                <Badge variant="outline" className="mt-0.5 text-[10px]">
                                                    via {log.impersonator_email}
                                                </Badge>
                                            )}
                                        </td>
                                        <td className="py-2 pr-3 text-muted-foreground">
                                            {log.target_type ?? '-'} {log.target_id ? `#${log.target_id}` : ''}
                                        </td>
                                        <td className="max-w-xs truncate py-2 text-muted-foreground">
                                            {JSON.stringify(log.metadata)}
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
