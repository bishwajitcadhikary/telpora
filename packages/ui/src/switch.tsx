import { Switch as BaseSwitch } from '@base-ui/react/switch';
import type { ComponentPropsWithoutRef } from 'react';

import { cn } from './cn';

export function Switch({ className, ...props }: ComponentPropsWithoutRef<typeof BaseSwitch.Root>) {
    return (
        <BaseSwitch.Root
            className={cn(
                'peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-input transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-checked:bg-accent',
                className,
            )}
            {...props}
        >
            <BaseSwitch.Thumb className="pointer-events-none block size-4 translate-x-0.5 rounded-full bg-white shadow-xs transition-transform duration-150 data-checked:translate-x-[18px]" />
        </BaseSwitch.Root>
    );
}
