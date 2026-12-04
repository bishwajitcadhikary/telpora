import { Check, Copy, Lock, Play, ShieldAlert, ShieldCheck, Terminal, Unlock } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import { InspectorReplica } from '@/components/marketing/app-replicas/inspector-replica';
import { InterceptReplica } from '@/components/marketing/app-replicas/intercept-replica';
import { BrandIcon } from '@/components/marketing/brand-icon';

interface PinnedChaptersProps {
    tunnelDomain?: string;
}

type ChapterId = 'share' | 'intercept' | 'policies' | 'mcp';

const CHAPTERS: Array<{
    id: ChapterId;
    num: string;
    title: string;
    summary: string;
    detail: string;
}> = [
    {
        id: 'share',
        num: '01',
        title: 'Zero-config local share',
        summary:
            'Run telpora share inside any Laravel Herd, Valet, Vite, or Docker project — Telpora detects hostnames, pairs Vite HMR automatically, and prints a QR code.',
        detail: 'Single outbound TLS 1.3 WebSocket + Yamux session. Zero router port forwarding or YAML boilerplate.',
    },
    {
        id: 'intercept',
        num: '02',
        title: 'Breakpoints, mocks & response diff',
        summary:
            'Pause live webhook deliveries before they hit localhost, mutate headers or JSON in place, short-circuit with local mock rules, or replay and diff responses.',
        detail: 'Export any captured request to cURL, HTTPie, fetch(), Pest, Rust reqwest, HAR, or redacted AI Markdown.',
    },
    {
        id: 'policies',
        num: '03',
        title: '7-stage edge security pipeline',
        summary:
            'Reject forged webhook signatures, blocked CIDR ranges, and request bursts at the Rust edge — before a single byte crosses into your laptop.',
        detail: 'Deterministic evaluation order: IP/CIDR, Rate Limit, Basic Auth, Bearer Token, Webhook HMAC, Email OTP, and OAuth/OIDC.',
    },
    {
        id: 'mcp',
        num: '04',
        title: 'AI agents & secret-redacted MCP',
        summary:
            'Connect Cursor or Claude Code directly to your live tunnel daemon via telpora mcp. Authorization headers, cookies, and API keys scrub automatically.',
        detail: '18 structured MCP tools plus telpora mcp-expose to bridge any local stdio MCP server over HTTPS.',
    },
];

// Deterministic 15x15 QR pattern matrix for authentic crisp preview
const QR_ROWS = [
    '111110101011111',
    '100010010010001',
    '101010110010101',
    '100010101010001',
    '111110011011111',
    '000000101000000',
    '101101110110101',
    '010010011001010',
    '110101101011001',
    '000000110100110',
    '111110011010101',
    '100010100101011',
    '101010111011010',
    '100010010100101',
    '111110101110011',
];

function CliShareStage({ tunnelDomain }: { tunnelDomain: string }) {
    const prefersReduced = useReducedMotion();
    const [preset, setPreset] = useState<'share' | 'tcp' | 'up' | 'mcp'>('share');
    const [visibleLines, setVisibleLines] = useState<number>(6);
    const [copied, setCopied] = useState(false);

    const presets = {
        share: {
            label: 'telpora share',
            cmd: 'telpora share --subdomain acme-app --verify-webhook stripe:whsec_live',
            url: `https://acme-app.${tunnelDomain}`,
            lines: [
                { text: 'Auto-detected: Laravel Herd (acme.test) + Vite HMR (public/hot)', tone: 'muted' },
                { text: `Connected:     wss://edge-eu.${tunnelDomain} (Yamux v1 · 18ms)`, tone: 'muted' },
                { text: `Public URL:    https://acme-app.${tunnelDomain}`, tone: 'lime' },
                { text: 'Inspector:     http://127.0.0.1:4040', tone: 'white' },
                { text: 'Edge Policies: HMAC (stripe) · rate-limit 120 rpm', tone: 'muted' },
            ],
        },
        tcp: {
            label: 'share-tcp 5432',
            cmd: 'telpora share-tcp 5432 --allow-cidr 203.0.113.0/24',
            url: `tcp://${tunnelDomain}:51432`,
            lines: [
                { text: 'Local target:  127.0.0.1:5432 (PostgreSQL 17 detected)', tone: 'muted' },
                { text: `Connected:     wss://edge-eu.${tunnelDomain} (Yamux raw stream)`, tone: 'muted' },
                { text: `Public TCP:    tcp://${tunnelDomain}:51432`, tone: 'lime' },
                { text: 'Edge Policy:   CIDR allowlist [203.0.113.0/24]', tone: 'white' },
                { text: 'Status:        Ready for psql / TablePlus connections', tone: 'muted' },
            ],
        },
        up: {
            label: 'telpora up',
            cmd: 'telpora up --config ./telpora.toml',
            url: `https://storefront.${tunnelDomain}`,
            lines: [
                { text: 'Loaded 3 tunnels from telpora.toml (region = "auto")', tone: 'muted' },
                { text: `  [http] web   -> https://storefront.${tunnelDomain} (127.0.0.1:3000)`, tone: 'lime' },
                { text: `  [http] api   -> https://storefront.${tunnelDomain}/api (127.0.0.1:8000)`, tone: 'white' },
                { text: `  [tcp]  db    -> tcp://${tunnelDomain}:51432 (127.0.0.1:5432)`, tone: 'white' },
                { text: 'Replay Inbox:  Enabled for web + api (offline 202 capture active)', tone: 'muted' },
            ],
        },
        mcp: {
            label: 'mcp-expose',
            cmd: 'telpora mcp-expose --bearer "$MCP_SECRET" -- npx -y @modelcontextprotocol/server-postgres',
            url: `https://pg-mcp.${tunnelDomain}/mcp`,
            lines: [
                { text: 'Bridged stdio server -> Streamable HTTP + SSE transport', tone: 'muted' },
                { text: `Public MCP:    https://pg-mcp.${tunnelDomain}/mcp`, tone: 'lime' },
                { text: 'Edge Policy:   Bearer token required (constant-time SHA-256)', tone: 'white' },
                { text: 'Secret Scrub:  Authorization, Cookie, X-Api-Key redacted locally', tone: 'muted' },
                { text: 'Inspector:     JSON-RPC decoder active on http://127.0.0.1:4040', tone: 'muted' },
            ],
        },
    };

    const current = presets[preset];

    useEffect(() => {
        if (prefersReduced) {
            setVisibleLines(current.lines.length);
            return;
        }
        setVisibleLines(0);
        const timer = window.setInterval(() => {
            setVisibleLines((prev) => {
                if (prev >= current.lines.length) {
                    window.clearInterval(timer);
                    return current.lines.length;
                }
                return prev + 1;
            });
        }, 90);
        return () => window.clearInterval(timer);
    }, [preset, prefersReduced, current.lines.length]);

    const handleCopy = () => {
        void navigator.clipboard?.writeText(current.url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    };

    return (
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#101010] text-white shadow-[0_24px_64px_rgba(0,0,0,0.22)]">
            {/* Terminal Chrome & Preset Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#151515] px-4 py-3">
                <div className="flex items-center gap-2 font-mono text-xs text-white/75">
                    <Terminal className="size-3.5 text-[#c4e58a]" />
                    <span>telpora-cli</span>
                </div>
                <div className="flex flex-wrap gap-1">
                    {(['share', 'tcp', 'up', 'mcp'] as const).map((key) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setPreset(key)}
                            className={`rounded-full px-2.5 py-1 font-mono text-[11px] transition-colors ${
                                preset === key
                                    ? 'bg-white text-black font-semibold'
                                    : 'bg-white/[0.05] text-white/60 hover:text-white'
                            }`}
                        >
                            {presets[key].label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Live Terminal Output */}
            <div className="p-5 font-mono text-xs leading-6 sm:p-6">
                <div className="flex items-start gap-2 text-white">
                    <span className="select-none text-[#c4e58a]">$</span>
                    <span className="break-all">
                        {current.cmd}
                        {visibleLines < current.lines.length ? <span className="telpora-cursor ml-1" /> : null}
                    </span>
                </div>

                <div className="mt-4 min-h-[132px] space-y-1.5">
                    {current.lines.slice(0, visibleLines).map((line) => (
                        <motion.div
                            key={line.text}
                            initial={prefersReduced ? false : { opacity: 0, x: -4 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.16 }}
                            className={
                                line.tone === 'lime'
                                    ? 'text-[#c4e58a]'
                                    : line.tone === 'white'
                                      ? 'text-white/90'
                                      : 'text-white/55'
                            }
                        >
                            {line.text}
                        </motion.div>
                    ))}
                </div>

                {/* Live Endpoint + Crisp Deterministic QR Card */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-[#161616] p-4">
                    <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="font-sans text-[11px] font-medium uppercase tracking-wider text-white/45">
                            Live Tunnel Endpoint
                        </p>
                        <p className="truncate font-mono text-sm font-medium text-[#c4e58a]">{current.url}</p>
                        <button
                            type="button"
                            onClick={handleCopy}
                            className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 font-sans text-xs font-medium text-white transition-colors hover:bg-white/12"
                        >
                            {copied ? <Check className="size-3 text-[#c4e58a]" /> : <Copy className="size-3" />}
                            {copied ? 'Copied URL' : 'Copy Endpoint'}
                        </button>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="rounded-xl bg-white p-2">
                            <svg
                                viewBox="0 0 15 15"
                                className="size-14"
                                role="img"
                                aria-label="QR code preview for mobile device testing"
                            >
                                {QR_ROWS.map((row, r) =>
                                    row
                                        .split('')
                                        .map((cell, c) =>
                                            cell === '1' ? (
                                                <rect
                                                    key={`${r}-${c}`}
                                                    x={c}
                                                    y={r}
                                                    width="1"
                                                    height="1"
                                                    fill="#101010"
                                                />
                                            ) : null,
                                        ),
                                )}
                            </svg>
                        </div>
                        <div className="hidden text-[11px] leading-snug text-white/50 sm:block">
                            <p className="font-sans font-medium text-white/85">Scan on phone</p>
                            <p className="font-sans">Instant mobile test</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

interface PolicyStage {
    num: string;
    name: string;
    detail: string;
}

const POLICY_STAGES: PolicyStage[] = [
    { num: '01', name: 'IP / CIDR Allowlist', detail: 'Matches source IP against workspace CIDR ranges' },
    { num: '02', name: 'Edge Rate Limit', detail: 'Redis token-bucket sliding window per tunnel' },
    { num: '03', name: 'Basic Auth', detail: 'Constant-time credential check before forwarding' },
    { num: '04', name: 'Bearer Token', detail: 'SHA-256 scoped token check for API & MCP routes' },
    { num: '05', name: 'Webhook HMAC', detail: 'Stripe / GitHub / Shopify / Slack / Paddle signature check' },
    { num: '06', name: 'Email OTP Gate', detail: 'Signed httponly verification cookie for client previews' },
    { num: '07', name: 'OAuth / OIDC Gate', detail: 'Workspace SSO policy for staging environments' },
];

type PacketPresetId = 'stripe_valid' | 'hmac_forged' | 'cidr_denied' | 'rate_burst';

interface PacketPreset {
    id: PacketPresetId;
    label: string;
    summary: string;
    failAtIdx: number | null;
    resultCode: string;
    resultMessage: string;
}

const PACKET_PRESETS: PacketPreset[] = [
    {
        id: 'stripe_valid',
        label: 'Valid Stripe HMAC',
        summary: 'POST /webhooks/stripe · valid v1 signature',
        failAtIdx: null,
        resultCode: '200 OK',
        resultMessage: 'All 7 edge stages passed -> streamed to 127.0.0.1:3000 in 4.2ms',
    },
    {
        id: 'hmac_forged',
        label: 'Forged Signature',
        summary: 'POST /webhooks/stripe · tampered payload body',
        failAtIdx: 4,
        resultCode: '401 Unauthorized',
        resultMessage: 'Blocked at Stage 05 (Webhook HMAC) · zero bytes sent to localhost',
    },
    {
        id: 'cidr_denied',
        label: 'Denied CIDR',
        summary: 'GET /admin · source IP 198.51.100.44',
        failAtIdx: 0,
        resultCode: '403 Forbidden',
        resultMessage: 'Blocked at Stage 01 (IP/CIDR Allowlist) · dropped at edge in 0.4ms',
    },
    {
        id: 'rate_burst',
        label: 'Rate Burst (148 rpm)',
        summary: 'POST /api/search · exceeded 120 rpm bucket',
        failAtIdx: 1,
        resultCode: '429 Too Many Requests',
        resultMessage: 'Blocked at Stage 02 (Edge Rate Limit) · Retry-After: 14s',
    },
];

function PolicyGauntletStage() {
    const prefersReduced = useReducedMotion();
    const [activePresetId, setActivePresetId] = useState<PacketPresetId>('stripe_valid');
    const [cursorIdx, setCursorIdx] = useState<number>(7);
    const [runNonce, setRunNonce] = useState<number>(0);

    const preset = PACKET_PRESETS.find((p) => p.id === activePresetId) ?? PACKET_PRESETS[0];
    const stopIdx = preset.failAtIdx !== null ? preset.failAtIdx : POLICY_STAGES.length;

    useEffect(() => {
        if (prefersReduced) {
            setCursorIdx(stopIdx);
            return;
        }
        setCursorIdx(-1);
        let step = 0;
        const timer = window.setInterval(() => {
            setCursorIdx(step);
            if (step >= stopIdx) {
                window.clearInterval(timer);
                return;
            }
            step += 1;
        }, 165);
        return () => window.clearInterval(timer);
    }, [activePresetId, runNonce, prefersReduced, stopIdx]);

    const finished = cursorIdx >= stopIdx;
    const blocked = preset.failAtIdx !== null && finished;

    return (
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#101010] p-5 text-white shadow-[0_24px_64px_rgba(0,0,0,0.22)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-white/45">
                        Interactive Packet Gauntlet
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-white">Send a test request through telpora-edge</p>
                </div>
                <button
                    type="button"
                    onClick={() => setRunNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 font-mono text-[11px] text-white transition-colors hover:bg-white/12"
                >
                    <Play className="size-3 text-[#c4e58a]" />
                    Re-run trace
                </button>
            </div>

            {/* Test Packet Selector Buttons */}
            <div className="mt-4 flex flex-wrap gap-1.5">
                {PACKET_PRESETS.map((item) => {
                    const selected = item.id === activePresetId;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                                setActivePresetId(item.id);
                                setRunNonce((n) => n + 1);
                            }}
                            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                                selected
                                    ? item.failAtIdx !== null
                                        ? 'border-red-400/60 bg-red-500/15 text-red-200'
                                        : 'border-[#c4e58a]/65 bg-[#c4e58a]/15 text-[#c4e58a]'
                                    : 'border-white/10 bg-white/[0.03] text-white/65 hover:text-white'
                            }`}
                        >
                            {item.label}
                        </button>
                    );
                })}
            </div>

            <p className="mt-3 font-mono text-[11px] text-white/55">{preset.summary}</p>

            {/* 7 Ordered Policy Stage Rows */}
            <div className="mt-4 space-y-1.5">
                {POLICY_STAGES.map((stage, idx) => {
                    const isFailed = preset.failAtIdx === idx && cursorIdx >= idx;
                    const isPassed =
                        (preset.failAtIdx === null && cursorIdx >= idx) ||
                        (preset.failAtIdx !== null && idx < preset.failAtIdx && cursorIdx >= idx);
                    const isSkipped = preset.failAtIdx !== null && idx > preset.failAtIdx && finished;

                    return (
                        <div
                            key={stage.num}
                            className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2 font-mono text-xs transition-all duration-200 ${
                                isFailed
                                    ? 'border-red-400/60 bg-red-500/15 text-red-200'
                                    : isPassed
                                      ? 'border-[#c4e58a]/35 bg-[#c4e58a]/[0.08] text-white'
                                      : isSkipped
                                        ? 'border-white/5 bg-transparent text-white/25'
                                        : 'border-white/8 bg-white/[0.02] text-white/55'
                            }`}
                        >
                            <div className="flex min-w-0 items-center gap-3">
                                <span
                                    className={`text-[10px] ${
                                        isFailed ? 'text-red-300' : isPassed ? 'text-[#c4e58a]' : 'text-white/35'
                                    }`}
                                >
                                    {stage.num}
                                </span>
                                <span className="font-sans text-xs font-medium">{stage.name}</span>
                                <span className="hidden truncate font-sans text-[11px] text-white/45 sm:inline">
                                    {stage.detail}
                                </span>
                            </div>

                            <span className="shrink-0 text-[10px] uppercase">
                                {isFailed ? 'Blocked' : isPassed ? 'Pass' : isSkipped ? 'Skipped' : 'Pending'}
                            </span>
                        </div>
                    );
                })}
            </div>

            {/* Final Verdict Bar */}
            <div
                className={`mt-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 font-mono text-xs transition-colors ${
                    !finished
                        ? 'border-white/10 bg-white/[0.03] text-white/60'
                        : blocked
                          ? 'border-red-400/50 bg-red-500/12 text-red-200'
                          : 'border-[#c4e58a]/50 bg-[#c4e58a]/12 text-[#c4e58a]'
                }`}
            >
                <span className="inline-flex items-center gap-2">
                    {blocked ? (
                        <ShieldAlert className="size-4 shrink-0 text-red-400" />
                    ) : (
                        <ShieldCheck className="size-4 shrink-0 text-[#c4e58a]" />
                    )}
                    <span>{finished ? preset.resultMessage : 'Evaluating edge policy stages...'}</span>
                </span>
                <span className="shrink-0 font-semibold">{finished ? preset.resultCode : '...'}</span>
            </div>
        </div>
    );
}

type McpToolId = 'list' | 'get' | 'replay';

function McpConsoleStage() {
    const [tool, setTool] = useState<McpToolId>('get');
    const [scrubbed, setScrubbed] = useState(true);

    const payloads: Record<McpToolId, { call: string; response: string }> = {
        list: {
            call: 'traffic_list({ status: "5xx", limit: 3 })',
            response: `{
  "entries": [
    {
      "id": "req_9a2",
      "method": "POST",
      "path": "/api/orders/checkout",
      "status": 500,
      "latency_ms": 142,
      "summary": "tax_rate_missing (DE)"
    }
  ]
}`,
        },
        get: {
            call: 'traffic_get({ id: "req_9a2", include_headers: true })',
            response: `{
  "id": "req_9a2",
  "headers": {
    "authorization": "${scrubbed ? '[REDACTED]' : 'Bearer sk_live_98f2...a04c'}",
    "cookie": "${scrubbed ? '[REDACTED]' : 'telpora_session=eyJhbGciOi...'}",
    "x-request-id": "req_9a2f7c10"
  },
  "response": { "status": 500, "error": "tax_rate_missing" }
}`,
        },
        replay: {
            call: 'traffic_replay({ id: "req_9a2", header_overrides: { "x-vat-id": "DE123456789" } })',
            response: `{
  "replayed_id": "req_9a3",
  "previous_status": 500,
  "new_status": 200,
  "latency_ms": 31,
  "diff": {
    "removed": { "error": "tax_rate_missing" },
    "added": { "order_id": "ord_49201", "vat_verified": true }
  }
}`,
        },
    };

    const current = payloads[tool];

    return (
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-[#101010] p-5 text-white shadow-[0_24px_64px_rgba(0,0,0,0.22)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div className="flex items-center gap-2.5">
                    <BrandIcon name="cursor" alt="Cursor" className="size-4.5" onDarkSurface />
                    <BrandIcon name="claude-code" alt="Claude Code" className="size-4.5" />
                    <span className="font-mono text-xs text-white/85">telpora mcp --read-only</span>
                </div>
                <button
                    type="button"
                    onClick={() => setScrubbed((s) => !s)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] transition-colors ${
                        scrubbed
                            ? 'border-[#c4e58a]/50 bg-[#c4e58a]/12 text-[#c4e58a]'
                            : 'border-amber-400/50 bg-amber-400/12 text-amber-300'
                    }`}
                >
                    {scrubbed ? <Lock className="size-3" /> : <Unlock className="size-3" />}
                    {scrubbed ? 'Secrets Scrubbed' : 'Raw Preview'}
                </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5">
                {(
                    [
                        ['list', '1. traffic_list'],
                        ['get', '2. traffic_get'],
                        ['replay', '3. traffic_replay'],
                    ] as Array<[McpToolId, string]>
                ).map(([id, label]) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => setTool(id)}
                        className={`rounded-full border px-3 py-1.5 font-mono text-xs transition-colors ${
                            tool === id
                                ? 'border-[#c4e58a]/65 bg-[#c4e58a]/15 text-[#c4e58a]'
                                : 'border-white/10 bg-white/[0.03] text-white/65 hover:text-white'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-[#0a0a0a] p-4 font-mono text-xs">
                <p className="text-white/45">
                    <span className="text-[#c4e58a]">→</span> {current.call}
                </p>
                <pre className="mt-3 overflow-x-auto leading-6 text-white/85">{current.response}</pre>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-white/50">
                <span>$ telpora ai install-mcp cursor --read-only</span>
                <span className="text-[#c4e58a]">18 tools · stdio + HTTP</span>
            </div>
        </div>
    );
}

export function PinnedChapters({ tunnelDomain = 'telpora.qzz.io' }: PinnedChaptersProps) {
    const prefersReduced = useReducedMotion();
    const [activeId, setActiveId] = useState<ChapterId>('share');
    const [inspectSubTab, setInspectSubTab] = useState<'intercept' | 'diff'>('intercept');
    const chapterRefs = useRef<Record<ChapterId, HTMLButtonElement | null>>({
        share: null,
        intercept: null,
        policies: null,
        mcp: null,
    });

    // Native scroll chapter sync via IntersectionObserver (zero scroll-jacking)
    useEffect(() => {
        if (typeof window === 'undefined' || window.innerWidth < 1024) return;
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) {
                        const id = entry.target.getAttribute('data-chapter-id') as ChapterId | null;
                        if (id) setActiveId(id);
                    }
                }
            },
            { rootMargin: '-34% 0px -46% 0px', threshold: 0.1 },
        );

        for (const ch of CHAPTERS) {
            const el = chapterRefs.current[ch.id];
            if (el) observer.observe(el);
        }
        return () => observer.disconnect();
    }, []);

    return (
        <div className="mt-14 grid items-start gap-10 lg:grid-cols-12">
            {/* Left Scroll Column: 4 Narrative Chapters */}
            <div className="space-y-4 lg:col-span-5 lg:space-y-12 lg:pb-16">
                {CHAPTERS.map((chapter) => {
                    const selected = activeId === chapter.id;
                    return (
                        <button
                            key={chapter.id}
                            ref={(el) => {
                                chapterRefs.current[chapter.id] = el;
                            }}
                            data-chapter-id={chapter.id}
                            type="button"
                            onClick={() => setActiveId(chapter.id)}
                            className={`relative block w-full overflow-hidden rounded-3xl border p-6 text-left transition-all duration-300 ${
                                selected
                                    ? 'border-foreground/20 bg-card shadow-[0_14px_34px_-16px_rgba(0,0,0,0.12)] dark:shadow-[0_16px_40px_-16px_rgba(0,0,0,0.55)]'
                                    : 'border-border/50 bg-transparent opacity-70 hover:opacity-100 hover:bg-card/50'
                            }`}
                        >
                            {selected ? (
                                <motion.span
                                    layoutId="pinned-chapter-rail"
                                    transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
                                    className="absolute top-4 bottom-4 left-0 w-[3px] rounded-r-full bg-brand-accent"
                                />
                            ) : null}

                            <div className="flex items-baseline gap-3">
                                <span className="font-mono text-xs text-muted-foreground">{chapter.num}</span>
                                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                                    {chapter.title}
                                </h3>
                            </div>
                            <p className="mt-2.5 pl-7 text-sm leading-relaxed text-muted-foreground">
                                {chapter.summary}
                            </p>
                            <p className="mt-3 pl-7 font-mono text-[11px] leading-relaxed text-muted-foreground/80">
                                {chapter.detail}
                            </p>
                        </button>
                    );
                })}
            </div>

            {/* Right Sticky Interactive Stage */}
            <div className="lg:sticky lg:top-24 lg:col-span-7">
                <AnimatePresence mode="wait" initial={false}>
                    {activeId === 'share' ? (
                        <motion.div
                            key="stage-share"
                            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        >
                            <CliShareStage tunnelDomain={tunnelDomain} />
                        </motion.div>
                    ) : null}

                    {activeId === 'intercept' ? (
                        <motion.div
                            key="stage-intercept"
                            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                            className="space-y-4"
                        >
                            <div className="inline-flex rounded-full border border-border bg-card p-1 text-xs">
                                <button
                                    type="button"
                                    onClick={() => setInspectSubTab('intercept')}
                                    className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${
                                        inspectSubTab === 'intercept'
                                            ? 'bg-primary text-primary-foreground'
                                            : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    Live Breakpoints &amp; Mocks
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setInspectSubTab('diff')}
                                    className={`rounded-full px-3.5 py-1.5 font-medium transition-colors ${
                                        inspectSubTab === 'diff'
                                            ? 'bg-primary text-primary-foreground'
                                            : 'text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    Replay Diff &amp; 7 Exporters
                                </button>
                            </div>
                            {inspectSubTab === 'intercept' ? <InterceptReplica /> : <InspectorReplica />}
                        </motion.div>
                    ) : null}

                    {activeId === 'policies' ? (
                        <motion.div
                            key="stage-policies"
                            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        >
                            <PolicyGauntletStage />
                        </motion.div>
                    ) : null}

                    {activeId === 'mcp' ? (
                        <motion.div
                            key="stage-mcp"
                            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        >
                            <McpConsoleStage />
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </div>
        </div>
    );
}
