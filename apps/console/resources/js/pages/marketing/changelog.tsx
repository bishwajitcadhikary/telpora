import { ArrowUpRight } from 'lucide-react';

import { ClosingCtaBand } from '@/components/marketing/closing-cta-band';
import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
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

            <MarketingPageHero
                withCanvas={false}
                eyebrow="Releases"
                title="Changelog"
                description="Every release published across the Telpora CLI, Desktop Workbench, Rust Edge, and Control Plane."
            >
                <div className="max-w-4xl">
                    <SiteCodeBlock
                        title="Upgrade to latest release"
                        language="bash"
                        code={`brew upgrade telpora/telpora/telpora
brew upgrade --cask telpora/telpora/telpora-desktop
# Or self-update standalone CLI:
telpora update`}
                    />

                    <div className="mt-12 divide-y divide-border border-t border-border">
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
                                            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-brand-moss">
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
                                            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-foreground">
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
                                            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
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
            </MarketingPageHero>

            <ClosingCtaBand />
        </MarketingLayout>
    );
}
