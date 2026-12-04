import { Link } from '@inertiajs/react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@telpora/ui/accordion';
import { Button } from '@telpora/ui/button';
import { ArrowRight, Check, Minus } from 'lucide-react';

import { HeroSignalCanvas } from '@/components/marketing/hero-signal-canvas';
import { HeroMaskLine, HeroSettle } from '@/components/marketing/motion-primitives';
import { SeoHead } from '@/components/marketing/seo-head';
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

function formatPriceHeader(slug: string): { price: string; note: string; ctaLabel: string; ctaHref: string } {
    if (slug === 'free') {
        return {
            price: '$0',
            note: 'Free forever · no card required',
            ctaLabel: 'Start Free',
            ctaHref: '/register',
        };
    }
    if (slug === 'pro') {
        return {
            price: 'Early Access',
            note: 'Free during Alpha · $12/mo planned at GA',
            ctaLabel: 'Join Early Access',
            ctaHref: '/register',
        };
    }
    return {
        price: 'Custom',
        note: 'Custom workspace overrides & dedicated regions',
        ctaLabel: 'Contact Sales',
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
        q: 'What happens during the Alpha early access period?',
        a: 'While Telpora is in public alpha, teams can test Cloud features or self-host freely. Paid billing will be announced well in advance with clear migration notices.',
    },
];

export default function PricingPage({ appHost, appVersion, plans }: PricingPageProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Pricing"
                description="Transparent Telpora Cloud plans backed directly by live workspace quotas — plus free self-hosting under FSL-1.1-Apache-2.0."
                path="/pricing"
                appHost={appHost}
            />

            <section className="telpora-hero-ambient relative overflow-x-clip pt-14 pb-20 sm:pt-22 sm:pb-28">
                <HeroSignalCanvas />
                <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-3xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                            Pricing &amp; Quotas
                        </p>
                        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.035em] text-foreground sm:text-6xl sm:leading-[1.06]">
                            <HeroMaskLine delay={0}>Simple cloud tiers.</HeroMaskLine>
                            <HeroMaskLine delay={0.09} className="font-light text-muted-foreground">
                                Free forever to self-host.
                            </HeroMaskLine>
                        </h1>
                        <HeroSettle delay={0.22}>
                            <p className="mt-5 text-base leading-relaxed text-muted-foreground">
                                Local inspection, breakpoints, mocks, 14 decoders, Desktop Workbench, and MCP tools are
                                included on every tier. Cloud quotas scale smoothly as your team grows.
                            </p>
                        </HeroSettle>
                    </div>

                    {/* Plan Cards */}
                    <div className="mt-12 grid gap-5 lg:grid-cols-3">
                        {plans.map((plan) => {
                            const meta = formatPriceHeader(plan.slug);
                            const featured = plan.slug === 'pro';
                            return (
                                <SpotlightCard
                                    key={plan.id}
                                    tone={featured ? 'obsidian' : 'surface'}
                                    className={`m-card-lift flex flex-col justify-between rounded-3xl p-7 ${
                                        featured
                                            ? 'bg-[#101010] text-white dark:border dark:border-foreground/25 dark:bg-card dark:text-foreground'
                                            : 'border border-border bg-card text-foreground'
                                    }`}
                                >
                                    <div>
                                        <p
                                            className={`text-xs font-medium uppercase tracking-wider ${
                                                featured
                                                    ? 'text-white/55 dark:text-muted-foreground'
                                                    : 'text-muted-foreground'
                                            }`}
                                        >
                                            {plan.name}
                                        </p>
                                        <p className="mt-3 text-3xl font-semibold tracking-tight">{meta.price}</p>
                                        <p
                                            className={`mt-1 text-xs ${
                                                featured
                                                    ? 'text-white/60 dark:text-muted-foreground'
                                                    : 'text-muted-foreground'
                                            }`}
                                        >
                                            {meta.note}
                                        </p>
                                        {plan.description ? (
                                            <p
                                                className={`mt-4 text-sm leading-relaxed ${
                                                    featured
                                                        ? 'text-white/75 dark:text-muted-foreground'
                                                        : 'text-muted-foreground'
                                                }`}
                                            >
                                                {plan.description}
                                            </p>
                                        ) : null}

                                        <ul className="mt-6 space-y-2.5 border-t border-current/10 pt-5 text-sm">
                                            <li className="flex items-center justify-between gap-2">
                                                <span className="opacity-70">Concurrent tunnels</span>
                                                <span className="font-mono font-medium">
                                                    {formatLimit(plan.max_concurrent_tunnels)}
                                                </span>
                                            </li>
                                            <li className="flex items-center justify-between gap-2">
                                                <span className="opacity-70">Reserved subdomains</span>
                                                <span className="font-mono font-medium">
                                                    {plan.max_reserved_subdomains}
                                                </span>
                                            </li>
                                            <li className="flex items-center justify-between gap-2">
                                                <span className="opacity-70">Custom domains</span>
                                                <span className="font-mono font-medium">
                                                    {plan.max_custom_domains === 0 ? '—' : plan.max_custom_domains}
                                                </span>
                                            </li>
                                            <li className="flex items-center justify-between gap-2">
                                                <span className="opacity-70">Static TCP ports</span>
                                                <span className="font-mono font-medium">
                                                    {plan.max_static_tcp_ports === 0 ? '—' : plan.max_static_tcp_ports}
                                                </span>
                                            </li>
                                            <li className="flex items-center justify-between gap-2">
                                                <span className="opacity-70">Monthly bandwidth</span>
                                                <span className="font-mono font-medium">
                                                    {formatBandwidth(plan.monthly_bandwidth_bytes)}
                                                </span>
                                            </li>
                                        </ul>
                                    </div>

                                    <div className="mt-8">
                                        <Button
                                            variant={featured ? 'accent' : 'outline'}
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
                                        <th className="px-5 py-4 font-medium text-muted-foreground">Quota / Feature</th>
                                        {plans.map((plan) => (
                                            <th
                                                key={plan.id}
                                                className={`px-5 py-4 text-center font-semibold text-foreground ${
                                                    plan.slug === 'pro' ? 'bg-muted/45' : ''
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
                                            render: (p: PublicPlan) => formatLimit(p.requests_per_minute, ' req/min'),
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
                                                            plan.slug === 'pro' ? 'bg-muted/30 font-medium' : ''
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

                    {/* Self-Hosting Callout */}
                    <div className="mt-12 flex flex-wrap items-center justify-between gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8">
                        <div className="max-w-2xl">
                            <p className="font-mono text-xs text-muted-foreground">SELF-HOSTED</p>
                            <h3 className="mt-1.5 text-xl font-semibold text-foreground">
                                Prefer running Telpora on your own servers?
                            </h3>
                            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                Deploy <code className="font-mono text-xs text-foreground">telpora-console</code> and{' '}
                                <code className="font-mono text-xs text-foreground">telpora-edge</code> on any Linux VPS
                                or Kubernetes cluster with unlimited workspace custom plans under FSL-1.1-Apache-2.0.
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            nativeButton={false}
                            render={<Link href="/docs/self-hosting/deployment" />}
                        >
                            Self-Hosting Runbook
                            <ArrowRight className="size-4" />
                        </Button>
                    </div>

                    {/* FAQ */}
                    <div className="mt-16 max-w-3xl">
                        <h2 className="text-xl font-semibold tracking-tight text-foreground">
                            Frequently asked questions
                        </h2>
                        <Accordion className="mt-6 bg-card">
                            {PRICING_FAQ.map((item) => (
                                <AccordionItem key={item.q} value={item.q}>
                                    <AccordionTrigger>{item.q}</AccordionTrigger>
                                    <AccordionContent className="text-muted-foreground">{item.a}</AccordionContent>
                                </AccordionItem>
                            ))}
                        </Accordion>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
