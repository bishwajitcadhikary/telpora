import { Head, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';

import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { AdminLayout } from '@/layouts/admin-layout';

interface Props {
    registrationEnabled: boolean;
    blockedSubdomainPatterns: string;
    defaultMotd: string;
    graceHoldSeconds: number;
    tcpPortMin: number;
    tcpPortMax: number;
}

export default function AdminSettingsIndex(props: Props) {
    const form = useForm({
        registration_enabled: props.registrationEnabled,
        blocked_subdomain_patterns: props.blockedSubdomainPatterns,
        default_motd: props.defaultMotd,
        grace_hold_seconds: props.graceHoldSeconds,
        tcp_port_min: props.tcpPortMin,
        tcp_port_max: props.tcpPortMax,
    });

    function handleSubmit(e: FormEvent) {
        e.preventDefault();
        form.patch('/admin/settings');
    }

    return (
        <AdminLayout
            title="Global Platform Settings"
            description="Control self-serve registration, reserved subdomain patterns, default MOTD, grace hold, and TCP port range."
        >
            <Head title="Settings — Admin" />

            <Card className="max-w-2xl">
                <CardHeader>
                    <CardTitle className="text-base">Configuration</CardTitle>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={form.data.registration_enabled}
                                onChange={(e) => form.setData('registration_enabled', e.target.checked)}
                            />
                            Allow public self-serve user registration
                        </label>

                        <div className="space-y-1">
                            <label className="text-xs font-medium">Blocked Subdomain Patterns (one per line)</label>
                            <textarea
                                rows={5}
                                className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                                value={form.data.blocked_subdomain_patterns}
                                onChange={(e) => form.setData('blocked_subdomain_patterns', e.target.value)}
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-medium">Default CLI MOTD Banner</label>
                            <Input
                                value={form.data.default_motd}
                                onChange={(e) => form.setData('default_motd', e.target.value)}
                                placeholder="Optional global CLI message of the day"
                            />
                        </div>

                        <div className="grid grid-cols-3 gap-3">
                            <div className="space-y-1">
                                <label className="text-xs font-medium">Grace Hold (s)</label>
                                <Input
                                    type="number"
                                    value={form.data.grace_hold_seconds}
                                    onChange={(e) => form.setData('grace_hold_seconds', Number(e.target.value))}
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium">TCP Min Port</label>
                                <Input
                                    type="number"
                                    value={form.data.tcp_port_min}
                                    onChange={(e) => form.setData('tcp_port_min', Number(e.target.value))}
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium">TCP Max Port</label>
                                <Input
                                    type="number"
                                    value={form.data.tcp_port_max}
                                    onChange={(e) => form.setData('tcp_port_max', Number(e.target.value))}
                                />
                            </div>
                        </div>

                        <Button type="submit" size="sm" disabled={form.processing}>
                            Save Global Settings
                        </Button>
                    </form>
                </CardContent>
            </Card>
        </AdminLayout>
    );
}
