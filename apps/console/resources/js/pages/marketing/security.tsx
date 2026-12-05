import { Link } from '@inertiajs/react';
import { ArrowRight, KeyRound, Lock, ShieldCheck } from 'lucide-react';

import { PolicyPipelineDiagram } from '@/components/marketing/app-replicas/policy-pipeline-diagram';
import { ClosingCtaBand } from '@/components/marketing/closing-cta-band';
import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
import { SeoHead } from '@/components/marketing/seo-head';
import { SpotlightCard } from '@/components/marketing/spotlight-card';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface SecurityPageProps {
    appHost: string;
    tunnelDomain: string;
    protocolVersion: number;
    appVersion: string;
    supportEmail: string;
}

const GUARANTEES = [
    {
        icon: ShieldCheck,
        title: 'Strict Multi-Tenant Isolation',
        detail: 'Every workspace resource is isolated by tenant with explicit authorization policies. Cross-tenant requests never leak resource existence.',
    },
    {
        icon: KeyRound,
        title: 'High-Entropy Scoped API Tokens',
        detail: 'Scoped tokens are displayed once at creation, stored strictly as one-way cryptographic hashes, and validated using constant-time comparison.',
    },
    {
        icon: Lock,
        title: 'Hardened Auth & Audit Trail',
        detail: 'Strong salted password hashing, GitHub/Google OAuth with PKCE, TOTP 2FA with replay protection, domain-bound WebAuthn Passkeys, and immutable audit logs.',
    },
];

export default function SecurityPage({
    appHost,
    tunnelDomain,
    protocolVersion,
    appVersion,
    supportEmail,
}: SecurityPageProps) {
    const splitDomainCopy =
        appHost === tunnelDomain ? (
            <>
                Account sessions pin to the Control Plane host (
                <code className="font-mono text-sm text-foreground">{appHost}</code>) while production tunnels serve
                from a separate wildcard domain over multiplexed WSS + Yamux wire protocol v{protocolVersion}.
            </>
        ) : (
            <>
                Account sessions remain strictly pinned to{' '}
                <code className="font-mono text-sm text-foreground">{appHost}</code> while public tunnels serve from{' '}
                <code className="font-mono text-sm text-foreground">*.{tunnelDomain}</code> over multiplexed WSS + Yamux
                wire protocol v{protocolVersion}.
            </>
        );

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Security & Trust"
                description="Split-domain cookie isolation, 7-stage edge policy pipeline, scoped API tokens, WebAuthn Passkeys, and local-first traffic privacy in Telpora."
                path="/security"
                appHost={appHost}
            />

            <MarketingPageHero
                eyebrow="Security Architecture"
                title="Isolated by design, verified at the edge."
                description={splitDomainCopy}
            >
                <PolicyPipelineDiagram />

                <div className="mt-10 grid gap-5 md:grid-cols-3">
                    {GUARANTEES.map((item) => {
                        const Icon = item.icon;
                        return (
                            <SpotlightCard
                                key={item.title}
                                tone="surface"
                                className="rounded-2xl border border-border bg-card p-6"
                            >
                                <Icon className="size-4 text-brand-moss" />
                                <h2 className="mt-4 text-base font-semibold text-foreground">{item.title}</h2>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.detail}</p>
                            </SpotlightCard>
                        );
                    })}
                </div>

                <div className="mt-10 divide-y divide-border rounded-2xl border border-border bg-card px-6">
                    {[
                        {
                            key: 'TOKEN TRANSPORT',
                            value: 'Authorization: Bearer header only — API tokens are never accepted in WebSocket query strings.',
                        },
                        {
                            key: 'LOCAL TRAFFIC PRIVACY',
                            value: 'The embedded Local Web Inspector (:4040) runs purely in local memory. Request/response payloads are never stored on the Control Plane unless you explicitly enable Cloud Webhook Inbox on a reserved subdomain.',
                        },
                        {
                            key: 'AI / MCP REDACTION',
                            value: 'telpora mcp redacts Authorization, Cookie, Set-Cookie, and X-Api-Key headers automatically before returning traffic entries to AI coding agents.',
                        },
                        {
                            key: 'RESPONSIBLE DISCLOSURE',
                            value: `Report security vulnerabilities privately to ${supportEmail} or via GitHub Security Advisories.`,
                        },
                    ].map((row) => (
                        <div key={row.key} className="grid gap-2 py-5 sm:grid-cols-12">
                            <p className="font-mono text-xs text-muted-foreground sm:col-span-4">{row.key}</p>
                            <p className="text-sm leading-relaxed text-foreground sm:col-span-8">{row.value}</p>
                        </div>
                    ))}
                </div>

                <div className="mt-8">
                    <Link
                        href="/docs/security/edge-policies"
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:opacity-70"
                    >
                        Read Edge Policy Pipeline documentation
                        <ArrowRight className="size-4" />
                    </Link>
                </div>
            </MarketingPageHero>

            <ClosingCtaBand secondaryHref="/docs/security/edge-policies" secondaryLabel="Security Docs" />
        </MarketingLayout>
    );
}
