import { ArrowUpRight } from 'lucide-react';

import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { CHANGELOG_RELEASES } from '@/content/changelog';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface ChangelogProps {
    appHost: string;
    appVersion: string;
}

export default function ChangelogPage({ appHost, appVersion }: ChangelogProps) {
    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Changelog"
                description="Versioned release notes, new capabilities, performance improvements, and bug fixes shipped across Telpora CLI, Desktop Workbench, Control Plane, and Edge."
                path="/changelog"
                appHost={appHost}
            />

            <section className="pt-14 pb-20 sm:pt-20 sm:pb-28">
                <div className="mx-auto max-w-4xl px-4 sm:px-6">
                    <div className="max-w-2xl">
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                            Releases
                        </p>
                        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                            Changelog
                        </h1>
                        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                            Every release published across the Telpora CLI, Desktop Workbench, Rust Edge, and Control
                            Plane.
                        </p>
                    </div>

                    <div className="mt-8">
                        <SiteCodeBlock
                            title="Upgrade to latest release"
                            language="bash"
                            code={`brew upgrade bishwajitcadhikary/telpora/telpora
brew upgrade --cask bishwajitcadhikary/telpora/telpora-desktop
# Or self-update standalone CLI:
telpora update`}
                        />
                    </div>

                    <div className="mt-14 divide-y divide-border border-t border-border">
                        {CHANGELOG_RELEASES.map((release) => (
                            <section
                                key={release.version}
                                id={release.version}
                                className="grid gap-6 py-12 md:grid-cols-12"
                            >
                                <div className="md:col-span-3">
                                    <p className="font-mono text-sm font-semibold text-foreground">{release.version}</p>
                                    <p className="mt-1 font-mono text-xs text-muted-foreground">{release.date}</p>
                                    {release.tagUrl ? (
                                        <a
                                            href={release.tagUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                                        >
                                            GitHub Release
                                            <ArrowUpRight className="size-3" />
                                        </a>
                                    ) : null}
                                </div>

                                <div className="space-y-6 md:col-span-9">
                                    <div>
                                        <h2 className="text-xl font-semibold text-foreground">{release.title}</h2>
                                        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                            {release.summary}
                                        </p>
                                    </div>

                                    {release.added.length > 0 ? (
                                        <div>
                                            <p className="text-xs font-semibold uppercase tracking-wider text-foreground">
                                                Added
                                            </p>
                                            <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                                                {release.added.map((item) => (
                                                    <li key={item}>
                                                        <InlineRichText text={item} />
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}

                                    {release.improved.length > 0 ? (
                                        <div>
                                            <p className="text-xs font-semibold uppercase tracking-wider text-foreground">
                                                Improved
                                            </p>
                                            <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                                                {release.improved.map((item) => (
                                                    <li key={item}>
                                                        <InlineRichText text={item} />
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}

                                    {release.fixed.length > 0 ? (
                                        <div>
                                            <p className="text-xs font-semibold uppercase tracking-wider text-foreground">
                                                Fixed
                                            </p>
                                            <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                                                {release.fixed.map((item) => (
                                                    <li key={item}>
                                                        <InlineRichText text={item} />
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}
                                </div>
                            </section>
                        ))}
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
