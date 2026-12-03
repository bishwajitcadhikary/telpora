import type { ReactNode } from 'react';

export interface FilterGroupItem {
    id: string;
    label: string;
    count?: number;
    icon?: ReactNode;
}

interface FilterGroupProps {
    items: FilterGroupItem[];
    value: string;
    onValueChange: (id: string) => void;
    ariaLabel?: string;
    className?: string;
}

/**
 * Segmented button-group bar for filter modes and tunnel scopes.
 */
export function FilterGroup({
    items,
    value,
    onValueChange,
    ariaLabel,
    className = '',
}: FilterGroupProps) {
    return (
        <div
            role="group"
            aria-label={ariaLabel}
            className={`inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-xl border border-border/70 bg-muted/40 p-0.5 ${className}`}
        >
            {items.map((item) => {
                const active = value === item.id;
                return (
                    <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onValueChange(item.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all ${
                            active
                                ? 'bg-primary text-primary-foreground shadow-xs'
                                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
                        }`}
                    >
                        {item.icon}
                        <span className="max-w-[160px] truncate">{item.label}</span>
                        {item.count !== undefined && item.count > 0 && (
                            <span
                                className={`font-mono text-[10px] tabular-nums ${
                                    active ? 'opacity-85' : 'opacity-65'
                                }`}
                            >
                                {item.count}
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
