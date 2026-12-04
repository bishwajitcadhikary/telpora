import { TelporaMark } from '@telpora/ui/app-shell';
import { Pause, Play } from 'lucide-react';
import { useState } from 'react';

import { BrandIcon, type BrandIconName } from '@/components/marketing/brand-icon';

const SOURCES: Array<{ icon: BrandIconName; label: string; y: number; delay: string }> = [
    { icon: 'stripe', label: 'Stripe', y: 42, delay: '0s' },
    { icon: 'github', label: 'GitHub', y: 108, delay: '0.45s' },
    { icon: 'openai', label: 'OpenAI', y: 174, delay: '0.9s' },
    { icon: 'cursor', label: 'Cursor', y: 240, delay: '1.35s' },
];

const DESTINATIONS: Array<{ label: string; sub: string; y: number; delay: string }> = [
    { label: ':3000', sub: 'Web App', y: 42, delay: '0.35s' },
    { label: ':8000', sub: 'API Route', y: 108, delay: '0.8s' },
    { label: ':5432', sub: 'Raw TCP', y: 174, delay: '1.25s' },
    { label: ':4040', sub: 'Inspector', y: 240, delay: '1.7s' },
];

export function YamuxFlowDiagram() {
    const [paused, setPaused] = useState(false);

    return (
        <div
            className={`relative overflow-hidden rounded-2xl border border-white/10 bg-[#0d0d0d] p-5 sm:p-6 ${
                paused ? 'telpora-beam-paused' : ''
            }`}
            aria-label="Animated WSS and Yamux multiplexing traffic flow diagram"
        >
            <div className="mb-4 flex items-center justify-between">
                <span className="font-mono text-[11px] text-white/50">
                    PUBLIC TRAFFIC → TELPORA-EDGE → SINGLE WSS+YAMUX → LOCALHOST
                </span>
                <button
                    type="button"
                    onClick={() => setPaused((prev) => !prev)}
                    aria-label={paused ? 'Play packet flow animation' : 'Pause packet flow animation'}
                    className="inline-flex size-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-white/70 transition-colors hover:border-white/30 hover:text-white"
                >
                    {paused ? <Play className="size-3" /> : <Pause className="size-3" />}
                </button>
            </div>

            <div className="relative mx-auto h-[282px] w-full max-w-[680px]">
                {/* Animated SVG Hairline Paths + Glowing Lime Light-Comet Pulses */}
                <svg
                    viewBox="0 0 680 282"
                    className="pointer-events-none absolute inset-0 size-full"
                    fill="none"
                    preserveAspectRatio="none"
                >
                    <defs>
                        <linearGradient id="telpora-beam-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#c4e58a" stopOpacity="0" />
                            <stop offset="55%" stopColor="#c4e58a" stopOpacity="0.9" />
                            <stop offset="100%" stopColor="#ffffff" stopOpacity="1" />
                        </linearGradient>
                    </defs>

                    {/* Left sources -> Center Edge */}
                    {SOURCES.map((src) => {
                        const d = `M 128 ${src.y} C 205 ${src.y}, 215 141, 272 141`;
                        return (
                            <g key={src.label}>
                                <path d={d} stroke="rgba(255,255,255,0.12)" strokeWidth="1.25" />
                                <path
                                    d={d}
                                    stroke="url(#telpora-beam-grad)"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    className="telpora-beam-path"
                                    style={{ animationDelay: src.delay }}
                                />
                            </g>
                        );
                    })}

                    {/* Center Edge -> Right local ports */}
                    {DESTINATIONS.map((dest) => {
                        const d = `M 408 141 C 465 141, 475 ${dest.y}, 552 ${dest.y}`;
                        return (
                            <g key={dest.label}>
                                <path d={d} stroke="rgba(255,255,255,0.12)" strokeWidth="1.25" />
                                <path
                                    d={d}
                                    stroke="url(#telpora-beam-grad)"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    className="telpora-beam-path"
                                    style={{ animationDelay: dest.delay }}
                                />
                            </g>
                        );
                    })}
                </svg>

                {/* Left Nodes: Official Brand Icons */}
                <div className="absolute top-0 left-0 flex h-full w-[128px] flex-col justify-between py-4">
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

                {/* Center Core: Telpora Edge + Yamux Multiplexer */}
                <div className="absolute top-1/2 left-1/2 flex w-[136px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-2xl border border-[#c4e58a]/35 bg-[#161616] px-3 py-4 text-center shadow-[0_0_40px_rgba(196,229,138,0.12)]">
                    <TelporaMark className="h-5 w-9 text-white" />
                    <span className="mt-2 font-mono text-[11px] font-semibold text-white">telpora-edge</span>
                    <span className="mt-0.5 font-mono text-[10px] text-[#c4e58a]">WSS + Yamux</span>
                </div>

                {/* Right Nodes: Local Targets */}
                <div className="absolute top-0 right-0 flex h-full w-[128px] flex-col justify-between py-4">
                    {DESTINATIONS.map((dest) => (
                        <div
                            key={dest.label}
                            className="flex h-11 flex-col justify-center rounded-xl border border-white/12 bg-[#161616] px-3"
                        >
                            <span className="font-mono text-xs font-semibold text-white">{dest.label}</span>
                            <span className="text-[10px] text-white/50">{dest.sub}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}
