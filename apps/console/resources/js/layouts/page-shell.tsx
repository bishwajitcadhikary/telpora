import { Link, usePage } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@telpora/ui/cn';
import type { SharedPageProps } from '@/types/models';

export interface NavItem {
    href: string;
    label: string;
    icon: LucideIcon;
}

interface PageShellProps {
    brandHref: string;
    brandIcon: ReactNode;
    brandLabel: string;
    brandIconClassName: string;
    navItems: NavItem[];
    navLabel: string;
    navClassName?: string;
    navItemClassName?: string;
    navIconClassName?: string;
    maxWidthClassName: string;
    headerClassName?: string;
    headerRight?: ReactNode;
    topBanner?: ReactNode;
    mainBanner?: ReactNode;
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
}

export function PageShell({
    brandHref,
    brandIcon,
    brandLabel,
    brandIconClassName,
    navItems,
    navLabel,
    navClassName = 'hidden items-center gap-1 sm:flex',
    navItemClassName = 'gap-2 px-3 py-1.5',
    navIconClassName = 'size-4',
    maxWidthClassName,
    headerClassName = 'bg-card/90',
    headerRight,
    topBanner,
    mainBanner,
    title,
    description,
    actions,
    children,
}: PageShellProps) {
    const page = usePage<SharedPageProps>();
    const { status } = page.props;

    return (
        <div className="min-h-screen bg-background text-foreground">
            {topBanner}
            <header className={cn('sticky top-0 z-30 border-b border-border backdrop-blur-xs', headerClassName)}>
                <div className={cn('mx-auto flex h-14 items-center justify-between gap-4 px-6', maxWidthClassName)}>
                    <div className="flex items-center gap-6">
                        <Link
                            href={brandHref}
                            className="inline-flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground"
                        >
                            <span
                                className={cn(
                                    'inline-flex size-7 items-center justify-center rounded-md font-mono text-xs font-bold',
                                    brandIconClassName,
                                )}
                            >
                                {brandIcon}
                            </span>
                            <span>{brandLabel}</span>
                        </Link>

                        <nav className={navClassName} aria-label={navLabel}>
                            {navItems.map((item) => {
                                const Icon = item.icon;
                                const active = page.url.startsWith(item.href);
                                return (
                                    <Link
                                        key={item.href}
                                        href={item.href}
                                        className={cn(
                                            'inline-flex items-center whitespace-nowrap rounded-md text-sm font-medium transition-colors',
                                            navItemClassName,
                                            active
                                                ? 'bg-muted text-foreground'
                                                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                        )}
                                    >
                                        <Icon className={navIconClassName} />
                                        {item.label}
                                    </Link>
                                );
                            })}
                        </nav>
                    </div>

                    {headerRight}
                </div>
            </header>

            <main className={cn('mx-auto space-y-6 px-6 py-8', maxWidthClassName)}>
                {mainBanner}

                {status && (
                    <div
                        role="status"
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
                    >
                        {status}
                    </div>
                )}

                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
                        {description && <p className="text-sm text-muted-foreground">{description}</p>}
                    </div>
                    {actions && <div className="flex items-center gap-2">{actions}</div>}
                </div>

                {children}
            </main>
        </div>
    );
}
