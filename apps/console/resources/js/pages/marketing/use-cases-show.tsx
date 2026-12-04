import { Link } from '@inertiajs/react';
import { Button } from '@telpora/ui/button';
import { ArrowLeft, ArrowRight, Download } from 'lucide-react';

import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { findUseCase, USE_CASES } from '@/content/use-cases';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface UseCasesShowProps {
    slug: string;
    appHost: string;
    appVersion: string;
}

export default function UseCasesShowPage({ slug, appHost, appVersion }: UseCasesShowProps) {
    const profile = findUseCase(slug) ?? USE_CASES[0];

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title={profile.title}
                description={profile.subtitle}
                path={`/use-cases/${profile.slug}`}
                appHost={appHost}
            />

            <section className="pt-12 pb-20 sm:pt-16 sm:pb-28">
                <div className="mx-auto max-w-5xl px-4 sm:px-6">
                    <Link
                        href="/use-cases"
                        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ArrowLeft className="size-3.5" />
                        All use cases
                    </Link>

                    <div className="mt-6 max-w-3xl">
                        <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                            {profile.title}
                        </h1>
                        <p className="mt-4 text-base leading-relaxed text-muted-foreground">{profile.summary}</p>
                    </div>

                    <div className="mt-10 grid gap-4 sm:grid-cols-2">
                        {profile.highlights.map((item) => (
                            <div key={item.title} className="rounded-2xl border border-border bg-card p-6">
                                <h2 className="text-base font-semibold text-foreground">{item.title}</h2>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                    <InlineRichText text={item.detail} />
                                </p>
                            </div>
                        ))}
                    </div>

                    <div className="mt-10">
                        <SiteCodeBlock
                            title={profile.codeTitle}
                            language={profile.codeLanguage}
                            code={profile.code}
                            size="default"
                        />
                    </div>

                    <div className="mt-10 flex flex-wrap items-center gap-4">
                        <Button nativeButton={false} render={<Link href="/download" />}>
                            <Download className="size-4" />
                            Download Telpora
                        </Button>
                        <Button variant="outline" nativeButton={false} render={<Link href={profile.relatedDocHref} />}>
                            {profile.relatedDocLabel}
                            <ArrowRight className="size-4" />
                        </Button>
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
