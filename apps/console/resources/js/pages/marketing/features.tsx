import { Link } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import { ArrowRight, Download } from 'lucide-react';

import { InspectorReplica } from '@/components/marketing/app-replicas/inspector-replica';
import { InterceptReplica } from '@/components/marketing/app-replicas/intercept-replica';
import { PolicyPipelineDiagram } from '@/components/marketing/app-replicas/policy-pipeline-diagram';
import { WorkbenchReplica } from '@/components/marketing/app-replicas/workbench-replica';
import { YamuxFlowDiagram } from '@/components/marketing/app-replicas/yamux-flow-diagram';
import { HeroSignalCanvas } from '@/components/marketing/hero-signal-canvas';
import { HeroMaskLine, HeroSettle } from '@/components/marketing/motion-primitives';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface FeaturesProps {
    appHost: string;
    tunnelDomain: string;
    protocolVersion: number;
    appVersion: string;
}

export default function FeaturesPage({ appHost, tunnelDomain, protocolVersion, appVersion }: FeaturesProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Features"
                description="Explore Telpora's multiplexed Rust tunnel engine, Local Web Inspector, live breakpoints, local mocks, Cloud Webhook Inbox, 7-stage edge security pipeline, and native MCP tooling."
                path="/features"
                appHost={appHost}
            />

            {/* Header */}
            <section className="telpora-hero-ambient relative overflow-x-clip pt-14 pb-16 sm:pt-22 sm:pb-24">
                <HeroSignalCanvas />
                <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="max-w-3xl">
                        <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
                            Product Architecture
                        </p>
                        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.035em] text-foreground sm:text-6xl sm:leading-[1.06]">
                            <HeroMaskLine delay={0}>Every debugging primitive built in.</HeroMaskLine>
                            <HeroMaskLine delay={0.09} className="font-light text-muted-foreground">
                                From multiplexed tunnels to AI-safe MCP.
                            </HeroMaskLine>
                        </h1>
                        <HeroSettle delay={0.22}>
                            <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground">
                                Telpora unifies a Rust wire protocol (v{protocolVersion}), an edge policy gateway, an
                                embedded local web inspector, and a native desktop workbench around one local daemon.
                            </p>
                        </HeroSettle>
                    </div>

                    <div className="mt-12">
                        <YamuxFlowDiagram />
                    </div>
                </div>
            </section>

            {/* 1. Local Inspector + Diff + 7 Exporters */}
            <section className="border-t border-border py-20">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid items-start gap-10 lg:grid-cols-12">
                        <div className="space-y-4 lg:col-span-5">
                            <p className="font-mono text-xs text-muted-foreground">01 / INSPECTOR</p>
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                Side-by-side response diffs and 7 native exporters.
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Replay any captured HTTP request unmodified or edit headers, query strings, and JSON
                                bodies before resending. Telpora links each replay to its parent entry so you can diff
                                status codes, headers, and bodies side by side — then export directly to cURL, HTTPie,
                                fetch, HAR, Laravel Pest tests, Rust reqwest, or secret-redacted AI Markdown.
                            </p>
                            <Link
                                href="/docs/inspector/local-inspector"
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:opacity-70"
                            >
                                Inspector documentation
                                <ArrowRight className="size-4" />
                            </Link>
                        </div>
                        <div className="lg:col-span-7">
                            <InspectorReplica />
                        </div>
                    </div>
                </div>
            </section>

            {/* 2. Live Breakpoints & Local Mocks */}
            <section className="border-t border-border py-20">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid items-start gap-10 lg:grid-cols-12">
                        <div className="order-2 lg:order-1 lg:col-span-7">
                            <InterceptReplica />
                        </div>
                        <div className="order-1 space-y-4 lg:order-2 lg:col-span-5">
                            <p className="font-mono text-xs text-muted-foreground">02 / INTERCEPT</p>
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                Pause live traffic on breakpoints or mock responses locally.
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Scope breakpoint and mock rules globally or to a specific tunnel. Pause incoming
                                requests matching a method and path glob, inject headers or modify JSON bodies on the
                                fly, forward to localhost, return a synthetic status code, or abort cleanly.
                            </p>
                            <Link
                                href="/docs/inspector/breakpoints-and-mocks"
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:opacity-70"
                            >
                                Breakpoints &amp; Mocks guide
                                <ArrowRight className="size-4" />
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* 3. Offline Cloud Webhook Inbox */}
            <section className="border-t border-border py-20">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid items-start gap-8 lg:grid-cols-12">
                        <div className="space-y-4 lg:col-span-4">
                            <p className="font-mono text-xs text-muted-foreground">03 / OFFLINE INBOX</p>
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                Never drop a webhook while your laptop is closed.
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Toggle Cloud Webhook Inbox on any reserved subdomain. When your local daemon is
                                disconnected, <code className="font-mono text-xs text-foreground">telpora-edge</code>{' '}
                                captures incoming webhooks durably for replay. The next time{' '}
                                <code className="font-mono text-xs text-foreground">telpora share</code> reconnects,
                                queued deliveries replay automatically — or replay selectively from Console, Desktop, or
                                REST API.
                            </p>
                            <Link
                                href="/docs/inspector/webhook-inbox"
                                className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:opacity-70"
                            >
                                Webhook Inbox guide
                                <ArrowRight className="size-4" />
                            </Link>
                        </div>
                        <div className="lg:col-span-8">
                            <WorkbenchReplica tunnelDomain={tunnelDomain} initialTab="inbox" />
                        </div>
                    </div>
                </div>
            </section>

            {/* 4. 7-Stage Edge Security Policy Pipeline */}
            <section className="border-t border-border py-20">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="mb-10 max-w-2xl space-y-3">
                        <p className="font-mono text-xs text-muted-foreground">04 / EDGE SECURITY</p>
                        <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                            Enforce authentication, CIDR rules, and HMAC verification before traffic hits your machine.
                        </h2>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            Every request executes through the deterministic 7-stage edge pipeline, short-circuiting
                            unauthorized requests at the gateway without consuming local bandwidth.
                        </p>
                    </div>
                    <PolicyPipelineDiagram />
                </div>
            </section>

            {/* 5. Native MCP & Multi-Protocol CLI */}
            <section className="border-t border-border py-20">
                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className="grid items-start gap-10 lg:grid-cols-12">
                        <div className="space-y-4 lg:col-span-5">
                            <p className="font-mono text-xs text-muted-foreground">05 / MCP &amp; MULTI-PROTOCOL</p>
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                Built for AI coding agents and raw TCP services alike.
                            </h2>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                Expose local PostgreSQL or Redis instances with{' '}
                                <code className="font-mono text-xs text-foreground">telpora share-tcp</code>, route
                                paths across multiple local ports via{' '}
                                <code className="font-mono text-xs text-foreground">--route</code>, run the built-in
                                18-tool MCP server with automatic secret redaction, or bridge any local stdio MCP server
                                onto HTTPS with Bearer auth.
                            </p>
                            <div className="flex flex-wrap gap-3 pt-2">
                                <Link
                                    href="/docs/ai/mcp-server"
                                    className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:opacity-70"
                                >
                                    MCP server docs
                                    <ArrowRight className="size-4" />
                                </Link>
                                <Link
                                    href="/docs/guides/tcp-tunnels"
                                    className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                                >
                                    TCP tunneling docs
                                </Link>
                            </div>
                        </div>

                        <div className="space-y-4 lg:col-span-7">
                            <SiteCodeBlock
                                title="Path routing, TCP forwarding, and MCP exposure"
                                language="bash"
                                code={`# Path-based multiplexing: frontend on :3000, API on :8000
telpora share 3000 --route /api=http://127.0.0.1:8000 --subdomain fullstack

# Share local PostgreSQL with CIDR allowlist and static port
telpora share-tcp 127.0.0.1:5432 --port 51432 --allow-ip 203.0.113.0/24

# Expose local stdio MCP server over HTTPS Streamable HTTP/SSE
telpora mcp-expose --subdomain pg-mcp --bearer "$MCP_TOKEN" -- npx -y @modelcontextprotocol/server-postgres`}
                            />
                        </div>
                    </div>

                    <div className="mt-16 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-6 sm:p-8">
                        <div>
                            <h3 className="text-lg font-semibold text-foreground">
                                Ready to inspect your first tunnel?
                            </h3>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Install Telpora in under a minute on macOS, Windows, or Linux.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-3">
                            <Button nativeButton={false} render={<Link href="/download" />}>
                                <Download className="size-4" />
                                Download Telpora
                            </Button>
                            <Button variant="outline" nativeButton={false} render={<Link href="/docs" />}>
                                Read Documentation
                            </Button>
                        </div>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
