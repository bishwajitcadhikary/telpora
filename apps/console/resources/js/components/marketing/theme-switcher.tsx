import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@telpora/ui/dropdown-menu';
import { Check, Monitor, Moon, Sun } from 'lucide-react';

import { type ThemeMode, useTheme } from '@/lib/theme';

const OPTIONS: Array<{ value: ThemeMode; label: string; icon: typeof Monitor }> = [
    { value: 'system', label: 'System', icon: Monitor },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
];

export function ThemeSwitcher({ className }: { className?: string }) {
    const { mode, isDark, setMode } = useTheme();

    const ActiveIcon = mode === 'system' ? Monitor : isDark ? Moon : Sun;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <button
                        type="button"
                        aria-label={`Color theme (${mode})`}
                        title={`Theme: ${mode}`}
                        className={`inline-flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 ${className ?? ''}`}
                    >
                        <ActiveIcon className="size-4" />
                    </button>
                }
            />
            <DropdownMenuContent align="end" className="w-36">
                {OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const selected = mode === option.value;
                    return (
                        <DropdownMenuItem
                            key={option.value}
                            onClick={() => setMode(option.value)}
                            className="flex items-center justify-between gap-2"
                        >
                            <span className="inline-flex items-center gap-2">
                                <Icon className="size-3.5 text-muted-foreground" />
                                {option.label}
                            </span>
                            {selected ? <Check className="size-3.5 text-foreground" /> : null}
                        </DropdownMenuItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
