import { Link, router, usePage } from '@inertiajs/react';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Activity, ArrowLeft, Building2, FileClock, Layers, Megaphone, Settings, Shield, Users } from 'lucide-react';
import type { ReactNode } from 'react';

import { type NavItem, PageShell } from '@/layouts/page-shell';
import type { SharedPageProps } from '@/types/models';

interface Props {
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
}

const ADMIN_NAV: NavItem[] = [
    { href: '/admin/tunnels', label: 'Live Tunnels', icon: Activity },
    { href: '/admin/users', label: 'Users', icon: Users },
    { href: '/admin/workspaces', label: 'Workspaces', icon: Building2 },
    { href: '/admin/plans', label: 'Plans', icon: Layers },
    { href: '/admin/announcements', label: 'Announcements', icon: Megaphone },
    { href: '/admin/settings', label: 'Settings', icon: Settings },
    { href: '/admin/audit-logs', label: 'Audit Logs', icon: FileClock },
];

export function AdminLayout({ title, description, actions, children }: Props) {
    const page = usePage<SharedPageProps>();
    const { auth } = page.props;

    return (
        <PageShell
            brandHref="/admin/tunnels"
            brandIcon={<Shield className="size-3.5" />}
            brandLabel="Telpora Admin"
            brandIconClassName="bg-destructive text-destructive-foreground"
            navItems={ADMIN_NAV}
            navLabel="Admin"
            navClassName="hidden items-center gap-1 lg:flex"
            navItemClassName="gap-1.5 px-2.5 py-1.5"
            navIconClassName="size-3.5"
            maxWidthClassName="max-w-7xl"
            headerClassName="bg-card/95"
            title={title}
            description={description}
            actions={actions}
            headerRight={
                <div className="flex items-center gap-2">
                    {auth.user && (
                        <Badge variant="outline" className="hidden font-mono text-[11px] sm:inline-flex">
                            {auth.user.email}
                        </Badge>
                    )}
                    <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/dashboard" />}>
                        <ArrowLeft className="size-3.5" />
                        Portal
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => router.post('/logout')}>
                        Sign out
                    </Button>
                </div>
            }
        >
            {children}
        </PageShell>
    );
}
