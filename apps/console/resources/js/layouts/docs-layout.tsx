import { Link, usePage } from '@inertiajs/react';
import { appConfig } from '@telpora/shared/config';
import { TelporaMark } from '@telpora/ui/app-shell';
import { Button } from '@telpora/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@telpora/ui/sheet';
import { ArrowLeft, ArrowRight, ArrowUpRight, Menu, Search } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { DocsSearchDialog } from '@/components/docs/docs-search-dialog';
import { DocsToc } from '@/components/docs/docs-toc';
import { ThemeSwitcher } from '@/components/marketing/theme-switcher';
import type { DocNavGroup, DocPage, DocTocItem } from '@/content/docs/types';
import type { SharedPageProps } from '@/types/models';

const SIDEBAR_SCROLL_STORAGE_KEY = 'telpora_docs_sidebar_scroll';
let savedSidebarScrollTop: number | null = null;

function readSavedScrollTop(): number {
    if (savedSidebarScrollTop !== null) return savedSidebarScrollTop;
    if (typeof window === 'undefined') return 0;
    try {
        const raw = window.sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY);
        const parsed = raw ? Number(raw) : 0;
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    } catch {
        return 0;
    }
}

function writeSavedScrollTop(value: number) {
    savedSidebarScrollTop = value;
    if (typeof window === 'undefined') return;
    try {
        window.sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, String(Math.round(value)));
    } catch {
        // Ignore storage quota / private mode failures
    }
}

function GithubIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
            <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.09 3.29 9.4 7.86 10.92.58.1.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.69-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.03 11.03 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.42.36.79 1.07.79 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.66.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
        </svg>
    );
}

interface DocsLayoutProps {
    navGroups: DocNavGroup[];
    allPages: DocPage[];
    tocItems: DocTocItem[];
    prevPage?: { href: string; title: string } | null;
    nextPage?: { href: string; title: string } | null;
    children: ReactNode;
}

export function DocsLayout({ navGroups, allPages, tocItems, prevPage, nextPage, children }: DocsLayoutProps) {
    const page = usePage<SharedPageProps>();
    const { auth } = page.props;
    const currentPath = page.url.split('?')[0].split('#')[0];

    const [searchOpen, setSearchOpen] = useState(false);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const sidebarScrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setSearchOpen((prev) => !prev);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    // Restore persisted sidebar scroll immediately on mount & keep active link visible across route navigations
    useLayoutEffect(() => {
        const container = sidebarScrollRef.current;
        if (!container) return;

        const restored = readSavedScrollTop();
        container.scrollTop = restored;

        const activeLink = container.querySelector<HTMLElement>('[data-doc-active="true"]');
        if (activeLink) {
            const containerRect = container.getBoundingClientRect();
            const linkRect = activeLink.getBoundingClientRect();
            const isAbove = linkRect.top < containerRect.top + 16;
            const isBelow = linkRect.bottom > containerRect.bottom - 16;
            if (isAbove || isBelow) {
                const targetTop =
                    container.scrollTop +
                    (linkRect.top - containerRect.top) -
                    container.clientHeight / 2 +
                    linkRect.height / 2;
                const clamped = Math.max(0, targetTop);
                container.scrollTop = clamped;
                writeSavedScrollTop(clamped);
            }
        }
    }, [currentPath]);

    const handleSidebarScroll = () => {
        const container = sidebarScrollRef.current;
        if (!container) return;
        writeSavedScrollTop(container.scrollTop);
    };

    const renderSidebarNav = (onNavigate?: () => void) => (
        <nav aria-label="Documentation navigation" className="space-y-6">
            <div>
                <Link
                    href="/docs"
                    onClick={onNavigate}
                    data-doc-active={currentPath === '/docs' ? 'true' : undefined}
                    aria-current={currentPath === '/docs' ? 'page' : undefined}
                    className={`relative block rounded-xl px-3 py-2 text-sm transition-colors ${
                        currentPath === '/docs'
                            ? 'bg-foreground/[0.08] font-medium text-foreground'
                            : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
                    }`}
                >
                    {currentPath === '/docs' ? (
                        <span
                            aria-hidden="true"
                            className="absolute top-2 bottom-2 left-0 w-[2.5px] rounded-r-full bg-brand-lime"
                        />
                    ) : null}
                    Overview
                </Link>
            </div>
            {navGroups.map((group) => (
                <div key={group.title} className="space-y-1">
                    <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                        {group.title}
                    </p>
                    {group.items.map((item) => {
                        const active = currentPath === item.href;
                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                onClick={onNavigate}
                                data-doc-active={active ? 'true' : undefined}
                                aria-current={active ? 'page' : undefined}
                                className={`relative block rounded-xl px-3 py-1.5 text-[13.5px] leading-snug transition-colors ${
                                    active
                                        ? 'bg-foreground/[0.09] font-medium text-foreground'
                                        : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground'
                                }`}
                            >
                                {active ? (
                                    <span
                                        aria-hidden="true"
                                        className="absolute top-1.5 bottom-1.5 left-0 w-[2.5px] rounded-r-full bg-brand-lime"
                                    />
                                ) : null}
                                {item.title}
                            </Link>
                        );
                    })}
                </div>
            ))}
        </nav>
    );

    return (
        <div className="min-h-screen bg-background text-foreground">
            <DocsSearchDialog open={searchOpen} onOpenChange={setSearchOpen} pages={allPages} />

            {/* Dedicated Openship-inspired Docs Header */}
            <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-md">
                <div className="mx-auto flex h-15 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
                    <div className="flex items-center gap-3">
                        <div className="lg:hidden">
                            <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
                                <SheetTrigger
                                    render={
                                        <Button variant="ghost" size="icon-sm" aria-label="Open docs navigation">
                                            <Menu className="size-4" />
                                        </Button>
                                    }
                                />
                                <SheetContent side="left" className="w-[290px] overflow-y-auto">
                                    <SheetHeader>
                                        <SheetTitle className="flex items-baseline gap-2 lowercase">
                                            <TelporaMark className="h-4 w-7 translate-y-[1px]" />
                                            telpora docs
                                        </SheetTitle>
                                    </SheetHeader>
                                    <div className="mt-4 px-2 pb-8">
                                        <div className="mb-4 border-b border-border pb-3">
                                            <Link
                                                href="/"
                                                onClick={() => setMobileNavOpen(false)}
                                                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                            >
                                                <ArrowLeft className="size-3.5" />
                                                Back to telpora.com
                                            </Link>
                                        </div>
                                        {renderSidebarNav(() => setMobileNavOpen(false))}
                                    </div>
                                </SheetContent>
                            </Sheet>
                        </div>

                        <div className="flex items-center gap-2.5">
                            <Link
                                href="/"
                                className="inline-flex items-baseline gap-2 text-foreground transition-opacity hover:opacity-80"
                            >
                                <TelporaMark className="h-4 w-8 translate-y-[1px]" />
                                <span className="text-[15px] font-semibold tracking-tight lowercase">telpora</span>
                            </Link>
                            <span className="text-border" aria-hidden="true">
                                /
                            </span>
                            <Link
                                href="/docs"
                                className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/80"
                            >
                                Docs
                            </Link>
                        </div>
                    </div>

                    {/* Centered Search Trigger */}
                    <button
                        type="button"
                        onClick={() => setSearchOpen(true)}
                        className="hidden h-9 w-72 items-center justify-between gap-3 rounded-full border border-border bg-card px-3.5 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground md:flex lg:w-80"
                    >
                        <span className="inline-flex items-center gap-2">
                            <Search className="size-3.5" />
                            Search documentation...
                        </span>
                        <kbd className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px]">
                            ⌘K
                        </kbd>
                    </button>

                    <div className="flex items-center gap-2 sm:gap-3">
                        <button
                            type="button"
                            onClick={() => setSearchOpen(true)}
                            aria-label="Search documentation"
                            className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
                        >
                            <Search className="size-4" />
                        </button>

                        <nav
                            aria-label="Docs shortcuts"
                            className="hidden items-center gap-4 text-xs text-muted-foreground sm:flex"
                        >
                            <Link
                                href="/docs/reference/cli"
                                className="hidden transition-colors hover:text-foreground xl:inline"
                            >
                                CLI
                            </Link>
                            <Link
                                href="/docs/reference/api"
                                className="hidden transition-colors hover:text-foreground xl:inline"
                            >
                                API
                            </Link>
                            <Link
                                href="/docs/ai/mcp-server"
                                className="hidden transition-colors hover:text-foreground xl:inline"
                            >
                                MCP
                            </Link>
                            <Link href="/" className="transition-colors hover:text-foreground">
                                ← Website
                            </Link>
                        </nav>

                        <a
                            href={appConfig.githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="GitHub"
                            className="hidden size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
                        >
                            <GithubIcon className="size-4" />
                        </a>

                        <ThemeSwitcher />

                        <Button
                            size="sm"
                            nativeButton={false}
                            render={<Link href={auth?.user ? '/dashboard' : '/register'} />}
                            className="hidden sm:inline-flex"
                        >
                            {auth?.user ? 'Open Console' : 'Open Cloud'}
                            <ArrowUpRight className="size-3.5" />
                        </Button>
                    </div>
                </div>
            </header>

            <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-10 px-4 py-8 sm:px-6 lg:grid-cols-[264px_minmax(0,1fr)] xl:grid-cols-[264px_minmax(0,1fr)_224px]">
                {/* Left Sticky Sidebar with persistent scroll position */}
                <aside className="hidden lg:block">
                    <div
                        ref={sidebarScrollRef}
                        onScroll={handleSidebarScroll}
                        className="sticky top-22 max-h-[calc(100vh-6.5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-border/70 bg-card p-3.5"
                    >
                        {renderSidebarNav()}
                    </div>
                </aside>

                {/* Center Prose */}
                <main className="min-w-0 max-w-[740px] py-1 lg:px-2">
                    {children}

                    {prevPage || nextPage ? (
                        <div className="mt-16 grid gap-3 border-t border-border pt-7 sm:grid-cols-2">
                            {prevPage ? (
                                <Link
                                    href={prevPage.href}
                                    className="group flex flex-col gap-1 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-foreground/25"
                                >
                                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                        <ArrowLeft className="size-3" />
                                        Previous
                                    </span>
                                    <span className="text-sm font-medium text-foreground">{prevPage.title}</span>
                                </Link>
                            ) : (
                                <div />
                            )}
                            {nextPage ? (
                                <Link
                                    href={nextPage.href}
                                    className="group flex flex-col items-end gap-1 rounded-2xl border border-border bg-card p-4 text-right transition-colors hover:border-foreground/25"
                                >
                                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                        Next
                                        <ArrowRight className="size-3" />
                                    </span>
                                    <span className="text-sm font-medium text-foreground">{nextPage.title}</span>
                                </Link>
                            ) : null}
                        </div>
                    ) : null}

                    <footer className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-border/70 pt-6 text-xs text-muted-foreground">
                        <span>Telpora Documentation · FSL-1.1-Apache-2.0</span>
                        <div className="flex flex-wrap items-center gap-4">
                            <Link href="/" className="transition-colors hover:text-foreground">
                                Home
                            </Link>
                            <Link href="/download" className="transition-colors hover:text-foreground">
                                Download
                            </Link>
                            <Link href="/pricing" className="transition-colors hover:text-foreground">
                                Pricing
                            </Link>
                            <Link href="/support" className="transition-colors hover:text-foreground">
                                Support
                            </Link>
                        </div>
                    </footer>
                </main>

                {/* Right Scroll-Spy TOC */}
                <DocsToc items={tocItems} />
            </div>
        </div>
    );
}
