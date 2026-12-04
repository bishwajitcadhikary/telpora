import { Link } from '@inertiajs/react';
import { ArrowRight, BookOpen, Cpu, Globe, Layers, Server, ShieldCheck, Terminal } from 'lucide-react';

import { DocsRenderer } from '@/components/docs/docs-renderer';
import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { ALL_DOC_PAGES, DOC_NAV_GROUPS, extractToc, findDocPage, getPrevNextDoc } from '@/content/docs';
import { DocsLayout } from '@/layouts/docs-layout';

interface DocsShowProps {
    section?: string | null;
    slug?: string | null;
    appHost: string;
    tunnelDomain: string;
    appVersion: string;
}

const HUB_CARDS = [
    {
        icon: Terminal,
        title: 'Quickstart',
        description: 'Authenticate via device flow and open your first HTTPS tunnel in 60 seconds.',
        href: '/docs/getting-started/quickstart',
    },
    {
        icon: Layers,
        title: 'HTTP, WebSockets & Static Folders',
        description: 'Path multiplexing, SPA hosting, header rewrites, and automatic Vite HMR pairing.',
        href: '/docs/guides/http-and-static',
    },
    {
        icon: BookOpen,
        title: 'Local Inspector & Breakpoints',
        description: 'Diff replayed responses, pause live requests, mock locally, and export to 7 formats.',
        href: '/docs/inspector/local-inspector',
    },
    {
        icon: Cpu,
        title: 'AI Agents & MCP Server',
        description: 'Install Telpora MCP into Cursor or Claude Code with secret redaction on by default.',
        href: '/docs/ai/mcp-server',
    },
    {
        icon: ShieldCheck,
        title: 'Edge Security Policies',
        description: 'Enforce Email OTP, CIDR presets, and Stripe/GitHub webhook HMAC checks at the edge.',
        href: '/docs/security/edge-policies',
    },
    {
        icon: Server,
        title: 'Self-Hosting & Production Runbook',
        description: 'Deploy single-node or multi-region Rust edge nodes with Caddy, Postgres, Redis, and SMTP.',
        href: '/docs/self-hosting/deployment',
    },
];

export default function DocsShowPage({ section, slug, appHost, appVersion }: DocsShowProps) {
    const activePage = findDocPage(section, slug);
    const tocItems = extractToc(activePage);
    const { prev, next } = getPrevNextDoc(activePage);

    if (!activePage) {
        return (
            <DocsLayout navGroups={DOC_NAV_GROUPS} allPages={ALL_DOC_PAGES} tocItems={[]} nextPage={next}>
                <SeoHead
                    title="Documentation"
                    description="Complete technical documentation for Telpora: CLI commands, Desktop Workbench, Local Web Inspector, TOML decoders, MCP server, REST API, and self-hosting."
                    path="/docs"
                    appHost={appHost}
                />

                <div className="space-y-10">
                    <div className="space-y-3">
                        <p className="font-mono text-xs text-muted-foreground">Telpora Docs · v{appVersion}</p>
                        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                            Documentation
                        </h1>
                        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
                            Everything required to run local tunnels, inspect and intercept traffic, connect AI coding
                            agents via MCP, automate with the Bearer API, or self-host your own Rust edge cluster.
                        </p>
                    </div>

                    <SiteCodeBlock
                        title="Fastest path to your first tunnel"
                        language="bash"
                        code={`brew install bishwajitcadhikary/telpora/telpora
telpora login
telpora share 3000 --subdomain demo`}
                    />

                    <div className="grid gap-4 sm:grid-cols-2">
                        {HUB_CARDS.map((card) => {
                            const Icon = card.icon;
                            return (
                                <Link
                                    key={card.href}
                                    href={card.href}
                                    className="group flex flex-col justify-between rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/25"
                                >
                                    <div>
                                        <Icon className="size-4 text-muted-foreground transition-colors group-hover:text-foreground" />
                                        <h2 className="mt-3 text-base font-semibold text-foreground">{card.title}</h2>
                                        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                                            {card.description}
                                        </p>
                                    </div>
                                    <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-foreground">
                                        Read guide
                                        <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                                    </span>
                                </Link>
                            );
                        })}
                    </div>

                    <div className="rounded-2xl border border-border bg-card p-6">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="space-y-1">
                                <p className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                                    <Globe className="size-4 text-muted-foreground" />
                                    Machine-Readable Docs for AI Agents
                                </p>
                                <p className="text-xs text-muted-foreground">
                                    Point any LLM or agent runtime to <code className="font-mono">
                                        /llms.txt
                                    </code> or{' '}
                                    <code className="font-mono">/.well-known/agent.json</code>.
                                </p>
                            </div>
                            <a
                                href="/llms.txt"
                                className="inline-flex items-center gap-1 font-mono text-xs font-medium text-foreground underline-offset-4 hover:underline"
                            >
                                Open /llms.txt
                                <ArrowRight className="size-3.5" />
                            </a>
                        </div>
                    </div>
                </div>
            </DocsLayout>
        );
    }

    return (
        <DocsLayout
            navGroups={DOC_NAV_GROUPS}
            allPages={ALL_DOC_PAGES}
            tocItems={tocItems}
            prevPage={prev}
            nextPage={next}
        >
            <SeoHead
                title={`${activePage.title} — Docs`}
                description={activePage.description}
                path={activePage.href}
                type="article"
                appHost={appHost}
            />

            <article className="space-y-9">
                <header className="space-y-3.5 border-b border-border/70 pb-7">
                    <p className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground">
                        {activePage.group}
                    </p>
                    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-[38px] sm:leading-[1.12]">
                        {activePage.title}
                    </h1>
                    <p className="text-base leading-[1.72] text-foreground/75 sm:text-[17px]">
                        <InlineRichText text={activePage.description} />
                    </p>
                </header>

                <DocsRenderer blocks={activePage.blocks} />
            </article>
        </DocsLayout>
    );
}
