import { Link, usePage } from '@inertiajs/react';
import { appConfig } from '@telpora/shared/config';
import { TelporaMark } from '@telpora/ui/app-shell';
import { Button } from '@telpora/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@telpora/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@telpora/ui/sheet';
import { ChevronDown, Menu } from 'lucide-react';
import { type ReactNode, useState } from 'react';

function GithubIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
            <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.09 3.29 9.4 7.86 10.92.58.1.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.69-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.03 11.03 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.42.36.79 1.07.79 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.66.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
        </svg>
    );
}

import { ThemeSwitcher } from '@/components/marketing/theme-switcher';
import type { SharedPageProps } from '@/types/models';

interface MarketingLayoutProps {
    children: ReactNode;
    appVersion?: string;
}

const PRODUCT_LINKS = [
    { href: '/features', label: 'Features', description: 'Tunnels, inspector, breakpoints, and edge policies' },
    { href: '/use-cases', label: 'Use Cases', description: 'Webhooks, AI agents, previews, and self-hosting' },
    { href: '/security', label: 'Security', description: '7-stage edge pipeline and split-domain isolation' },
    { href: '/status', label: 'System Status', description: 'Live control plane and edge region health' },
];

const RESOURCE_LINKS = [
    { href: '/compare', label: 'Compare', description: 'Telpora vs ngrok, Cloudflare Tunnel, Expose, Tailscale' },
    { href: '/blog', label: 'Blog', description: 'Engineering architecture notes and releases' },
    { href: '/changelog', label: 'Changelog', description: 'Versioned releases and platform milestones' },
    { href: '/support', label: 'Support', description: 'Troubleshooting guides and direct engineering help' },
];

const FOOTER_COLUMNS = [
    {
        title: 'Product',
        links: [
            { href: '/features', label: 'Features' },
            { href: '/download', label: 'Download' },
            { href: '/pricing', label: 'Pricing' },
            { href: '/use-cases', label: 'Use Cases' },
            { href: '/security', label: 'Security' },
            { href: '/status', label: 'Status' },
        ],
    },
    {
        title: 'Developers',
        links: [
            { href: '/docs', label: 'Documentation' },
            { href: '/docs/getting-started/quickstart', label: 'Quickstart' },
            { href: '/docs/reference/cli', label: 'CLI Reference' },
            { href: '/docs/reference/api', label: 'REST API' },
            { href: '/docs/ai/mcp-server', label: 'MCP & AI Agents' },
            { href: '/docs/self-hosting/deployment', label: 'Self-Hosting' },
        ],
    },
    {
        title: 'Resources',
        links: [
            { href: '/compare', label: 'Compare' },
            { href: '/compare/ngrok', label: 'Telpora vs ngrok' },
            { href: '/compare/cloudflare-tunnel', label: 'Telpora vs Cloudflare' },
            { href: '/blog', label: 'Blog' },
            { href: '/changelog', label: 'Changelog' },
            { href: '/support', label: 'Support' },
        ],
    },
    {
        title: 'Company & Legal',
        links: [
            { href: '/about', label: 'About' },
            { href: '/privacy', label: 'Privacy Policy' },
            { href: '/terms', label: 'Terms of Service' },
            { href: '/license', label: 'FSL-1.1-Apache-2.0' },
        ],
    },
];

export function MarketingLayout({ children, appVersion }: MarketingLayoutProps) {
    const page = usePage<SharedPageProps>();
    const { auth } = page.props;
    const currentUrl = page.url.split('?')[0];
    const [mobileOpen, setMobileOpen] = useState(false);

    const isActive = (href: string) => currentUrl === href || (href !== '/' && currentUrl.startsWith(`${href}/`));

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-xs focus:font-medium focus:text-primary-foreground"
            >
                Skip to content
            </a>

            {/* Sticky Openship-inspired 3-zone header */}
            <header className="sticky top-0 z-40 w-full bg-background/85 backdrop-blur-md">
                <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
                    {/* Left Brand Lockup */}
                    <Link
                        href="/"
                        className="inline-flex shrink-0 items-baseline gap-2 text-foreground transition-opacity hover:opacity-80"
                    >
                        <TelporaMark className="h-5 w-9 translate-y-[2px]" />
                        <span className="text-[17px] font-semibold tracking-tight lowercase">telpora</span>
                    </Link>

                    {/* Center Floating Pill Nav (Desktop) */}
                    <nav
                        aria-label="Primary"
                        className="hidden items-center gap-0.5 rounded-full border border-border/90 bg-card/90 px-2 py-1 shadow-[0_2px_12px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_16px_rgba(0,0,0,0.3)] lg:flex"
                    >
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <button
                                        type="button"
                                        className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-sm transition-colors hover:bg-foreground/[0.05] hover:text-foreground ${
                                            PRODUCT_LINKS.some((item) => isActive(item.href))
                                                ? 'font-medium text-foreground'
                                                : 'text-muted-foreground'
                                        }`}
                                    >
                                        Product
                                        <ChevronDown className="size-3.5 opacity-60" />
                                    </button>
                                }
                            />
                            <DropdownMenuContent align="start" className="w-72 p-1.5">
                                {PRODUCT_LINKS.map((item) => (
                                    <DropdownMenuItem
                                        key={item.href}
                                        render={
                                            <Link
                                                href={item.href}
                                                className="flex flex-col items-start gap-0.5 rounded-xl px-3 py-2"
                                            >
                                                <span className="text-sm font-medium text-foreground">
                                                    {item.label}
                                                </span>
                                                <span className="text-xs text-muted-foreground">
                                                    {item.description}
                                                </span>
                                            </Link>
                                        }
                                    />
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>

                        <Link
                            href="/pricing"
                            className={`inline-flex h-8 items-center rounded-full px-3 text-sm transition-colors hover:bg-foreground/[0.05] hover:text-foreground ${
                                isActive('/pricing') ? 'font-medium text-foreground' : 'text-muted-foreground'
                            }`}
                        >
                            Pricing
                        </Link>

                        <Link
                            href="/docs"
                            className={`inline-flex h-8 items-center rounded-full px-3 text-sm transition-colors hover:bg-foreground/[0.05] hover:text-foreground ${
                                isActive('/docs') ? 'font-medium text-foreground' : 'text-muted-foreground'
                            }`}
                        >
                            Docs
                        </Link>

                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <button
                                        type="button"
                                        className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-sm transition-colors hover:bg-foreground/[0.05] hover:text-foreground ${
                                            RESOURCE_LINKS.some((item) => isActive(item.href))
                                                ? 'font-medium text-foreground'
                                                : 'text-muted-foreground'
                                        }`}
                                    >
                                        Resources
                                        <ChevronDown className="size-3.5 opacity-60" />
                                    </button>
                                }
                            />
                            <DropdownMenuContent align="start" className="w-72 p-1.5">
                                {RESOURCE_LINKS.map((item) => (
                                    <DropdownMenuItem
                                        key={item.href}
                                        render={
                                            <Link
                                                href={item.href}
                                                className="flex flex-col items-start gap-0.5 rounded-xl px-3 py-2"
                                            >
                                                <span className="text-sm font-medium text-foreground">
                                                    {item.label}
                                                </span>
                                                <span className="text-xs text-muted-foreground">
                                                    {item.description}
                                                </span>
                                            </Link>
                                        }
                                    />
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>

                        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />

                        <a
                            href={appConfig.githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Telpora on GitHub"
                            className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground"
                        >
                            <GithubIcon className="size-4" />
                        </a>

                        <ThemeSwitcher />
                    </nav>

                    {/* Right Utility Actions */}
                    <div className="hidden items-center gap-3 lg:flex">
                        <Link
                            href="/download"
                            className={`text-sm transition-colors hover:text-foreground ${
                                isActive('/download') ? 'font-medium text-foreground' : 'text-muted-foreground'
                            }`}
                        >
                            Download
                        </Link>
                        {auth?.user ? (
                            <Button size="sm" nativeButton={false} render={<Link href="/dashboard" />}>
                                Open Console
                            </Button>
                        ) : (
                            <>
                                <Link
                                    href="/login"
                                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                                >
                                    Sign in
                                </Link>
                                <Button size="sm" nativeButton={false} render={<Link href="/register" />}>
                                    Open Cloud
                                </Button>
                            </>
                        )}
                    </div>

                    {/* Mobile Menu Controls (44px accessible tap targets) */}
                    <div className="flex items-center gap-1 lg:hidden">
                        <ThemeSwitcher className="size-11" />
                        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                            <SheetTrigger
                                render={
                                    <Button
                                        variant="ghost"
                                        size="icon-lg"
                                        aria-label="Open navigation menu"
                                        className="size-11"
                                    >
                                        <Menu className="size-5" />
                                    </Button>
                                }
                            />
                            <SheetContent side="right" className="w-[300px] overflow-y-auto">
                                <SheetHeader>
                                    <SheetTitle className="flex items-baseline gap-2 lowercase">
                                        <TelporaMark className="h-4 w-7 translate-y-[1px]" />
                                        telpora
                                    </SheetTitle>
                                </SheetHeader>
                                <div className="mt-6 flex flex-col gap-6 px-4 pb-8">
                                    <div className="space-y-1">
                                        <p className="px-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                            Product
                                        </p>
                                        {[
                                            { href: '/features', label: 'Features' },
                                            { href: '/download', label: 'Download' },
                                            { href: '/pricing', label: 'Pricing' },
                                            { href: '/use-cases', label: 'Use Cases' },
                                            { href: '/security', label: 'Security' },
                                            { href: '/status', label: 'System Status' },
                                        ].map((item) => (
                                            <Link
                                                key={item.href}
                                                href={item.href}
                                                onClick={() => setMobileOpen(false)}
                                                className="block rounded-xl px-2 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                            >
                                                {item.label}
                                            </Link>
                                        ))}
                                    </div>

                                    <div className="space-y-1">
                                        <p className="px-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                                            Developers &amp; Resources
                                        </p>
                                        {[
                                            { href: '/docs', label: 'Documentation' },
                                            { href: '/compare', label: 'Compare' },
                                            { href: '/blog', label: 'Blog' },
                                            { href: '/changelog', label: 'Changelog' },
                                            { href: '/support', label: 'Support' },
                                        ].map((item) => (
                                            <Link
                                                key={item.href}
                                                href={item.href}
                                                onClick={() => setMobileOpen(false)}
                                                className="block rounded-xl px-2 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                            >
                                                {item.label}
                                            </Link>
                                        ))}
                                    </div>

                                    <div className="flex flex-col gap-2 border-t border-border pt-4">
                                        <a
                                            href={appConfig.githubUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="mb-1 inline-flex items-center justify-between rounded-xl border border-border px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted"
                                        >
                                            <span className="inline-flex items-center gap-2">
                                                <GithubIcon className="size-4" />
                                                GitHub Repository
                                            </span>
                                            {appVersion ? (
                                                <span className="font-mono text-xs text-muted-foreground">
                                                    v{appVersion}
                                                </span>
                                            ) : null}
                                        </a>
                                        {auth?.user ? (
                                            <Button
                                                nativeButton={false}
                                                render={<Link href="/dashboard" onClick={() => setMobileOpen(false)} />}
                                            >
                                                Open Console
                                            </Button>
                                        ) : (
                                            <>
                                                <Button
                                                    nativeButton={false}
                                                    render={
                                                        <Link href="/register" onClick={() => setMobileOpen(false)} />
                                                    }
                                                >
                                                    Open Cloud
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    nativeButton={false}
                                                    render={<Link href="/login" onClick={() => setMobileOpen(false)} />}
                                                >
                                                    Sign in
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                </div>
                            </SheetContent>
                        </Sheet>
                    </div>
                </div>
            </header>

            <main id="main-content" className="flex-1">
                {children}
            </main>

            {/* Structured 4-Column Footer */}
            <footer className="border-t border-border bg-background">
                <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
                    <div className="grid gap-10 lg:grid-cols-12">
                        <div className="space-y-3 lg:col-span-4">
                            <Link href="/" className="inline-flex items-baseline gap-2 text-foreground">
                                <TelporaMark className="h-5 w-9 translate-y-[2px]" />
                                <span className="text-[17px] font-semibold tracking-tight lowercase">telpora</span>
                            </Link>
                            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                                Multiplexed Rust tunneling, local traffic inspection, live breakpoints, and offline
                                webhook capture — cloud-managed or self-hosted.
                            </p>
                            {appVersion ? (
                                <p className="font-mono text-xs text-muted-foreground">v{appVersion}</p>
                            ) : null}
                        </div>

                        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
                            {FOOTER_COLUMNS.map((column) => (
                                <div key={column.title} className="space-y-3">
                                    <p className="text-xs font-semibold tracking-wide text-foreground">
                                        {column.title}
                                    </p>
                                    <ul className="space-y-2.5 text-sm text-muted-foreground">
                                        {column.links.map((link) => (
                                            <li key={link.href}>
                                                <Link
                                                    href={link.href}
                                                    className="transition-colors hover:text-foreground"
                                                >
                                                    {link.label}
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
                        <p>
                            Telpora · Frolax · FSL-1.1-Apache-2.0. Product names and logos are trademarks of their
                            owners.
                        </p>
                        <div className="flex flex-wrap items-center gap-5">
                            <a href="/llms.txt" className="font-mono transition-colors hover:text-foreground">
                                llms.txt
                            </a>
                            <a href="/sitemap.xml" className="font-mono transition-colors hover:text-foreground">
                                sitemap.xml
                            </a>
                            <Link href="/status" className="transition-colors hover:text-foreground">
                                Status
                            </Link>
                            <a
                                href={appConfig.githubUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="GitHub"
                                className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
                            >
                                <GithubIcon className="size-3.5" />
                                GitHub
                            </a>
                        </div>
                    </div>
                </div>
            </footer>
        </div>
    );
}
