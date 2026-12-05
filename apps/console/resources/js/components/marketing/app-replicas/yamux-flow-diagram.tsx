import { TelporaMark } from '@telpora/ui/app-shell';
import { ArrowDown, Pause, Play } from 'lucide-react';
import { useState } from 'react';

import { BrandIcon, type BrandIconName } from '@/components/marketing/brand-icon';

const SOURCES: Array<{ icon: BrandIconName; label: string; y: number; delay: string }> = [
    { icon: 'stripe', label: 'Stripe', y: 34, delay: '0s' },
    { icon: 'github', label: 'GitHub', y: 102, delay: '0.45s' },
    { icon: 'openai', label: 'OpenAI', y: 170, delay: '0.9s' },
    { icon: 'cursor', label: 'Cursor', y: 238, delay: '1.35s' },
];

const DESTINATIONS: Array<{ label: string; sub: string; y: number; delay: string }> = [
    { label: ':3000', sub: 'Web App', y: 34, delay: '0.35s' },
    { label: ':8000', sub: 'API Route', y: 102, delay: '0.8s' },
    { label: ':5432', sub: 'Raw TCP', y: 170, delay: '1.25s' },
    { label: ':4040', sub: 'Inspector', y: 238, delay: '1.7s' },
];

export function YamuxFlowDiagram() {
    const [paused, setPaused] = useState(false);

    return (
        <div
            className={`relative overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d0d] p-4 sm:p-6 ${
                paused ? 'telpora-beam-paused' : ''
            }`}
            aria-label="Animated WSS and Yamux multiplexing traffic flow diagram"
        >
            <div className="mb-4 flex items-center justify-between gap-3">
                <span className="font-mono text-[11px] text-white/60">
                    PUBLIC TRAFFIC → TELPORA-EDGE → WSS + YAMUX → LOCALHOST
                </span>
                <button
                    type="button"
                    onClick={() => setPaused((prev) => !prev)}
                    aria-label={paused ? 'Play packet flow animation' : 'Pause packet flow animation'}
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-white/75 transition-colors hover:border-white/30 hover:text-white"
                >
                    {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                </button>
            </div>

            {/* Mobile Vertical Stack (< md) — Zero Overlapping Nodes */}
            <div className="space-y-3 md:hidden">
                <div className="grid grid-cols-2 gap-2">
                    {SOURCES.map((src) => (
                        <div
                            key={src.label}
                            className="flex h-11 items-center gap-2.5 rounded-xl border border-white/12 bg-[#161616] px-3"
                        >
                            <BrandIcon name={src.icon} alt={src.label} className="size-4 shrink-0" onDarkSurface />
                            <span className="truncate text-xs font-medium text-white/90">{src.label}</span>
                        </div>
                    ))}
                </div>

                <div className="flex items-center justify-center py-0.5 text-[#c4e58a]/75" aria-hidden="true">
                    <ArrowDown className="size-4" />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#c4e58a]/35 bg-[#161616] px-4 py-3 shadow-[0_0_32px_rgba(196,229,138,0.1)]">
                    <div className="flex items-center gap-3">
                        <TelporaMark className="h-5 w-9 text-white" />
                        <div>
                            <p className="font-mono text-xs font-semibold text-white">telpora-edge</p>
                            <p className="font-mono text-[11px] text-[#c4e58a]">Single WSS + Yamux</p>
                        </div>
                    </div>
                    <span className="font-mono text-[11px] text-white/60">1 TLS socket</span>
                </div>

                <div className="flex items-center justify-center py-0.5 text-[#c4e58a]/75" aria-hidden="true">
                    <ArrowDown className="size-4" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                    {DESTINATIONS.map((dest) => (
                        <div
                            key={dest.label}
                            className="flex h-12 flex-col justify-center rounded-xl border border-white/12 bg-[#161616] px-3"
                        >
                            <span className="font-mono text-xs font-semibold text-white">{dest.label}</span>
                            <span className="text-[11px] text-white/60">{dest.sub}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Desktop Grid Architecture (md+) — Pixel-Locked Connectors */}
            <div className="hidden md:grid md:grid-cols-[136px_minmax(0,1fr)_144px_minmax(0,1fr)_136px] md:items-center">
                {/* Left Nodes: Official Brand Icons */}
                <div className="flex h-[272px] flex-col justify-between py-2">
                    {SOURCES.map((src) => (
                        <div
                            key={src.label}
                            className="flex h-11 items-center gap-2.5 rounded-xl border border-white/12 bg-[#161616] px-3"
                        >
                            <BrandIcon name={src.icon} alt={src.label} className="size-4 shrink-0" onDarkSurface />
                            <span className="truncate text-xs font-medium text-white/90">{src.label}</span>
                        </div>
                    ))}
                </div>

                {/* Left SVG Bezier Bridge */}
                <svg
                    viewBox="0 0 120 272"
                    className="pointer-events-none h-[272px] w-full"
                    fill="none"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id="telpora-beam-grad-l" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#c4e58a" stopOpacity="0" />
                            <stop offset="55%" stopColor="#c4e58a" stopOpacity="0.9" />
                            <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
                        </linearGradient>
                    </defs>
                    {SOURCES.map((src) => {
                        const d = `M 0 ${src.y} C 56 ${src.y}, 64 136, 120 136`;
                        return (
                            <g key={src.label}>
                                <path
                                    d={d}
                                    stroke="rgba(255,255,255,0.14)"
                                    strokeWidth="1.25"
                                    vectorEffect="non-scaling-stroke"
                                />
                                <path
                                    d={d}
                                    stroke="url(#telpora-beam-grad-l)"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    vectorEffect="non-scaling-stroke"
                                    className="telpora-beam-path"
                                    style={{ animationDelay: src.delay }}
                                />
                            </g>
                        );
                    })}
                </svg>

                {/* Center Core: Telpora Edge + Yamux Multiplexer */}
                <div className="flex flex-col items-center justify-center rounded-2xl border border-[#c4e58a]/35 bg-[#161616] px-3 py-4 text-center shadow-[0_0_40px_rgba(196,229,138,0.12)]">
                    <TelporaMark className="h-5 w-9 text-white" />
                    <span className="mt-2 font-mono text-[11px] font-semibold text-white">telpora-edge</span>
                    <span className="mt-0.5 font-mono text-[11px] text-[#c4e58a]">WSS + Yamux</span>
                </div>

                {/* Right SVG Bezier Bridge */}
                <svg
                    viewBox="0 0 120 272"
                    className="pointer-events-none h-[272px] w-full"
                    fill="none"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                >
                    <defs>
                        <linearGradient id="telpora-beam-grad-r" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#c4e58a" stopOpacity="0" />
                            <stop offset="55%" stopColor="#c4e58a" stopOpacity="0.9" />
                            <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
                        </linearGradient>
                    </defs>
                    {DESTINATIONS.map((dest) => {
                        const d = `M 0 136 C 56 136, 64 ${dest.y}, 120 ${dest.y}`;
                        return (
                            <g key={dest.label}>
                                <path
                                    d={d}
                                    stroke="rgba(255,255,255,0.14)"
                                    strokeWidth="1.25"
                                    vectorEffect="non-scaling-stroke"
                                />
                                <path
                                    d={d}
                                    stroke="url(#telpora-beam-grad-r)"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    vectorEffect="non-scaling-stroke"
                                    className="telpora-beam-path"
                                    style={{ animationDelay: dest.delay }}
                                />
                            </g>
                        );
                    })}
                </svg>

                {/* Right Nodes: Local Targets */}
                <div className="flex h-[272px] flex-col justify-between py-2">
                    {DESTINATIONS.map((dest) => (
                        <div
                            key={dest.label}
                            className="flex h-11 flex-col justify-center rounded-xl border border-white/12 bg-[#161616] px-3"
                        >
                            <span className="font-mono text-xs font-semibold text-white">{dest.label}</span>
                            <span className="text-[11px] text-white/60">{dest.sub}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
