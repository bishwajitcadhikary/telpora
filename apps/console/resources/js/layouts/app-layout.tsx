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
    ChevronsUpDown,
    Globe,
    Globe2,
    Inbox,
    KeyRound,
    LayoutDashboard,
    LogOut,
    MailWarning,
    Network,
    Plus,
    ShieldAlert,
    Terminal,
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

const NAV_GROUPS: NavGroup[] = [
    {
        items: [
            { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { href: '/tunnels', label: 'Tunnels', icon: Network },
            { href: '/subdomains', label: 'Subdomains', icon: Globe },
            { href: '/webhook-inbox', label: 'Inbox', icon: Inbox },
        ],
    },
    {
        label: 'Infrastructure',
        items: [
            { href: '/domains', label: 'Domains', icon: Globe2 },
            { href: '/tcp-ports', label: 'TCP Ports', icon: Cable },
            { href: '/alerts', label: 'Alerts', icon: Bell },
        ],
    },
    {
        label: 'Security',
        items: [
            { href: '/tokens', label: 'API Tokens', icon: KeyRound },
            { href: '/device', label: 'CLI Login', icon: Terminal },
        ],
    },
];

export function AppLayout({ title, description, actions, children }: Props) {
    const page = usePage<SharedPageProps>();
    const { auth, workspaces = [], activeWorkspaceId, impersonating } = page.props;
    const user = auth.user;
    const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
    const initials = user?.name
        ? user.name
              .split(' ')
              .map((part) => part[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()
        : 'U';

    return (
        <PageShell
            brandHref="/dashboard"
            brandLabel="Telpora"
            navGroups={NAV_GROUPS}
            title={title}
            description={description}
            actions={actions}
            topBanner={
                impersonating && user ? (
                    <div className="border-b border-warning/30 bg-warning/12 px-6 py-2.5 text-xs text-foreground">
                        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
                            <span className="flex items-center gap-2 font-medium">
                                <ShieldAlert className="size-4 shrink-0 text-warning" />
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
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-warning/10 px-4 py-3 text-sm text-foreground">
                        <div className="flex items-center gap-2.5">
                            <MailWarning className="size-4 shrink-0 text-warning" />
                            <span>Verify your email address before opening production tunnels.</span>
                        </div>
                        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/verify-email" />}>
                            Verify email
                        </Button>
                    </div>
                ) : null
            }
            cta={(collapsed) => (
                <Button
                    variant="accent"
                    nativeButton={false}
                    title={collapsed ? 'New API Token' : undefined}
                    aria-label="New API Token"
                    render={<Link href="/tokens" />}
                    className={`h-10 justify-center rounded-xl text-[13.5px] ${collapsed ? 'w-11 px-0' : 'w-full gap-2'}`}
                >
                    <Plus className="size-4 shrink-0" />
                    {!collapsed && <span>New API Token</span>}
                </Button>
            )}
            sidebarFooter={(collapsed) =>
                user ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <button
                                    type="button"
                                    title={collapsed ? user.name : undefined}
                                    className={`group flex items-center rounded-xl py-1.5 text-left transition-colors hover:bg-foreground/[0.06] ${
                                        collapsed ? 'justify-center px-1.5' : 'w-full gap-2.5 px-2'
                                    }`}
                                >
                                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08] text-xs font-semibold text-foreground">
                                        {initials}
                                    </span>
                                    {!collapsed && (
                                        <>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[13px] font-medium leading-tight text-foreground">
                                                    {user.name}
                                                </span>
                                                <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                                                    {user.email}
                                                </span>
                                            </span>
                                            <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                                        </>
                                    )}
                                </button>
                            }
                        />
                        <DropdownMenuContent align="start" side="top" className="w-60">
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate font-medium text-foreground">{user.name}</span>
                                            <span className="truncate font-mono text-[11px] font-normal text-muted-foreground">
                                                {user.email}
                                            </span>
                                        </div>
                                        <Badge variant="outline" className="font-mono text-[10px]">
                                            {user.role}
                                        </Badge>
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
                                variant="destructive"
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
