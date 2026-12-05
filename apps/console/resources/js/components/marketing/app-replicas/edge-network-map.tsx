import { ArrowRightLeft, Radio, RotateCcw, Server, ShieldCheck } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';

interface EdgeRegion {
    id: string;
    code: string;
    city: string;
    cloudPrefix: string;
    selfHost: string;
    rttMs: number;
    sessions: number;
    x: number;
    y: number;
    labelPos: 'above' | 'below';
    failoverId: string;
}

const EDGE_REGIONS: EdgeRegion[] = [
    {
        id: 'us-west',
        code: 'us-west',
        city: 'Oregon',
        cloudPrefix: 'edge-us-west',
        selfHost: 'edge-us-west.acme.dev',
        rttMs: 24,
        sessions: 142,
        x: 148,
        y: 136,
        labelPos: 'above',
        failoverId: 'us-east',
    },
    {
        id: 'us-east',
        code: 'us-east',
        city: 'Virginia',
        cloudPrefix: 'edge-us-east',
        selfHost: 'edge-us-east.acme.dev',
        rttMs: 12,
        sessions: 284,
        x: 248,
        y: 150,
        labelPos: 'below',
        failoverId: 'eu-central',
    },
    {
        id: 'eu-central',
        code: 'eu-central',
        city: 'Frankfurt',
        cloudPrefix: 'edge-eu',
        selfHost: 'edge-eu.acme.dev',
        rttMs: 18,
        sessions: 318,
        x: 454,
        y: 120,
        labelPos: 'below',
        failoverId: 'us-east',
    },
    {
        id: 'ap-south',
        code: 'ap-south',
        city: 'Singapore',
        cloudPrefix: 'edge-ap-south',
        selfHost: 'edge-ap-south.acme.dev',
        rttMs: 36,
        sessions: 196,
        x: 664,
        y: 238,
        labelPos: 'below',
        failoverId: 'ap-northeast',
    },
    {
        id: 'ap-northeast',
        code: 'ap-northeast',
        city: 'Tokyo',
        cloudPrefix: 'edge-ap-ne',
        selfHost: 'edge-ap-ne.acme.dev',
        rttMs: 41,
        sessions: 164,
        x: 752,
        y: 148,
        labelPos: 'below',
        failoverId: 'ap-south',
    },
];

// Clean coarse continental silhouette polygons for crisp dot-matrix world rendering
const LAND_POLYGONS: Array<Array<[number, number]>> = [
    [
        [74, 62],
        [176, 52],
        [278, 66],
        [308, 102],
        [268, 154],
        [218, 186],
        [188, 214],
        [162, 200],
        [136, 152],
        [92, 114],
    ],
    [
        [306, 36],
        [374, 34],
        [386, 68],
        [334, 84],
    ],
    [
        [232, 218],
        [286, 226],
        [324, 262],
        [302, 316],
        [264, 354],
        [244, 336],
        [238, 278],
        [218, 246],
    ],
    [
        [406, 86],
        [454, 62],
        [516, 68],
        [534, 112],
        [496, 146],
        [448, 148],
        [408, 134],
    ],
    [
        [406, 162],
        [488, 160],
        [532, 198],
        [528, 266],
        [486, 326],
        [454, 318],
        [434, 248],
        [394, 210],
    ],
    [
        [524, 66],
        [664, 58],
        [784, 78],
        [798, 128],
        [756, 182],
        [692, 224],
        [638, 232],
        [594, 202],
        [552, 174],
        [524, 132],
    ],
    [
        [744, 132],
        [766, 134],
        [768, 164],
        [744, 164],
    ],
    [
        [652, 234],
        [716, 238],
        [720, 258],
        [656, 256],
    ],
    [
        [684, 276],
        [768, 274],
        [790, 316],
        [752, 344],
        [690, 332],
    ],
];

function pointInPolygon(px: number, py: number, polygon: Array<[number, number]>): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

function buildArcPath(x1: number, y1: number, x2: number, y2: number, lift = 50): string {
    const mx = (x1 + x2) / 2;
    const my = Math.min(y1, y2) - lift;
    return `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
}

interface DrainEvent {
    id: number;
    time: string;
    tone: 'neutral' | 'warn' | 'lime';
    text: string;
}

export function EdgeNetworkMap({ tunnelDomain = 'tlpr.cc' }: { tunnelDomain?: string }) {
    const prefersReduced = useReducedMotion();
    const [topology, setTopology] = useState<'cloud' | 'self-hosted'>('cloud');
    const [activeRegionId, setActiveRegionId] = useState<string>('eu-central');
    const [drainingRegionId, setDrainingRegionId] = useState<string | null>(null);
    const [drainPhase, setDrainPhase] = useState<'idle' | 'draining' | 'migrated'>('idle');
    const [events, setEvents] = useState<DrainEvent[]>([
        {
            id: 1,
            time: '00.00s',
            tone: 'lime',
            text: `telporad connected -> wss://edge-eu.${tunnelDomain} (Yamux v1)`,
        },
        {
            id: 2,
            time: '00.02s',
            tone: 'neutral',
            text: 'Route synced across eu-central edge mesh (15s heartbeat)',
        },
    ]);
    const timersRef = useRef<number[]>([]);

    const worldDots = useMemo(() => {
        const dots: Array<{ x: number; y: number }> = [];
        const step = 12;
        for (let y = 34; y <= 358; y += step) {
            for (let x = 66; x <= 808; x += step) {
                if (LAND_POLYGONS.some((poly) => pointInPolygon(x, y, poly))) {
                    dots.push({ x, y });
                }
            }
        }
        return dots;
    }, []);

    useEffect(() => {
        return () => {
            for (const t of timersRef.current) {
                window.clearTimeout(t);
            }
        };
    }, []);

    const clearTimers = () => {
        for (const t of timersRef.current) {
            window.clearTimeout(t);
        }
        timersRef.current = [];
    };

    const activeRegion = EDGE_REGIONS.find((r) => r.id === activeRegionId) ?? EDGE_REGIONS[2];
    const drainingRegion = drainingRegionId ? (EDGE_REGIONS.find((r) => r.id === drainingRegionId) ?? null) : null;

    const resolveHost = (region: EdgeRegion) =>
        topology === 'cloud' ? `${region.cloudPrefix}.${tunnelDomain}` : region.selfHost;

    const handleSelectRegion = (region: EdgeRegion) => {
        if (region.id === drainingRegionId) return;
        clearTimers();
        setActiveRegionId(region.id);
        setDrainPhase('idle');
        setDrainingRegionId(null);
        const host = resolveHost(region);
        setEvents([
            {
                id: Date.now(),
                time: '00.00s',
                tone: 'lime',
                text: `Switched edge -> wss://${host} (${region.rttMs}ms RTT)`,
            },
            {
                id: Date.now() + 1,
                time: '00.02s',
                tone: 'neutral',
                text: `Route synced across ${region.code} edge mesh (15s heartbeat)`,
            },
        ]);
    };

    const handleSimulateDrain = () => {
        clearTimers();
        const source = activeRegion;
        const target = EDGE_REGIONS.find((r) => r.id === source.failoverId) ?? EDGE_REGIONS[1];
        const targetHost = resolveHost(target);

        setDrainingRegionId(source.id);
        setDrainPhase('draining');
        setEvents([
            {
                id: Date.now(),
                time: '00.00s',
                tone: 'warn',
                text: `Graceful drain started on ${source.city} -> readiness set to 503`,
            },
            {
                id: Date.now() + 1,
                time: '00.05s',
                tone: 'warn',
                text: `Notified ${source.sessions} active daemons to migrate cleanly`,
            },
        ]);

        const t1 = window.setTimeout(() => {
            setActiveRegionId(target.id);
            setDrainPhase('migrated');
            setEvents((prev) => [
                ...prev,
                {
                    id: Date.now() + 2,
                    time: '00.14s',
                    tone: 'lime',
                    text: `Reconnected -> wss://${targetHost} (0 dropped requests · 45s grace hold)`,
                },
            ]);
        }, 720);

        timersRef.current.push(t1);
    };

    const handleRestore = () => {
        clearTimers();
        setDrainingRegionId(null);
        setDrainPhase('idle');
        setEvents([
            {
                id: Date.now(),
                time: '00.00s',
                tone: 'lime',
                text: `All 5 edge regions healthy · ${activeRegion.city} serving ${activeRegion.sessions} sockets`,
            },
        ]);
    };

    const meshPairs: Array<[string, string]> = [
        ['us-west', 'us-east'],
        ['us-east', 'eu-central'],
        ['eu-central', 'ap-south'],
        ['ap-south', 'ap-northeast'],
        ['us-west', 'ap-northeast'],
    ];

    const hostName = resolveHost(activeRegion);

    return (
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#101010] text-white shadow-[0_28px_72px_rgba(0,0,0,0.22)] dark:shadow-[0_32px_84px_rgba(0,0,0,0.6)]">
            {/* Header Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4 sm:px-7">
                <div className="flex items-center gap-3">
                    <span className="relative flex size-2.5 items-center justify-center">
                        {!prefersReduced ? (
                            <span
                                className={`telpora-live-ring absolute inline-flex size-2.5 rounded-full ${
                                    drainPhase === 'draining' ? 'bg-amber-400' : 'bg-[#c4e58a]'
                                }`}
                            />
                        ) : null}
                        <span
                            className={`relative inline-flex size-1.5 rounded-full ${
                                drainPhase === 'draining' ? 'bg-amber-400' : 'bg-[#c4e58a]'
                            }`}
                        />
                    </span>
                    <span className="font-mono text-xs text-white/90">
                        {topology === 'cloud' ? 'Telpora Managed Edge Mesh' : 'Self-Hosted Multi-Region Cluster'}
                    </span>
                    <span className="hidden font-mono text-[11px] text-white/60 sm:inline">
                        · Interactive failover simulation
                    </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-full border border-white/12 bg-white/[0.04] p-0.5 font-mono text-[11px]">
                        <button
                            type="button"
                            onClick={() => setTopology('cloud')}
                            className={`rounded-full px-3 py-1 transition-colors ${
                                topology === 'cloud'
                                    ? 'bg-white font-semibold text-black'
                                    : 'text-white/65 hover:text-white'
                            }`}
                        >
                            Managed Cloud
                        </button>
                        <button
                            type="button"
                            onClick={() => setTopology('self-hosted')}
                            className={`rounded-full px-3 py-1 transition-colors ${
                                topology === 'self-hosted'
                                    ? 'bg-white font-semibold text-black'
                                    : 'text-white/65 hover:text-white'
                            }`}
                        >
                            Self-Hosted
                        </button>
                    </div>

                    {drainPhase === 'idle' ? (
                        <button
                            type="button"
                            onClick={handleSimulateDrain}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#c4e58a] px-3.5 py-1.5 text-xs font-semibold text-[#101010] transition-opacity hover:opacity-90"
                        >
                            <ArrowRightLeft className="size-3.5" />
                            Simulate SIGTERM Drain
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleRestore}
                            className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/14"
                        >
                            <RotateCcw className="size-3.5" />
                            Restore Node
                        </button>
                    )}
                </div>
            </div>

            {/* Map + Live Edge Telemetry */}
            <div className="grid lg:grid-cols-12">
                {/* Interactive Dot-Matrix SVG World Map — balanced vertical flex with pinned footer bar */}
                <div className="relative flex flex-col justify-between border-b border-white/10 px-5 pt-5 pb-4 sm:px-6 lg:col-span-8 lg:border-r lg:border-b-0">
                    <div className="flex flex-1 items-center justify-center py-1">
                        <svg
                            viewBox="52 24 768 340"
                            role="img"
                            aria-label="Interactive multi-region Telpora edge network map"
                            className="h-auto w-full select-none"
                        >
                            <defs>
                                <radialGradient id="edge-node-glow" cx="50%" cy="50%" r="50%">
                                    <stop offset="0%" stopColor="#c4e58a" stopOpacity="0.48" />
                                    <stop offset="100%" stopColor="#c4e58a" stopOpacity="0" />
                                </radialGradient>
                                <radialGradient id="edge-warn-glow" cx="50%" cy="50%" r="50%">
                                    <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.5" />
                                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
                                </radialGradient>
                            </defs>

                            {/* Dot-Matrix World Continents */}
                            <g fill="rgba(255,255,255,0.16)">
                                {worldDots.map((dot) => (
                                    <circle key={`${dot.x}-${dot.y}`} cx={dot.x} cy={dot.y} r="1.45" />
                                ))}
                            </g>

                            {/* Inter-Region Mesh Arcs */}
                            {meshPairs.map(([aId, bId]) => {
                                const a = EDGE_REGIONS.find((r) => r.id === aId);
                                const b = EDGE_REGIONS.find((r) => r.id === bId);
                                if (!a || !b) return null;
                                const isActiveLink =
                                    (a.id === activeRegion.id || b.id === activeRegion.id) &&
                                    a.id !== drainingRegionId &&
                                    b.id !== drainingRegionId;
                                const d = buildArcPath(a.x, a.y, b.x, b.y, 44);
                                return (
                                    <g key={`${aId}-${bId}`}>
                                        <path
                                            d={d}
                                            fill="none"
                                            stroke={isActiveLink ? 'rgba(196,229,138,0.28)' : 'rgba(255,255,255,0.08)'}
                                            strokeWidth={isActiveLink ? '1.2' : '0.9'}
                                            strokeDasharray={isActiveLink ? undefined : '3 5'}
                                        />
                                        {isActiveLink && !prefersReduced ? (
                                            <path
                                                d={d}
                                                fill="none"
                                                stroke="#c4e58a"
                                                strokeWidth="2"
                                                strokeLinecap="round"
                                                className="telpora-beam-path"
                                            />
                                        ) : null}
                                    </g>
                                );
                            })}

                            {/* Failover Hand-off Arc during SIGTERM Drain */}
                            {drainingRegion && drainPhase === 'migrated' ? (
                                <path
                                    d={buildArcPath(
                                        drainingRegion.x,
                                        drainingRegion.y,
                                        activeRegion.x,
                                        activeRegion.y,
                                        66,
                                    )}
                                    fill="none"
                                    stroke="#c4e58a"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeDasharray="6 4"
                                />
                            ) : null}

                            {/* Interactive Edge Nodes */}
                            {EDGE_REGIONS.map((region) => {
                                const isActive = region.id === activeRegion.id;
                                const isDraining = region.id === drainingRegionId;
                                const labelOffsetY = region.labelPos === 'above' ? -22 : 22;
                                return (
                                    <g
                                        key={region.id}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={`Select edge region ${region.city} (${region.code})`}
                                        onClick={() => handleSelectRegion(region)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                handleSelectRegion(region);
                                            }
                                        }}
                                        className="cursor-pointer rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c4e58a]"
                                    >
                                        {isActive ? (
                                            <circle cx={region.x} cy={region.y} r="28" fill="url(#edge-node-glow)" />
                                        ) : null}
                                        {isDraining ? (
                                            <circle cx={region.x} cy={region.y} r="26" fill="url(#edge-warn-glow)" />
                                        ) : null}

                                        <circle
                                            cx={region.x}
                                            cy={region.y}
                                            r={isActive || isDraining ? 11 : 7}
                                            fill="transparent"
                                            stroke={
                                                isDraining
                                                    ? 'rgba(245,158,11,0.75)'
                                                    : isActive
                                                      ? 'rgba(196,229,138,0.85)'
                                                      : 'rgba(255,255,255,0.28)'
                                            }
                                            strokeWidth="1.25"
                                        />
                                        <circle
                                            cx={region.x}
                                            cy={region.y}
                                            r={isActive || isDraining ? 4.5 : 3.2}
                                            fill={isDraining ? '#f59e0b' : isActive ? '#c4e58a' : '#ffffff'}
                                        />

                                        {/* Non-overlapping Label Chip */}
                                        <g transform={`translate(${region.x}, ${region.y + labelOffsetY})`}>
                                            <rect
                                                x="-48"
                                                y="-9"
                                                width="96"
                                                height="18"
                                                rx="9"
                                                fill={isActive ? '#1b1f14' : '#141414'}
                                                stroke={
                                                    isDraining
                                                        ? 'rgba(245,158,11,0.6)'
                                                        : isActive
                                                          ? 'rgba(196,229,138,0.55)'
                                                          : 'rgba(255,255,255,0.12)'
                                                }
                                            />
                                            <text
                                                x="0"
                                                y="3.5"
                                                textAnchor="middle"
                                                fill={isDraining ? '#fbbf24' : isActive ? '#c4e58a' : '#d4d4d4'}
                                                fontSize="9.5"
                                                fontFamily="ui-monospace, SFMono-Regular, monospace"
                                            >
                                                {region.city} · {isDraining ? '503' : `${region.rttMs}ms`}
                                            </text>
                                        </g>
                                    </g>
                                );
                            })}
                        </svg>
                    </div>

                    {/* Quick Region Selector Bar pinned cleanly to bottom of map column */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3.5">
                        <div className="flex flex-wrap gap-1.5">
                            {EDGE_REGIONS.map((region) => {
                                const selected = region.id === activeRegion.id;
                                const draining = region.id === drainingRegionId;
                                return (
                                    <button
                                        key={region.id}
                                        type="button"
                                        onClick={() => handleSelectRegion(region)}
                                        className={`rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                            draining
                                                ? 'border-amber-400/50 bg-amber-400/10 text-amber-300'
                                                : selected
                                                  ? 'border-[#c4e58a]/60 bg-[#c4e58a]/15 text-[#c4e58a]'
                                                  : 'border-white/10 bg-white/[0.03] text-white/60 hover:text-white'
                                        }`}
                                    >
                                        {region.code}
                                    </button>
                                );
                            })}
                        </div>
                        <span className="font-mono text-[11px] text-white/60">Click any edge node to inspect</span>
                    </div>
                </div>

                {/* Live Telemetry & Drain Inspector */}
                <div className="flex flex-col justify-between p-5 lg:col-span-4">
                    <div className="space-y-4">
                        <div>
                            <div className="flex items-center justify-between">
                                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/60">
                                    Active Edge Region
                                </span>
                                <span
                                    className={`font-mono text-[11px] ${
                                        drainPhase === 'draining' ? 'text-amber-300' : 'text-[#c4e58a]'
                                    }`}
                                >
                                    {drainPhase === 'draining'
                                        ? '503 Draining'
                                        : drainPhase === 'migrated'
                                          ? 'Failover Complete'
                                          : '200 Healthy'}
                                </span>
                            </div>
                            <p className="mt-1 text-xl font-semibold text-white">
                                {activeRegion.city}{' '}
                                <span className="font-mono text-sm font-normal text-white/50">
                                    ({activeRegion.code})
                                </span>
                            </p>
                            <p className="mt-0.5 truncate font-mono text-xs text-white/60">{hostName}</p>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                                <p className="font-mono text-[10px] uppercase text-white/60">Simulated RTT</p>
                                <p className="mt-1 font-mono text-xl font-semibold text-[#c4e58a] tabular-nums">
                                    {activeRegion.rttMs}ms
                                </p>
                            </div>
                            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                                <p className="font-mono text-[10px] uppercase text-white/60">Yamux Sockets</p>
                                <p className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                                    {activeRegion.sessions}
                                </p>
                            </div>
                        </div>

                        <div className="space-y-2 rounded-2xl border border-white/10 bg-[#0b0b0b] p-3 font-mono text-[11px]">
                            <div className="flex items-center justify-between text-white/50">
                                <span className="inline-flex items-center gap-1.5">
                                    <Server className="size-3 text-[#c4e58a]" />
                                    Route Sync
                                </span>
                                <span className="text-white/80">15s heartbeat</span>
                            </div>
                            <div className="flex items-center justify-between border-t border-white/8 pt-2 text-white/50">
                                <span className="inline-flex items-center gap-1.5">
                                    <ShieldCheck className="size-3 text-[#c4e58a]" />
                                    TLS Provisioning
                                </span>
                                <span className="text-white/80">Automatic ACME</span>
                            </div>
                        </div>

                        {/* Live Event Feed */}
                        <div className="space-y-2">
                            <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-white/45">
                                <Radio className="size-3 text-[#c4e58a]" />
                                Edge Failover Stream
                            </p>
                            <div className="space-y-1.5 font-mono text-[11px]">
                                {events.map((ev) => (
                                    <motion.div
                                        key={ev.id}
                                        initial={prefersReduced ? false : { opacity: 0, x: -6 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        transition={{ duration: 0.22 }}
                                        className="rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2 leading-relaxed"
                                    >
                                        <span className="mr-2 text-white/35">{ev.time}</span>
                                        <span
                                            className={
                                                ev.tone === 'warn'
                                                    ? 'text-amber-300'
                                                    : ev.tone === 'lime'
                                                      ? 'text-[#c4e58a]'
                                                      : 'text-white/75'
                                            }
                                        >
                                            {ev.text}
                                        </span>
                                    </motion.div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <p className="mt-4 border-t border-white/8 pt-3.5 font-mono text-[11px] leading-relaxed text-white/60">
                        {topology === 'cloud'
                            ? 'Clients auto-probe lowest RTT across healthy regions and keep tunnels alive for 45s during hand-off.'
                            : 'Run standalone telpora-edge binaries in any region to operate your own private global mesh.'}
                    </p>
                </div>
            </div>
        </div>
    );
}
