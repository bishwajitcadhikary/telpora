import { Link } from '@inertiajs/react';
import { appConfig } from '@telpora/shared/config';
import { ArrowRight } from 'lucide-react';

import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { SeoHead } from '@/components/marketing/seo-head';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface AboutPageProps {
    appHost: string;
    appVersion: string;
    supportEmail: string;
}

export default function AboutPage({ appHost, appVersion, supportEmail }: AboutPageProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="About Telpora"
                description="Why Frolax built Telpora in Rust: fast multiplexed tunneling, local-first privacy, and source-available infrastructure."
                path="/about"
                appHost={appHost}
            />

            <section className="pt-14 pb-20 sm:pt-20 sm:pb-28">
                <div className="mx-auto max-w-3xl px-4 sm:px-6">
                    <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">About</p>
                    <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                        Local developer infrastructure, built without shortcuts.
                    </h1>

                    <div className="mt-8 space-y-6 text-[15px] leading-7 text-muted-foreground">
                        <p>
                            Telpora is built by Frolax to give individual engineers and product teams a fast,
                            inspectable, self-hostable tunneling platform written end to end in Rust.
                        </p>
                        <p>
                            Modern local development involves much more than forwarding port 3000. Engineers debug
                            Stripe and GitHub webhooks, test SSE token streams from AI models, connect coding agents
                            through MCP, share static previews with clients, and tunnel raw TCP databases — often while
                            switching networks or laptops.
                        </p>
                        <p>
                            <InlineRichText text="Instead of forcing you to bolt together a closed-source tunnel, a separate proxy for breakpoints, and a third-party webhook catcher, Telpora ships all of those primitives inside one unified Rust engine powering the CLI, native Desktop Workbench, Local Web Inspector, and Control Plane." />
                        </p>
                    </div>

                    <div className="mt-12 divide-y divide-border rounded-2xl border border-border bg-card px-6">
                        {[
                            {
                                title: 'Local-first privacy',
                                text: 'Live HTTP/WS/SSE bodies remain strictly in localhost memory on 127.0.0.1:4040 unless you opt into Cloud Webhook Inbox on a reserved subdomain.',
                            },
                            {
                                title: 'Zero lock-in',
                                text: 'Start on Telpora Cloud or run the exact same Rust binaries on your own VPS or Docker cluster under FSL-1.1-Apache-2.0.',
                            },
                            {
                                title: 'Built for AI-assisted workflows',
                                text: 'First-class MCP server with secret redaction by default, 5 AI protocol decoders, and machine-readable `/llms.txt` discovery.',
                            },
                        ].map((principle) => (
                            <div key={principle.title} className="py-5">
                                <h2 className="text-sm font-semibold text-foreground">{principle.title}</h2>
                                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                    <InlineRichText text={principle.text} />
                                </p>
                            </div>
                        ))}
                    </div>

                    <div className="mt-10 flex flex-wrap items-center gap-6 text-sm">
                        <Link
                            href="/docs"
                            className="inline-flex items-center gap-1.5 font-medium text-foreground hover:opacity-70"
                        >
                            Explore documentation
                            <ArrowRight className="size-4" />
                        </Link>
                        <a
                            href={appConfig.githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-muted-foreground hover:text-foreground"
                        >
                            View source on GitHub
                        </a>
                        <a
                            href={`mailto:${supportEmail}`}
                            className="font-mono text-xs text-muted-foreground hover:text-foreground"
                        >
                            {supportEmail}
                        </a>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
