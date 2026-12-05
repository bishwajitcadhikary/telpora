import { Link, useForm, usePage } from '@inertiajs/react';
import { appConfig } from '@telpora/shared/config';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@telpora/ui/accordion';
import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { Label } from '@telpora/ui/label';
import { NativeSelect } from '@telpora/ui/native-select';
import { Textarea } from '@telpora/ui/textarea';
import { ArrowUpRight, Search } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { MarketingPageHero } from '@/components/marketing/marketing-page-hero';
import { SeoHead } from '@/components/marketing/seo-head';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import { SpotlightCard } from '@/components/marketing/spotlight-card';
import { SUPPORT_TOPICS } from '@/content/support-faq';
import { MarketingLayout } from '@/layouts/marketing-layout';
import type { SharedPageProps } from '@/types/models';

interface SupportPageProps {
    appHost: string;
    appVersion: string;
    supportEmail: string;
}

export default function SupportPage({ appHost, appVersion, supportEmail }: SupportPageProps) {
    const page = usePage<SharedPageProps>();
    const flashStatus = page.props.status;

    const [query, setQuery] = useState('');

    const form = useForm({
        name: page.props.auth?.user?.name ?? '',
        email: page.props.auth?.user?.email ?? '',
        topic: 'Technical Troubleshooting',
        message: '',
        website: '',
    });

    const filteredTopics = useMemo(() => {
        const trimmed = query.trim().toLowerCase();
        if (!trimmed) return SUPPORT_TOPICS;
        return SUPPORT_TOPICS.filter((item) =>
            `${item.category} ${item.question} ${item.answer} ${item.command ?? ''}`.toLowerCase().includes(trimmed),
        );
    }, [query]);

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        form.post('/support/contact', {
            preserveScroll: true,
            onSuccess: () => {
                form.setData('message', '');
            },
        });
    };

    return (
        <MarketingLayout appVersion={appVersion}>
            <SeoHead
                title="Support"
                description="Troubleshooting guides for Telpora CLI, Desktop App, custom domains, and edge policies — plus direct engineering support."
                path="/support"
                appHost={appHost}
            />

            <MarketingPageHero
                withCanvas={false}
                eyebrow="Support Center"
                title="How can we help?"
                description={
                    <>
                        Search common troubleshooting steps below, check{' '}
                        <Link href="/status" className="text-foreground underline underline-offset-4">
                            live system status
                        </Link>
                        , or send a message straight to our engineering team.
                    </>
                }
            >
                {/* Direct Support Channels */}
                <div className="grid gap-4 sm:grid-cols-3">
                    <SpotlightCard tone="surface" className="m-card-lift rounded-2xl border border-border bg-card">
                        <a
                            href={`${appConfig.githubUrl}/issues`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex h-full flex-col justify-between p-5"
                        >
                            <div>
                                <p className="text-sm font-semibold text-foreground">GitHub Issues</p>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    Report reproducible CLI, Desktop, or Edge bugs with logs.
                                </p>
                            </div>
                            <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-foreground">
                                Open Issues
                                <ArrowUpRight className="size-3.5" />
                            </span>
                        </a>
                    </SpotlightCard>

                    <SpotlightCard tone="surface" className="m-card-lift rounded-2xl border border-border bg-card">
                        <Link href="/docs" className="flex h-full flex-col justify-between p-5">
                            <div>
                                <p className="text-sm font-semibold text-foreground">Documentation</p>
                                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                                    CLI flags, API endpoints, MCP setup, and self-hosting runbook.
                                </p>
                            </div>
                            <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-foreground">
                                Browse Docs
                                <ArrowUpRight className="size-3.5" />
                            </span>
                        </Link>
                    </SpotlightCard>

                    <SpotlightCard tone="surface" className="m-card-lift rounded-2xl border border-border bg-card">
                        <a href={`mailto:${supportEmail}`} className="flex h-full flex-col justify-between p-5">
                            <div>
                                <p className="text-sm font-semibold text-foreground">Direct Email &amp; Security</p>
                                <p className="mt-1.5 font-mono text-xs text-muted-foreground">{supportEmail}</p>
                            </div>
                            <span className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-foreground">
                                Email team
                                <ArrowUpRight className="size-3.5" />
                            </span>
                        </a>
                    </SpotlightCard>
                </div>

                {/* Main Grid: Searchable Accordion Troubleshooting + Contact Form */}
                <div className="mt-14 grid items-start gap-10 lg:grid-cols-12">
                    <div className="space-y-4 lg:col-span-7">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h2 className="text-xl font-semibold text-foreground">Common troubleshooting</h2>
                                <p aria-live="polite" className="mt-0.5 text-xs text-muted-foreground">
                                    Showing {filteredTopics.length} of {SUPPORT_TOPICS.length} guides
                                </p>
                            </div>
                            <div className="relative w-full sm:w-64">
                                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    type="search"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder="Filter topics..."
                                    className="pl-8 text-xs"
                                />
                            </div>
                        </div>

                        {filteredTopics.length === 0 ? (
                            <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
                                No troubleshooting items match &ldquo;{query}&rdquo;. Send us a message in the form.
                            </div>
                        ) : (
                            <Accordion defaultValue={[filteredTopics[0]?.id]} className="bg-card">
                                {filteredTopics.map((topic) => (
                                    <AccordionItem key={topic.id} value={topic.id}>
                                        <AccordionTrigger className="items-start">
                                            <div className="space-y-1 text-left">
                                                <p className="font-mono text-[10px] uppercase tracking-wider text-brand-moss">
                                                    {topic.category}
                                                </p>
                                                <p className="text-sm font-medium text-foreground">
                                                    <InlineRichText text={topic.question} />
                                                </p>
                                            </div>
                                        </AccordionTrigger>
                                        <AccordionContent className="space-y-3 text-muted-foreground">
                                            <p className="text-sm leading-relaxed">
                                                <InlineRichText text={topic.answer} />
                                            </p>
                                            {topic.command ? (
                                                <SiteCodeBlock code={topic.command} language="bash" size="sm" />
                                            ) : null}
                                        </AccordionContent>
                                    </AccordionItem>
                                ))}
                            </Accordion>
                        )}
                    </div>

                    {/* Contact Form */}
                    <div className="rounded-2xl border border-border bg-card p-6 sm:p-7 lg:col-span-5">
                        <h2 className="text-lg font-semibold text-foreground">Contact Support</h2>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                            Need help with self-hosting, custom plans, or a bug? Messages deliver straight to{' '}
                            <span className="font-mono text-foreground">{supportEmail}</span>.
                        </p>

                        {flashStatus ? (
                            <div
                                role="status"
                                className="mt-4 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-xs font-medium text-success"
                            >
                                {flashStatus}
                            </div>
                        ) : null}

                        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                            {/* Honeypot field for bots */}
                            <div className="hidden" aria-hidden="true">
                                <label htmlFor="support-website">Website</label>
                                <input
                                    id="support-website"
                                    type="text"
                                    tabIndex={-1}
                                    autoComplete="off"
                                    value={form.data.website}
                                    onChange={(e) => form.setData('website', e.target.value)}
                                />
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="support-name">Name</Label>
                                <Input
                                    id="support-name"
                                    required
                                    value={form.data.name}
                                    onChange={(e) => form.setData('name', e.target.value)}
                                    placeholder="Your name"
                                />
                                {form.errors.name ? (
                                    <p className="text-xs text-destructive">{form.errors.name}</p>
                                ) : null}
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="support-email">Email</Label>
                                <Input
                                    id="support-email"
                                    type="email"
                                    required
                                    value={form.data.email}
                                    onChange={(e) => form.setData('email', e.target.value)}
                                    placeholder="you@company.com"
                                />
                                {form.errors.email ? (
                                    <p className="text-xs text-destructive">{form.errors.email}</p>
                                ) : null}
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="support-topic">Topic</Label>
                                <NativeSelect
                                    id="support-topic"
                                    value={form.data.topic}
                                    onChange={(e) => form.setData('topic', e.target.value)}
                                >
                                    <option value="Technical Troubleshooting">Technical Troubleshooting</option>
                                    <option value="Self-Hosting & Enterprise">Self-Hosting &amp; Enterprise</option>
                                    <option value="Billing & Custom Quotas">Billing &amp; Custom Quotas</option>
                                    <option value="Security Disclosure">Security Disclosure</option>
                                </NativeSelect>
                                {form.errors.topic ? (
                                    <p className="text-xs text-destructive">{form.errors.topic}</p>
                                ) : null}
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="support-message">Message</Label>
                                <Textarea
                                    id="support-message"
                                    rows={5}
                                    required
                                    value={form.data.message}
                                    onChange={(e) => form.setData('message', e.target.value)}
                                    placeholder="Include your OS, `telpora --version`, and steps to reproduce..."
                                />
                                {form.errors.message ? (
                                    <p className="text-xs text-destructive">{form.errors.message}</p>
                                ) : null}
                            </div>

                            <Button type="submit" size="lg" className="w-full" disabled={form.processing}>
                                {form.processing ? 'Sending...' : 'Send Message'}
                            </Button>
                        </form>
                    </div>
                </div>
            </MarketingPageHero>
        </MarketingLayout>
    );
}
