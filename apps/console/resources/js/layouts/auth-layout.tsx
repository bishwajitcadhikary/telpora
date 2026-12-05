import { Link, usePage } from '@inertiajs/react';
import { TelporaMark } from '@telpora/ui/app-shell';
import type { ReactNode } from 'react';

import type { SharedPageProps } from '@/types/models';

interface Props {
    title: string;
    description?: string;
    children: ReactNode;
    footer?: ReactNode;
}

export function AuthLayout({ title, description, children, footer }: Props) {
    const { status } = usePage<SharedPageProps>().props;

    return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-foreground">
            <div className="w-full max-w-md space-y-6">
                <div className="flex flex-col items-center gap-2 text-center">
                    <Link
                        href="/"
                        className="inline-flex items-baseline gap-2 text-foreground transition-opacity hover:opacity-80"
                    >
                        <TelporaMark className="h-5 w-9 translate-y-[2px]" />
                        <span className="text-[17px] font-semibold tracking-tight lowercase">telpora</span>
                    </Link>
                    <h1 className="pt-2 text-xl font-semibold tracking-tight text-foreground">{title}</h1>
                    {description && <p className="text-sm text-muted-foreground">{description}</p>}
                </div>

                {status && (
                    <div
                        role="status"
                        className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
                    >
                        {status}
                    </div>
                )}

                <div className="rounded-lg border border-border bg-card p-6 shadow-2xs">{children}</div>

                {footer && <div className="text-center text-sm text-muted-foreground">{footer}</div>}
            </div>
        </div>
    );
}
