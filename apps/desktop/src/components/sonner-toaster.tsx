import { AlertTriangle, Check, Info, Loader2, OctagonX } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Toaster } from 'sonner';

interface SonnerToasterProps {
    isDark: boolean;
}

export function SonnerToaster({ isDark }: SonnerToasterProps) {
    return (
        <Toaster
            theme={isDark ? 'dark' : 'light'}
            position="bottom-right"
            gap={10}
            offset={18}
            expand={false}
            visibleToasts={4}
            style={
                {
                    '--normal-bg': 'var(--popover)',
                    '--normal-text': 'var(--popover-foreground)',
                    '--normal-border': 'var(--border)',
                    '--border-radius': '16px',
                    '--width': '356px',
                } as CSSProperties
            }
            icons={{
                success: (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
                        <Check className="size-3 stroke-[2.5]" />
                    </span>
                ),
                error: (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive/15 text-destructive">
                        <OctagonX className="size-3" />
                    </span>
                ),
                warning: (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-warning/15 text-warning">
                        <AlertTriangle className="size-3" />
                    </span>
                ),
                info: (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
                        <Info className="size-3" />
                    </span>
                ),
                loading: (
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" />
                    </span>
                ),
            }}
            toastOptions={{
                classNames: {
                    toast: 'telpora-toast group font-sans backdrop-blur-xl',
                    title: 'text-[12.5px] font-medium tracking-[-0.01em] text-popover-foreground leading-snug',
                    description: 'text-[11.5px] text-muted-foreground leading-snug',
                    icon: 'm-0 mt-0.5 size-5 shrink-0',
                    content: 'gap-0.5 min-w-0',
                    actionButton: 'telpora-toast-action',
                    cancelButton: 'telpora-toast-cancel',
                },
            }}
        />
    );
}
