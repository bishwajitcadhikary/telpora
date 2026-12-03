import { Toast as BaseToast } from '@base-ui/react/toast';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@telpora/ui/cn';

export const toastManager = BaseToast.createToastManager();

export function useToast() {
    return BaseToast.useToastManager();
}

export function ToastProvider({ children }: { children: ReactNode }) {
    return (
        <BaseToast.Provider toastManager={toastManager}>
            {children}
            <BaseToast.Portal>
                <BaseToast.Viewport className="fixed right-4 bottom-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 outline-none">
                    <ToastList />
                </BaseToast.Viewport>
            </BaseToast.Portal>
        </BaseToast.Provider>
    );
}

function ToastList() {
    const { toasts } = BaseToast.useToastManager();

    return toasts.map((toast) => (
        <BaseToast.Root
            key={toast.id}
            toast={toast}
            className={cn(
                'flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-card-foreground shadow-md transition-[opacity,transform] duration-150 data-ending-style:translate-y-1 data-ending-style:opacity-0 data-starting-style:translate-y-2 data-starting-style:opacity-0',
                toast.type === 'error' && 'border-destructive/40',
                toast.type === 'success' && 'border-emerald-500/40',
            )}
        >
            <BaseToast.Content className="flex flex-col gap-0.5 text-sm">
                {toast.title && <BaseToast.Title className="font-medium text-foreground" />}
                {toast.description && <BaseToast.Description className="text-xs text-muted-foreground" />}
            </BaseToast.Content>
            <BaseToast.Close
                aria-label="Dismiss notification"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
            >
                <X className="size-3.5" />
            </BaseToast.Close>
        </BaseToast.Root>
    ));
}
