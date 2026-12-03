import { AlertTriangle, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@telpora/ui/alert-dialog';

export interface ConfirmDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: ReactNode;
    detail?: ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: 'destructive' | 'default';
    busy?: boolean;
    onConfirm: () => void | Promise<void>;
}

export function ConfirmDialog({
    open,
    onOpenChange,
    title,
    description,
    detail,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    variant = 'destructive',
    busy = false,
    onConfirm,
}: ConfirmDialogProps) {
    return (
        <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
            <AlertDialogContent className="max-w-md">
                <AlertDialogHeader className="items-start text-left">
                    <div className="flex items-center gap-3">
                        <span
                            className={`flex size-10 shrink-0 items-center justify-center rounded-2xl ${
                                variant === 'destructive'
                                    ? 'bg-destructive/15 text-destructive'
                                    : 'bg-brand-accent/15 text-foreground'
                            }`}
                        >
                            <AlertTriangle className="size-5" />
                        </span>
                        <div className="min-w-0">
                            <AlertDialogTitle className="text-base font-semibold">{title}</AlertDialogTitle>
                        </div>
                    </div>
                    <AlertDialogDescription className="pt-1 text-left text-xs leading-relaxed text-muted-foreground">
                        {description}
                    </AlertDialogDescription>
                </AlertDialogHeader>

                {detail && (
                    <div className="rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 text-xs text-foreground">
                        {detail}
                    </div>
                )}

                <AlertDialogFooter>
                    <AlertDialogCancel size="sm" disabled={busy}>
                        {cancelLabel}
                    </AlertDialogCancel>
                    <AlertDialogAction
                        variant={variant === 'destructive' ? 'destructive' : 'default'}
                        size="sm"
                        disabled={busy}
                        onClick={() => void onConfirm()}
                    >
                        {busy && <Loader2 className="size-3.5 animate-spin" />}
                        {confirmLabel}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
