import { Menu as BaseMenu } from '@base-ui/react/menu';
import type { ComponentPropsWithoutRef } from 'react';

import { cn } from './cn';

export const DropdownMenu = BaseMenu.Root;
export const DropdownMenuTrigger = BaseMenu.Trigger;
export const DropdownMenuGroup = BaseMenu.Group;

export function DropdownMenuContent({
    className,
    sideOffset = 6,
    align = 'end',
    ...props
}: ComponentPropsWithoutRef<typeof BaseMenu.Popup> & {
    sideOffset?: number;
    align?: 'start' | 'center' | 'end';
}) {
    return (
        <BaseMenu.Portal>
            <BaseMenu.Positioner sideOffset={sideOffset} align={align} className="z-50 outline-none">
                <BaseMenu.Popup
                    className={cn(
                        'min-w-44 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none transition-[opacity,transform] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0',
                        className,
                    )}
                    {...props}
                />
            </BaseMenu.Positioner>
        </BaseMenu.Portal>
    );
}

export function DropdownMenuItem({
    className,
    destructive,
    ...props
}: ComponentPropsWithoutRef<typeof BaseMenu.Item> & { destructive?: boolean }) {
    return (
        <BaseMenu.Item
            className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none transition-colors select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-muted',
                destructive && 'text-destructive data-highlighted:bg-destructive/10',
                className,
            )}
            {...props}
        />
    );
}

export function DropdownMenuLabel({ className, ...props }: ComponentPropsWithoutRef<typeof BaseMenu.GroupLabel>) {
    return (
        <BaseMenu.GroupLabel
            className={cn('px-2.5 py-1.5 text-xs font-medium text-muted-foreground', className)}
            {...props}
        />
    );
}

export function DropdownMenuSeparator({ className, ...props }: ComponentPropsWithoutRef<typeof BaseMenu.Separator>) {
    return <BaseMenu.Separator className={cn('my-1 h-px bg-border', className)} {...props} />;
}
