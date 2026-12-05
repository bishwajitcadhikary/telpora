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
import { BrandMarquee, HeroMaskLine, HeroSettle } from '@/components/marketing/motion-primitives';
import { QuickInstallBar } from '@/components/marketing/quick-install-bar';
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
        cloudflare: false,
        expose: 'PHP server',
    },
];

function renderCompareCell(value: boolean | string, emphasize = false) {
    if (value === true) return <Check className="mx-auto size-4 text-success" aria-label="Supported" />;
    if (value === false) return <Minus className="mx-auto size-4 text-muted-foreground/45" aria-label="Not included" />;
    return (
        <span className={`text-xs ${emphasize ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
            {value}
        </span>
    );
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

    const cookieIsolationDisplay =
        appHost === tunnelDomain ? `Split hosts enforced (${appHost} ≠ *.tunnels)` : `${appHost} / *.${tunnelDomain}`;

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Telpora — Rust localhost tunnels with live traffic inspection"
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

            {/* 1. Focused Hero + Instant Quick-Install + Full Workbench Preview + Brand Marquee */}
            <section className="telpora-hero-ambient relative overflow-x-clip pt-10 pb-14 sm:pt-14 sm:pb-20">
                <HeroSignalCanvas />

                <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mx-auto max-w-4xl text-center">
                        <h1 className="text-4xl font-semibold tracking-[-0.04em] text-foreground sm:text-6xl sm:leading-[1.04]">
                            <HeroMaskLine delay={0}>Rust localhost tunnels with live traffic inspection.</HeroMaskLine>
                        </h1>

                        <HeroSettle delay={0.06}>
                            <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                                Expose local HTTP, WebSockets, SSE, TCP, and MCP servers over one multiplexed TLS socket
                                — inspect payloads, pause on breakpoints, and capture offline webhooks.
                            </p>

                            <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
                                <Button size="lg" nativeButton={false} render={<Link href="/download" />}>
                                    <Download className="size-4" />
                                    Download Telpora
                                </Button>
                                <Link
                                    href="/docs/getting-started/quickstart"
                                    className="group inline-flex items-center gap-1.5 px-2 py-2 text-sm font-medium text-foreground transition-opacity hover:opacity-75"
                                >
                                    Read Quickstart
                                    <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-1" />
                                </Link>
                            </div>

                            <QuickInstallBar />

                            <p className="mt-3 font-mono text-xs text-muted-foreground">
                                FSL-1.1-Apache-2.0 · macOS, Windows, Linux · v{appVersion}
                            </p>
                        </HeroSettle>
                    </div>

                    {/* Centered Interactive Desktop Workbench Replica */}
                    <HeroTriptych tunnelDomain={tunnelDomain} />

                    {/* Official Ecosystem Marquee Docked Below Product Frame */}
                    <div className="mt-10 border-t border-border/60 pt-2">
                        <BrandMarquee />
                    </div>
                </div>
            </section>

            {/* 2. Symmetrical 4-Column Metric Strip */}
            <MetricStrip />

            {/* 3. Full-Bleed Obsidian Band — Core Architecture & Interactive Capabilities */}
            <section className="bg-[#0a0a0a] py-20 text-white sm:py-26 dark:border-y dark:border-border dark:bg-[#0d0d0d]">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mb-10 max-w-2xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-[#c4e58a]">
                            One Engine, Three Surfaces
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-5xl sm:leading-[1.08]">
                            Tunnels, inspection, and replay in one Rust binary.
                        </h2>
                    </div>

                    <LivingBentoGrid />
                </div>
            </section>

            {/* 4. Interactive Deep-Dive Chapters (CLI, Canonical Edge Pipeline, Secret-Redacted MCP) */}
            <section className="py-20 sm:py-26">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-2xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-moss">How it works</p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                            From localhost to live HTTPS with edge verification.
                        </h2>
                    </div>

                    <PinnedChapters tunnelDomain={tunnelDomain} />
                </div>
            </section>

            {/* 5. Global Edge Simulation + 3 Deployment Models */}
            <section className="border-t border-border py-20 sm:py-26">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-2xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-moss">
                            Global Edge &amp; Deployment
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                            Run on Telpora Cloud or self-host the entire stack.
                        </h2>
                    </div>

                    <div className="mt-10">
                        <EdgeNetworkMap tunnelDomain={tunnelDomain} />
                    </div>

                    <div className="mt-6 grid gap-5 lg:grid-cols-3">
                        <SpotlightCard tone="surface" className="m-card-lift rounded-2xl border border-border bg-card">
                            <Link href="/pricing" className="group flex h-full flex-col justify-between p-7">
                                <div>
                                    <div className="flex items-start justify-between gap-4">
                                        <CloudMeshEmblem />
                                        <p className="font-mono text-xs text-muted-foreground">01</p>
                                    </div>
                                    <h3 className="mt-5 text-xl font-semibold text-foreground">Telpora Cloud</h3>
                                    <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                                        Sign in with device flow, claim reserved subdomains, attach custom domains with
                                        automatic TLS, and queue offline webhooks with zero infrastructure setup.
                                    </p>
                                </div>
                                <span className="mt-7 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    See plans &amp; quotas
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            </Link>
                        </SpotlightCard>

                        <SpotlightCard
                            tone="obsidian"
                            className="m-card-lift rounded-2xl bg-[#101010] text-white dark:border dark:border-foreground/20 dark:bg-card dark:text-foreground"
                        >
                            <Link
                                href="/docs/self-hosting/deployment"
                                className="group flex h-full flex-col justify-between p-7"
                            >
                                <div>
                                    <div className="flex items-start justify-between gap-4">
                                        <SelfHostedEdgeEmblem />
                                        <p className="font-mono text-xs text-white/60 dark:text-muted-foreground">02</p>
                                    </div>
                                    <h3 className="mt-5 text-xl font-semibold">Self-Hosted Rust Edge</h3>
                                    <p className="mt-2.5 text-sm leading-relaxed text-white/75 dark:text-muted-foreground">
                                        Run a single-node binary with embedded edge on any VPS, or scale standalone{' '}
                                        <code className="font-mono text-xs">telpora-edge</code> nodes across regions
                                        with automatic wildcard TLS.
                                    </p>
                                </div>
                                <span className="mt-7 inline-flex items-center gap-1.5 text-sm font-medium text-[#c4e58a] dark:text-foreground">
                                    Read deployment runbook
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            </Link>
                        </SpotlightCard>

                        <SpotlightCard tone="surface" className="m-card-lift rounded-2xl border border-border bg-card">
                            <Link href="/docs/ai/mcp-server" className="group flex h-full flex-col justify-between p-7">
                                <div>
                                    <div className="flex items-start justify-between gap-4">
                                        <LocalDaemonMcpEmblem />
                                        <p className="font-mono text-xs text-muted-foreground">03</p>
                                    </div>
                                    <h3 className="mt-5 text-xl font-semibold text-foreground">
                                        Local Daemon &amp; MCP
                                    </h3>
                                    <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                                        The unified <code className="font-mono text-xs text-foreground">telporad</code>{' '}
                                        daemon shares state across CLI, Desktop App, Local Inspector, and your AI coding
                                        agents — keeping traffic bodies strictly on localhost.
                                    </p>
                                </div>
                                <span className="mt-7 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    Configure MCP tools
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            </Link>
                        </SpotlightCard>
                    </div>
                </div>
            </section>

            {/* 6. 14 Built-In Decoders & Native Menu Bar Tray */}
            <section className="border-t border-border py-20 sm:py-26">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid gap-10 lg:grid-cols-12">
                        <div className="space-y-5 lg:sticky lg:top-24 lg:col-span-4 lg:self-start">
                            <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-moss">
                                Protocol Intelligence
                            </p>
                            <h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                14 built-in decoders, extendable with TOML.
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
                            <div
                                role="tablist"
                                aria-label="Filter protocol decoders"
                                className="flex flex-wrap gap-1.5"
                            >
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
                                            role="tab"
                                            aria-selected={active}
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

                    {/* Menu Bar Tray Spotlight Strip */}
                    <div className="mt-16 grid items-center gap-10 rounded-2xl border border-border bg-card p-6 sm:p-10 lg:grid-cols-12">
                        <div className="space-y-4 lg:col-span-6">
                            <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-moss">
                                Desktop Workbench &amp; Tray
                            </p>
                            <h3 className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl sm:leading-[1.1]">
                                One click from your menu bar, synced with every terminal session.
                            </h3>
                            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                                Start a tunnel in your terminal and watch it appear live in the native Tauri Desktop App
                                — or drag any build folder onto the Menu Bar Tray to publish a temporary preview with QR
                                code sharing.
                            </p>
                            <div className="flex flex-wrap items-center gap-4 pt-1">
                                <Button size="lg" nativeButton={false} render={<Link href="/download" />}>
                                    <Download className="size-4" />
                                    Download Telpora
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
                            <div className="telpora-hero-ambient relative overflow-hidden rounded-2xl border border-border bg-background/60 p-6 sm:p-8">
                                <TrayReplica tunnelDomain={tunnelDomain} />
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* 7. Side-by-Side Comparison + Source-Available Architecture Specs & Final CTA */}
            <section className="border-t border-border py-20 sm:py-26">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                        <div className="max-w-2xl">
                            <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-moss">Side by side</p>
                            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                                Built for debugging depth, not just port forwarding.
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

                    <div className="mt-10 overflow-x-auto rounded-2xl border border-border bg-card">
                        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                            <thead>
                                <tr className="border-b border-border text-xs">
                                    <th className="px-5 py-4 font-medium text-muted-foreground">Capability</th>
                                    <th className="bg-brand-accent-soft px-5 py-4 text-center font-semibold text-foreground">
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
                                        <td className="bg-brand-accent-soft/45 px-5 py-4 text-center font-medium text-foreground">
                                            {renderCompareCell(row.telpora, true)}
                                        </td>
                                        <td className="px-5 py-4 text-center">{renderCompareCell(row.ngrok)}</td>
                                        <td className="px-5 py-4 text-center">{renderCompareCell(row.cloudflare)}</td>
                                        <td className="px-5 py-4 text-center">{renderCompareCell(row.expose)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Source-Available Spec Strip & Closing Action */}
                    <div className="mt-12 grid items-stretch gap-6 lg:grid-cols-12">
                        <SpotlightCard
                            tone="obsidian"
                            className="flex flex-col justify-between rounded-2xl bg-[#101010] p-7 text-white lg:col-span-5 dark:border dark:border-border dark:bg-card dark:text-foreground"
                        >
                            <div>
                                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-white/60 dark:text-muted-foreground">
                                    Source-Available License
                                </p>
                                <p className="mt-2 font-mono text-2xl font-semibold">FSL-1.1-Apache-2.0</p>
                                <p className="mt-3 text-xs leading-relaxed text-white/75 dark:text-muted-foreground">
                                    Read every line of the Rust control plane, edge router, CLI, and Desktop app.
                                    Self-host freely for your team; each release converts permanently to Apache 2.0
                                    after two years.
                                </p>
                            </div>
                            <Link
                                href="/license"
                                className="group mt-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#c4e58a] dark:text-foreground"
                            >
                                License summary
                                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
                            </Link>
                        </SpotlightCard>

                        <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-7 lg:col-span-7">
                            <div className="grid gap-4 sm:grid-cols-2">
                                {[
                                    {
                                        label: 'WIRE PROTOCOL',
                                        value: `Binary v${protocolVersion} (Yamux over WSS)`,
                                    },
                                    {
                                        label: 'COOKIE ISOLATION',
                                        value: cookieIsolationDisplay,
                                    },
                                    {
                                        label: 'LOCAL PRIVACY',
                                        value: 'Inspector stays 100% on 127.0.0.1:4040',
                                    },
                                    {
                                        label: 'DISTRIBUTION',
                                        value: 'Homebrew, Static Binaries & Docker',
                                    },
                                ].map((spec) => (
                                    <div
                                        key={spec.label}
                                        className="rounded-xl border border-border/70 bg-background p-3.5"
                                    >
                                        <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                                            {spec.label}
                                        </p>
                                        <p className="mt-1 text-xs font-semibold text-foreground">{spec.value}</p>
                                    </div>
                                ))}
                            </div>

                            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border pt-6">
                                <Button size="lg" nativeButton={false} render={<Link href="/download" />}>
                                    <Download className="size-4" />
                                    Download Telpora
                                </Button>
                                <Button
                                    variant="outline"
                                    size="lg"
                                    nativeButton={false}
                                    render={<Link href="/register" />}
                                >
                                    <Terminal className="size-4" />
                                    Open Cloud
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="lg"
                                    nativeButton={false}
                                    render={<Link href="/security" />}
                                >
                                    <Globe className="size-4" />
                                    Security Model
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
