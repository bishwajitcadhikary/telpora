import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { type SandboxEventKind, WorkbenchReplica } from '@/components/marketing/app-replicas/workbench-replica';
import { HeroFrameSettle } from '@/components/marketing/motion-primitives';

const THROUGHPUT_SERIES = [
    [34, 58, 42, 76, 64, 88, 52, 70],
    [48, 66, 82, 54, 72, 60, 92, 64],
    [62, 44, 70, 86, 58, 74, 68, 84],
];

const EDGE_EVENTS = [
    { status: '200', rule: 'HMAC verified', detail: 'stripe · whsec_live' },
    { status: '200', rule: 'SSE streaming', detail: 'openai · gpt-4.1' },
    { status: '403', rule: 'CIDR blocked', detail: '198.51.100.44' },
    { status: '202', rule: 'Inbox queued', detail: 'github · pr.opened' },
];

export function HeroTriptych({ tunnelDomain = 'telpora.qzz.io' }: { tunnelDomain?: string }) {
    const prefersReduced = useReducedMotion();
    const containerRef = useRef<HTMLDivElement>(null);
    const [frame, setFrame] = useState(0);
    const [activeEdgeIdx, setActiveEdgeIdx] = useState(0);
    const [streamBoost, setStreamBoost] = useState(0);

    const { scrollYProgress } = useScroll({
        target: containerRef,
        offset: ['start 0.95', 'center 0.5'],
    });

    const centerRotateX = useTransform(scrollYProgress, [0, 1], [6, 0]);
    const centerScale = useTransform(scrollYProgress, [0, 1], [0.975, 1]);
    const leftWingX = useTransform(scrollYProgress, [0, 1], [-18, 0]);
    const leftWingRotate = useTransform(scrollYProgress, [0, 1], [-3.2, -1.6]);
    const rightWingX = useTransform(scrollYProgress, [0, 1], [18, 0]);
    const rightWingRotate = useTransform(scrollYProgress, [0, 1], [3.2, 1.6]);

    useEffect(() => {
        if (prefersReduced) return;
        const id = window.setInterval(() => {
            setFrame((prev) => (prev + 1) % THROUGHPUT_SERIES.length);
            setActiveEdgeIdx((prev) => (prev + 1) % EDGE_EVENTS.length);
        }, 3200);
        return () => window.clearInterval(id);
    }, [prefersReduced]);

    const handleSandboxEvent = (kind: SandboxEventKind) => {
        setFrame((prev) => (prev + 1) % THROUGHPUT_SERIES.length);
        setStreamBoost((prev) => prev + 1);
        setActiveEdgeIdx(kind === 'stripe' ? 0 : kind === 'openai' ? 1 : 2);
    };

    const bars = THROUGHPUT_SERIES[frame];

    return (
        <div ref={containerRef} style={{ perspective: '1400px' }} className="relative mx-auto mt-10 max-w-6xl">
            <HeroFrameSettle className="relative">
                {/* Left Flank Panel — Yamux Multiplexer Streams with scroll parallax */}
                <motion.div
                    aria-hidden="true"
                    style={prefersReduced ? undefined : { x: leftWingX, rotate: leftWingRotate }}
                    className="pointer-events-none absolute top-10 -left-10 hidden w-60 rounded-2xl border border-white/10 bg-[#141414] p-4 text-white shadow-2xl xl:block"
                >
                    <div className="flex items-center justify-between font-mono text-[10px] text-white/50">
                        <span>YAMUX STREAMS</span>
                        <span className="text-[#c4e58a]">18ms RTT</span>
                    </div>
                    <p className="mt-2 font-mono text-xl font-semibold text-white tabular-nums">
                        {14 + frame * 3 + (streamBoost % 5)} active
                    </p>
                    <div className="mt-4 flex h-20 items-end gap-1.5">
                        {bars.map((height, idx) => (
                            <motion.span
                                key={idx}
                                animate={{ height: `${height}%` }}
                                transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                                className={`flex-1 rounded-sm ${idx === bars.length - 1 ? 'bg-[#c4e58a]' : 'bg-white/18'}`}
                            />
                        ))}
                    </div>
                    <p className="mt-3 font-mono text-[10px] text-white/45">wss://edge-eu · 1 TLS socket</p>
                </motion.div>

                {/* Right Flank Panel — Edge Policy Shield Feed with scroll parallax */}
                <motion.div
                    aria-hidden="true"
                    style={prefersReduced ? undefined : { x: rightWingX, rotate: rightWingRotate }}
                    className="pointer-events-none absolute top-10 -right-10 hidden w-60 rounded-2xl border border-white/10 bg-[#141414] p-4 text-white shadow-2xl xl:block"
                >
                    <div className="flex items-center justify-between font-mono text-[10px] text-white/50">
                        <span>EDGE POLICIES</span>
                        <span className="text-[#c4e58a]">7 stages</span>
                    </div>
                    <div className="mt-3 space-y-2 font-mono text-[11px]">
                        {EDGE_EVENTS.map((ev, idx) => (
                            <div
                                key={ev.detail}
                                className={`rounded-lg border px-2.5 py-1.5 transition-colors duration-300 ${
                                    idx === activeEdgeIdx
                                        ? 'border-[#c4e58a]/45 bg-white/[0.08]'
                                        : 'border-white/8 bg-white/[0.02]'
                                }`}
                            >
                                <div className="flex items-center justify-between">
                                    <span className="text-white/90">{ev.rule}</span>
                                    <span className={ev.status === '403' ? 'text-red-400' : 'text-[#c4e58a]'}>
                                        {ev.status}
                                    </span>
                                </div>
                                <p className="truncate text-[10px] text-white/45">{ev.detail}</p>
                            </div>
                        ))}
                    </div>
                </motion.div>

                {/* Center Foreground Authentic Desktop Workbench with 3D perspective settle */}
                <motion.div
                    style={
                        prefersReduced
                            ? undefined
                            : { rotateX: centerRotateX, scale: centerScale, transformOrigin: 'center top' }
                    }
                    className="relative z-10 mx-auto will-change-transform xl:max-w-[940px]"
                >
                    <WorkbenchReplica
                        tunnelDomain={tunnelDomain}
                        initialTab="overview"
                        onEventFired={handleSandboxEvent}
                    />
                </motion.div>
            </HeroFrameSettle>
        </div>
    );
}
