import { Link } from '@inertiajs/react';
import { ArrowLeft } from 'lucide-react';

import { DocsRenderer } from '@/components/docs/docs-renderer';
import { SeoHead } from '@/components/marketing/seo-head';
import { BLOG_POSTS, findBlogPost } from '@/content/blog';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface BlogShowProps {
    slug: string;
    appHost: string;
    appVersion: string;
}

export default function BlogShowPage({ slug, appHost, appVersion }: BlogShowProps) {
    const post = findBlogPost(slug) ?? BLOG_POSTS[0];
    const related = BLOG_POSTS.filter((item) => item.slug !== post.slug).slice(0, 2);

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title={`${post.title} — Blog`}
                description={post.excerpt}
                path={`/blog/${post.slug}`}
                type="article"
                appHost={appHost}
            />

            <article className="pt-12 pb-20 sm:pt-16 sm:pb-28">
                <div className="mx-auto max-w-3xl px-4 sm:px-6">
                    <Link
                        href="/blog"
                        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <ArrowLeft className="size-3.5" />
                        All articles
                    </Link>

                    <header className="mt-6 space-y-4 border-b border-border pb-8">
                        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground">
                            <span>{post.publishedAt}</span>
                            <span>·</span>
                            <span>{post.category}</span>
                            <span>·</span>
                            <span>{post.readTime}</span>
                            <span>·</span>
                            <span>{post.author}</span>
                        </div>
                        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                            {post.title}
                        </h1>
                        <p className="text-base leading-relaxed text-muted-foreground">{post.excerpt}</p>
                    </header>

                    <div className="mt-8">
                        <DocsRenderer blocks={post.blocks} />
                    </div>

                    <div className="mt-16 border-t border-border pt-8">
                        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                            Continue reading
                        </p>
                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                            {related.map((item) => (
                                <Link
                                    key={item.slug}
                                    href={`/blog/${item.slug}`}
                                    className="rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/25"
                                >
                                    <p className="font-mono text-xs text-muted-foreground">{item.category}</p>
                                    <p className="mt-1.5 text-sm font-semibold text-foreground">{item.title}</p>
                                </Link>
                            ))}
                        </div>
                    </div>
                </div>
            </article>
        </MarketingLayout>
    );
}
