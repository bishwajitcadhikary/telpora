import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { AlertTriangle, Info, Link as LinkIcon } from 'lucide-react';

import { InlineRichText } from '@/components/marketing/inline-rich-text';
import { SiteCodeBlock } from '@/components/marketing/site-code-block';
import type { DocBlock } from '@/content/docs/types';

function renderInlineCode(text: string) {
    return <InlineRichText text={text} />;
}

export function DocsRenderer({ blocks }: { blocks: DocBlock[] }) {
    return (
        <div className="space-y-6">
            {blocks.map((block, index) => {
                if (block.type === 'heading') {
                    const Tag = block.level === 2 ? 'h2' : 'h3';
                    return (
                        <Tag
                            key={block.id}
                            id={block.id}
                            className={`group scroll-mt-24 font-semibold tracking-tight text-foreground ${
                                block.level === 2
                                    ? 'border-t border-border/70 pt-10 text-[22px] leading-snug first:border-t-0 first:pt-0'
                                    : 'pt-4 text-lg leading-snug'
                            }`}
                        >
                            <a href={`#${block.id}`} className="inline-flex items-center gap-2 hover:underline">
                                <InlineRichText text={block.text} />
                                <LinkIcon className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                            </a>
                        </Tag>
                    );
                }

                if (block.type === 'paragraph') {
                    return (
                        <p key={index} className="text-[15.5px] leading-[1.82] text-foreground/85">
                            {renderInlineCode(block.text)}
                        </p>
                    );
                }

                if (block.type === 'list') {
                    const ListTag = block.ordered ? 'ol' : 'ul';
                    return (
                        <ListTag
                            key={index}
                            className={`space-y-3.5 pl-6 text-[15.5px] leading-[1.8] text-foreground/85 ${
                                block.ordered
                                    ? 'list-decimal marker:font-mono marker:text-xs marker:font-semibold marker:text-muted-foreground'
                                    : 'list-disc marker:text-muted-foreground/70'
                            }`}
                        >
                            {block.items.map((item, itemIndex) => (
                                <li key={itemIndex} className="pl-1">
                                    {renderInlineCode(item)}
                                </li>
                            ))}
                        </ListTag>
                    );
                }

                if (block.type === 'code') {
                    return (
                        <div key={index} className="py-1">
                            <SiteCodeBlock code={block.code} language={block.language} title={block.title} />
                        </div>
                    );
                }

                if (block.type === 'code-tabs') {
                    const firstLabel = block.tabs[0]?.label ?? 'tab-0';
                    return (
                        <Tabs key={index} defaultValue={firstLabel} className="gap-2.5 py-1">
                            <TabsList className="h-9 bg-muted/80 p-1">
                                {block.tabs.map((tab) => (
                                    <TabsTrigger key={tab.label} value={tab.label} className="px-3 text-xs">
                                        {tab.label}
                                    </TabsTrigger>
                                ))}
                            </TabsList>
                            {block.tabs.map((tab) => (
                                <TabsContent key={tab.label} value={tab.label}>
                                    <SiteCodeBlock code={tab.code} language={tab.language} title={tab.title} />
                                </TabsContent>
                            ))}
                        </Tabs>
                    );
                }

                if (block.type === 'callout') {
                    const isWarning = block.tone === 'warning';
                    return (
                        <div
                            key={index}
                            className={`rounded-2xl border border-l-[3px] px-5 py-4 text-[14.5px] leading-[1.75] ${
                                isWarning
                                    ? 'border-warning/30 border-l-warning bg-warning/[0.07] text-foreground/90'
                                    : 'border-border border-l-brand-accent bg-card text-foreground/85'
                            }`}
                        >
                            <p className="mb-1.5 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-foreground">
                                {isWarning ? (
                                    <AlertTriangle className="size-3.5 text-warning" />
                                ) : (
                                    <Info className="size-3.5 text-foreground/70" />
                                )}
                                {block.title}
                            </p>
                            <p>{renderInlineCode(block.text)}</p>
                        </div>
                    );
                }

                if (block.type === 'table') {
                    return (
                        <div key={index} className="overflow-x-auto rounded-2xl border border-border bg-card">
                            <table className="w-full border-collapse text-left text-sm">
                                <thead>
                                    <tr className="border-b border-border bg-muted/45">
                                        {block.columns.map((col) => (
                                            <th
                                                key={col}
                                                className="px-4 py-3 text-xs font-semibold tracking-wide text-foreground"
                                            >
                                                {col}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/70">
                                    {block.rows.map((row, rIndex) => (
                                        <tr key={rIndex} className="align-top transition-colors hover:bg-muted/20">
                                            {row.map((cell, cIndex) => (
                                                <td
                                                    key={cIndex}
                                                    className={`px-4 py-3.5 text-[13.5px] leading-[1.65] ${
                                                        cIndex === 0
                                                            ? 'font-medium text-foreground'
                                                            : 'text-foreground/80'
                                                    }`}
                                                >
                                                    {renderInlineCode(cell)}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                }

                return null;
            })}
        </div>
    );
}
