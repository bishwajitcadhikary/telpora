import { Link, router, usePage } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import {
    Activity,
    ArrowLeft,
    Building2,
    FileClock,
    Layers,
    LogOut,
    Megaphone,
    Settings,
    Shield,
    Users,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { type NavGroup, PageShell } from '@/layouts/page-shell';
import type { SharedPageProps } from '@/types/models';

interface Props {
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
}

const ADMIN_NAV_GROUPS: NavGroup[] = [
    {
        label: 'Operations',
        items: [
            { href: '/admin/tunnels', label: 'Live Tunnels', icon: Activity },
            { href: '/admin/users', label: 'Users', icon: Users },
            { href: '/admin/workspaces', label: 'Workspaces', icon: Building2 },
        ],
    },
    {
        label: 'Platform',
        items: [
            { href: '/admin/plans', label: 'Plans', icon: Layers },
            { href: '/admin/announcements', label: 'Announcements', icon: Megaphone },
            { href: '/admin/settings', label: 'Settings', icon: Settings },
            { href: '/admin/audit-logs', label: 'Audit Logs', icon: FileClock },
        ],
    },
];

export function AdminLayout({ title, description, actions, children }: Props) {
    const page = usePage<SharedPageProps>();
    const { auth } = page.props;

    return (
        <PageShell
            brandHref="/admin/tunnels"
            brandIcon={
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-destructive text-destructive-foreground">
                    <Shield className="size-3.5" />
                </span>
            }
            brandLabel="Telpora Admin"
            navGroups={ADMIN_NAV_GROUPS}
            title={title}
            description={description}
            actions={actions}
            cta={(collapsed) => (
                <Button
                    variant="outline"
                    nativeButton={false}
                    title={collapsed ? 'Back to Portal' : undefined}
                    aria-label="Back to Portal"
                    render={<Link href="/dashboard" />}
                    className={`h-9 justify-center rounded-xl text-xs ${collapsed ? 'w-11 px-0' : 'w-full gap-2'}`}
                >
                    <ArrowLeft className="size-3.5 shrink-0" />
                    {!collapsed && <span>Back to Portal</span>}
                </Button>
            )}
            sidebarFooter={(collapsed) => (
                <div className="flex items-center justify-between gap-2 px-1">
                    {!collapsed && auth.user && (
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground">
                            {auth.user.email}
                        </span>
                    )}
                    <Button size="icon-sm" variant="ghost" aria-label="Sign out" onClick={() => router.post('/logout')}>
                        <LogOut className="size-3.5" />
                    </Button>
                </div>
            )}
        >
            {children}
        </PageShell>
    );
}
