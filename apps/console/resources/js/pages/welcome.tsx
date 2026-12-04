import { Link } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import { ArrowRight, Check, Cpu, Download, FolderCode, Globe, Layers, Minus, Terminal } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';

import { EdgeNetworkMap } from '@/components/marketing/app-replicas/edge-network-map';
import { HeroTriptych } from '@/components/marketing/app-replicas/hero-triptych';
import { LivingBentoGrid } from '@/components/marketing/app-replicas/living-bento-grid';
import { PinnedChapters } from '@/components/marketing/app-replicas/pinned-chapters';
import { TrayReplica } from '@/components/marketing/app-replicas/tray-replica';
import { BrandIcon, type BrandIconName } from '@/components/marketing/brand-icon';
import { CloudMeshEmblem, LocalDaemonMcpEmblem, SelfHostedEdgeEmblem } from '@/components/marketing/editorial-icons';
import { HeroSignalCanvas } from '@/components/marketing/hero-signal-canvas';
import { MetricStrip } from '@/components/marketing/metric-strip';
import {
    BrandMarquee,
    HeroMaskLine,
    HeroSettle,
    WordHighlightStatement,
} from '@/components/marketing/motion-primitives';
import { SeoHead } from '@/components/marketing/seo-head';
import { SpotlightCard } from '@/components/marketing/spotlight-card';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface WelcomeProps {
    appHost: string;
    tunnelDomain: string;
    protocolVersion: number;
    appVersion?: string;
}

type CatalogCategory = 'all' | 'webhooks' | 'ai' | 'runtimes';

interface CatalogItem {
    name: string;
    kind: Exclude<CatalogCategory, 'all'>;
    detail: string;
    icon?: BrandIconName;
    fallbackIcon?: typeof Cpu;
}

const CATALOG_ITEMS: CatalogItem[] = [
    { name: 'Stripe', kind: 'webhooks', icon: 'stripe', detail: 'Event type, invoice ID, amounts + edge HMAC check' },
    { name: 'GitHub', kind: 'webhooks', icon: 'github', detail: 'Event, repo, delivery ID + X-Hub-Signature-256' },
    { name: 'Shopify', kind: 'webhooks', icon: 'shopify', detail: 'Topic, shop domain, order ID + Shopify HMAC check' },
    { name: 'Slack', kind: 'webhooks', icon: 'slack', detail: 'Event callback, workspace + v0 timestamp HMAC' },
    { name: 'Clerk', kind: 'webhooks', icon: 'clerk', detail: 'User & organization lifecycle event decoding' },
    { name: 'Linear', kind: 'webhooks', icon: 'linear', detail: 'Issue action, team key, and state transitions' },
    { name: 'Twilio', kind: 'webhooks', icon: 'twilio', detail: 'SMS/voice SID, status, and form-encoded summaries' },
    { name: 'Resend', kind: 'webhooks', icon: 'resend', detail: 'Email delivery, bounce, and click event decoding' },
    { name: 'Paddle', kind: 'webhooks', fallbackIcon: Layers, detail: 'Subscription events, txn ID + ts/h1 signature' },
    { name: 'OpenAI', kind: 'ai', icon: 'openai', detail: 'Model, token usage, and live SSE completion viewer' },
    {
        name: 'Anthropic',
        kind: 'ai',
        icon: 'anthropic',
        detail: 'Messages API tool calls and streaming token inspection',
    },
    { name: 'Gemini', kind: 'ai', icon: 'gemini', detail: 'GenerateContent and SSE chunk decoding' },
    {
        name: 'MCP Protocol',
        kind: 'ai',
        fallbackIcon: Cpu,
        detail: 'JSON-RPC tool calls, notifications, Streamable HTTP',
    },
    {
        name: 'A2A Protocol',
        kind: 'ai',
        fallbackIcon: Cpu,
        detail: 'Agent-to-Agent task lifecycle and JSON-RPC inspection',
    },
    {
        name: 'Laravel Herd & Valet',
        kind: 'runtimes',
        icon: 'laravel',
        detail: 'Auto-resolves .test hostnames and local TLS certs',
    },
    {
        name: 'Vite HMR',
        kind: 'runtimes',
        icon: 'vitejs',
        detail: 'Auto-pairs public/hot and restores cleanly on exit',
    },
    {
        name: 'Docker Compose',
        kind: 'runtimes',
        icon: 'docker',
        detail: 'Detects exposed container ports from compose.yaml',
    },
    {
        name: 'Static Folders & SPA',
        kind: 'runtimes',
        fallbackIcon: FolderCode,
        detail: 'Serves folders with --spa fallback and directory index',
    },
];

const HOME_COMPARE_ROWS: Array<{
    feature: string;
    telpora: boolean | string;
    ngrok: boolean | string;
    cloudflare: boolean | string;
    expose: boolean | string;
}> = [
    {
        feature: 'Local Web Inspector + 7 Exporters',
        telpora: true,
        ngrok: 'Basic (limited)',
        cloudflare: false,
        expose: true,
    },
    { feature: 'Live Breakpoints & Local Mock Rules', telpora: true, ngrok: false, cloudflare: false, expose: false },
    {
        feature: 'Offline Cloud Webhook Inbox + Auto-Replay',
        telpora: true,
        ngrok: false,
        cloudflare: false,
        expose: false,
    },
    {
        feature: '14 Built-in Webhook & AI/MCP Decoders',
        telpora: '14 decoders + 18 tools',
        ngrok: false,
        cloudflare: false,
        expose: false,
    },
    {
        feature: 'Native Cross-Platform Desktop Workbench',
        telpora: true,
        ngrok: false,
        cloudflare: false,
        expose: 'Paid macOS only',
    },
    {
        feature: 'Self-Hostable Rust Edge (Caddy + Redis)',
        telpora: 'FSL-1.1-Apache-2.0',
        ngrok: false,
        cloudflare: 'Requires CF DNS',
        expose: 'PHP server',
    },
];

function renderCompareCell(value: boolean | string) {
    if (value === true) return <Check className="mx-auto size-4 text-success" aria-label="Supported" />;
    if (value === false) return <Minus className="mx-auto size-4 text-muted-foreground/45" aria-label="Not included" />;
    return <span className="text-xs text-muted-foreground">{value}</span>;
}

export default function Welcome({
    appHost,
    tunnelDomain,
    protocolVersion,
    appVersion = '0.1.0-alpha.2',
}: WelcomeProps) {
    const [catalogFilter, setCatalogFilter] = useState<CatalogCategory>('all');

    const filteredCatalog =
        catalogFilter === 'all' ? CATALOG_ITEMS : CATALOG_ITEMS.filter((item) => item.kind === catalogFilter);

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Telpora — Expose anything. Inspect everything."
                description="Multiplexed Rust tunneling for local HTTP, WebSockets, SSE, TCP, and MCP servers with a native Desktop Workbench, live breakpoints, offline webhook inbox, and self-hostable edge."
                path="/"
                appHost={appHost}
                jsonLd={{
                    '@context': 'https://schema.org',
                    '@type': 'SoftwareApplication',
                    name: 'Telpora',
                    applicationCategory: 'DeveloperApplication',
                    operatingSystem: 'macOS, Windows, Linux',
                    softwareVersion: appVersion,
                    license: 'https://fsl.software/',
                }}
            />

            {/* 1. Choreographed Hero + Live Signal Canvas + Official Brand Marquee + 3D Scroll Triptych */}
            <section className="telpora-hero-ambient relative overflow-x-clip pt-14 pb-20 sm:pt-22 sm:pb-28">
                <HeroSignalCanvas />

                <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mx-auto max-w-4xl text-center">
                        <h1 className="text-5xl font-semibold tracking-[-0.04em] text-foreground sm:text-7xl sm:leading-[1.03]">
                            <HeroMaskLine delay={0}>Expose anything.</HeroMaskLine>
                            <HeroMaskLine delay={0.09} className="font-light text-muted-foreground">
                                Inspect everything.
                            </HeroMaskLine>
                        </h1>

                        <HeroSettle delay={0.22}>
                            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                                Multiplexed Rust tunneling for local HTTP, WebSockets, SSE, TCP, and MCP servers —
                                paired with a native Desktop Workbench, live breakpoints, and offline webhook capture.
                            </p>
                        </HeroSettle>

                        <HeroSettle delay={0.3}>
                            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
                                <Button size="lg" nativeButton={false} render={<Link href="/download" />}>
                                    <Download className="size-4" />
                                    Download Telpora
                                </Button>
                                <Link
                                    href="/docs/getting-started/quickstart"
                                    className="group inline-flex items-center gap-1.5 px-2 py-2 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                                >
                                    Read the docs
                                    <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-1" />
                                </Link>
                            </div>

                            <p className="mt-4 font-mono text-xs text-muted-foreground">
                                FSL-1.1-Apache-2.0 · macOS, Windows, Linux · v{appVersion}
                            </p>
                        </HeroSettle>
                    </div>

                    {/* Smooth Edge-Faded Marquee with Official Brand Marks */}
                    <div className="mt-14 border-y border-border/60 py-2">
                        <BrandMarquee />
                    </div>

                    {/* Layered 3-Panel Hero Triptych with Live Interactive Workbench Sandbox */}
                    <HeroTriptych tunnelDomain={tunnelDomain} />
                </div>
            </section>

            {/* 2. Architectural Rolling Odometer Metric Strip */}
            <MetricStrip />

            {/* 3. Full-Bleed Obsidian Band — Spotlight Living Bento Visuals & Animated Yamux Diagram */}
            <section className="bg-[#0a0a0a] py-22 text-white sm:py-30 dark:border-y dark:border-border dark:bg-[#0d0d0d]">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mb-12 max-w-2xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-white/45">
                            One Engine, Three Surfaces
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-5xl sm:leading-[1.08]">
                            Tunnels, inspection, and security.
                            <span className="block font-light text-white/50">Built live into one Rust binary.</span>
                        </h2>
                    </div>

                    <LivingBentoGrid />
                </div>
            </section>

            {/* 4. Sticky 4-Chapter Interactive Scroll Storytelling & Policy Packet Gauntlet */}
            <section className="py-22 sm:py-30">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-2xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                            How it works
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                            From localhost to live HTTPS,
                            <span className="block font-light text-muted-foreground">on your terms.</span>
                        </h2>
                    </div>

                    <PinnedChapters tunnelDomain={tunnelDomain} />
                </div>
            </section>

            {/* 5. Scroll-Lit Editorial Type Statement Moment */}
            <WordHighlightStatement
                eyebrow="Local-First Philosophy"
                statement="Your local traffic belongs on your machine. Multiplexed tunnels, live breakpoints, replay diffs, and secret-redacted MCP inspection — compiled into one native Rust binary you can self-host anywhere."
            />

            {/* 6. Global Multi-Region Edge Map + Zero-Downtime Drain Simulator + 3 Deployment Models */}
            <section className="border-t border-border py-22 sm:py-30">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-2xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                            Global Edge &amp; Deployment
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                            Cloud when you want speed.
                            <span className="block font-light text-muted-foreground">
                                Self-hosted when you need control.
                            </span>
                        </h2>
                    </div>

                    {/* Interactive Dot-Matrix Multi-Region Edge Network Map + SIGTERM Drain */}
                    <div className="mt-12">
                        <EdgeNetworkMap tunnelDomain={tunnelDomain} />
                    </div>

                    <div className="mt-6 grid gap-5 lg:grid-cols-3">
                        <SpotlightCard tone="surface" className="m-card-lift rounded-3xl border border-border bg-card">
                            <Link href="/pricing" className="group flex h-full flex-col justify-between p-8">
                                <div>
                                    <div className="flex items-start justify-between gap-4">
                                        <CloudMeshEmblem />
                                        <p className="font-mono text-xs text-muted-foreground">01</p>
                                    </div>
                                    <h3 className="mt-6 text-xl font-semibold text-foreground">Telpora Cloud</h3>
                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        Sign in with device flow, claim reserved subdomains, attach custom domains with
                                        automatic TLS, and queue offline webhooks with zero infrastructure setup.
                                    </p>
                                </div>
                                <span className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    See plans &amp; quotas
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            </Link>
                        </SpotlightCard>

                        <SpotlightCard
                            tone="obsidian"
                            className="m-card-lift rounded-3xl bg-[#101010] text-white dark:border dark:border-foreground/20 dark:bg-card dark:text-foreground"
                        >
                            <Link
                                href="/docs/self-hosting/deployment"
                                className="group flex h-full flex-col justify-between p-8"
                            >
                                <div>
                                    <div className="flex items-start justify-between gap-4">
                                        <SelfHostedEdgeEmblem />
                                        <p className="font-mono text-xs text-white/50 dark:text-muted-foreground">02</p>
                                    </div>
                                    <h3 className="mt-6 text-xl font-semibold">Self-Hosted Rust Edge</h3>
                                    <p className="mt-3 text-sm leading-relaxed text-white/70 dark:text-muted-foreground">
                                        Run a single-node binary with embedded edge on any VPS, or scale standalone{' '}
                                        <code className="font-mono text-xs">telpora-edge</code> nodes across regions
                                        with automatic wildcard TLS.
                                    </p>
                                </div>
                                <span className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-[#c4e58a] dark:text-foreground">
                                    Read deployment runbook
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            </Link>
                        </SpotlightCard>

                        <SpotlightCard tone="surface" className="m-card-lift rounded-3xl border border-border bg-card">
                            <Link href="/docs/ai/mcp-server" className="group flex h-full flex-col justify-between p-8">
                                <div>
                                    <div className="flex items-start justify-between gap-4">
                                        <LocalDaemonMcpEmblem />
                                        <p className="font-mono text-xs text-muted-foreground">03</p>
                                    </div>
                                    <h3 className="mt-6 text-xl font-semibold text-foreground">
                                        Local Daemon &amp; MCP
                                    </h3>
                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        The unified <code className="font-mono text-xs text-foreground">telporad</code>{' '}
                                        daemon shares state across CLI, Desktop App, Local Inspector, and your AI coding
                                        agents — keeping traffic bodies strictly on localhost.
                                    </p>
                                </div>
                                <span className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    Configure MCP tools
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            </Link>
                        </SpotlightCard>
                    </div>
                </div>
            </section>

            {/* 7. 14 Built-In Decoders & Runtimes with Official Brand Marks + Spotlight Cards */}
            <section className="border-t border-border py-22 sm:py-30">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid gap-10 lg:grid-cols-12">
                        <div className="space-y-5 lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
                            <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                Protocol Intelligence
                            </p>
                            <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                14 built-in decoders.
                                <span className="block font-light text-muted-foreground">Extendable with TOML.</span>
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Every webhook and AI stream decodes structured summaries automatically. Drop any
                                declarative TOML file into{' '}
                                <code className="font-mono text-xs text-foreground">~/.config/telpora/decoders/</code>{' '}
                                to decode internal services.
                            </p>
                            <Link
                                href="/docs/inspector/webhook-decoders"
                                className="group inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                            >
                                Write custom TOML decoders
                                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                            </Link>
                        </div>

                        <div className="space-y-5 lg:col-span-8">
                            <div className="flex flex-wrap gap-1.5">
                                {(
                                    [
                                        ['all', 'All (18)'],
                                        ['webhooks', 'Webhooks (9)'],
                                        ['ai', 'AI & Agents (5)'],
                                        ['runtimes', 'Local Runtimes (4)'],
                                    ] as Array<[CatalogCategory, string]>
                                ).map(([key, label]) => {
                                    const active = catalogFilter === key;
                                    return (
                                        <button
                                            key={key}
                                            type="button"
                                            onClick={() => setCatalogFilter(key)}
                                            className={`relative rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                                active
                                                    ? 'text-primary-foreground'
                                                    : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                                            }`}
                                        >
                                            {active ? (
                                                <motion.span
                                                    layoutId="catalog-filter-pill"
                                                    transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                                                    className="absolute inset-0 rounded-full bg-primary"
                                                />
                                            ) : null}
                                            <span className="relative z-10">{label}</span>
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                {filteredCatalog.map((item) => {
                                    const FallbackIcon = item.fallbackIcon;
                                    return (
                                        <SpotlightCard
                                            key={item.name}
                                            tone="surface"
                                            className="rounded-2xl border border-border bg-card p-4"
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background">
                                                    {item.icon ? (
                                                        <BrandIcon
                                                            name={item.icon}
                                                            alt={item.name}
                                                            className="size-4.5"
                                                        />
                                                    ) : FallbackIcon ? (
                                                        <FallbackIcon className="size-4 text-foreground" />
                                                    ) : null}
                                                </div>
                                                <p className="text-sm font-semibold text-foreground">{item.name}</p>
                                            </div>
                                            <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                                                {item.detail}
                                            </p>
                                        </SpotlightCard>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 8. Native Menu Bar Tray Showcase */}
            <section className="border-t border-border py-22 sm:py-30">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid items-center gap-12 lg:grid-cols-12">
                        <div className="space-y-5 lg:col-span-6">
                            <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                Desktop Workbench &amp; Tray
                            </p>
                            <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                                One click from your menu bar.
                                <span className="block font-light text-muted-foreground">
                                    Synced with every terminal session.
                                </span>
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                                Start a tunnel in your terminal and watch it appear live in the native Tauri Desktop App
                                — or drag any build folder onto the Menu Bar Tray to publish a temporary preview with QR
                                code sharing.
                            </p>
                            <div className="flex flex-wrap items-center gap-4 pt-1">
                                <Button size="lg" nativeButton={false} render={<Link href="/download" />}>
                                    <Download className="size-4" />
                                    Get Desktop App
                                </Button>
                                <Link
                                    href="/docs/desktop/workbench"
                                    className="group inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                                >
                                    Desktop guide
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </Link>
                            </div>
                        </div>

                        <div className="lg:col-span-6">
                            <div className="telpora-hero-ambient relative overflow-hidden rounded-3xl border border-border bg-card/50 p-8 sm:p-12">
                                <TrayReplica tunnelDomain={tunnelDomain} />
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 9. Comparison Summary Table */}
            <section className="border-t border-border py-22 sm:py-30">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                        <div className="max-w-2xl">
                            <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                Side by side
                            </p>
                            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                                Where Telpora is
                                <span className="block font-light text-muted-foreground">genuinely different.</span>
                            </h2>
                        </div>
                        <Link
                            href="/compare"
                            className="group inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                        >
                            Read detailed comparisons
                            <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                        </Link>
                    </div>

                    <div className="mt-10 overflow-x-auto rounded-3xl border border-border bg-card">
                        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                            <thead>
                                <tr className="border-b border-border text-xs">
                                    <th className="px-5 py-4 font-medium text-muted-foreground">Capability</th>
                                    <th className="bg-muted/55 px-5 py-4 text-center font-semibold text-foreground">
                                        Telpora
                                    </th>
                                    <th className="px-5 py-4 text-center font-medium text-muted-foreground">ngrok</th>
                                    <th className="px-5 py-4 text-center font-medium text-muted-foreground">
                                        Cloudflare Tunnel
                                    </th>
                                    <th className="px-5 py-4 text-center font-medium text-muted-foreground">Expose</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/70">
                                {HOME_COMPARE_ROWS.map((row) => (
                                    <tr key={row.feature} className="transition-colors hover:bg-muted/25">
                                        <td className="px-5 py-4 text-sm font-medium text-foreground">{row.feature}</td>
                                        <td className="bg-muted/35 px-5 py-4 text-center font-medium text-foreground">
                                            {renderCompareCell(row.telpora)}
                                        </td>
                                        <td className="px-5 py-4 text-center">{renderCompareCell(row.ngrok)}</td>
                                        <td className="px-5 py-4 text-center">{renderCompareCell(row.cloudflare)}</td>
                                        <td className="px-5 py-4 text-center">{renderCompareCell(row.expose)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* 10. Source-Available & Architecture Spec Strip */}
            <section className="border-t border-border py-22 sm:py-30">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid items-start gap-10 lg:grid-cols-12">
                        <div className="space-y-6 lg:col-span-5">
                            <div>
                                <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                                    Source-Available
                                </p>
                                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                    Yours to inspect,
                                    <span className="block font-light text-muted-foreground">run, and self-host.</span>
                                </h2>
                            </div>

                            <SpotlightCard
                                tone="obsidian"
                                className="rounded-3xl bg-[#101010] p-7 text-white dark:border dark:border-border dark:bg-card dark:text-foreground"
                            >
                                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/50 dark:text-muted-foreground">
                                    Licensed Under
                                </p>
                                <p className="mt-2 font-mono text-2xl font-semibold">FSL-1.1-Apache-2.0</p>
                                <p className="mt-3 text-xs leading-relaxed text-white/70 dark:text-muted-foreground">
                                    Read every line of the Rust control plane, edge router, CLI, and Desktop app.
                                    Self-host freely for your team; each release converts permanently to Apache 2.0
                                    after two years.
                                </p>
                                <Link
                                    href="/license"
                                    className="group mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-[#c4e58a] dark:text-foreground"
                                >
                                    License summary
                                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
                                </Link>
                            </SpotlightCard>
                        </div>

                        <div className="divide-y divide-border lg:col-span-7">
                            {[
                                {
                                    label: 'WIRE PROTOCOL',
                                    value: `Telpora Binary v${protocolVersion} (Yamux over WSS)`,
                                    detail: 'Single outbound TLS connection per daemon, zero inbound firewall rules.',
                                },
                                {
                                    label: 'COOKIE ISOLATION',
                                    value: `${appHost} / *.${tunnelDomain}`,
                                    detail: 'Control plane session cookies never cross onto public tunnel subdomains.',
                                },
                                {
                                    label: 'LOCAL PRIVACY',
                                    value: 'Inspector stays 100% on 127.0.0.1:4040',
                                    detail: 'Request and response bodies stay in local memory unless Cloud Webhook Inbox is enabled.',
                                },
                                {
                                    label: 'DISTRIBUTION',
                                    value: 'Homebrew Tap, Static Binaries & Prebuilt Docker',
                                    detail: 'Verified with deterministic SHA256SUMS.txt on every GitHub Release.',
                                },
                            ].map((spec) => (
                                <div key={spec.label} className="grid gap-2 py-5 sm:grid-cols-12">
                                    <p className="font-mono text-xs text-muted-foreground sm:col-span-4">
                                        {spec.label}
                                    </p>
                                    <div className="sm:col-span-8">
                                        <p className="text-sm font-semibold text-foreground">{spec.value}</p>
                                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                            {spec.detail}
                                        </p>
                                    </div>
                                </div>
                            ))}

                            <div className="flex flex-wrap items-center gap-4 pt-7">
                                <Button size="lg" nativeButton={false} render={<Link href="/register" />}>
                                    <Terminal className="size-4" />
                                    Create Free Account
                                </Button>
                                <Button
                                    variant="outline"
                                    size="lg"
                                    nativeButton={false}
                                    render={<Link href="/security" />}
                                >
                                    <Globe className="size-4" />
                                    Inspect Security Model
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
