import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ComponentPropsWithoutRef } from 'react';

import { cn } from './cn';

export const Tabs = BaseTabs.Root;

export function TabsList({ className, ...props }: ComponentPropsWithoutRef<typeof BaseTabs.List>) {
    return (
        <BaseTabs.List
            className={cn(
                'inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/70 p-0.5 text-muted-foreground',
                className,
            )}
            {...props}
        />
    );
}

export function TabsTrigger({ className, ...props }: ComponentPropsWithoutRef<typeof BaseTabs.Tab>) {
    return (
        <BaseTabs.Tab
            className={cn(
                'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors outline-none select-none data-selected:bg-card data-selected:text-foreground data-selected:shadow-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring',
                className,
            )}
            {...props}
        />
    );
}

export function TabsContent({ className, ...props }: ComponentPropsWithoutRef<typeof BaseTabs.Panel>) {
    return <BaseTabs.Panel className={cn('outline-none', className)} {...props} />;
}
