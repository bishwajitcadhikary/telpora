import { Link, usePage } from '@inertiajs/react';
import { AppShell, type AppShellNavSection } from '@telpora/ui/app-shell';
import { PageHeader } from '@telpora/ui/page-header';
import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import type { SharedPageProps } from '@/types/models';

export interface NavItem {
    href: string;
    label: string;
    icon: LucideIcon;
}

export interface NavGroup {
    label?: string;
    items: NavItem[];
}

interface PageShellProps {
    brandHref: string;
    brandIcon?: ReactNode;
    brandLabel: string;
    navGroups: NavGroup[];
    maxWidthClassName?: string;
    cta?: ReactNode | ((collapsed: boolean) => ReactNode);
    sidebarFooter?: ReactNode | ((collapsed: boolean) => ReactNode);
    topBanner?: ReactNode;
    mainBanner?: ReactNode;
    title: string;
    description?: string;
    actions?: ReactNode;
    children: ReactNode;
}

export function PageShell({
    brandIcon,
    brandLabel,
    navGroups,
    maxWidthClassName = 'max-w-[1440px]',
    cta,
    sidebarFooter,
    topBanner,
    mainBanner,
    title,
    description,
    actions,
    children,
}: PageShellProps) {
    const page = usePage<SharedPageProps>();
    const { status } = page.props;

    const [isDark, setIsDark] = useState(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
    );

    useEffect(() => {
        if (typeof document === 'undefined') return;
        document.documentElement.classList.toggle('dark', isDark);
        try {
            localStorage.setItem('telpora-theme', isDark ? 'dark' : 'light');
        } catch {
            // Ignore storage restrictions
        }
    }, [isDark]);

    const sections: AppShellNavSection[] = navGroups.map((group) => ({
        title: group.label,
        items: group.items.map((item) => {
            const Icon = item.icon;
            const active = page.url.startsWith(item.href);
            return {
                id: item.href,
                label: item.label,
                icon: <Icon />,
                active,
                renderLink: (linkProps) => (
                    <Link href={item.href} {...linkProps}>
                        {linkProps.children}
                    </Link>
                ),
            };
        }),
    }));

    return (
        <AppShell
            brandName={brandLabel}
            brandIcon={brandIcon}
            sections={sections}
            cta={cta}
            accountSection={sidebarFooter}
            topBanner={topBanner}
            isDark={isDark}
            onToggleTheme={() => setIsDark((prev) => !prev)}
            contentClassName={maxWidthClassName}
        >
            {mainBanner && <div className="mb-5">{mainBanner}</div>}

            {status && (
                <div role="status" className="mb-5 rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
                    {status}
                </div>
            )}

            <PageHeader title={title} description={description} actions={actions} />

            <div className="space-y-6">{children}</div>
        </AppShell>
    );
}
