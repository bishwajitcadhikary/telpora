import { Link } from '@inertiajs/react';
import { ArrowRight, Play, Send } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

import { YamuxFlowDiagram } from '@/components/marketing/app-replicas/yamux-flow-diagram';
import { BrandIcon } from '@/components/marketing/brand-icon';
import { SpotlightCard } from '@/components/marketing/spotlight-card';

export function LivingBentoGrid() {
    const prefersReduced = useReducedMotion();
    const [inboxReplayed, setInboxReplayed] = useState(false);
    const [bpStatus, setBpStatus] = useState<'paused' | 'forwarded' | 'mocked'>('paused');

    useEffect(() => {
        if (prefersReduced) return;
        const timer = window.setInterval(() => {
            setInboxReplayed((prev) => !prev);
        }, 3400);
        return () => window.clearInterval(timer);
    }, [prefersReduced]);

    return (
        <div className="grid gap-5 lg:grid-cols-12">
            {/* Wide 7-col Hero Card: Animated WSS + Yamux Architecture */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#141414] p-6 sm:p-8 lg:col-span-7"
            >
                <div className="mb-6 max-w-xl">
                    <h3 className="text-xl font-semibold tracking-tight text-white">
                        One multiplexed TLS socket for every local port
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-white/70">
                        Stream concurrent HTTP/1.1, WebSockets, SSE token streams, and raw TCP databases through{' '}
                        <code className="font-mono text-white/90">telpora-edge</code> with 45-second grace-hold
                        reconnects.
                    </p>
                </div>
                <YamuxFlowDiagram />
            </SpotlightCard>

            {/* 5-col Card: Offline Cloud Webhook Inbox */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#141414] p-6 sm:p-8 lg:col-span-5"
            >
                <div className="mb-6">
                    <h3 className="text-xl font-semibold tracking-tight text-white">Offline Cloud Webhook Inbox</h3>
                    <p className="mt-2 text-sm leading-relaxed text-white/70">
                        Keep reserved subdomains accepting <code className="font-mono text-white/90">202 Accepted</code>{' '}
                        deliveries while your laptop sleeps, then auto-replay cleanly on reconnect.
                    </p>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 font-mono text-xs">
                    <div className="flex items-center justify-between border-b border-white/8 pb-3 text-[11px]">
                        <span className="text-white/70">
                            {inboxReplayed ? 'telporad reconnected' : 'laptop offline · capturing'}
                        </span>
                        <button
                            type="button"
                            onClick={() => setInboxReplayed((prev) => !prev)}
                            className="rounded-full border border-[#c4e58a]/40 bg-[#c4e58a]/12 px-2.5 py-0.5 text-[11px] font-medium text-[#c4e58a] transition-colors hover:bg-[#c4e58a]/20"
                        >
                            {inboxReplayed ? 'Auto-replayed' : '2 queued · Replay'}
                        </button>
                    </div>

                    <div className="space-y-2.5 text-[11px]">
                        <div className="flex items-center justify-between rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5">
                            <span className="inline-flex items-center gap-2.5 text-white/90">
                                <BrandIcon name="stripe" alt="Stripe" className="size-4" onDarkSurface />
                                <span>invoice.paid · $49.00</span>
                            </span>
                            <span className={inboxReplayed ? 'text-[#c4e58a]' : 'text-white/60'}>
                                {inboxReplayed ? '200 OK' : '202'}
                            </span>
                        </div>

                        <div className="flex items-center justify-between rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5">
                            <span className="inline-flex items-center gap-2.5 text-white/90">
                                <BrandIcon name="github" alt="GitHub" className="size-4" onDarkSurface />
                                <span>pull_request.opened · #142</span>
                            </span>
                            <span className={inboxReplayed ? 'text-[#c4e58a]' : 'text-white/60'}>
                                {inboxReplayed ? '200 OK' : '202'}
                            </span>
                        </div>

                        <div className="flex items-center justify-between rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5">
                            <span className="inline-flex items-center gap-2.5 text-white/90">
                                <BrandIcon name="shopify" alt="Shopify" className="size-4" onDarkSurface />
                                <span>orders/create · #8921</span>
                            </span>
                            <span className={inboxReplayed ? 'text-[#c4e58a]' : 'text-white/60'}>
                                {inboxReplayed ? '200 OK' : '202'}
                            </span>
                        </div>
                    </div>

                    <div className="border-t border-white/8 pt-3 text-[11px] text-white/60">
                        <span className="select-none text-white/40">$ </span>
                        telpora share 8000 --subdomain billing-dev
                    </div>
                </div>
            </SpotlightCard>

            {/* 6-col Card: Replay, Response Diff & 7 Native Exporters */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#141414] p-6 sm:p-7 lg:col-span-6"
            >
                <div>
                    <h3 className="text-lg font-semibold text-white">Replay, response diff &amp; 7 exporters</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/70">
                        Modify headers or JSON bodies locally, diff parent and replayed responses side by side, or
                        export straight to cURL, HTTPie, fetch(), Pest, reqwest, HAR, or redacted AI Markdown.
                    </p>
                </div>

                <div className="mt-6 rounded-2xl border border-white/10 bg-[#0d0d0d] p-4 font-mono text-xs leading-6">
                    <div className="mb-2.5 flex items-center justify-between text-[11px] text-white/60">
                        <span>#req_9a2 → #req_9a3</span>
                        <span className="text-[#c4e58a]">500 → 200 OK · 31ms</span>
                    </div>
                    <div className="rounded-lg bg-red-500/12 px-2.5 py-0.5 text-red-300">
                        - &quot;error&quot;: &quot;missing_vat_id&quot;
                    </div>
                    <div className="mt-1 rounded-lg bg-[#c4e58a]/14 px-2.5 py-0.5 text-[#c4e58a]">
                        + &quot;order_id&quot;: &quot;ord_49201&quot;, &quot;vat_verified&quot;: true
                    </div>
                </div>
            </SpotlightCard>

            {/* 6-col Card: Live Breakpoints & Local Mocks */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#141414] p-6 sm:p-7 lg:col-span-6"
            >
                <div>
                    <h3 className="text-lg font-semibold text-white">Live breakpoints &amp; local mocks</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/70">
                        Pause incoming requests before they hit localhost, mutate headers or JSON in place, or
                        short-circuit upstream calls with a synthetic local mock rule.
                    </p>
                </div>

                <div className="mt-6 rounded-2xl border border-white/10 bg-[#0d0d0d] p-4">
                    <div className="flex items-center justify-between font-mono text-xs">
                        <span className="text-white">POST /api/checkout</span>
                        <span className={bpStatus === 'paused' ? 'text-amber-300' : 'text-[#c4e58a]'}>
                            {bpStatus === 'paused' ? 'Paused' : bpStatus === 'forwarded' ? 'Forwarded' : 'Mock 200'}
                        </span>
                    </div>
                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setBpStatus('forwarded')}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#c4e58a] px-3.5 py-1.5 text-xs font-semibold text-[#12180b] transition-opacity hover:opacity-90"
                        >
                            <Play className="size-3" />
                            Forward
                        </button>
                        <button
                            type="button"
                            onClick={() => setBpStatus('mocked')}
                            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/10"
                        >
                            <Send className="size-3" />
                            Mock 200
                        </button>
                        {bpStatus !== 'paused' ? (
                            <button
                                type="button"
                                onClick={() => setBpStatus('paused')}
                                className="px-2 py-1 text-xs text-white/60 hover:text-white"
                            >
                                Reset
                            </button>
                        ) : null}
                    </div>
                </div>
            </SpotlightCard>

            <div className="lg:col-span-12">
                <Link
                    href="/features"
                    className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#c4e58a] transition-opacity hover:opacity-80"
                >
                    Inspect all architecture capabilities
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </Link>
            </div>
        </div>
    );
}
