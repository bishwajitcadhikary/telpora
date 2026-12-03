import { Link, usePage } from '@inertiajs/react';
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
                        className="inline-flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground"
                    >
                        <span className="inline-flex size-8 items-center justify-center rounded-md bg-primary font-mono text-xs font-bold text-primary-foreground">
                            T
                        </span>
                        <span>Telpora</span>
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
