import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@telpora/ui/select';
import { cn } from '@telpora/ui/cn';

export interface AppSelectOption {
    value: string;
    label: string;
    description?: string;
    disabled?: boolean;
}

interface AppSelectProps {
    value: string;
    onValueChange: (value: string) => void;
    options: AppSelectOption[];
    placeholder?: string;
    size?: 'sm' | 'default';
    disabled?: boolean;
    className?: string;
    contentClassName?: string;
    'aria-label'?: string;
}

const EMPTY_SENTINEL = '__telpora_empty__';

function encodeValue(val: string): string {
    return val === '' ? EMPTY_SENTINEL : val;
}

function decodeValue(val: string | null): string {
    if (!val || val === EMPTY_SENTINEL) return '';
    return val;
}

export function AppSelect({
    value,
    onValueChange,
    options,
    placeholder = 'Select…',
    size = 'default',
    disabled = false,
    className,
    contentClassName,
    'aria-label': ariaLabel,
}: AppSelectProps) {
    const selected = options.find((o) => o.value === value);

    return (
        <Select
            value={encodeValue(value)}
            onValueChange={(next) => onValueChange(decodeValue(next))}
            disabled={disabled}
        >
            <SelectTrigger
                size={size}
                aria-label={ariaLabel}
                className={cn(
                    'w-full rounded-xl border border-border/70 bg-input/60 px-3 text-xs font-medium text-foreground hover:bg-input/80',
                    size === 'sm' ? 'h-8' : 'h-9',
                    className,
                )}
            >
                <SelectValue>
                    {selected ? (
                        <span className="truncate">{selected.label}</span>
                    ) : (
                        <span className="truncate text-muted-foreground">{placeholder}</span>
                    )}
                </SelectValue>
            </SelectTrigger>
            <SelectContent align="start" alignItemWithTrigger={false} className={cn('min-w-[160px]', contentClassName)}>
                {options.map((opt) => (
                    <SelectItem
                        key={opt.value || EMPTY_SENTINEL}
                        value={encodeValue(opt.value)}
                        disabled={opt.disabled}
                        className="rounded-xl py-1.5 text-xs"
                    >
                        <span className="flex min-w-0 flex-col">
                            <span className="truncate">{opt.label}</span>
                            {opt.description && (
                                <span className="truncate text-[10px] font-normal text-muted-foreground">
                                    {opt.description}
                                </span>
                            )}
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
