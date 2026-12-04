import { Head, Link, usePage } from '@inertiajs/react';
import {
    Activity,
    ArrowRight,
    ArrowUpRight,
    Check,
    Copy,
    Download,
    Globe,
    Inbox,
    Layers,
    Monitor,
    PauseCircle,
    Radio,
    ShieldCheck,
    Sparkles,
    Terminal,
} from 'lucide-react';
import { useState } from 'react';

import { appConfig } from '@telpora/shared/config';
import { TelporaMark } from '@telpora/ui/app-shell';
import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    Dialog,
    DialogBody,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@telpora/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { useToastManager as useToast } from '@telpora/ui/toast';
import type { SharedPageProps } from '@/types/models';

interface WelcomeProps {
    appHost: string;
    tunnelDomain: string;
    protocolVersion: number;
    name?: string;
}

const QUICKSTART_CMD = 'telpora share 3000 --subdomain demo';
const RELEASES_URL = appConfig.releasesUrl;
const GITHUB_URL = appConfig.githubUrl;

const CAPABILITIES = [
    {
        icon: Radio,
        title: 'HTTP, TCP & Static Tunnels',
        description:
            'Share local ports, Herd/Valet sites, Vite HMR, raw TCP databases, or static folders over a single multiplexed connection.',
    },
    {
        icon: Activity,
        title: 'Live Inspector & Replay',
        description:
            'Inspect headers, JSON/SSE/WebSocket payloads, decode 14+ webhook & AI providers, diff responses, and replay with edits.',
    },
    {
        icon: PauseCircle,
        title: 'Breakpoints & Local Mocks',
        description:
            'Pause live incoming requests mid-flight to mutate headers or payloads, or return instant local mock responses.',
    },
    {
        icon: Inbox,
        title: 'Offline Webhook Inbox',
        description:
            'Edge captures incoming webhooks while your laptop is asleep or disconnected, then replays them automatically on reconnect.',
    },
    {
        icon: Layers,
        title: 'Multi-Stack Workspaces',
        description:
            'Define and run multiple services together from telpora.toml with per-tunnel auth gates, IP firewalls, and header rules.',
    },
    {
        icon: Sparkles,
        title: 'Built-in MCP & AI Ready',
        description:
            'Connect Antigravity, Cursor, Claude Code, or VS Code via telpora mcp to inspect 5xx errors and replay fixes autonomously.',
    },
];

export default function Welcome({ appHost, tunnelDomain, protocolVersion, name = 'Telpora' }: WelcomeProps) {
    const { auth } = usePage<SharedPageProps>().props;
    const toast = useToast();
    const [copied, setCopied] = useState(false);

    async function handleCopyCommand() {
        try {
            await navigator.clipboard.writeText(QUICKSTART_CMD);
            setCopied(true);
            toast.add({
                title: 'Command copied',
                description: 'Paste into your terminal to start a local tunnel.',
                type: 'success',
            });
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            toast.add({
                title: 'Clipboard unavailable',
                description: 'Copy the command manually from the terminal block.',
                type: 'error',
            });
        }
    }

    return (
        <>
            <Head title={`${name} — Share local apps in seconds`} />

            <div className="min-h-screen bg-background text-foreground selection:bg-foreground selection:text-background">
                {/* Calm Sticky Header */}
                <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-xl">
                    <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
                        <Link href="/" className="flex items-center gap-2.5 text-foreground">
                            <TelporaMark className="h-6 w-10" />
                            <span className="text-[15px] font-semibold tracking-tight lowercase">{name}</span>
                            <Badge variant="secondary" className="hidden font-mono text-[10px] sm:inline-flex">
                                v0.1 alpha
                            </Badge>
                        </Link>

                        <nav className="hidden items-center gap-6 text-xs font-medium text-muted-foreground md:flex">
                            <a href="#features" className="transition-colors hover:text-foreground">
                                Features
                            </a>
                            <a href="#security" className="transition-colors hover:text-foreground">
                                Security
                            </a>
                            <a
                                href={RELEASES_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                            >
                                Downloads
                                <ArrowUpRight className="size-3" />
                            </a>
                            <a
                                href={GITHUB_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="transition-colors hover:text-foreground"
                            >
                                GitHub
                            </a>
                        </nav>

                        <div className="flex items-center gap-2">
                            {auth?.user ? (
                                <Button size="sm" nativeButton={false} render={<Link href="/dashboard" />}>
                                    Open Dashboard
                                    <ArrowRight className="size-3.5" />
                                </Button>
                            ) : (
                                <>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        nativeButton={false}
                                        render={<Link href="/login" />}
                                    >
                                        Sign in
                                    </Button>
                                    <Button size="sm" nativeButton={false} render={<Link href="/register" />}>
                                        Get Started
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                </header>

                <main className="mx-auto flex max-w-6xl flex-col gap-20 px-6 py-16 sm:py-24">
                    {/* Hero Section */}
                    <section className="grid gap-10 lg:grid-cols-12 lg:items-center">
                        <div className="flex flex-col gap-6 lg:col-span-6">
                            <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="secondary" className="gap-1.5 font-normal">
                                    <span className="size-1.5 rounded-full bg-success-solid" />
                                    Desktop + CLI + MCP
                                </Badge>
                                <span className="font-mono text-xs text-muted-foreground">{appHost}</span>
                            </div>

                            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl sm:leading-[1.08]">
                                Share local apps in seconds.
                            </h1>

                            <p className="max-w-lg text-[15px] leading-relaxed text-muted-foreground">
                                Fast HTTPS and TCP tunnels built in Rust — paired with a native Desktop workbench, live
                                request inspector, offline webhook inbox, and built-in MCP tools for your AI coding
                                agent.
                            </p>

                            <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                {auth?.user ? (
                                    <Button size="lg" nativeButton={false} render={<Link href="/dashboard" />}>
                                        Open Dashboard
                                        <ArrowRight className="size-4" />
                                    </Button>
                                ) : (
                                    <Button size="lg" nativeButton={false} render={<Link href="/register" />}>
                                        Start Free
                                        <ArrowRight className="size-4" />
                                    </Button>
                                )}

                                <Button
                                    variant="outline"
                                    size="lg"
                                    nativeButton={false}
                                    render={<a href={RELEASES_URL} target="_blank" rel="noreferrer" />}
                                >
                                    <Download className="size-4" />
                                    Download App &amp; CLI
                                </Button>
                            </div>

                            {/* Inline Quickstart Copy Bar */}
                            <div className="flex max-w-md items-center justify-between gap-2 rounded-2xl border border-border/80 bg-card px-3.5 py-2 font-mono text-xs">
                                <div className="min-w-0 flex-1 truncate text-foreground">
                                    <span className="select-none text-muted-foreground">$ </span>
                                    {QUICKSTART_CMD}
                                </div>
                                <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label="Copy quickstart command"
                                    onClick={() => void handleCopyCommand()}
                                >
                                    {copied ? (
                                        <Check className="size-3.5 text-success" />
                                    ) : (
                                        <Copy className="size-3.5 text-muted-foreground" />
                                    )}
                                </Button>
                            </div>
                        </div>

                        {/* Interactive Product Surface Preview */}
                        <div className="lg:col-span-6">
                            <div className="overflow-hidden rounded-3xl border border-border/80 bg-card shadow-[var(--dropdown-shadow)]">
                                <Tabs defaultValue="cli" className="w-full">
                                    <div className="flex items-center justify-between border-b border-border/70 bg-muted/40 px-4 py-2.5">
                                        <div className="flex items-center gap-1.5">
                                            <span className="size-2.5 rounded-full bg-foreground/15" />
                                            <span className="size-2.5 rounded-full bg-foreground/15" />
                                            <span className="size-2.5 rounded-full bg-foreground/15" />
                                        </div>
                                        <TabsList className="h-7 bg-background/70 p-0.5">
                                            <TabsTrigger value="cli" className="h-6 gap-1 px-2.5 text-[11px]">
                                                <Terminal className="size-3" />
                                                CLI
                                            </TabsTrigger>
                                            <TabsTrigger value="inspector" className="h-6 gap-1 px-2.5 text-[11px]">
                                                <Monitor className="size-3" />
                                                Inspector
                                            </TabsTrigger>
                                            <TabsTrigger value="mcp" className="h-6 gap-1 px-2.5 text-[11px]">
                                                <Sparkles className="size-3" />
                                                MCP
                                            </TabsTrigger>
                                        </TabsList>
                                    </div>

                                    <TabsContent value="cli" className="m-0 p-5 font-mono text-xs">
                                        <div className="rounded-xl border border-border/70 bg-background/80 px-3.5 py-2.5 text-foreground">
                                            <span className="select-none text-muted-foreground">$ </span>
                                            {QUICKSTART_CMD}
                                        </div>

                                        <div className="mt-4 space-y-2.5 text-muted-foreground">
                                            <div className="flex items-center justify-between">
                                                <span>Session</span>
                                                <span className="inline-flex items-center gap-1.5 font-medium text-success">
                                                    <span className="size-1.5 rounded-full bg-success-solid" />
                                                    connected
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span>Public URL</span>
                                                <span className="text-foreground">https://demo.{tunnelDomain}</span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span>Forwarding</span>
                                                <span className="text-foreground">http://127.0.0.1:3000</span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span>Web Inspector</span>
                                                <span className="text-foreground">http://127.0.0.1:4040</span>
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span>Desktop Sync</span>
                                                <span className="text-foreground">shared via background service</span>
                                            </div>
                                        </div>
                                    </TabsContent>

                                    <TabsContent
                                        value="inspector"
                                        className="m-0 divide-y divide-border/60 p-2 font-mono text-[11px]"
                                    >
                                        {[
                                            {
                                                status: '200',
                                                tone: 'success' as const,
                                                method: 'POST',
                                                path: '/webhooks/stripe',
                                                tag: 'Stripe · invoice.paid',
                                                ms: '34ms',
                                            },
                                            {
                                                status: '500',
                                                tone: 'destructive' as const,
                                                method: 'POST',
                                                path: '/api/orders/checkout',
                                                tag: 'Explain · Replay',
                                                ms: '148ms',
                                            },
                                            {
                                                status: '101',
                                                tone: 'secondary' as const,
                                                method: 'WS',
                                                path: '/__vite_hmr',
                                                tag: '12 frames',
                                                ms: 'live',
                                            },
                                            {
                                                status: '200',
                                                tone: 'success' as const,
                                                method: 'POST',
                                                path: '/v1/chat/completions',
                                                tag: 'OpenAI SSE · 412 tok',
                                                ms: '620ms',
                                            },
                                        ].map((row) => (
                                            <div
                                                key={`${row.method}-${row.path}`}
                                                className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5"
                                            >
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <Badge
                                                        variant={row.tone}
                                                        className="w-10 justify-center px-1 py-0 text-[10px]"
                                                    >
                                                        {row.status}
                                                    </Badge>
                                                    <span className="w-10 shrink-0 font-semibold text-foreground">
                                                        {row.method}
                                                    </span>
                                                    <span className="truncate text-foreground">{row.path}</span>
                                                </div>
                                                <div className="flex shrink-0 items-center gap-2 text-muted-foreground">
                                                    <span className="hidden rounded bg-muted px-1.5 py-0.5 text-[10px] sm:inline">
                                                        {row.tag}
                                                    </span>
                                                    <span className="tabular-nums">{row.ms}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </TabsContent>

                                    <TabsContent value="mcp" className="m-0 space-y-3 p-5 font-mono text-xs">
                                        <div className="rounded-xl border border-border/70 bg-background/80 px-3.5 py-2.5 text-foreground">
                                            <span className="select-none text-muted-foreground">$ </span>
                                            telpora mcp install cursor
                                        </div>
                                        <div className="space-y-2 text-[11px] text-muted-foreground">
                                            <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2">
                                                <span className="text-foreground">traffic_list(status: "5xx")</span>
                                                <span className="text-success">1 failed entry</span>
                                            </div>
                                            <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2">
                                                <span className="text-foreground">traffic_get(redacted: true)</span>
                                                <span className="text-muted-foreground">secrets masked</span>
                                            </div>
                                            <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2">
                                                <span className="text-foreground">traffic_replay(id: "req_9a2")</span>
                                                <span className="text-success">HTTP 200 OK</span>
                                            </div>
                                        </div>
                                    </TabsContent>
                                </Tabs>
                            </div>
                        </div>
                    </section>

                    {/* Capabilities Grid */}
                    <section id="features" className="space-y-6">
                        <div className="max-w-xl space-y-1.5">
                            <h2 className="text-2xl font-semibold tracking-tight text-foreground">
                                Everything local development actually needs
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                One unified engine powering the CLI, Desktop app, and local web inspector.
                            </p>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {CAPABILITIES.map((cap) => {
                                const Icon = cap.icon;
                                return (
                                    <div
                                        key={cap.title}
                                        className="flex flex-col gap-3 rounded-2xl bg-card p-5 transition-colors hover:bg-card/80"
                                    >
                                        <div className="flex size-9 items-center justify-center rounded-xl bg-muted text-foreground">
                                            <Icon className="size-[18px]" />
                                        </div>
                                        <div className="space-y-1">
                                            <h3 className="text-sm font-semibold text-foreground">{cap.title}</h3>
                                            <p className="text-xs leading-relaxed text-muted-foreground">
                                                {cap.description}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>

                    {/* Security & Edge Isolation Strip */}
                    <section
                        id="security"
                        className="flex flex-col justify-between gap-6 rounded-3xl bg-card p-6 sm:p-8 lg:flex-row lg:items-center"
                    >
                        <div className="max-w-2xl space-y-2">
                            <div className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
                                <ShieldCheck className="size-4 text-success" />
                                Isolated by design
                            </div>
                            <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                                Cookie-safe split domains &amp; edge-enforced policies
                            </h2>
                            <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
                                Account sessions stay pinned to{' '}
                                <code className="font-mono text-foreground">{appHost}</code> while public tunnels serve
                                from <code className="font-mono text-foreground">*.{tunnelDomain}</code>. Gate tunnels
                                with Basic Auth, Bearer tokens, Email OTP, CIDR rules, or HMAC webhook verification
                                before traffic ever reaches your machine.
                            </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                            <Dialog>
                                <DialogTrigger
                                    render={
                                        <Button variant="outline" size="default">
                                            <Globe className="size-4" />
                                            Inspect Routing
                                        </Button>
                                    }
                                />
                                <DialogContent>
                                    <DialogHeader>
                                        <DialogTitle>Environment Routing</DialogTitle>
                                        <DialogDescription>
                                            Active hosts configured for this Telpora deployment.
                                        </DialogDescription>
                                    </DialogHeader>
                                    <DialogBody>
                                        <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/40 p-4 font-mono text-xs">
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-muted-foreground">Console Host</span>
                                                <span className="font-medium text-foreground">{appHost}</span>
                                            </div>
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-muted-foreground">Tunnel Wildcard</span>
                                                <span className="font-medium text-foreground">*.{tunnelDomain}</span>
                                            </div>
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-muted-foreground">Wire Protocol</span>
                                                <span className="font-medium text-foreground">v{protocolVersion}</span>
                                            </div>
                                        </div>
                                    </DialogBody>
                                    <DialogFooter>
                                        <DialogClose render={<Button variant="secondary">Close</Button>} />
                                    </DialogFooter>
                                </DialogContent>
                            </Dialog>

                            {!auth?.user && (
                                <Button size="default" nativeButton={false} render={<Link href="/register" />}>
                                    Create Account
                                    <ArrowRight className="size-4" />
                                </Button>
                            )}
                        </div>
                    </section>
                </main>

                {/* Minimal Footer */}
                <footer className="border-t border-border/70">
                    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-xs text-muted-foreground">
                        <div className="flex items-center gap-2.5">
                            <TelporaMark className="h-5 w-8 text-foreground" />
                            <span>{name} · FSL-1.1-Apache-2.0</span>
                        </div>
                        <div className="flex items-center gap-5">
                            <a href="/llms.txt" className="font-mono transition-colors hover:text-foreground">
                                llms.txt
                            </a>
                            <a
                                href={RELEASES_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="transition-colors hover:text-foreground"
                            >
                                Releases
                            </a>
                            <a
                                href={GITHUB_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="transition-colors hover:text-foreground"
                            >
                                GitHub
                            </a>
                        </div>
                    </div>
                </footer>
            </div>
        </>
    );
}
