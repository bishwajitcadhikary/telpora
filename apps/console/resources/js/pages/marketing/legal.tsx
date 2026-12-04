import { SeoHead } from '@/components/marketing/seo-head';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface LegalPageProps {
    document: 'privacy' | 'terms' | 'license';
    appHost: string;
    appVersion: string;
    supportEmail: string;
}

export default function LegalPage({ document, appHost, appVersion, supportEmail }: LegalPageProps) {
    const content = {
        privacy: {
            title: 'Privacy Policy',
            path: '/privacy',
            description:
                'How Telpora handles account metadata, tunnel routing, local inspector privacy, and Cloud Webhook Inbox payloads.',
            updated: 'Effective December 2026',
            sections: [
                {
                    heading: '1. Account & Workspace Data',
                    body: 'When you create a Telpora Cloud account, we store your name, email address, hashed password or OAuth identifier, workspace memberships, scoped API token hashes (never raw tokens), reserved subdomains, custom domain records, and audit logs required to operate the service.',
                },
                {
                    heading: '2. Local Web Inspector Privacy',
                    body: 'All traffic captured by the embedded Local Web Inspector (127.0.0.1:4040) and Desktop Workbench stays strictly inside local memory on your machine. Telpora Cloud does not collect, inspect, or store request or response payloads passing through active tunnels.',
                },
                {
                    heading: '3. Cloud Webhook Inbox (Opt-In)',
                    body: 'If you explicitly enable Cloud Webhook Inbox on a reserved subdomain, incoming webhook requests received while your tunnel is offline are stored encrypted at rest in PostgreSQL for your plan’s retention window (up to 7 days on Pro, 30 days on Custom) and pruned automatically thereafter.',
                },
                {
                    heading: '4. Operational Telemetry & Contact',
                    body: `We record aggregate connection counts, bandwidth totals, and rate-limit counters to enforce workspace quotas and prevent abuse. For data export or deletion requests, email ${supportEmail}.`,
                },
            ],
        },
        terms: {
            title: 'Terms of Service',
            path: '/terms',
            description: 'Acceptable use, service availability, and workspace responsibilities for Telpora Cloud.',
            updated: 'Effective December 2026',
            sections: [
                {
                    heading: '1. Acceptable Use',
                    body: 'You may not use Telpora Cloud tunnels to host phishing pages, malware distribution, unauthorized credential harvesting, denial-of-service relays, or illegal content. Free-tier browser HTML navigations display an anti-phishing interstitial warning to protect visitors.',
                },
                {
                    heading: '2. Workspace Security & Credentials',
                    body: 'You are responsible for safeguarding your account credentials, passkeys, 2FA recovery codes, and scoped API tokens (tlp_live_...). Revoke compromised tokens immediately from the Console.',
                },
                {
                    heading: '3. Quotas & Suspension',
                    body: 'Workspaces are subject to the concurrent tunnel, bandwidth, rate-limit, and payload quotas published on /pricing. Accounts engaging in abuse may be suspended immediately to protect edge network integrity.',
                },
                {
                    heading: '4. Disclaimer',
                    body: `During public alpha, Telpora Cloud is provided "as is" without uptime SLA guarantees. For commercial SLA inquiries, contact ${supportEmail}.`,
                },
            ],
        },
        license: {
            title: 'License — FSL-1.1-Apache-2.0',
            path: '/license',
            description:
                'Plain-English summary of Telpora’s Functional Source License (FSL-1.1-Apache-2.0) and its automatic 2-year conversion to Apache 2.0.',
            updated: 'Functional Source License, Version 1.1, Apache 2.0 Future License',
            sections: [
                {
                    heading: '1. What You Can Freely Do',
                    body: 'You may inspect the complete source code, modify it, build from source, and self-host Telpora (Control Plane, Edge Router, CLI, and Desktop Workbench) internally for personal projects, commercial engineering teams, agencies, or staging infrastructure at zero license fee.',
                },
                {
                    heading: '2. The Only Restriction (Competing Hosted Service)',
                    body: 'Under FSL-1.1, you may not use the licensed source code to operate a competing hosted tunneling SaaS product offered commercially to external third parties during the two-year conversion window.',
                },
                {
                    heading: '3. Automatic Conversion to Apache 2.0',
                    body: 'Every Telpora release automatically and permanently converts to the permissive OSI-approved Apache License 2.0 exactly two years after its release date — guaranteeing long-term open-source permanence.',
                },
                {
                    heading: '4. Commercial Licensing',
                    body: `If your organization wants to embed or resell Telpora as a managed commercial service before the 2-year Apache 2.0 conversion date, reach out to ${supportEmail}.`,
                },
            ],
        },
    }[document];

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead title={content.title} description={content.description} path={content.path} appHost={appHost} />

            <article className="pt-14 pb-20 sm:pt-20 sm:pb-28">
                <div className="mx-auto max-w-3xl px-4 sm:px-6">
                    <p className="font-mono text-xs text-muted-foreground">{content.updated}</p>
                    <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                        {content.title}
                    </h1>
                    <p className="mt-4 text-base leading-relaxed text-muted-foreground">{content.description}</p>

                    <div className="mt-10 space-y-8 border-t border-border pt-8">
                        {content.sections.map((section) => (
                            <section key={section.heading} className="space-y-2.5">
                                <h2 className="text-lg font-semibold text-foreground">{section.heading}</h2>
                                <p className="text-[15px] leading-7 text-muted-foreground">{section.body}</p>
                            </section>
                        ))}
                    </div>
                </div>
            </article>
        </MarketingLayout>
    );
}
