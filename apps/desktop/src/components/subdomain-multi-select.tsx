import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@telpora/ui/popover';

interface SubdomainMultiSelectProps {
    values: string[];
    onValuesChange: (values: string[]) => void;
    suggestions: string[];
    placeholder?: string;
    className?: string;
}

/**
 * Searchable autocomplete multi-select for allowed subdomains.
 * Supports picking reserved subdomains from the list OR typing custom patterns (e.g. `staging-*`).
 */
export function SubdomainMultiSelect({
    values,
    onValuesChange,
    suggestions,
    placeholder = 'Allowed subdomains (all)',
    className = '',
}: SubdomainMultiSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (open) {
            setQuery('');
            window.setTimeout(() => inputRef.current?.focus(), 20);
        }
    }, [open]);

    const normalizedQuery = query.trim().toLowerCase();

    const filteredSuggestions = useMemo(() => {
        const all = Array.from(new Set([...suggestions, ...values]));
        if (!normalizedQuery) return all;
        return all.filter((s) => s.toLowerCase().includes(normalizedQuery));
    }, [normalizedQuery, suggestions, values]);

    const canAddCustom =
        normalizedQuery.length > 0 &&
        !filteredSuggestions.some((s) => s.toLowerCase() === normalizedQuery) &&
        !values.some((v) => v.toLowerCase() === normalizedQuery);

    function toggle(item: string) {
        if (values.includes(item)) {
            onValuesChange(values.filter((v) => v !== item));
        } else {
            onValuesChange([...values, item]);
        }
    }

    function addCustom() {
        if (!normalizedQuery) return;
        if (!values.includes(normalizedQuery)) {
            onValuesChange([...values, normalizedQuery]);
        }
        setQuery('');
    }

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                aria-label="Allowed subdomains"
                className={`inline-flex h-9 items-center justify-between gap-2 rounded-full border border-border/80 bg-background px-3.5 text-left text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
            >
                <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
                    {values.length === 0 ? (
                        <span className="truncate text-muted-foreground">{placeholder}</span>
                    ) : values.length <= 2 ? (
                        values.map((v) => (
                            <span
                                key={v}
                                className="inline-flex max-w-[110px] items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-foreground"
                            >
                                <span className="truncate">{v}</span>
                            </span>
                        ))
                    ) : (
                        <span className="truncate font-mono text-xs text-foreground">
                            {values[0]}, {values[1]} +{values.length - 2}
                        </span>
                    )}
                </div>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </PopoverTrigger>

            <PopoverContent align="start" className="w-72 p-2">
                <div className="relative mb-2">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && canAddCustom) {
                                e.preventDefault();
                                addCustom();
                            } else if (e.key === 'Escape') {
                                setOpen(false);
                            }
                        }}
                        placeholder="Search or type subdomain / wildcard…"
                        className="h-8 w-full rounded-lg border border-border/70 bg-background pl-8 pr-7 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:border-ring focus:outline-none"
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

                {values.length > 0 && (
                    <div className="mb-2 flex flex-wrap items-center gap-1 border-b border-border/60 pb-2">
                        {values.map((v) => (
                            <span
                                key={v}
                                className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 font-mono text-[10px] text-foreground"
                            >
                                {v}
                                <button
                                    type="button"
                                    aria-label={`Remove ${v}`}
                                    onClick={() => toggle(v)}
                                    className="text-muted-foreground hover:text-foreground"
                                >
                                    <X className="size-2.5" />
                                </button>
                            </span>
                        ))}
                        <button
                            type="button"
                            onClick={() => onValuesChange([])}
                            className="ml-auto text-[10px] font-medium text-muted-foreground hover:text-foreground"
                        >
                            Clear all
                        </button>
                    </div>
                )}

                <div className="max-h-52 space-y-0.5 overflow-y-auto">
                    {canAddCustom && (
                        <button
                            type="button"
                            onClick={addCustom}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-primary hover:bg-muted"
                        >
                            <Plus className="size-3.5 shrink-0" />
                            <span className="truncate">
                                Add <code className="font-mono font-semibold">{normalizedQuery}</code>
                            </span>
                        </button>
                    )}

                    {filteredSuggestions.length === 0 && !canAddCustom ? (
                        <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                            No reserved subdomains. Type any name or wildcard (e.g. <code>staging-*</code>) and press
                            Enter.
                        </p>
                    ) : (
                        filteredSuggestions.map((sub) => {
                            const checked = values.includes(sub);
                            return (
                                <button
                                    key={sub}
                                    type="button"
                                    onClick={() => toggle(sub)}
                                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-muted/70"
                                >
                                    <span className="truncate font-mono text-foreground">{sub}</span>
                                    <span
                                        className={`flex size-4 shrink-0 items-center justify-center rounded border ${
                                            checked
                                                ? 'border-primary bg-primary text-primary-foreground'
                                                : 'border-border bg-background'
                                        }`}
                                    >
                                        {checked && <Check className="size-3" />}
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}
