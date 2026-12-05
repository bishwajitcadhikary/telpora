import { TelporaMark } from '@telpora/ui/app-shell';
import {
    Activity,
    Check,
    ChevronLeft,
    ChevronRight,
    Copy,
    Inbox,
    LayoutDashboard,
    Pause,
    PauseCircle,
    Play,
    Plus,
    Radio,
    RotateCcw,
    Shield,
    Sparkles,
    Zap,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { BrandIcon, type BrandIconName } from '@/components/marketing/brand-icon';

type ReplicaTab = 'overview' | 'inspector' | 'intercept' | 'inbox';
export type SandboxEventKind = 'stripe' | 'openai' | 'error500';

interface WorkbenchReplicaProps {
    tunnelDomain?: string;
    initialTab?: ReplicaTab;
    onEventFired?: (kind: SandboxEventKind) => void;
}

interface DemoTrafficRow {
    id: string;
    status: number;
    method: string;
    path: string;
    decoder: string;
    icon?: BrandIconName;
    summary: string;
    latency: string;
    kind?: SandboxEventKind;
    reqHeaders: Array<[string, string]>;
    resBody: string;
    diffLines?: Array<{ kind: 'remove' | 'add'; text: string }>;
}

const SSE_TOKENS = [
    'Inspecting ',
    'Yamux ',
    'stream ',
    '#14 ',
    'on ',
    '127.0.0.1:3000... ',
    'HMAC ',
    'verified, ',
    'zero ',
    'dropped ',
    'frames.',
];

const INITIAL_TRAFFIC: DemoTrafficRow[] = [
    {
        id: 'req_01',
        status: 200,
        method: 'POST',
        path: '/webhooks/stripe',
        decoder: 'Stripe',
        icon: 'stripe',
        summary: 'invoice.paid · $49.00',
        latency: '28ms',
        kind: 'stripe',
        reqHeaders: [
            ['stripe-signature', 't=1733336102,v1=8d4f...a12c'],
            ['content-type', 'application/json'],
            ['x-telpora-edge-hmac', 'verified (stripe)'],
        ],
        resBody: '{\n  "received": true,\n  "invoice": "in_1QW92x",\n  "workspace": "acme-prod"\n}',
    },
    {
        id: 'req_02',
        status: 500,
        method: 'POST',
        path: '/api/orders/checkout',
        decoder: 'HTTP',
        summary: 'missing_vat_id · Diff ready',
        latency: '142ms',
        kind: 'error500',
        reqHeaders: [
            ['content-type', 'application/json'],
            ['x-request-id', 'req_9a2f7c10'],
            ['authorization', '[redacted]'],
        ],
        resBody: '{\n  "error": "tax_rate_missing",\n  "country": "DE",\n  "hint": "Replay with vat_id header"\n}',
        diffLines: [
            { kind: 'remove', text: '"status": 500, "error": "tax_rate_missing"' },
            { kind: 'add', text: '"status": 200, "order_id": "ord_49201", "vat_verified": true' },
        ],
    },
    {
        id: 'req_03',
        status: 200,
        method: 'POST',
        path: '/v1/chat/completions',
        decoder: 'OpenAI SSE',
        icon: 'openai',
        summary: '412 tokens · gpt-4.1',
        latency: '618ms',
        kind: 'openai',
        reqHeaders: [
            ['accept', 'text/event-stream'],
            ['content-type', 'application/json'],
            ['x-telpora-stream', 'sse (24 chunks)'],
        ],
        resBody:
            'data: {"choices":[{"delta":{"content":"Inspecting Yamux stream #14 on 127.0.0.1:3000..."}}]}\ndata: [DONE]',
    },
    {
        id: 'req_04',
        status: 101,
        method: 'WS',
        path: '/__vite_hmr',
        decoder: 'Vite HMR',
        icon: 'vitejs',
        summary: '14 frames · connected',
        latency: 'live',
        reqHeaders: [
            ['upgrade', 'websocket'],
            ['sec-websocket-protocol', 'vite-hmr'],
            ['x-telpora-vite-pair', 'public/hot synced'],
        ],
        resBody: '{"type":"update","updates":[{"type":"js-update","path":"/src/app.tsx"}]}',
    },
    {
        id: 'req_05',
        status: 200,
        method: 'POST',
        path: '/webhooks/github',
        decoder: 'GitHub',
        icon: 'github',
        summary: 'pull_request.opened · #142',
        latency: '19ms',
        reqHeaders: [
            ['x-hub-signature-256', 'sha256=3e9a...f041'],
            ['x-github-event', 'pull_request'],
            ['x-telpora-edge-hmac', 'verified (github)'],
        ],
        resBody: '{\n  "ok": true,\n  "repo": "acme/storefront",\n  "pr": 142\n}',
    },
    {
        id: 'req_06',
        status: 200,
        method: 'POST',
        path: '/webhooks/shopify',
        decoder: 'Shopify',
        icon: 'shopify',
        summary: 'orders/create · #8921',
        latency: '34ms',
        reqHeaders: [
            ['x-shopify-hmac-sha256', 'k8P1...2aQ='],
            ['x-shopify-topic', 'orders/create'],
            ['x-telpora-edge-hmac', 'verified (shopify)'],
        ],
        resBody: '{\n  "synced": true,\n  "order_number": 8921\n}',
    },
];

function statusToneClass(status: number): string {
    if (status >= 500) return 'text-destructive bg-destructive/10';
    if (status >= 200 && status < 300) return 'text-success bg-success/10';
    return 'text-muted-foreground bg-muted';
}

function buildSparklinePoints(values: number[]): string {
    const max = Math.max(...values, 1);
    const min = Math.min(...values, 0);
    const span = Math.max(max - min, 1);
    return values
        .map((val, idx) => {
            const x = (idx / Math.max(values.length - 1, 1)) * 96;
            const y = 20 - ((val - min) / span) * 16;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
}

export function WorkbenchReplica({
    tunnelDomain = 'tlpr.cc',
    initialTab = 'overview',
    onEventFired,
}: WorkbenchReplicaProps) {
    const prefersReduced = useReducedMotion();
    const [activeTab, setActiveTab] = useState<ReplicaTab>(initialTab);
    const [liveStreaming, setLiveStreaming] = useState(true);
    const [traffic, setTraffic] = useState<DemoTrafficRow[]>(INITIAL_TRAFFIC);
    const [sparkline, setSparkline] = useState<number[]>([24, 38, 32, 54, 48, 66, 52, 74, 62, 70]);
    const [totalMb, setTotalMb] = useState<number>(12.4);
    const [selectedReqId, setSelectedReqId] = useState<string>('req_01');
    const [copiedUrl, setCopiedUrl] = useState(false);
    const [replayedIds, setReplayedIds] = useState<string[]>([]);
    const [pausedResolved, setPausedResolved] = useState<'paused' | 'forwarded' | 'mocked'>('paused');
    const [sseProgress, setSseProgress] = useState<number>(SSE_TOKENS.length);
    const [isStreamingSse, setIsStreamingSse] = useState(false);
    const seqRef = useRef(7);
    const sseTimerRef = useRef<number | null>(null);

    // Gentle live background pulse when liveStreaming is active on overview
    useEffect(() => {
        if (prefersReduced || !liveStreaming || activeTab !== 'overview') return;
        const timer = window.setInterval(() => {
            setTraffic((prev) => {
                if (prev.length < 2) return prev;
                const [first, ...rest] = prev;
                return [...rest, first];
            });
            setSparkline((prev) => [...prev.slice(1), Math.round(35 + Math.random() * 48)]);
            setTotalMb((prev) => Number((prev + 0.2).toFixed(1)));
        }, 3600);
        return () => window.clearInterval(timer);
    }, [prefersReduced, liveStreaming, activeTab]);

    useEffect(() => {
        return () => {
            if (sseTimerRef.current !== null) {
                window.clearInterval(sseTimerRef.current);
            }
        };
    }, []);

    const startSseStream = () => {
        if (prefersReduced) {
            setSseProgress(SSE_TOKENS.length);
            return;
        }
        if (sseTimerRef.current !== null) {
            window.clearInterval(sseTimerRef.current);
        }
        setSseProgress(1);
        setIsStreamingSse(true);
        sseTimerRef.current = window.setInterval(() => {
            setSseProgress((prev) => {
                if (prev >= SSE_TOKENS.length) {
                    if (sseTimerRef.current !== null) {
                        window.clearInterval(sseTimerRef.current);
                        sseTimerRef.current = null;
                    }
                    setIsStreamingSse(false);
                    return SSE_TOKENS.length;
                }
                return prev + 1;
            });
        }, 120);
    };

    const fireTestEvent = (kind: SandboxEventKind) => {
        const idNum = seqRef.current++;
        const id = `req_${idNum.toString().padStart(2, '0')}`;
        const amount = 29 + (idNum % 7) * 10;

        const newRow: DemoTrafficRow =
            kind === 'stripe'
                ? {
                      id,
                      status: 200,
                      method: 'POST',
                      path: '/webhooks/stripe',
                      decoder: 'Stripe',
                      icon: 'stripe',
                      summary: `charge.succeeded · $${amount}.00`,
                      latency: `${18 + (idNum % 14)}ms`,
                      kind: 'stripe',
                      reqHeaders: [
                          ['stripe-signature', `t=1733336${idNum}2,v1=9f2e...b41a`],
                          ['content-type', 'application/json'],
                          ['x-telpora-edge-hmac', 'verified (stripe)'],
                      ],
                      resBody: `{\n  "received": true,\n  "charge": "ch_3QW${idNum}x",\n  "amount_cents": ${amount * 100}\n}`,
                  }
                : kind === 'openai'
                  ? {
                        id,
                        status: 200,
                        method: 'POST',
                        path: '/v1/chat/completions',
                        decoder: 'OpenAI SSE',
                        icon: 'openai',
                        summary: `live stream · gpt-4.1`,
                        latency: `${380 + (idNum % 9) * 24}ms`,
                        kind: 'openai',
                        reqHeaders: [
                            ['accept', 'text/event-stream'],
                            ['content-type', 'application/json'],
                            ['x-telpora-stream', 'sse (live chunks)'],
                        ],
                        resBody: 'data: {"choices":[{"delta":{"content":"Inspecting Yamux stream..."}}]}\ndata: [DONE]',
                    }
                  : {
                        id,
                        status: 500,
                        method: 'POST',
                        path: '/api/orders/checkout',
                        decoder: 'HTTP',
                        summary: 'missing_vat_id · Click to diff',
                        latency: `${118 + (idNum % 25)}ms`,
                        kind: 'error500',
                        reqHeaders: [
                            ['content-type', 'application/json'],
                            ['x-request-id', `req_${idNum}f7c10`],
                            ['authorization', '[redacted]'],
                        ],
                        resBody:
                            '{\n  "error": "tax_rate_missing",\n  "country": "DE",\n  "hint": "Click Replay to verify fix & inspect diff"\n}',
                        diffLines: [
                            { kind: 'remove', text: '"status": 500, "error": "tax_rate_missing"' },
                            { kind: 'add', text: '"status": 200, "order_id": "ord_49201", "vat_verified": true' },
                        ],
                    };

        setTraffic((prev) => [newRow, ...prev.slice(0, 7)]);
        setSelectedReqId(id);
        setSparkline((prev) => [...prev.slice(1), kind === 'error500' ? 92 : kind === 'openai' ? 86 : 78]);
        setTotalMb((prev) => Number((prev + 0.4).toFixed(1)));
        onEventFired?.(kind);
    };

    const visibleTraffic = traffic.slice(0, 4);
    const selectedReq = traffic.find((row) => row.id === selectedReqId) ?? traffic[0];
    const primaryUrl = `https://app.${tunnelDomain}`;
    const isReplayed = replayedIds.includes(selectedReq.id);

    const handleCopyUrl = () => {
        void navigator.clipboard?.writeText(primaryUrl);
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 1600);
    };

    const handleReplay = (id: string) => {
        setReplayedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
        if (selectedReq.kind === 'openai') {
            startSseStream();
        }
    };

    const navItems: Array<{ id: ReplicaTab; label: string; icon: typeof LayoutDashboard; count?: number }> = [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'inspector', label: 'Inspector', icon: Activity, count: traffic.length },
        { id: 'intercept', label: 'Intercept', icon: PauseCircle, count: pausedResolved === 'paused' ? 1 : 0 },
        { id: 'inbox', label: 'Webhook Inbox', icon: Inbox, count: 2 },
    ];

    return (
        <div
            aria-label="Interactive Telpora Desktop Workbench preview"
            className="relative overflow-hidden rounded-3xl border border-border bg-background shadow-[0_30px_80px_rgba(0,0,0,0.14)] dark:shadow-[0_36px_96px_rgba(0,0,0,0.72)]"
        >
            {/* 44px Borderless Desktop Titlebar */}
            <div className="flex min-h-11 items-center justify-between gap-2 border-b border-border/60 bg-background px-3.5 py-2 sm:px-4">
                <div className="hidden items-center gap-3 sm:flex">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                        <span className="size-2.5 rounded-full bg-foreground/15" />
                        <span className="size-2.5 rounded-full bg-foreground/15" />
                        <span className="size-2.5 rounded-full bg-foreground/15" />
                    </div>
                    <div className="flex items-center gap-1 text-muted-foreground/60" aria-hidden="true">
                        <ChevronLeft className="size-3.5" />
                        <ChevronRight className="size-3.5" />
                    </div>
                </div>

                <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-muted-foreground">
                    <span className="relative flex size-2 shrink-0 items-center justify-center">
                        {liveStreaming && !prefersReduced ? (
                            <span className="telpora-live-ring absolute inline-flex size-2 rounded-full bg-success-solid" />
                        ) : null}
                        <span className="relative inline-flex size-1.5 rounded-full bg-success-solid" />
                    </span>
                    <span className="truncate">
                        <span className="hidden sm:inline">telporad connected · </span>eu-central · 18ms
                    </span>
                </div>

                <button
                    type="button"
                    onClick={() => setLiveStreaming((prev) => !prev)}
                    aria-label={liveStreaming ? 'Pause live traffic simulation' : 'Resume live traffic simulation'}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                >
                    {liveStreaming ? <Pause className="size-2.5" /> : <Play className="size-2.5" />}
                    {liveStreaming ? 'Live' : 'Paused'}
                </button>
            </div>

            {/* Layered Surface Shell: Fixed-Width Desktop Sidebar + Fluid Main Canvas */}
            <div className="grid min-h-[468px] grid-cols-1 md:grid-cols-[204px_minmax(0,1fr)]">
                {/* Floating Card Sidebar */}
                <aside className="flex min-w-0 flex-col justify-between border-b border-border/60 bg-card/70 p-3 md:m-3 md:rounded-2xl md:border md:border-border/70 md:bg-card">
                    <div>
                        <div className="mb-3 flex items-center justify-between gap-2 px-2 py-1">
                            <span className="inline-flex shrink-0 items-baseline gap-1.5 whitespace-nowrap text-foreground">
                                <TelporaMark className="h-4 w-7 shrink-0 translate-y-[1px]" />
                                <span className="text-sm font-semibold lowercase">telpora</span>
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">local</span>
                        </div>

                        <div className="flex gap-1 overflow-x-auto md:flex-col">
                            {navItems.map((item) => {
                                const Icon = item.icon;
                                const active = activeTab === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setActiveTab(item.id)}
                                        className={`relative flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                                            active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                                        }`}
                                    >
                                        {active ? (
                                            <motion.span
                                                layoutId="workbench-sidebar-active"
                                                transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
                                                className="absolute inset-0 rounded-xl bg-foreground/[0.07]"
                                            />
                                        ) : null}
                                        <span className="relative z-10 inline-flex items-center gap-2 whitespace-nowrap">
                                            <Icon className="size-3.5 shrink-0" />
                                            {item.label}
                                        </span>
                                        {item.count ? (
                                            <span className="relative z-10 shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                                                {item.count}
                                            </span>
                                        ) : null}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="mt-4 hidden space-y-2 border-t border-border/60 pt-3 md:block">
                        <button
                            type="button"
                            onClick={() => {
                                setActiveTab('overview');
                                fireTestEvent('stripe');
                            }}
                            className="flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-accent px-3 py-2 text-xs font-semibold text-brand-accent-foreground transition-opacity hover:opacity-90"
                        >
                            <Plus className="size-3.5 shrink-0" />
                            Fire Test Event
                        </button>
                        <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
                            <span className="truncate">acme-workspace</span>
                            <span className="shrink-0 font-mono">Pro</span>
                        </div>
                    </div>
                </aside>

                {/* Main Workbench Canvas with smooth AnimatePresence transitions */}
                <div className="min-w-0 p-4 sm:p-5">
                    <AnimatePresence mode="wait" initial={false}>
                        {activeTab === 'overview' ? (
                            <motion.div
                                key="overview"
                                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                                className="space-y-4"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <p className="text-sm font-semibold text-foreground">Active Tunnels</p>
                                        <p className="text-xs text-muted-foreground">
                                            Shared daemon across CLI, Desktop Workbench, and Local Inspector (:4040)
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <svg
                                            viewBox="0 0 96 24"
                                            className="hidden h-5 w-24 overflow-visible sm:block"
                                            aria-hidden="true"
                                        >
                                            <polyline
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="1.5"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                className="text-success"
                                                points={buildSparklinePoints(sparkline)}
                                            />
                                        </svg>
                                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                            3 online · {totalMb.toFixed(1)} MB
                                        </span>
                                    </div>
                                </div>

                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div className="rounded-2xl border border-border/70 bg-card p-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                                                <BrandIcon name="laravel" alt="Laravel" className="size-3.5" />
                                                web-storefront
                                            </span>
                                            <span className="font-mono text-[11px] text-muted-foreground">
                                                HTTP + WS
                                            </span>
                                        </div>
                                        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 font-mono text-xs">
                                            <span className="truncate text-foreground">{primaryUrl}</span>
                                            <button
                                                type="button"
                                                onClick={handleCopyUrl}
                                                aria-label="Copy tunnel URL"
                                                className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                                            >
                                                {copiedUrl ? (
                                                    <Check className="size-3.5 text-success" />
                                                ) : (
                                                    <Copy className="size-3.5" />
                                                )}
                                            </button>
                                        </div>
                                        <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
                                            <span className="font-mono">127.0.0.1:3000 + Vite HMR</span>
                                            <span className="inline-flex items-center gap-1">
                                                <Shield className="size-3 text-success" />
                                                HMAC · Stripe
                                            </span>
                                        </div>
                                    </div>

                                    <div className="rounded-2xl border border-border/70 bg-card p-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                                                <BrandIcon name="postgres" alt="PostgreSQL" className="size-3.5" />
                                                postgres-staging
                                            </span>
                                            <span className="font-mono text-[11px] text-muted-foreground">TCP</span>
                                        </div>
                                        <div className="mt-2.5 rounded-xl bg-muted/60 px-3 py-2 font-mono text-xs text-foreground">
                                            tcp://{tunnelDomain}:51432
                                        </div>
                                        <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
                                            <span className="font-mono">127.0.0.1:5432</span>
                                            <span>CIDR allowlist active</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Live Streaming Traffic Feed + Interactive Event Firing Bar */}
                                <div className="overflow-hidden rounded-2xl border border-border/70 bg-card">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="mr-1 text-xs font-medium text-foreground">
                                                Live Stream
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => fireTestEvent('stripe')}
                                                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-muted"
                                            >
                                                <BrandIcon name="stripe" alt="Stripe" className="size-3" />+ Stripe
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => fireTestEvent('openai')}
                                                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-foreground/30 hover:bg-muted"
                                            >
                                                <BrandIcon name="openai" alt="OpenAI" className="size-3" />+ OpenAI SSE
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => fireTestEvent('error500')}
                                                className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                                            >
                                                <Zap className="size-2.5" />+ 500 Error
                                            </button>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setActiveTab('inspector')}
                                            className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                                        >
                                            Open Inspector →
                                        </button>
                                    </div>
                                    <div className="divide-y divide-border/50 font-mono text-xs">
                                        {visibleTraffic.map((row, idx) => (
                                            <motion.button
                                                key={row.id}
                                                type="button"
                                                initial={idx === 0 && !prefersReduced ? { opacity: 0.3, y: -8 } : false}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                                                onClick={() => {
                                                    setSelectedReqId(row.id);
                                                    setActiveTab('inspector');
                                                    if (row.kind === 'openai') {
                                                        startSseStream();
                                                    }
                                                }}
                                                className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 ${
                                                    idx === 0
                                                        ? 'bg-brand-accent/[0.09] dark:bg-brand-accent/[0.06]'
                                                        : ''
                                                }`}
                                            >
                                                <div className="flex min-w-0 items-center gap-2.5">
                                                    <span
                                                        className={`w-9 shrink-0 rounded px-1.5 py-0.5 text-center text-[10px] font-medium tabular-nums ${statusToneClass(row.status)}`}
                                                    >
                                                        {row.status}
                                                    </span>
                                                    <span className="w-9 shrink-0 font-semibold text-foreground">
                                                        {row.method}
                                                    </span>
                                                    {row.icon ? (
                                                        <BrandIcon
                                                            name={row.icon}
                                                            alt={row.decoder}
                                                            className="size-3.5 shrink-0"
                                                        />
                                                    ) : null}
                                                    <span className="truncate text-foreground">{row.path}</span>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-3 text-[11px] text-muted-foreground">
                                                    <span className="hidden sm:inline">{row.summary}</span>
                                                    <span className="tabular-nums">{row.latency}</span>
                                                </div>
                                            </motion.button>
                                        ))}
                                    </div>
                                </div>
                            </motion.div>
                        ) : null}

                        {activeTab === 'inspector' ? (
                            <motion.div
                                key="inspector"
                                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                                className="grid gap-4 lg:grid-cols-12"
                            >
                                <div className="overflow-hidden rounded-2xl border border-border/70 bg-card lg:col-span-5">
                                    <div className="border-b border-border/60 px-3.5 py-2.5 text-xs font-medium text-foreground">
                                        Captured Requests
                                    </div>
                                    <div className="divide-y divide-border/50 font-mono text-xs">
                                        {traffic.slice(0, 5).map((row) => (
                                            <button
                                                key={row.id}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedReqId(row.id);
                                                    if (row.kind === 'openai') {
                                                        startSseStream();
                                                    }
                                                }}
                                                className={`flex w-full flex-col gap-1 px-3.5 py-2.5 text-left transition-colors ${
                                                    selectedReq.id === row.id ? 'bg-muted/70' : 'hover:bg-muted/35'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="flex items-center gap-2">
                                                        <span
                                                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${statusToneClass(
                                                                replayedIds.includes(row.id) && row.status === 500
                                                                    ? 200
                                                                    : row.status,
                                                            )}`}
                                                        >
                                                            {replayedIds.includes(row.id) && row.status === 500
                                                                ? '200'
                                                                : row.status}
                                                        </span>
                                                        <span className="font-semibold text-foreground">
                                                            {row.method}
                                                        </span>
                                                    </span>
                                                    <span className="text-[10px] text-muted-foreground">
                                                        {row.latency}
                                                    </span>
                                                </div>
                                                <span className="truncate text-[11px] text-foreground">{row.path}</span>
                                                <span className="text-[10px] text-muted-foreground">
                                                    {row.decoder} · {row.summary}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card p-4 lg:col-span-7">
                                    <div className="space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0 font-mono text-xs">
                                                <span className="font-semibold text-foreground">
                                                    {selectedReq.method}
                                                </span>{' '}
                                                <span className="truncate text-muted-foreground">
                                                    {selectedReq.path}
                                                </span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleReplay(selectedReq.id)}
                                                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                                            >
                                                {selectedReq.kind === 'openai' ? (
                                                    <Sparkles className="size-3" />
                                                ) : (
                                                    <RotateCcw className="size-3" />
                                                )}
                                                {selectedReq.kind === 'openai'
                                                    ? isStreamingSse
                                                        ? 'Streaming...'
                                                        : 'Stream SSE'
                                                    : isReplayed
                                                      ? 'Replayed (200)'
                                                      : 'Replay & Diff'}
                                            </button>
                                        </div>

                                        <div className="rounded-xl bg-muted/50 p-3 font-mono text-[11px]">
                                            <p className="mb-1.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                Headers
                                            </p>
                                            {selectedReq.reqHeaders.map(([k, v]) => (
                                                <div key={k} className="flex justify-between gap-4 py-0.5">
                                                    <span className="text-muted-foreground">{k}</span>
                                                    <span className="truncate text-foreground">{v}</span>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="rounded-xl bg-muted/50 p-3 font-mono text-[11px]">
                                            <div className="mb-1.5 flex items-center justify-between">
                                                <p className="font-sans text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                    {isReplayed && selectedReq.diffLines
                                                        ? 'Replay Response Diff · 500 → 200 OK'
                                                        : `Payload · ${selectedReq.decoder} Decoder`}
                                                </p>
                                                {selectedReq.kind === 'openai' ? (
                                                    <span className="text-[10px] text-success tabular-nums">
                                                        {sseProgress}/{SSE_TOKENS.length} chunks
                                                    </span>
                                                ) : null}
                                            </div>

                                            {isReplayed && selectedReq.diffLines ? (
                                                <div className="space-y-1.5">
                                                    {selectedReq.diffLines.map((line) => (
                                                        <div
                                                            key={line.text}
                                                            className={`rounded px-2 py-1 ${
                                                                line.kind === 'remove'
                                                                    ? 'bg-destructive/12 text-destructive'
                                                                    : 'bg-success/12 text-success'
                                                            }`}
                                                        >
                                                            {line.kind === 'remove' ? '- ' : '+ '}
                                                            {line.text}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : selectedReq.kind === 'openai' ? (
                                                <pre className="overflow-x-auto whitespace-pre-wrap text-foreground">
                                                    {`data: {"choices":[{"delta":{"content":"${SSE_TOKENS.slice(0, sseProgress).join('')}"}}]}${
                                                        sseProgress >= SSE_TOKENS.length ? '\ndata: [DONE]' : ''
                                                    }`}
                                                    {isStreamingSse ? <span className="telpora-cursor ml-0.5" /> : null}
                                                </pre>
                                            ) : (
                                                <pre className="overflow-x-auto whitespace-pre-wrap text-foreground">
                                                    {selectedReq.resBody}
                                                </pre>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </motion.div>
                        ) : null}

                        {activeTab === 'intercept' ? (
                            <motion.div
                                key="intercept"
                                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                                className="space-y-4"
                            >
                                <div className="flex items-center justify-between">
                                    <div>
                                        <p className="text-sm font-semibold text-foreground">Live Breakpoints</p>
                                        <p className="text-xs text-muted-foreground">
                                            Pause matching requests before localhost, edit payloads, or mock responses.
                                        </p>
                                    </div>
                                    {pausedResolved !== 'paused' ? (
                                        <button
                                            type="button"
                                            onClick={() => setPausedResolved('paused')}
                                            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                                        >
                                            Reset demo
                                        </button>
                                    ) : null}
                                </div>

                                <div className="rounded-2xl border border-border/70 bg-card p-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                                        <div className="font-mono text-xs">
                                            <span className="font-semibold text-foreground">POST</span>{' '}
                                            <span>/api/orders/checkout</span>
                                        </div>
                                        <span className="font-mono text-[11px] text-warning">
                                            {pausedResolved === 'paused'
                                                ? 'Paused at breakpoint'
                                                : pausedResolved === 'forwarded'
                                                  ? 'Forwarded to 127.0.0.1:3000'
                                                  : 'Responded with mock 200 OK'}
                                        </span>
                                    </div>

                                    <pre className="mt-3 overflow-x-auto rounded-xl bg-muted/50 p-3 font-mono text-xs text-foreground">
                                        {`{
  "cart_id": "crt_8821a",
  "currency": "USD",
  "amount_cents": 4900
}`}
                                    </pre>

                                    <div className="mt-4 flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setPausedResolved('forwarded')}
                                            className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                                        >
                                            Forward to local
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPausedResolved('mocked')}
                                            className="rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                                        >
                                            Return 200 mock
                                        </button>
                                    </div>
                                </div>
                            </motion.div>
                        ) : null}

                        {activeTab === 'inbox' ? (
                            <motion.div
                                key="inbox"
                                initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
                                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                                className="space-y-4"
                            >
                                <div>
                                    <p className="text-sm font-semibold text-foreground">Cloud Webhook Inbox</p>
                                    <p className="text-xs text-muted-foreground">
                                        Queued at the edge while offline. Replays automatically on reconnect.
                                    </p>
                                </div>
                                <div className="divide-y divide-border/60 rounded-2xl border border-border/70 bg-card font-mono text-xs">
                                    {[
                                        {
                                            id: 'wh_901',
                                            provider: 'Stripe',
                                            icon: 'stripe' as BrandIconName,
                                            path: '/webhooks/stripe',
                                            event: 'customer.subscription.updated',
                                            age: '14m ago',
                                        },
                                        {
                                            id: 'wh_902',
                                            provider: 'GitHub',
                                            icon: 'github' as BrandIconName,
                                            path: '/webhooks/github',
                                            event: 'pull_request.opened',
                                            age: '6m ago',
                                        },
                                    ].map((item) => (
                                        <div
                                            key={item.id}
                                            className="flex items-center justify-between gap-3 px-4 py-3"
                                        >
                                            <div className="min-w-0 space-y-0.5">
                                                <div className="flex items-center gap-2">
                                                    <BrandIcon
                                                        name={item.icon}
                                                        alt={item.provider}
                                                        className="size-3.5"
                                                    />
                                                    <span className="font-semibold text-foreground">
                                                        {item.provider}
                                                    </span>
                                                    <span className="truncate text-muted-foreground">{item.path}</span>
                                                </div>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {item.event} · captured {item.age}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleReplay(item.id)}
                                                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1 font-sans text-xs font-medium text-foreground transition-colors hover:bg-muted"
                                            >
                                                <Radio className="size-3 text-success" />
                                                {replayedIds.includes(item.id) ? 'Delivered' : 'Replay'}
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                </div>
            </div>
        </div>
    );
}
