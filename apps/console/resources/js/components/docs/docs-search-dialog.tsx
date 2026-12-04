import { router } from '@inertiajs/react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@telpora/ui/dialog';
import { ArrowRight, FileText, Hash, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type { DocPage } from '@/content/docs/types';

interface SearchResult {
    id: string;
    href: string;
    title: string;
    subtitle: string;
    group: string;
    kind: 'page' | 'heading';
    searchText: string;
}

interface DocsSearchDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    pages: DocPage[];
}

export function DocsSearchDialog({ open, onOpenChange, pages }: DocsSearchDialogProps) {
    const [query, setQuery] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);

    const index = useMemo<SearchResult[]>(() => {
        const entries: SearchResult[] = [];
        for (const page of pages) {
            entries.push({
                id: `page:${page.href}`,
                href: page.href,
                title: page.title,
                subtitle: page.description,
                group: page.group,
                kind: 'page',
                searchText: `${page.title} ${page.description} ${page.group} ${page.keywords.join(' ')}`.toLowerCase(),
            });
            for (const block of page.blocks) {
                if (block.type === 'heading' && block.level === 2) {
                    entries.push({
                        id: `heading:${page.href}#${block.id}`,
                        href: `${page.href}#${block.id}`,
                        title: block.text,
                        subtitle: page.title,
                        group: page.group,
                        kind: 'heading',
                        searchText: `${block.text} ${page.title} ${page.keywords.join(' ')}`.toLowerCase(),
                    });
                }
            }
        }
        return entries;
    }, [pages]);

    const results = useMemo(() => {
        const trimmed = query.trim().toLowerCase();
        if (!trimmed) {
            return index.filter((item) => item.kind === 'page').slice(0, 10);
        }
        const terms = trimmed.split(/\s+/);
        return index.filter((item) => terms.every((term) => item.searchText.includes(term))).slice(0, 14);
    }, [index, query]);

    useEffect(() => {
        setSelectedIndex(0);
    }, [query, open]);

    const handleSelect = (href: string) => {
        onOpenChange(false);
        setQuery('');
        router.visit(href);
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setSelectedIndex((prev) => (results.length === 0 ? 0 : (prev + 1) % results.length));
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setSelectedIndex((prev) => (results.length === 0 ? 0 : (prev - 1 + results.length) % results.length));
        } else if (event.key === 'Enter' && results[selectedIndex]) {
            event.preventDefault();
            handleSelect(results[selectedIndex].href);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={false} className="max-w-xl overflow-hidden p-0">
                <DialogHeader className="sr-only">
                    <DialogTitle>Search Telpora documentation</DialogTitle>
                    <DialogDescription>
                        Filter guides, CLI commands, REST API endpoints, and self-hosting references.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
                    <Search className="size-4 shrink-0 text-muted-foreground" />
                    <input
                        type="text"
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Search guides, CLI flags, API routes, MCP tools..."
                        className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                    <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        ESC
                    </kbd>
                </div>

                <div className="max-h-[380px] overflow-y-auto p-2">
                    {results.length === 0 ? (
                        <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                            No documentation entries match &ldquo;{query}&rdquo;.
                        </div>
                    ) : (
                        <ul className="space-y-0.5">
                            {results.map((item, idx) => {
                                const active = idx === selectedIndex;
                                return (
                                    <li key={item.id}>
                                        <button
                                            type="button"
                                            onMouseEnter={() => setSelectedIndex(idx)}
                                            onClick={() => handleSelect(item.href)}
                                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                                                active ? 'bg-muted text-foreground' : 'text-muted-foreground'
                                            }`}
                                        >
                                            <div className="flex min-w-0 items-start gap-2.5">
                                                {item.kind === 'page' ? (
                                                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                                ) : (
                                                    <Hash className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                                )}
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-medium text-foreground">
                                                        {item.title}
                                                    </p>
                                                    <p className="truncate text-xs text-muted-foreground">
                                                        {item.group} · {item.subtitle}
                                                    </p>
                                                </div>
                                            </div>
                                            <ArrowRight className="size-3.5 shrink-0 opacity-50" />
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>

                <div className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
                    <span>Use ↑ ↓ and Enter to open</span>
                    <span>{pages.length} documentation pages</span>
                </div>
            </DialogContent>
        </Dialog>
    );
}
