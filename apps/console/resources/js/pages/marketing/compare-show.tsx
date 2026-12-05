import { Link } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import { ArrowLeft, ArrowRight, Download } from 'lucide-react';

import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { COMPETITORS, findCompetitor } from '@/content/comparisons';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface CompareShowProps {
    slug: string;
    appHost: string;
    appVersion: string;
}

export default function CompareShowPage({ slug, appHost, appVersion }: CompareShowProps) {
    const profile = findCompetitor(slug) ?? COMPETITORS[0];
    const others = COMPETITORS.filter((item) => item.slug !== profile.slug);

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title={`Telpora vs ${profile.name}`}
                description={profile.tagline}
                path={`/compare/${profile.slug}`}
                appHost={appHost}
            />

            <section className="pt-12 pb-20 sm:pt-16 sm:pb-28">
                <div className="mx-auto max-w-5xl px-4 sm:px-6">
                    <Link
                        href="/compare"
                        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ArrowLeft className="size-3.5" />
                        All comparisons
                    </Link>

                    <div className="mt-6 max-w-3xl">
                        <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                            Telpora vs {profile.name}
                        </h1>
                        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                            <InlineRichText text={profile.summary} />
                        </p>
                    </div>

                    {/* Feature-by-Feature Matrix */}
                    <div className="mt-10 overflow-x-auto rounded-2xl border border-border bg-card">
                        <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                            <thead>
                                <tr className="border-b border-border text-xs">
                                    <th className="px-5 py-4 font-medium text-muted-foreground">Dimension</th>
                                    <th className="bg-brand-accent-soft px-5 py-4 font-semibold text-foreground">
                                        Telpora
                                    </th>
                                    <th className="px-5 py-4 font-medium text-muted-foreground">{profile.name}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/70">
                                {profile.rows.map((row) => (
                                    <tr key={row.criterion} className="align-top">
                                        <td className="px-5 py-4 font-medium text-foreground">{row.criterion}</td>
                                        <td className="bg-brand-accent-soft/45 px-5 py-4 text-foreground">
                                            <InlineRichText text={row.telpora} />
                                        </td>
                                        <td className="px-5 py-4 text-muted-foreground">
                                            <InlineRichText text={row.competitor} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {/* Honest Fit Breakdown */}
                    <div className="mt-10 grid gap-6 md:grid-cols-2">
                        <div className="rounded-2xl border border-border bg-card p-6">
                            <h2 className="text-base font-semibold text-foreground">When to choose Telpora</h2>
                            <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                                {profile.whenTelporaWins.map((point) => (
                                    <li key={point}>
                                        <InlineRichText text={point} />
                                    </li>
                                ))}
                            </ul>
                        </div>

                        <div className="rounded-2xl border border-border bg-card p-6">
                            <h2 className="text-base font-semibold text-foreground">When {profile.name} fits better</h2>
                            <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                                {profile.whenCompetitorFits.map((point) => (
                                    <li key={point}>
                                        <InlineRichText text={point} />
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>

                    {/* Quick Migration Snippet */}
                    <div className="mt-10 space-y-4 rounded-2xl border border-border bg-card p-6">
                        <h2 className="text-lg font-semibold text-foreground">Switching in 30 seconds</h2>
                        <p className="text-sm text-muted-foreground">
                            <InlineRichText text={profile.migrationNote} />
                        </p>
                        <SiteCodeBlock code={profile.migrationSnippet} language="bash" />
                        <div className="flex flex-wrap gap-3 pt-2">
                            <Button nativeButton={false} render={<Link href="/download" />}>
                                <Download className="size-4" />
                                Download Telpora
                            </Button>
                            <Button
                                variant="outline"
                                nativeButton={false}
                                render={<Link href="/docs/getting-started/quickstart" />}
                            >
                                Quickstart Guide
                                <ArrowRight className="size-4" />
                            </Button>
                        </div>
                    </div>

                    {/* Other Comparisons */}
                    <div className="mt-14 border-t border-border pt-8">
                        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Other comparisons
                        </p>
                        <div className="mt-4 flex flex-wrap gap-3">
                            {others.map((item) => (
                                <Link
                                    key={item.slug}
                                    href={`/compare/${item.slug}`}
                                    className="rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:border-foreground/30"
                                >
                                    Telpora vs {item.name}
                                </Link>
                            ))}
                        </div>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
