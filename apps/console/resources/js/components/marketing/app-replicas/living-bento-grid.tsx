import { Link } from '@inertiajs/react';
import { ArrowRight, Play, Send } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useState } from 'react';

import { YamuxFlowDiagram } from '@/components/marketing/app-replicas/yamux-flow-diagram';
import { BrandIcon } from '@/components/marketing/brand-icon';
import { SpotlightCard } from '@/components/marketing/spotlight-card';

export function LivingBentoGrid() {
    const prefersReduced = useReducedMotion();
    const [cycle, setCycle] = useState(0);
    const [bpStatus, setBpStatus] = useState<'paused' | 'forwarded' | 'mocked'>('paused');

    useEffect(() => {
        if (prefersReduced) return;
        const timer = window.setInterval(() => {
            setCycle((prev) => (prev + 1) % 3);
        }, 3200);
        return () => window.clearInterval(timer);
    }, [prefersReduced]);

    const redacted = cycle !== 0;
    const inboxReplayed = cycle === 2;

    return (
        <div className="grid gap-5 lg:grid-cols-12">
            {/* Wide 7-col Hero Card: Animated WSS + Yamux Architecture */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#141414] p-6 sm:p-8 lg:col-span-7"
            >
                <div className="mb-6 max-w-xl">
                    <h3 className="text-xl font-semibold tracking-tight text-white">
                        One multiplexed TLS socket for every local port
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-white/60">
                        Stream concurrent HTTP/1.1, WebSockets, SSE token streams, and raw TCP databases through
                        telpora-edge with 45-second grace-hold reconnects.
                    </p>
                </div>
                <YamuxFlowDiagram />
            </SpotlightCard>

            {/* 5-col Card: Secret-Redacted MCP Live Scrubbing */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#141414] p-6 sm:p-8 lg:col-span-5"
            >
                <div className="mb-6">
                    <h3 className="text-xl font-semibold tracking-tight text-white">AI-safe MCP traffic inspection</h3>
                    <p className="mt-2 text-sm leading-relaxed text-white/60">
                        Connect Cursor or Claude Code via <code className="font-mono text-white/85">telpora mcp</code>.
                        Auth headers and cookies scrub automatically before reaching model context.
                    </p>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 font-mono text-xs">
                    <div className="flex items-center justify-between border-b border-white/8 pb-3">
                        <div className="flex items-center gap-2.5">
                            <BrandIcon name="cursor" alt="Cursor" className="size-4" onDarkSurface />
                            <BrandIcon name="claude-code" alt="Claude Code" className="size-4" />
                            <span className="text-[11px] text-white/75">telpora mcp --read-only</span>
                        </div>
                        <span className="text-[10px] text-[#c4e58a]">
                            {redacted ? 'secrets scrubbed' : 'capturing'}
                        </span>
                    </div>

                    <div className="space-y-2.5 text-[11px]">
                        <div
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 transition-colors ${
                                cycle === 0 ? 'border-[#c4e58a]/35 bg-white/[0.06]' : 'border-white/8 bg-white/[0.02]'
                            }`}
                        >
                            <span className="text-white/90">1. traffic_list(status: &quot;5xx&quot;)</span>
                            <span className="text-white/50">1 entry</span>
                        </div>

                        <div
                            className={`space-y-2 rounded-xl border p-3 transition-colors ${
                                cycle === 1 ? 'border-[#c4e58a]/35 bg-white/[0.06]' : 'border-white/8 bg-white/[0.02]'
                            }`}
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-white/90">2. traffic_get(id: &quot;req_9a2&quot;)</span>
                                <span className="text-[10px] text-[#c4e58a]">{redacted ? 'redacted' : 'raw'}</span>
                            </div>
                            <div className="flex items-center justify-between gap-3 pt-1">
                                <span className="text-white/45">Authorization</span>
                                <motion.span
                                    key={redacted ? 'auth-redacted' : 'auth-raw'}
                                    initial={prefersReduced ? false : { opacity: 0.4 }}
                                    animate={{ opacity: 1 }}
                                    className={redacted ? 'text-[#c4e58a]' : 'text-amber-300'}
                                >
                                    {redacted ? '[REDACTED]' : 'Bearer sk_live_98f2...'}
                                </motion.span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-white/45">Cookie</span>
                                <motion.span
                                    key={redacted ? 'cookie-redacted' : 'cookie-raw'}
                                    initial={prefersReduced ? false : { opacity: 0.4 }}
                                    animate={{ opacity: 1 }}
                                    className={redacted ? 'text-[#c4e58a]' : 'text-amber-300'}
                                >
                                    {redacted ? '[REDACTED]' : 'telpora_session=eyJ...'}
                                </motion.span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-white/45">Status</span>
                                <span className="text-red-400">500 · missing_vat_id</span>
                            </div>
                        </div>

                        <div
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 transition-colors ${
                                cycle === 2 ? 'border-[#c4e58a]/35 bg-white/[0.06]' : 'border-white/8 bg-white/[0.02]'
                            }`}
                        >
                            <span className="text-white/90">3. traffic_replay(id: &quot;req_9a2&quot;)</span>
                            <span className="text-[#c4e58a]">200 OK</span>
                        </div>
                    </div>

                    <div className="border-t border-white/8 pt-3 text-[11px] text-white/50">
                        <span className="select-none text-white/30">$ </span>
                        telpora ai install-mcp cursor --read-only
                    </div>
                </div>
            </SpotlightCard>

            {/* 4-col Card: Live Response Diff */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#141414] p-6 lg:col-span-4"
            >
                <div>
                    <h3 className="text-lg font-semibold text-white">Replay &amp; response diff</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/60">
                        Replay captured payloads locally, diff headers and JSON side by side, or export directly to
                        cURL, Pest, or Rust reqwest.
                    </p>
                </div>

                <div className="mt-6 rounded-2xl border border-white/10 bg-[#0d0d0d] p-4 font-mono text-[11px] leading-6">
                    <div className="mb-2 flex items-center justify-between text-[10px] text-white/45">
                        <span>#req_9a2 → #req_9a3</span>
                        <span className="text-[#c4e58a]">500 → 200 OK</span>
                    </div>
                    <div className="rounded bg-red-500/12 px-2 text-red-300">
                        - &quot;error&quot;: &quot;missing_vat_id&quot;
                    </div>
                    <div className="mt-1 rounded bg-[#c4e58a]/14 px-2 text-[#c4e58a]">
                        + &quot;order_id&quot;: &quot;ord_49201&quot;
                    </div>
                </div>
            </SpotlightCard>

            {/* 4-col Card: Interactive Breakpoint Intercept */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#141414] p-6 lg:col-span-4"
            >
                <div>
                    <h3 className="text-lg font-semibold text-white">Live breakpoints &amp; mocks</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/60">
                        Pause incoming requests before localhost, mutate headers or JSON live, or short-circuit with a
                        local mock rule.
                    </p>
                </div>

                <div className="mt-6 rounded-2xl border border-white/10 bg-[#0d0d0d] p-4">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-white">POST /api/checkout</span>
                        <span className={bpStatus === 'paused' ? 'text-amber-300' : 'text-[#c4e58a]'}>
                            {bpStatus === 'paused' ? 'Paused' : bpStatus === 'forwarded' ? 'Forwarded' : 'Mock 200'}
                        </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={() => setBpStatus('forwarded')}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-medium text-black transition-opacity hover:opacity-90"
                        >
                            <Play className="size-2.5" />
                            Forward
                        </button>
                        <button
                            type="button"
                            onClick={() => setBpStatus('mocked')}
                            className="inline-flex items-center gap-1 rounded-full border border-white/15 px-3 py-1 text-[11px] font-medium text-white/85 transition-colors hover:bg-white/10"
                        >
                            <Send className="size-2.5" />
                            Mock 200
                        </button>
                        {bpStatus !== 'paused' ? (
                            <button
                                type="button"
                                onClick={() => setBpStatus('paused')}
                                className="px-1.5 py-1 text-[11px] text-white/50 hover:text-white"
                            >
                                Reset
                            </button>
                        ) : null}
                    </div>
                </div>
            </SpotlightCard>

            {/* 4-col Card: Offline Cloud Webhook Inbox */}
            <SpotlightCard
                tone="obsidian"
                className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#141414] p-6 lg:col-span-4"
            >
                <div>
                    <h3 className="text-lg font-semibold text-white">Offline Cloud Webhook Inbox</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/60">
                        Accept webhooks with <code className="font-mono text-white/85">202 Accepted</code> while your
                        laptop sleeps and auto-replay on reconnect.
                    </p>
                </div>

                <div className="mt-6 space-y-2 rounded-2xl border border-white/10 bg-[#0d0d0d] p-4 font-mono text-[11px]">
                    <div className="flex items-center justify-between text-[10px] text-white/45">
                        <span>{inboxReplayed ? 'telporad reconnected' : 'laptop offline · capturing'}</span>
                        <span className="text-[#c4e58a]">{inboxReplayed ? 'Auto-replayed' : '2 queued'}</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                        <span className="inline-flex items-center gap-2 text-white/90">
                            <BrandIcon name="stripe" alt="Stripe" className="size-3.5" onDarkSurface />
                            invoice.paid
                        </span>
                        <span className={inboxReplayed ? 'text-[#c4e58a]' : 'text-white/50'}>
                            {inboxReplayed ? '200 OK' : '202'}
                        </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-white/[0.04] px-2.5 py-1.5">
                        <span className="inline-flex items-center gap-2 text-white/90">
                            <BrandIcon name="github" alt="GitHub" className="size-3.5" onDarkSurface />
                            pr.opened
                        </span>
                        <span className={inboxReplayed ? 'text-[#c4e58a]' : 'text-white/50'}>
                            {inboxReplayed ? '200 OK' : '202'}
                        </span>
                    </div>
                </div>
            </SpotlightCard>

            <div className="lg:col-span-12">
                <Link
                    href="/features"
                    className="group inline-flex items-center gap-1.5 text-sm font-medium text-[#c4e58a] transition-opacity hover:opacity-80"
                >
                    Explore every capability in detail
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </Link>
            </div>
        </div>
    );
}
