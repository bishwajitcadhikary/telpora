import { Link } from '@inertiajs/react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@telpora/ui/accordion';
import { Button } from '@telpora/ui/button';
import { ArrowRight, Check, Minus, Server, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { SpotlightCard } from '@/components/marketing/spotlight-card';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface PublicPlan {
    id: number;
    slug: string;
    name: string;
    description: string | null;
    is_default: boolean;
    max_concurrent_tunnels: number;
    max_reserved_subdomains: number;
    max_custom_domains: number;
    max_static_tcp_ports: number;
    monthly_bandwidth_bytes: number;
    max_session_minutes: number;
    cooldown_minutes: number;
    requests_per_minute: number;
    max_payload_bytes: number;
    allow_custom_subdomains: boolean;
    allow_tcp: boolean;
    allow_webhook_inbox: boolean;
    inbox_retention_hours: number;
    skip_interstitial: boolean;
}

interface PricingPageProps {
    appHost: string;
    appVersion: string;
    plans: PublicPlan[];
}

type DeploymentTab = 'cloud' | 'self-hosted';

function formatLimit(value: number, suffix = ''): string {
    if (value <= 0) return 'Unlimited';
    return `${value.toLocaleString()}${suffix}`;
}

function formatBandwidth(bytes: number): string {
    if (bytes <= 0) return 'Unlimited';
    const gib = bytes / (1024 * 1024 * 1024);
    if (gib >= 1) return `${Math.round(gib)} GiB / mo`;
    const mib = bytes / (1024 * 1024);
    return `${Math.round(mib)} MiB / mo`;
}

function formatPayload(bytes: number): string {
    if (bytes <= 0) return 'Unlimited';
    const mib = bytes / (1024 * 1024);
    return `${Math.round(mib)} MiB`;
}

function sanitizePlanDescription(plan: PublicPlan): string | null {
    if (plan.slug === 'free') {
        if (!plan.description || plan.description.includes('anti-phishing interstitial')) {
            return 'Personal HTTPS, WebSocket, and SSE tunnels with local inspection and breakpoints.';
        }
    }
    if (plan.slug === 'custom') {
        if (!plan.description || plan.description.includes('Admin-assigned')) {
            return 'Dedicated edge quotas, extended webhook retention, and priority engineering support.';
        }
    }
    return plan.description;
}

function formatPriceHeader(slug: string): {
    price: string;
    priceUnit?: string;
    badge?: string;
    note: string;
    ctaLabel: string;
    ctaHref: string;
} {
    if (slug === 'free') {
        return {
            price: '$0',
            priceUnit: '/ mo',
            note: 'Free forever · no credit card required',
            ctaLabel: 'Start Free',
            ctaHref: '/register',
        };
    }
    if (slug === 'pro') {
        return {
            price: '$12',
            priceUnit: '/ mo',
            badge: 'Free during Alpha',
            note: 'No card required during public alpha',
            ctaLabel: 'Start Pro Early Access',
            ctaHref: '/register',
        };
    }
    return {
        price: 'Custom',
        note: 'Custom workspace overrides & dedicated regions',
        ctaLabel: 'Contact Engineering',
        ctaHref: '/support',
    };
}

const PRICING_FAQ = [
    {
        q: 'Does self-hosting Telpora require a paid license?',
        a: 'No. Telpora is source-available under FSL-1.1-Apache-2.0. You can deploy the full Control Plane, Edge Router, CLI, and Desktop app on your own infrastructure for personal or internal team use at zero license cost.',
    },
    {
        q: 'Are Local Web Inspector, Breakpoints, Mocks, and MCP restricted to paid tiers?',
        a: 'Never. The Local Web Inspector (:4040), Desktop Workbench, side-by-side Diff, live Breakpoints, Local Mocks, 14 TOML decoders, 7 exporters, and the 18-tool local MCP server run 100% locally and are included on every plan, including Free.',
    },
    {
        q: 'How are the plan quotas enforced?',
        a: 'Every number in the comparison table below is pulled directly from Telpora’s live plan configuration and enforced consistently across the Control Plane and edge gateways.',
    },
    {
        q: 'What happens when public alpha ends?',
        a: 'Paid billing for Pro will be announced well in advance with clear migration notices. Your existing Free tier and self-hosted deployments stay free.',
    },
];

export default function PricingPage({ appHost, appVersion, plans }: PricingPageProps) {
    const [mode, setMode] = useState<DeploymentTab>('cloud');

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Pricing"
                description="Transparent Telpora Cloud plans backed directly by live workspace quotas — plus free self-hosting under FSL-1.1-Apache-2.0."
                path="/pricing"
                appHost={appHost}
            />

            <MarketingPageHero
                eyebrow="Pricing & Quotas"
                title="Simple cloud tiers, free to self-host."
                description="Local inspection, breakpoints, mocks, 14 decoders, Desktop Workbench, and MCP tools are included on every tier. Scale managed cloud quotas or run your own Rust edge."
                actions={
                    <div
                        role="tablist"
                        aria-label="Deployment pricing mode"
                        className="inline-flex rounded-full border border-border bg-card p-1 shadow-xs"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={mode === 'cloud'}
                            onClick={() => setMode('cloud')}
                            className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                                mode === 'cloud'
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Managed Cloud
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={mode === 'self-hosted'}
                            onClick={() => setMode('self-hosted')}
                            className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                                mode === 'self-hosted'
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Self-Hosted (FSL-1.1 · Free)
                        </button>
                    </div>
                }
            >
                {mode === 'cloud' ? (
                    <>
                        {/* Plan Cards */}
                        <div className="grid gap-5 lg:grid-cols-3">
                            {plans.map((plan) => {
                                const meta = formatPriceHeader(plan.slug);
                                const featured = plan.slug === 'pro';
                                const description = sanitizePlanDescription(plan);

                                return (
                                    <SpotlightCard
                                        key={plan.id}
                                        tone={featured ? 'obsidian' : 'surface'}
                                        className={`m-card-lift flex flex-col justify-between rounded-2xl p-7 ${
                                            featured
                                                ? 'bg-[#101010] text-white dark:border dark:border-foreground/25 dark:bg-card dark:text-foreground'
                                                : 'border border-border bg-card text-foreground'
                                        }`}
                                    >
                                        <div>
                                            <div className="flex items-center justify-between gap-2">
                                                <p
                                                    className={`text-xs font-medium uppercase tracking-wider ${
                                                        featured
                                                            ? 'text-white/65 dark:text-muted-foreground'
                                                            : 'text-muted-foreground'
                                                    }`}
                                                >
                                                    {plan.name}
                                                </p>
                                                {meta.badge ? (
                                                    <span className="rounded-full bg-[#c4e58a]/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#c4e58a]">
                                                        {meta.badge}
                                                    </span>
                                                ) : null}
                                            </div>
                                            <div className="mt-3 flex items-baseline gap-1.5">
                                                <span className="text-4xl font-semibold tracking-tight">
                                                    {meta.price}
                                                </span>
                                                {meta.priceUnit ? (
                                                    <span
                                                        className={`text-sm ${
                                                            featured
                                                                ? 'text-white/65 dark:text-muted-foreground'
                                                                : 'text-muted-foreground'
                                                        }`}
                                                    >
                                                        {meta.priceUnit}
                                                    </span>
                                                ) : null}
                                            </div>
                                            <p
                                                className={`mt-1.5 text-xs ${
                                                    featured
                                                        ? 'text-white/70 dark:text-muted-foreground'
                                                        : 'text-muted-foreground'
                                                }`}
                                            >
                                                {meta.note}
                                            </p>
                                            {description ? (
                                                <p
                                                    className={`mt-4 text-sm leading-relaxed ${
                                                        featured
                                                            ? 'text-white/80 dark:text-muted-foreground'
                                                            : 'text-muted-foreground'
                                                    }`}
                                                >
                                                    {description}
                                                </p>
                                            ) : null}

                                            <ul className="mt-6 space-y-2.5 border-t border-current/12 pt-5 text-sm">
                                                <li className="flex items-center justify-between gap-2">
                                                    <span className="opacity-75">Concurrent tunnels</span>
                                                    <span className="font-mono font-medium">
                                                        {formatLimit(plan.max_concurrent_tunnels)}
                                                    </span>
                                                </li>
                                                <li className="flex items-center justify-between gap-2">
                                                    <span className="opacity-75">Reserved subdomains</span>
                                                    <span className="font-mono font-medium">
                                                        {plan.max_reserved_subdomains}
                                                    </span>
                                                </li>
                                                <li className="flex items-center justify-between gap-2">
                                                    <span className="opacity-75">Custom domains</span>
                                                    <span className="font-mono font-medium">
                                                        {plan.max_custom_domains === 0 ? '—' : plan.max_custom_domains}
                                                    </span>
                                                </li>
                                                <li className="flex items-center justify-between gap-2">
                                                    <span className="opacity-75">Static TCP ports</span>
                                                    <span className="font-mono font-medium">
                                                        {plan.max_static_tcp_ports === 0
                                                            ? '—'
                                                            : plan.max_static_tcp_ports}
                                                    </span>
                                                </li>
                                                <li className="flex items-center justify-between gap-2">
                                                    <span className="opacity-75">Monthly bandwidth</span>
                                                    <span className="font-mono font-medium">
                                                        {formatBandwidth(plan.monthly_bandwidth_bytes)}
                                                    </span>
                                                </li>
                                            </ul>
                                        </div>

                                        <div className="mt-8">
                                            <Button
                                                variant={featured ? 'lime' : 'outline'}
                                                size="lg"
                                                className="w-full"
                                                nativeButton={false}
                                                render={<Link href={meta.ctaHref} />}
                                            >
                                                {meta.ctaLabel}
                                                <ArrowRight className="size-4" />
                                            </Button>
                                        </div>
                                    </SpotlightCard>
                                );
                            })}
                        </div>

                        {/* Full Live-DB Technical Quota Matrix */}
                        <div className="mt-16">
                            <h2 className="text-xl font-semibold tracking-tight text-foreground">
                                Complete quota &amp; capability breakdown
                            </h2>
                            <div className="mt-6 overflow-x-auto rounded-2xl border border-border bg-card">
                                <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs">
                                            <th className="px-5 py-4 font-medium text-muted-foreground">
                                                Quota / Feature
                                            </th>
                                            {plans.map((plan) => (
                                                <th
                                                    key={plan.id}
                                                    className={`px-5 py-4 text-center font-semibold text-foreground ${
                                                        plan.slug === 'pro' ? 'bg-brand-accent-soft' : ''
                                                    }`}
                                                >
                                                    {plan.name}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/70">
                                        {[
                                            {
                                                label: 'Concurrent tunnels',
                                                render: (p: PublicPlan) => formatLimit(p.max_concurrent_tunnels),
                                            },
                                            {
                                                label: 'Reserved subdomains',
                                                render: (p: PublicPlan) => String(p.max_reserved_subdomains),
                                            },
                                            {
                                                label: 'Custom subdomains on CLI',
                                                render: (p: PublicPlan) => p.allow_custom_subdomains,
                                            },
                                            {
                                                label: 'Custom domains (Caddy TLS)',
                                                render: (p: PublicPlan) =>
                                                    p.max_custom_domains > 0 ? String(p.max_custom_domains) : false,
                                            },
                                            {
                                                label: 'Raw TCP & static ports',
                                                render: (p: PublicPlan) =>
                                                    p.allow_tcp ? `${p.max_static_tcp_ports} static ports` : false,
                                            },
                                            {
                                                label: 'Monthly bandwidth',
                                                render: (p: PublicPlan) => formatBandwidth(p.monthly_bandwidth_bytes),
                                            },
                                            {
                                                label: 'Max session duration',
                                                render: (p: PublicPlan) =>
                                                    p.max_session_minutes <= 0
                                                        ? 'Unlimited'
                                                        : `${p.max_session_minutes} min (${p.cooldown_minutes}m cooldown)`,
                                            },
                                            {
                                                label: 'Rate limit ceiling',
                                                render: (p: PublicPlan) =>
                                                    formatLimit(p.requests_per_minute, ' req/min'),
                                            },
                                            {
                                                label: 'Max payload size',
                                                render: (p: PublicPlan) => formatPayload(p.max_payload_bytes),
                                            },
                                            {
                                                label: 'Cloud Webhook Inbox (Offline)',
                                                render: (p: PublicPlan) =>
                                                    p.allow_webhook_inbox
                                                        ? `${Math.round(p.inbox_retention_hours / 24)}d retention`
                                                        : false,
                                            },
                                            {
                                                label: 'Skip browser anti-phishing interstitial',
                                                render: (p: PublicPlan) => p.skip_interstitial,
                                            },
                                            {
                                                label: 'Local Inspector, Breakpoints, Mocks & MCP',
                                                render: () => true,
                                            },
                                        ].map((row) => (
                                            <tr key={row.label}>
                                                <td className="px-5 py-3.5 text-sm text-foreground">{row.label}</td>
                                                {plans.map((plan) => {
                                                    const val = row.render(plan);
                                                    return (
                                                        <td
                                                            key={plan.id}
                                                            className={`px-5 py-3.5 text-center text-xs ${
                                                                plan.slug === 'pro'
                                                                    ? 'bg-brand-accent-soft/45 font-medium'
                                                                    : ''
                                                            }`}
                                                        >
                                                            {val === true ? (
                                                                <Check className="mx-auto size-4 text-success" />
                                                            ) : val === false ? (
                                                                <Minus className="mx-auto size-4 text-muted-foreground/45" />
                                                            ) : (
                                                                <span className="font-mono text-foreground">{val}</span>
                                                            )}
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="space-y-8">
                        <div className="grid gap-6 lg:grid-cols-2">
                            <SpotlightCard tone="obsidian" className="rounded-2xl bg-[#101010] p-7 text-white">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-2 font-mono text-xs text-[#c4e58a]">
                                        <ShieldCheck className="size-4" />
                                        FSL-1.1-Apache-2.0
                                    </span>
                                    <span className="font-mono text-xs text-white/60">$0 forever</span>
                                </div>
                                <h2 className="mt-4 text-2xl font-semibold">Single-Node or Multi-Region Edge</h2>
                                <p className="mt-2.5 text-sm leading-relaxed text-white/75">
                                    Deploy the exact same Rust binaries (`telpora-console`, `telpora-edge`) on your own
                                    VPS, Kubernetes cluster, or private VPC with PostgreSQL, Redis, and Caddy On-Demand
                                    TLS.
                                </p>
                                <ul className="mt-6 space-y-2 border-t border-white/10 pt-5 text-sm text-white/85">
                                    <li className="flex items-center gap-2">
                                        <Check className="size-4 text-[#c4e58a]" />
                                        Unlimited tunnels, custom domains, and workspace seats
                                    </li>
                                    <li className="flex items-center gap-2">
                                        <Check className="size-4 text-[#c4e58a]" />
                                        Configure custom plan quotas directly in Admin UI
                                    </li>
                                    <li className="flex items-center gap-2">
                                        <Check className="size-4 text-[#c4e58a]" />
                                        Converts automatically to Apache 2.0 after 2 years
                                    </li>
                                </ul>
                                <div className="mt-7 flex flex-wrap gap-3">
                                    <Button
                                        variant="lime"
                                        size="lg"
                                        nativeButton={false}
                                        render={<Link href="/docs/self-hosting/deployment" />}
                                    >
                                        <Server className="size-4" />
                                        Read Self-Hosting Runbook
                                    </Button>
                                    <Button
                                        variant="outline"
                                        size="lg"
                                        className="border-white/20 text-white hover:bg-white/10"
                                        nativeButton={false}
                                        render={<Link href="/license" />}
                                    >
                                        License Details
                                    </Button>
                                </div>
                            </SpotlightCard>

                            <div className="flex flex-col justify-between rounded-2xl border border-border bg-card p-7">
                                <div className="space-y-4">
                                    <p className="font-mono text-xs uppercase tracking-wider text-brand-moss">
                                        1-Command Deployment
                                    </p>
                                    <h3 className="text-xl font-semibold text-foreground">
                                        Boot Console + Embedded Edge with Docker
                                    </h3>
                                    <p className="text-sm leading-relaxed text-muted-foreground">
                                        Prebuilt multi-arch server images are published on every GitHub release. Point
                                        your CLI and Desktop Workbench to your private domain:
                                    </p>
                                    <SiteCodeBlock
                                        title="Self-hosted quickstart"
                                        language="bash"
                                        code={`# Start Telpora Console + Embedded Edge + Postgres + Redis
docker compose -f infra/docker/docker-compose.yml up -d

# Authenticate local CLI against your self-hosted domain
telpora --control-url https://tunnels.internal.company.com login`}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* FAQ */}
                <div className="mt-16 max-w-3xl">
                    <h2 className="text-xl font-semibold tracking-tight text-foreground">Frequently asked questions</h2>
                    <Accordion className="mt-6 bg-card">
                        {PRICING_FAQ.map((item) => (
                            <AccordionItem key={item.q} value={item.q}>
                                <AccordionTrigger>{item.q}</AccordionTrigger>
                                <AccordionContent className="text-muted-foreground">{item.a}</AccordionContent>
                            </AccordionItem>
                        ))}
                    </Accordion>
                </div>
            </MarketingPageHero>
        </MarketingLayout>
    );
}
