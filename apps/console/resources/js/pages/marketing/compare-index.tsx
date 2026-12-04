import { Link } from '@inertiajs/react';
import { ArrowRight, Check, Minus } from 'lucide-react';

import { BrandIcon } from '@/components/marketing/brand-icon';
import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { HeroMaskLine, HeroSettle } from '@/components/marketing/motion-primitives';
import { SeoHead } from '@/components/marketing/seo-head';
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

function renderValue(value: boolean | string) {
    if (value === true) return <Check className="mx-auto size-4 text-success" aria-label="Yes" />;
    if (value === false) return <Minus className="mx-auto size-4 text-muted-foreground/45" aria-label="No" />;
    return <span className="text-xs text-muted-foreground">{value}</span>;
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

            <section className="telpora-hero-ambient pt-14 pb-20 sm:pt-22 sm:pb-28">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-3xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                            Comparisons
                        </p>
                        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.035em] text-foreground sm:text-6xl sm:leading-[1.06]">
                            <HeroMaskLine delay={0}>How Telpora compares.</HeroMaskLine>
                            <HeroMaskLine delay={0.09} className="font-light text-muted-foreground">
                                Honest engineering trade-offs.
                            </HeroMaskLine>
                        </h1>
                        <HeroSettle delay={0.22}>
                            <p className="mt-5 text-base leading-relaxed text-muted-foreground">
                                Every tunneling tool optimizes for a different job. Here is where Telpora’s compiled
                                Rust engine, local debugging suite, AI/MCP tooling, and self-hostability stand out — and
                                where another tool may fit better.
                            </p>
                        </HeroSettle>
                    </div>

                    <div className="mt-12 overflow-x-auto rounded-2xl border border-border bg-card">
                        <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                            <thead>
                                <tr className="border-b border-border text-xs">
                                    <th className="px-5 py-4 font-medium text-muted-foreground">Capability</th>
                                    <th className="bg-muted/55 px-4 py-4 text-center font-semibold text-foreground">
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
                                    <tr key={row.capability}>
                                        <td className="px-5 py-3.5 text-sm font-medium text-foreground">
                                            <InlineRichText text={row.capability} />
                                        </td>
                                        <td className="bg-muted/35 px-4 py-3.5 text-center font-medium text-foreground">
                                            {renderValue(row.telpora)}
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
                            <Link
                                key={item.slug}
                                href={`/compare/${item.slug}`}
                                className="m-card-lift group flex flex-col justify-between rounded-3xl border border-border bg-card p-6"
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="font-mono text-xs text-muted-foreground">
                                            Telpora vs {item.name}
                                        </p>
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
                        ))}
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
