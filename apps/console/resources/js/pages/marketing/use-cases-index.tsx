import { Link } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';

import { ClosingCtaBand } from '@/components/marketing/closing-cta-band';
import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
import { SeoHead } from '@/components/marketing/seo-head';
import { SpotlightCard } from '@/components/marketing/spotlight-card';
import { USE_CASES } from '@/content/use-cases';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface UseCasesIndexProps {
    appHost: string;
    appVersion: string;
}

export default function UseCasesIndexPage({ appHost, appVersion }: UseCasesIndexProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Use Cases"
                description="Real developer workflows with Telpora: Stripe and GitHub webhooks, AI agents and MCP servers, client previews with Email OTP, and self-hosted team edges."
                path="/use-cases"
                appHost={appHost}
            />

            <MarketingPageHero
                eyebrow="Use Cases"
                title="Built for daily engineering workflows."
                description="Explore how teams use Telpora for local webhook development, AI agent inspection over MCP, gated client previews, and self-hosted multi-region infrastructure."
            >
                <div className="grid gap-5 md:grid-cols-2">
                    {USE_CASES.map((item, idx) => (
                        <SpotlightCard
                            key={item.slug}
                            tone="surface"
                            className="m-card-lift rounded-2xl border border-border bg-card"
                        >
                            <Link
                                href={`/use-cases/${item.slug}`}
                                className="group flex h-full flex-col justify-between p-7"
                            >
                                <div>
                                    <p className="font-mono text-xs text-brand-moss">0{idx + 1}</p>
                                    <h2 className="mt-3 text-xl font-semibold text-foreground">{item.title}</h2>
                                    <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                                        {item.subtitle}
                                    </p>
                                </div>
                                <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                    View workflow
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
