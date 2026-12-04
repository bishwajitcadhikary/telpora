import { Link } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';

import { SeoHead } from '@/components/marketing/seo-head';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface RegionSnapshot {
    id: string;
    label: string;
    status: string;
}

interface AnnouncementItem {
    id: number;
    title: string;
    message: string;
    created_at: string;
}

interface StatusPageProps {
    appHost: string;
    tunnelDomain: string;
    protocolVersion: number;
    appVersion: string;
    coreStatus: string;
    routingStatus: string;
    overallOperational: boolean;
    defaultRegion: string;
    regions: RegionSnapshot[];
    announcements: AnnouncementItem[];
}

function statusDot(status: string) {
    if (status === 'operational') return 'bg-success-solid';
    if (status === 'standby') return 'bg-muted-foreground/50';
    return 'bg-destructive';
}

export default function StatusPage({
    appHost,
    tunnelDomain,
    protocolVersion,
    appVersion,
    coreStatus,
    routingStatus,
    overallOperational,
    defaultRegion,
    regions,
    announcements,
}: StatusPageProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="System Status"
                description="Live Control Plane, edge routing, and regional tunnel gateway health for Telpora."
                path="/status"
                appHost={appHost}
            />

            <section className="pt-14 pb-20 sm:pt-20 sm:pb-28">
                <div className="mx-auto max-w-4xl px-4 sm:px-6">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                        <div>
                            <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                                Service Health
                            </p>
                            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                                System Status
                            </h1>
                        </div>
                        <div className="inline-flex items-center gap-2.5 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-foreground">
                            <span
                                className={`size-2 rounded-full ${overallOperational ? 'bg-success-solid' : 'bg-destructive'}`}
                            />
                            {overallOperational ? 'All systems operational' : 'Partial degradation detected'}
                        </div>
                    </div>

                    {/* Customer-Facing Core Services */}
                    <div className="mt-10 divide-y divide-border rounded-2xl border border-border bg-card">
                        {[
                            { name: 'Control Plane & Public API', detail: appHost, status: 'operational' },
                            {
                                name: 'Workspaces, Auth & Webhook Inbox',
                                detail: 'Accounts, quotas, offline deliveries',
                                status: coreStatus,
                            },
                            {
                                name: 'Edge Routing & Rate Limiting',
                                detail: 'Live route lookup, policy enforcement',
                                status: routingStatus,
                            },
                            {
                                name: 'Tunnel Gateway',
                                detail: `*.${tunnelDomain} · Protocol v${protocolVersion}`,
                                status: overallOperational ? 'operational' : 'degraded',
                            },
                        ].map((row) => (
                            <div key={row.name} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                                <div>
                                    <p className="text-sm font-medium text-foreground">{row.name}</p>
                                    <p className="font-mono text-xs text-muted-foreground">{row.detail}</p>
                                </div>
                                <span className="inline-flex items-center gap-2 text-xs font-medium capitalize text-foreground">
                                    <span className={`size-2 rounded-full ${statusDot(row.status)}`} />
                                    {row.status}
                                </span>
                            </div>
                        ))}
                    </div>

                    {/* Edge Regions */}
                    <div className="mt-10 space-y-4">
                        <div className="flex items-center justify-between">
                            <h2 className="text-lg font-semibold text-foreground">Edge Regions</h2>
                            <span className="font-mono text-xs text-muted-foreground">Default: {defaultRegion}</span>
                        </div>
                        <div className="divide-y divide-border rounded-2xl border border-border bg-card">
                            {regions.map((region) => (
                                <div
                                    key={region.id}
                                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                                >
                                    <div>
                                        <p className="text-sm font-medium text-foreground">
                                            {region.label}{' '}
                                            <span className="font-mono text-xs text-muted-foreground">
                                                ({region.id})
                                            </span>
                                        </p>
                                    </div>
                                    <span className="inline-flex items-center gap-2 text-xs font-medium capitalize text-foreground">
                                        <span className={`size-2 rounded-full ${statusDot(region.status)}`} />
                                        {region.status}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Active Notices */}
                    <div className="mt-10 space-y-4">
                        <h2 className="text-lg font-semibold text-foreground">Active Notices</h2>
                        {announcements.length === 0 ? (
                            <div className="rounded-2xl border border-border bg-card px-5 py-6 text-sm text-muted-foreground">
                                No active incidents or scheduled maintenance notices.
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {announcements.map((ann) => (
                                    <div key={ann.id} className="rounded-2xl border border-border bg-card p-5">
                                        <p className="text-sm font-semibold text-foreground">{ann.title}</p>
                                        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                            {ann.message}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground">
                        <span>Experiencing tunnel latency or regional connectivity issues?</span>
                        <Link
                            href="/support"
                            className="inline-flex items-center gap-1 font-medium text-foreground hover:opacity-70"
                        >
                            Contact support
                            <ArrowRight className="size-3.5" />
                        </Link>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
