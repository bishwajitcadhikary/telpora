import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@telpora/ui/popover';

export interface SearchableSelectOption {
    value: string;
    label: string;
    description?: string;
    badge?: string;
    keywords?: string;
}

interface SearchableSelectProps {
    value: string;
    onValueChange: (value: string) => void;
    options: SearchableSelectOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    emptyText?: string;
    size?: 'sm' | 'default';
    className?: string;
    disabled?: boolean;
    'aria-label'?: string;
}

/**
 * Base UI Popover-backed searchable single-select combobox.
 */
export function SearchableSelect({
    value,
    onValueChange,
    options,
    placeholder = 'Select…',
    searchPlaceholder = 'Search…',
    emptyText = 'No matches found.',
    size = 'default',
    className = '',
    disabled = false,
    'aria-label': ariaLabel,
}: SearchableSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);

    const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return options;
        return options.filter(
            (o) =>
                o.label.toLowerCase().includes(needle) ||
                o.value.toLowerCase().includes(needle) ||
                (o.description?.toLowerCase().includes(needle) ?? false) ||
                (o.keywords?.toLowerCase().includes(needle) ?? false),
        );
    }, [options, query]);

    useEffect(() => {
        if (open) {
            setQuery('');
            setActiveIndex(0);
            window.setTimeout(() => inputRef.current?.focus(), 20);
        }
    }, [open]);

    useEffect(() => {
        setActiveIndex(0);
    }, [query]);

    function handleSelect(opt: SearchableSelectOption) {
        onValueChange(opt.value);
        setOpen(false);
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIndex((prev) => Math.min(filtered.length - 1, prev + 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIndex((prev) => Math.max(0, prev - 1));
        } else if (e.key === 'Enter' && filtered[activeIndex]) {
            e.preventDefault();
            handleSelect(filtered[activeIndex]);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
        }
    }

    const triggerHeight = size === 'sm' ? 'h-8 px-3 text-xs' : 'h-9 px-3.5 text-xs';

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                disabled={disabled}
                aria-label={ariaLabel}
                className={`inline-flex items-center justify-between gap-2 rounded-full border border-border/80 bg-background text-left font-medium text-foreground transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 ${triggerHeight} ${className}`}
            >
                <span className={`min-w-0 flex-1 truncate ${selected ? 'text-foreground' : 'text-muted-foreground'}`}>
                    {selected ? selected.label : placeholder}
                </span>
                {selected?.badge && (
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{selected.badge}</span>
                )}
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-1.5">
                <div className="relative mb-1.5">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={searchPlaceholder}
                        className="h-8 w-full rounded-lg border border-border/70 bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                    />
                    {query && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => setQuery('')}
                            className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                            <X className="size-3" />
                        </button>
                    )}
                </div>
                <div className="max-h-60 overflow-y-auto py-0.5">
                    {filtered.length === 0 ? (
                        <p className="px-2.5 py-4 text-center text-xs text-muted-foreground">{emptyText}</p>
                    ) : (
                        filtered.map((opt, idx) => {
                            const isSelected = opt.value === value;
                            const isHighlighted = idx === activeIndex;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onMouseEnter={() => setActiveIndex(idx)}
                                    onClick={() => handleSelect(opt)}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                                        isHighlighted ? 'bg-muted text-foreground' : 'text-foreground/90 hover:bg-muted/60'
                                    }`}
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate font-medium">{opt.label}</div>
                                        {opt.description && (
                                            <div className="truncate text-[10px] text-muted-foreground">
                                                {opt.description}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                        {opt.badge && (
                                            <span className="font-mono text-[10px] text-muted-foreground">
                                                {opt.badge}
                                            </span>
                                        )}
                                        {isSelected && <Check className="size-3.5 text-primary" />}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}
