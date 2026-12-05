import { Link } from '@inertiajs/react';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';

import { ClosingCtaBand } from '@/components/marketing/closing-cta-band';
import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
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

            <MarketingPageHero
                withCanvas={false}
                eyebrow="Engineering Blog"
                title="Notes from building Telpora."
                description="Architecture decisions, wire protocol trade-offs, and security design notes directly from our Rust codebase."
                actions={
                    <div role="tablist" aria-label="Filter articles by category" className="flex flex-wrap gap-1.5">
                        {CATEGORIES.map((item) => {
                            const selected = category === item;
                            return (
                                <button
                                    key={item}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    onClick={() => setCategory(item)}
                                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                                        selected
                                            ? 'bg-primary text-primary-foreground'
                                            : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    {item}
                                </button>
                            );
                        })}
                    </div>
                }
            >
                <div className="max-w-4xl divide-y divide-border border-t border-border">
                    {posts.map((post) => (
                        <article key={post.slug} className="py-8">
                            <Link href={`/blog/${post.slug}`} className="group block">
                                <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground">
                                    <span>{post.publishedAt}</span>
                                    <span>·</span>
                                    <span className="text-brand-moss">{post.category}</span>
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
            </MarketingPageHero>

            <ClosingCtaBand />
        </MarketingLayout>
    );
}
