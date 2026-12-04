import { Link } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';

import { SeoHead } from '@/components/marketing/seo-head';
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

            <section className="pt-14 pb-20 sm:pt-20 sm:pb-28">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-3xl">
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                            Use Cases
                        </p>
                        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                            Built for real workflows.
                            <span className="block font-light text-muted-foreground">Not toy localhost demos.</span>
                        </h1>
                        <p className="mt-5 text-base leading-relaxed text-muted-foreground">
                            Explore how teams use Telpora for local webhook development, AI agent inspection over MCP,
                            gated client previews, and self-hosted multi-region infrastructure.
                        </p>
                    </div>

                    <div className="mt-12 grid gap-5 md:grid-cols-2">
                        {USE_CASES.map((item, idx) => (
                            <Link
                                key={item.slug}
                                href={`/use-cases/${item.slug}`}
                                className="group flex flex-col justify-between rounded-2xl border border-border bg-card p-7 transition-colors hover:border-foreground/25"
                            >
                                <div>
                                    <p className="font-mono text-xs text-muted-foreground">0{idx + 1}</p>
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
                        ))}
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
