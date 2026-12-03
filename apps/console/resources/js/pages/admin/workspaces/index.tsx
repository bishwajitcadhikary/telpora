import { Head, router } from '@inertiajs/react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { AdminLayout } from '@/layouts/admin-layout';
import type { Plan } from '@/types/models';

interface WorkspaceRow {
    id: number;
    name: string;
    slug: string;
    owner_email: string;
    is_personal: boolean;
    plan_id: number;
    plan_name: string;
    limit_overrides: Record<string, unknown>;
}

interface Props {
    workspaces: WorkspaceRow[];
    plans: Plan[];
}

export default function AdminWorkspacesIndex({ workspaces, plans }: Props) {
    const [editingId, setEditingId] = useState<number | null>(null);
    const [planId, setPlanId] = useState<number>(0);
    const [overridesJson, setOverridesJson] = useState<string>('{}');

    return (
        <AdminLayout
            title="Workspaces & Quota Overrides"
            description="Assign plans and apply validated per-workspace JSONB limit overrides."
        >
            <Head title="Workspaces — Admin" />

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Workspaces ({workspaces.length})</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-border">
                    {workspaces.map((ws) => (
                        <div key={ws.id} className="space-y-3 py-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <p className="font-medium">
                                        {ws.name}{' '}
                                        <span className="font-mono text-xs text-muted-foreground">({ws.slug})</span>
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        Owner: {ws.owner_email} · {ws.is_personal ? 'Personal' : 'Team'}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Badge variant="outline">{ws.plan_name}</Badge>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => {
                                            setEditingId(editingId === ws.id ? null : ws.id);
                                            setPlanId(ws.plan_id);
                                            setOverridesJson(JSON.stringify(ws.limit_overrides ?? {}, null, 2));
                                        }}
                                    >
                                        {editingId === ws.id ? 'Close' : 'Edit Plan / Overrides'}
                                    </Button>
                                </div>
                            </div>

                            {editingId === ws.id && (
                                <form
                                    className="space-y-3 rounded-md border border-border bg-muted/30 p-4"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        router.patch(
                                            `/admin/workspaces/${ws.id}`,
                                            {
                                                plan_id: planId,
                                                limit_overrides_json: overridesJson,
                                            },
                                            { onSuccess: () => setEditingId(null) },
                                        );
                                    }}
                                >
                                    <div className="space-y-1">
                                        <label className="text-xs font-medium">Assigned Plan</label>
                                        <select
                                            className="h-9 w-full max-w-xs rounded-md border border-input bg-background px-2 text-sm"
                                            value={planId}
                                            onChange={(e) => setPlanId(Number(e.target.value))}
                                        >
                                            {plans.map((p) => (
                                                <option key={p.id} value={p.id}>
                                                    {p.name} ({p.slug})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-xs font-medium">limit_overrides (JSON)</label>
                                        <textarea
                                            rows={4}
                                            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                                            value={overridesJson}
                                            onChange={(e) => setOverridesJson(e.target.value)}
                                        />
                                    </div>
                                    <Button type="submit" size="sm">
                                        Save Changes
                                    </Button>
                                </form>
                            )}
                        </div>
                    ))}
                </CardContent>
            </Card>
        </AdminLayout>
    );
}
