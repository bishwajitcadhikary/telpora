import { Head, Link } from '@inertiajs/react';
import { ArrowRight, Check, Clock, Copy, KeyRound, Shield, Terminal, Zap } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { toast as toastManager } from '@telpora/ui/toast';
import { formatBytes } from '@telpora/shared/format';
import { AppLayout } from '@/layouts/app-layout';
import type { EffectiveLimits, Plan, Workspace } from '@/types/models';

interface Props {
    workspace: Workspace;
    plan: Plan;
    limits: EffectiveLimits;
    activeTokenCount: number;
    activeTunnelCount: number;
    reservedSubdomainCount: number;
    monthlyBandwidthUsed: number;
    monthlyRequestCount: number;
    cooldownEndsAt: string | null;
}

function formatBytesLimit(bytes: number): string {
    if (bytes <= 0) return 'Unlimited';
    const gib = bytes / (1024 * 1024 * 1024);
    if (gib >= 1) return `${gib.toFixed(0)} GiB`;
    const mib = bytes / (1024 * 1024);
    return `${mib.toFixed(0)} MiB`;
}

function formatBytesUsed(bytes: number): string {
    return formatBytes(bytes, true);
}

function formatLimit(value: number, suffix = ''): string {
    if (value <= 0) return 'Unlimited';
    return `${value}${suffix}`;
}

function percentUsed(used: number, max: number): number {
    if (max <= 0) return 0;
    return Math.min(100, Math.round((used / max) * 100));
}

export default function DashboardIndex({
    workspace,
    plan,
    limits,
    activeTokenCount,
    activeTunnelCount,
    reservedSubdomainCount,
    monthlyBandwidthUsed,
    monthlyRequestCount,
    cooldownEndsAt,
}: Props) {
    const [copied, setCopied] = useState(false);

    const cooldownDate = cooldownEndsAt ? new Date(cooldownEndsAt) : null;
    const isCooldownActive = cooldownDate !== null && cooldownDate.getTime() > Date.now();

    function copyLoginCommand() {
        void navigator.clipboard?.writeText('telpora login');
        setCopied(true);
        toastManager.add({
            title: 'Copied CLI command',
            description: 'Run telpora login in your terminal to connect this workspace.',
            type: 'success',
        });
        window.setTimeout(() => setCopied(false), 1800);
    }

    const quotaMeters = [
        {
            label: 'Active tunnels',
            usedText: String(activeTunnelCount),
            limitText: formatLimit(limits.max_concurrent_tunnels),
            percent: percentUsed(activeTunnelCount, limits.max_concurrent_tunnels),
            sub: 'Live WSS + Yamux sessions',
            href: '/tunnels',
        },
        {
            label: 'Reserved subdomains',
            usedText: String(reservedSubdomainCount),
            limitText: limits.max_reserved_subdomains < 0 ? 'Unlimited' : String(limits.max_reserved_subdomains),
            percent: percentUsed(reservedSubdomainCount, limits.max_reserved_subdomains),
            sub:
                limits.max_reserved_subdomains === 0 ? 'Upgrade to reserve static names' : 'Pinned workspace hostnames',
            href: '/subdomains',
        },
        {
            label: 'Monthly bandwidth',
            usedText: formatBytesUsed(monthlyBandwidthUsed),
            limitText: formatBytesLimit(limits.monthly_bandwidth_bytes),
            percent: percentUsed(monthlyBandwidthUsed, limits.monthly_bandwidth_bytes),
            sub: `${monthlyRequestCount.toLocaleString()} requests this month`,
            href: '/tunnels',
        },
        {
            label: 'Active API tokens',
            usedText: String(activeTokenCount),
            limitText: 'Scoped',
            percent: 0,
            sub:
                limits.max_session_minutes > 0
                    ? `${limits.max_session_minutes} min max session`
                    : 'Unlimited session duration',
            href: '/tokens',
        },
    ];

    return (
        <>
            <Head title="Dashboard — Telpora" />
            <AppLayout
                title={workspace.name}
                description="Workspace quota meters and CLI quickstart."
                actions={
                    <>
                        <Badge variant="success" className="font-mono text-xs">
                            {plan.name} plan
                        </Badge>
                        <Button size="sm" nativeButton={false} render={<Link href="/tokens" />}>
                            <KeyRound className="size-4" />
                            Manage tokens
                        </Button>
                    </>
                }
            >
                {isCooldownActive && cooldownDate && (
                    <div className="mb-6 flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                        <Clock className="size-4 shrink-0 text-amber-700" />
                        <span>
                            Session cooldown is active until{' '}
                            <strong className="font-mono">{cooldownDate.toLocaleTimeString()}</strong>. New tunnels can
                            reconnect after cooldown expires.
                        </span>
                    </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {quotaMeters.map((meter) => (
                        <Card key={meter.label}>
                            <CardHeader className="flex-col items-start gap-1 pb-2">
                                <CardDescription className="text-xs">{meter.label}</CardDescription>
                                <CardTitle className="flex flex-wrap items-baseline gap-1.5 font-mono text-2xl tabular-nums">
                                    <span className="whitespace-nowrap">{meter.usedText}</span>
                                    <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
                                        / {meter.limitText}
                                    </span>
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2">
                                {meter.percent > 0 && (
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                        <div
                                            className={
                                                meter.percent >= 90
                                                    ? 'h-full rounded-full bg-destructive transition-all'
                                                    : meter.percent >= 75
                                                      ? 'h-full rounded-full bg-warning transition-all'
                                                      : 'h-full rounded-full bg-success-solid transition-all'
                                            }
                                            style={{ width: `${meter.percent}%` }}
                                        />
                                    </div>
                                )}
                                <p className="text-xs text-muted-foreground">{meter.sub}</p>
                            </CardContent>
                        </Card>
                    ))}
                </div>

                <div className="mt-6 grid gap-6 lg:grid-cols-12">
                    <Card className="lg:col-span-7">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Terminal className="size-4 text-muted-foreground" />
                                Connect the Telpora CLI
                            </CardTitle>
                            <CardDescription>
                                Authenticate via browser device flow — no manual token copy-paste required.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-muted/50 px-3.5 py-2.5 font-mono text-xs">
                                <code>$ telpora login</code>
                                <Button variant="ghost" size="sm" onClick={copyLoginCommand}>
                                    {copied ? (
                                        <Check className="size-3.5 text-emerald-600" />
                                    ) : (
                                        <Copy className="size-3.5" />
                                    )}
                                    {copied ? 'Copied' : 'Copy'}
                                </Button>
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    nativeButton={false}
                                    render={<Link href="/device" />}
                                >
                                    Enter device code
                                    <ArrowRight className="size-3.5" />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    nativeButton={false}
                                    render={<Link href="/subdomains" />}
                                >
                                    Reserve a subdomain
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    <Card className="lg:col-span-5">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Shield className="size-4 text-muted-foreground" />
                                Plan capabilities
                            </CardTitle>
                            <CardDescription>
                                Resolved from <span className="font-mono text-xs">{plan.slug}</span> plus workspace
                                overrides.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <dl className="divide-y divide-border text-sm">
                                <div className="flex items-center justify-between py-2">
                                    <dt className="text-muted-foreground">Custom subdomains</dt>
                                    <dd>
                                        <Badge variant={limits.allow_custom_subdomains ? 'success' : 'outline'}>
                                            {limits.allow_custom_subdomains ? 'Enabled' : 'Upgrade'}
                                        </Badge>
                                    </dd>
                                </div>
                                <div className="flex items-center justify-between py-2">
                                    <dt className="text-muted-foreground">Browser interstitial</dt>
                                    <dd>
                                        <Badge variant={limits.skip_interstitial ? 'success' : 'secondary'}>
                                            {limits.skip_interstitial ? 'Bypassed' : 'Active (Free)'}
                                        </Badge>
                                    </dd>
                                </div>
                                <div className="flex items-center justify-between py-2">
                                    <dt className="text-muted-foreground">TCP port sharing</dt>
                                    <dd>
                                        <Badge variant={limits.allow_tcp ? 'success' : 'outline'}>
                                            {limits.allow_tcp ? 'Enabled' : 'Upgrade'}
                                        </Badge>
                                    </dd>
                                </div>
                                <div className="flex items-center justify-between py-2">
                                    <dt className="flex items-center gap-1.5 text-muted-foreground">
                                        <Zap className="size-3.5" />
                                        Rate limit
                                    </dt>
                                    <dd className="font-mono text-xs tabular-nums">
                                        {formatLimit(limits.requests_per_minute, ' req/m')}
                                    </dd>
                                </div>
                            </dl>
                        </CardContent>
                    </Card>
                </div>
            </AppLayout>
        </>
    );
}
