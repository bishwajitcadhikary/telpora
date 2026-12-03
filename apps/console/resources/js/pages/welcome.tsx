import { Head, Link, usePage } from '@inertiajs/react';
import { ArrowUpRight, Check, Copy, Globe, Radio, ShieldCheck, Terminal } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@telpora/ui/dialog';
import { useToastManager as useToast } from '@telpora/ui/toast';
import type { SharedPageProps } from '@/types/models';

interface WelcomeProps {
    appHost: string;
    tunnelDomain: string;
    protocolVersion: number;
    name?: string;
}

const QUICKSTART_CMD = 'telpora share http://127.0.0.1:3000 --subdomain demo';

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
            <Head title={`${name} — Rust Tunneling Platform`} />

            <div className="min-h-screen bg-background text-foreground">
                <header className="border-b border-border/80 bg-card/70 backdrop-blur-sm">
                    <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
                        <div className="flex items-center gap-2.5">
                            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
                                T
                            </span>
                            <span className="text-sm font-semibold tracking-tight">{name}</span>
                            <Badge variant="outline" className="font-mono text-[11px]">
                                proto v{protocolVersion}
                            </Badge>
                        </div>

                        <div className="flex items-center gap-2">
                            {auth?.user ? (
                                <Button size="sm" nativeButton={false} render={<Link href="/dashboard" />}>
                                    Dashboard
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
                                        Create account
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                </header>

                <main className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-16">
                    <section className="grid gap-8 lg:grid-cols-[1.25fr_0.95fr] lg:items-center">
                        <div className="flex flex-col gap-5">
                            <div className="flex items-center gap-2">
                                <Badge variant="secondary">Split-Domain Architecture</Badge>
                                <span className="font-mono text-xs text-muted-foreground">{appHost}</span>
                            </div>

                            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                                Fast, isolated Rust tunnels for local services.
                            </h1>

                            <p className="max-w-xl text-base leading-relaxed text-muted-foreground">
                                Expose HTTP, WebSockets, SSE, and TCP ports through a multiplexed WSS + Yamux edge
                                without exposing your control-plane cookies to untrusted tunnel traffic.
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                                <Button variant="default" size="lg" onClick={handleCopyCommand}>
                                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                                    {copied ? 'Copied CLI command' : 'Copy quickstart'}
                                </Button>

                                <Dialog>
                                    <DialogTrigger
                                        render={
                                            <Button variant="outline" size="lg">
                                                Inspect routing
                                                <ArrowUpRight className="size-4" />
                                            </Button>
                                        }
                                    />
                                    <DialogContent>
                                        <DialogHeader>
                                            <DialogTitle>Control Plane &amp; Edge Isolation</DialogTitle>
                                            <DialogDescription>
                                                Active runtime hosts configured for this Telpora environment.
                                            </DialogDescription>
                                        </DialogHeader>
                                        <div className="grid gap-3 rounded-md border border-border bg-muted/50 p-3.5 font-mono text-xs">
                                            <div className="flex items-center justify-between gap-4">
                                                <span className="text-muted-foreground">Control Plane</span>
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
                                        <DialogFooter>
                                            <DialogClose render={<Button variant="secondary">Close</Button>} />
                                        </DialogFooter>
                                    </DialogContent>
                                </Dialog>
                            </div>
                        </div>

                        <Card className="overflow-hidden border-border/90 bg-card">
                            <div className="flex items-center justify-between border-b border-border bg-muted/60 px-4 py-2.5">
                                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                                    <Terminal className="size-3.5" />
                                    <span>telpora-cli</span>
                                </div>
                                <span className="font-mono text-[11px] text-muted-foreground">WSS + Yamux</span>
                            </div>
                            <CardContent className="space-y-4 p-5 font-mono text-xs">
                                <div className="rounded-md border border-border bg-muted/40 p-3 text-foreground">
                                    <span className="select-none text-muted-foreground">$ </span>
                                    {QUICKSTART_CMD}
                                </div>

                                <div className="space-y-2 text-muted-foreground">
                                    <div className="flex items-center justify-between">
                                        <span>Status</span>
                                        <span className="font-medium text-emerald-600 dark:text-emerald-400">
                                            online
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
                                        <span>Inspector</span>
                                        <span className="text-foreground">http://127.0.0.1:4040</span>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </section>

                    <section className="grid gap-4 md:grid-cols-3">
                        <Card>
                            <CardHeader>
                                <div className="mb-1 flex size-8 items-center justify-center rounded-md border border-border bg-muted">
                                    <ShieldCheck className="size-4 text-foreground" />
                                </div>
                                <CardTitle>Cookie-Safe Split Domains</CardTitle>
                                <CardDescription>
                                    SaaS sessions stay pinned to <code className="font-mono">{appHost}</code> while
                                    tunnel traffic serves from <code className="font-mono">*.{tunnelDomain}</code>.
                                </CardDescription>
                            </CardHeader>
                        </Card>

                        <Card>
                            <CardHeader>
                                <div className="mb-1 flex size-8 items-center justify-center rounded-md border border-border bg-muted">
                                    <Radio className="size-4 text-foreground" />
                                </div>
                                <CardTitle>Streaming Multiplexing</CardTitle>
                                <CardDescription>
                                    Zero-copy Yamux streams over a single WebSocket handle HTTP, WebSockets, SSE, and
                                    raw TCP.
                                </CardDescription>
                            </CardHeader>
                        </Card>

                        <Card>
                            <CardHeader>
                                <div className="mb-1 flex size-8 items-center justify-center rounded-md border border-border bg-muted">
                                    <Globe className="size-4 text-foreground" />
                                </div>
                                <CardTitle>Embedded or Global Edge</CardTitle>
                                <CardDescription>
                                    Run as a single binary locally or scale horizontally with Redis-backed edge nodes.
                                </CardDescription>
                            </CardHeader>
                        </Card>
                    </section>
                </main>
            </div>
        </>
    );
}
