import { Link, router, usePage } from '@inertiajs/react';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import {
    Bell,
    Cable,
    Check,
    Globe,
    Globe2,
    Inbox,
    KeyRound,
    LayoutDashboard,
    LogOut,
    MailWarning,
    Network,
    ShieldAlert,
    Terminal,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { type NavItem, PageShell } from '@/layouts/page-shell';
import type { SharedPageProps } from '@/types/models';

interface Props {
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/tunnels', label: 'Tunnels', icon: Network },
    { href: '/subdomains', label: 'Subdomains', icon: Globe },
    { href: '/webhook-inbox', label: 'Inbox', icon: Inbox },
    { href: '/domains', label: 'Domains', icon: Globe2 },
    { href: '/tcp-ports', label: 'TCP Ports', icon: Cable },
    { href: '/alerts', label: 'Alerts', icon: Bell },
    { href: '/tokens', label: 'API Tokens', icon: KeyRound },
    { href: '/device', label: 'CLI Login', icon: Terminal },
];

export function AppLayout({ title, description, actions, children }: Props) {
    const page = usePage<SharedPageProps>();
    const { auth, workspaces = [], activeWorkspaceId, impersonating } = page.props;
    const user = auth.user;
    const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';

    return (
        <PageShell
            brandHref="/dashboard"
            brandIcon="T"
            brandLabel="Telpora"
            brandIconClassName="bg-primary text-primary-foreground"
            navItems={NAV_ITEMS}
            navLabel="Primary"
            maxWidthClassName="max-w-6xl"
            title={title}
            description={description}
            actions={actions}
            topBanner={
                impersonating && user ? (
                    <div className="border-b border-amber-500/40 bg-amber-500/15 px-6 py-2 text-xs text-amber-950 dark:text-amber-100">
                        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
                            <span className="flex items-center gap-2 font-medium">
                                <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-300" />
                                Impersonating <span className="font-mono">{user.email}</span> (signed in as{' '}
                                {impersonating.admin_name}). All actions are recorded in the immutable audit log.
                            </span>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => router.post('/admin/impersonation/stop')}
                            >
                                Leave Impersonation
                            </Button>
                        </div>
                    </div>
                ) : null
            }
            mainBanner={
                user && !user.email_verified ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                        <div className="flex items-center gap-2.5">
                            <MailWarning className="size-4 shrink-0" />
                            <span>Verify your email address before opening production tunnels.</span>
                        </div>
                        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/verify-email" />}>
                            Verify email
                        </Button>
                    </div>
                ) : null
            }
            headerRight={
                user ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <Button variant="outline" size="sm" className="gap-2">
                                    <span className="max-w-36 truncate">{user.name}</span>
                                    <Badge variant="outline" className="hidden font-mono text-[10px] md:inline-flex">
                                        {user.role}
                                    </Badge>
                                </Button>
                            }
                        />
                        <DropdownMenuContent align="end">
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>
                                    <div className="flex flex-col">
                                        <span className="font-medium text-foreground">{user.name}</span>
                                        <span className="font-mono text-[11px] font-normal text-muted-foreground">
                                            {user.email}
                                        </span>
                                    </div>
                                </DropdownMenuLabel>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            {workspaces.length > 0 && (
                                <>
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                                            Workspaces
                                        </DropdownMenuLabel>
                                        {workspaces.map((ws) => (
                                            <DropdownMenuItem
                                                key={ws.id}
                                                onClick={() =>
                                                    router.post('/workspaces/switch', { workspace_id: ws.id })
                                                }
                                            >
                                                <span className="flex w-full items-center justify-between gap-2">
                                                    <span className="truncate">{ws.name}</span>
                                                    {ws.id === activeWorkspaceId && (
                                                        <Check className="size-3.5 text-primary" />
                                                    )}
                                                </span>
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuGroup>
                                    <DropdownMenuSeparator />
                                </>
                            )}
                            <DropdownMenuItem onClick={() => router.visit('/settings/security')}>
                                Security &amp; 2FA
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => router.visit('/teams/settings')}>
                                Team &amp; Workspaces
                            </DropdownMenuItem>
                            {isAdmin && (
                                <DropdownMenuItem onClick={() => router.visit('/admin/tunnels')}>
                                    Super-Admin Portal
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                destructive
                                onClick={() => {
                                    router.post('/logout');
                                }}
                            >
                                <LogOut className="size-4" />
                                Sign out
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null
            }
        >
            {children}
        </PageShell>
    );
}
