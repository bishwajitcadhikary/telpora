import { Link } from '@inertiajs/react';
import { ArrowRight, Check, Minus } from 'lucide-react';

import { BrandIcon } from '@/components/marketing/brand-icon';
import { ClosingCtaBand } from '@/components/marketing/closing-cta-band';
import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
import { SeoHead } from '@/components/marketing/seo-head';
import { SpotlightCard } from '@/components/marketing/spotlight-card';
import { COMPETITORS } from '@/content/comparisons';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface CompareIndexProps {
    appHost: string;
    appVersion: string;
}

const MATRIX: Array<{
    capability: string;
    telpora: boolean | string;
    ngrok: boolean | string;
    cloudflare: boolean | string;
    expose: boolean | string;
    tailscale: boolean | string;
}> = [
    {
        capability: 'HTTP, WebSockets & SSE streaming',
        telpora: true,
        ngrok: true,
        cloudflare: true,
        expose: true,
        tailscale: true,
    },
    {
        capability: 'Concurrent raw TCP tunneling',
        telpora: true,
        ngrok: true,
        cloudflare: 'Via cloudflared',
        expose: false,
        tailscale: 'Tailnet only',
    },
    {
        capability: 'Local Web Inspector + Replay Diff',
        telpora: true,
        ngrok: 'Basic UI',
        cloudflare: false,
        expose: true,
        tailscale: false,
    },
    {
        capability: 'Live Breakpoints & Local Mocks',
        telpora: true,
        ngrok: false,
        cloudflare: false,
        expose: false,
        tailscale: false,
    },
    {
        capability: 'Cloud Webhook Inbox (Offline Capture)',
        telpora: true,
        ngrok: false,
        cloudflare: false,
        expose: false,
        tailscale: false,
    },
    {
        capability: '14 Built-in Webhook & AI/MCP Decoders',
        telpora: true,
        ngrok: false,
        cloudflare: false,
        expose: false,
        tailscale: false,
    },
    {
        capability: 'Native MCP Server (`telpora mcp`)',
        telpora: '18 tools · redacted',
        ngrok: false,
        cloudflare: false,
        expose: false,
        tailscale: false,
    },
    {
        capability: 'Native Desktop Workbench (macOS/Win/Linux)',
        telpora: true,
        ngrok: false,
        cloudflare: false,
        expose: 'macOS paid',
        tailscale: 'Tray only',
    },
    {
        capability: 'Custom Domains without DNS Lock-in',
        telpora: true,
        ngrok: 'Paid',
        cloudflare: 'CF DNS only',
        expose: 'Paid',
        tailscale: false,
    },
    {
        capability: 'Self-Hostable Control Plane & Edge',
        telpora: 'FSL-1.1-Apache-2.0',
        ngrok: false,
        cloudflare: false,
        expose: 'PHP server',
        tailscale: false,
    },
];

function renderValue(value: boolean | string, emphasize = false) {
    if (value === true) return <Check className="mx-auto size-4 text-success" aria-label="Yes" />;
    if (value === false) return <Minus className="mx-auto size-4 text-muted-foreground/45" aria-label="No" />;
    return (
        <span className={`text-xs ${emphasize ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
            {value}
        </span>
    );
}

export default function CompareIndexPage({ appHost, appVersion }: CompareIndexProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Compare Telpora"
                description="Factual engineering comparisons between Telpora and ngrok, Cloudflare Tunnel, Expose, and Tailscale Funnel."
                path="/compare"
                appHost={appHost}
            />

            <MarketingPageHero
                eyebrow="Comparisons"
                title="How Telpora compares."
                subtitle="Architectural trade-offs side by side."
                description="Every tunneling tool optimizes for a different job. Here is where Telpora’s compiled Rust engine, local debugging suite, AI/MCP tooling, and self-hostability stand out — and where another tool fits better."
            >
                <div className="overflow-x-auto rounded-2xl border border-border bg-card">
                    <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                        <thead>
                            <tr className="border-b border-border text-xs">
                                <th className="px-5 py-4 font-medium text-muted-foreground">Capability</th>
                                <th className="bg-brand-accent-soft px-4 py-4 text-center font-semibold text-foreground">
                                    Telpora
                                </th>
                                <th className="px-4 py-4 text-center font-medium text-muted-foreground">ngrok</th>
                                <th className="px-4 py-4 text-center font-medium text-muted-foreground">
                                    Cloudflare Tunnel
                                </th>
                                <th className="px-4 py-4 text-center font-medium text-muted-foreground">Expose</th>
                                <th className="px-4 py-4 text-center font-medium text-muted-foreground">
                                    Tailscale Funnel
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border/70">
                            {MATRIX.map((row) => (
                                <tr key={row.capability} className="transition-colors hover:bg-muted/20">
                                    <td className="px-5 py-3.5 text-sm font-medium text-foreground">
                                        <InlineRichText text={row.capability} />
                                    </td>
                                    <td className="bg-brand-accent-soft/45 px-4 py-3.5 text-center font-medium text-foreground">
                                        {renderValue(row.telpora, true)}
                                    </td>
                                    <td className="px-4 py-3.5 text-center">{renderValue(row.ngrok)}</td>
                                    <td className="px-4 py-3.5 text-center">{renderValue(row.cloudflare)}</td>
                                    <td className="px-4 py-3.5 text-center">{renderValue(row.expose)}</td>
                                    <td className="px-4 py-3.5 text-center">{renderValue(row.tailscale)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="mt-12 grid gap-4 sm:grid-cols-2">
                    {COMPETITORS.map((item) => (
                        <SpotlightCard
                            key={item.slug}
                            tone="surface"
                            className="m-card-lift rounded-2xl border border-border bg-card"
                        >
                            <Link
                                href={`/compare/${item.slug}`}
                                className="group flex h-full flex-col justify-between p-6"
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="font-mono text-xs text-brand-moss">Telpora vs {item.name}</p>
                                        {item.slug === 'cloudflare-tunnel' ? (
                                            <BrandIcon name="cloudflare" alt="Cloudflare" className="h-4 w-auto" />
                                        ) : item.slug === 'tailscale-funnel' ? (
                                            <BrandIcon name="tailscale" alt="Tailscale" className="size-4" />
                                        ) : null}
                                    </div>
                                    <h2 className="mt-2 text-xl font-semibold text-foreground">
                                        Telpora vs {item.name}
                                    </h2>
                                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.tagline}</p>
                                </div>
                                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    Read full comparison
                                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                                </span>
                            </Link>
                        </SpotlightCard>
                    ))}
                </div>
            </MarketingPageHero>

            <ClosingCtaBand />
        </MarketingLayout>
    );
}
