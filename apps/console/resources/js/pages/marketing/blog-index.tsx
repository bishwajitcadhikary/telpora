import { Link } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';

import { SeoHead } from '@/components/marketing/seo-head';
import { BLOG_POSTS, type BlogPost } from '@/content/blog';
import { MarketingLayout } from '@/layouts/marketing-layout';

interface BlogIndexProps {
    appHost: string;
    appVersion: string;
}

type CategoryFilter = 'All' | BlogPost['category'];
const CATEGORIES: CategoryFilter[] = ['All', 'Architecture', 'Security', 'AI & Tooling', 'Engineering'];

export default function BlogIndexPage({ appHost, appVersion }: BlogIndexProps) {
    const [category, setCategory] = useState<CategoryFilter>('All');

    const posts = category === 'All' ? BLOG_POSTS : BLOG_POSTS.filter((p) => p.category === category);

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Blog"
                description="Engineering deep dives from the Telpora team covering Yamux over WebSockets, split-domain edge security, AI/MCP redaction, and offline webhook capture."
                path="/blog"
                appHost={appHost}
            />

            <section className="pt-14 pb-20 sm:pt-20 sm:pb-28">
                <div className="mx-auto max-w-5xl px-4 sm:px-6">
                    <div className="max-w-2xl">
                        <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                            Engineering Blog
                        </p>
                        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
                            Notes from building Telpora.
                        </h1>
                        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                            Architecture decisions, wire protocol trade-offs, and security design notes directly from
                            our Rust codebase.
                        </p>
                    </div>

                    <div className="mt-8 flex flex-wrap gap-1.5">
                        {CATEGORIES.map((item) => (
                            <button
                                key={item}
                                type="button"
                                onClick={() => setCategory(item)}
                                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                    category === item
                                        ? 'bg-primary text-primary-foreground'
                                        : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                                }`}
                            >
                                {item}
                            </button>
                        ))}
                    </div>

                    <div className="mt-10 divide-y divide-border border-t border-border">
                        {posts.map((post) => (
                            <article key={post.slug} className="py-8">
                                <Link href={`/blog/${post.slug}`} className="group block">
                                    <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground">
                                        <span>{post.publishedAt}</span>
                                        <span>·</span>
                                        <span>{post.category}</span>
                                        <span>·</span>
                                        <span>{post.readTime}</span>
                                    </div>
                                    <h2 className="mt-2.5 text-xl font-semibold tracking-tight text-foreground transition-opacity group-hover:opacity-75 sm:text-2xl">
                                        {post.title}
                                    </h2>
                                    <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                                        {post.excerpt}
                                    </p>
                                    <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                                        Read article
                                        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                                    </span>
                                </Link>
                            </article>
                        ))}
                    </div>
                </div>
            </section>
        </MarketingLayout>
    );
}
