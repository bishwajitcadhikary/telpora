import { Check, Copy, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { CodeEditor } from '@/components/code-editor';
import { copyToClipboard } from '@/lib/tauri';
import type { SseEventRecord } from '@/lib/types';

interface ParsedAiStream {
    provider: 'openai' | 'anthropic' | 'gemini';
    model: string | null;
    text: string;
    toolCalls: string[];
    ttftMs: number | null;
    totalMs: number | null;
    usage: { prompt?: number; completion?: number; total?: number } | null;
    chunkCount: number;
}

function parseAiSseStream(events: SseEventRecord[], startedAtMs: number): ParsedAiStream | null {
    let provider: ParsedAiStream['provider'] | null = null;
    let model: string | null = null;
    const textParts: string[] = [];
    const toolCalls: string[] = [];
    let firstTokenMs: number | null = null;
    let lastEventMs: number | null = null;
    let usage: ParsedAiStream['usage'] = null;
    let chunkCount = 0;

    for (const ev of events) {
        const raw = ev.data.trim();
        if (!raw || raw === '[DONE]') continue;
        let obj: Record<string, unknown>;
        try {
            obj = JSON.parse(raw) as Record<string, unknown>;
        } catch {
            continue;
        }
        lastEventMs = ev.timestamp_ms;

        // OpenAI / OpenAI-compatible Chat Completions SSE
        if (Array.isArray(obj.choices)) {
            provider = 'openai';
            if (typeof obj.model === 'string') model = obj.model;
            const first = obj.choices[0] as Record<string, unknown> | undefined;
            const delta = first?.delta as Record<string, unknown> | undefined;
            if (typeof delta?.content === 'string' && delta.content.length > 0) {
                if (firstTokenMs === null) firstTokenMs = ev.timestamp_ms;
                textParts.push(delta.content);
                chunkCount++;
            }
            if (Array.isArray(delta?.tool_calls)) {
                for (const tc of delta.tool_calls) {
                    toolCalls.push(JSON.stringify(tc));
                }
            }
            const u = obj.usage as Record<string, number> | undefined;
            if (u) {
                usage = {
                    prompt: u.prompt_tokens,
                    completion: u.completion_tokens,
                    total: u.total_tokens,
                };
            }
            continue;
        }

        // Anthropic Messages SSE
        if (
            obj.type === 'content_block_delta' ||
            obj.type === 'message_start' ||
            obj.type === 'message_delta'
        ) {
            provider = 'anthropic';
            if (obj.type === 'message_start') {
                const msg = obj.message as Record<string, unknown> | undefined;
                if (typeof msg?.model === 'string') model = msg.model;
            }
            if (obj.type === 'content_block_delta') {
                const delta = obj.delta as Record<string, unknown> | undefined;
                if (typeof delta?.text === 'string' && delta.text.length > 0) {
                    if (firstTokenMs === null) firstTokenMs = ev.timestamp_ms;
                    textParts.push(delta.text);
                    chunkCount++;
                } else if (typeof delta?.partial_json === 'string') {
                    toolCalls.push(delta.partial_json);
                }
            }
            if (obj.type === 'message_delta') {
                const u = obj.usage as Record<string, number> | undefined;
                if (u) {
                    usage = { completion: u.output_tokens, total: u.output_tokens };
                }
            }
            continue;
        }

        // Google Gemini SSE
        if (Array.isArray(obj.candidates)) {
            provider = 'gemini';
            if (typeof obj.modelVersion === 'string') model = obj.modelVersion;
            const cand = obj.candidates[0] as Record<string, unknown> | undefined;
            const content = cand?.content as Record<string, unknown> | undefined;
            const parts = Array.isArray(content?.parts) ? content.parts : [];
            for (const p of parts as Record<string, unknown>[]) {
                if (typeof p.text === 'string' && p.text.length > 0) {
                    if (firstTokenMs === null) firstTokenMs = ev.timestamp_ms;
                    textParts.push(p.text);
                    chunkCount++;
                }
                if (p.functionCall) {
                    toolCalls.push(JSON.stringify(p.functionCall, null, 2));
                }
            }
            const u = obj.usageMetadata as Record<string, number> | undefined;
            if (u) {
                usage = {
                    prompt: u.promptTokenCount,
                    completion: u.candidatesTokenCount,
                    total: u.totalTokenCount,
                };
            }
        }
    }

    if (!provider || (textParts.length === 0 && toolCalls.length === 0)) {
        return null;
    }

    return {
        provider,
        model,
        text: textParts.join(''),
        toolCalls,
        ttftMs: firstTokenMs !== null ? Math.max(0, firstTokenMs - startedAtMs) : null,
        totalMs: lastEventMs !== null ? Math.max(0, lastEventMs - startedAtMs) : null,
        usage,
        chunkCount,
    };
}

interface AiStreamViewerProps {
    events: SseEventRecord[];
    startedAtMs: number;
}

export function AiStreamViewer({ events, startedAtMs }: AiStreamViewerProps) {
    const parsed = useMemo(() => parseAiSseStream(events, startedAtMs), [events, startedAtMs]);
    const [mode, setMode] = useState<'assembled' | 'raw'>('assembled');
    const [copied, setCopied] = useState(false);

    if (!parsed) {
        return (
            <div className="space-y-2">
                {events.map((ev, i) => (
                    <div key={i} className="rounded-xl border border-border/70 bg-muted/20 p-2.5 font-mono text-[11px]">
                        <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
                            <span>{ev.event ?? 'message'}</span>
                            <span>{new Date(ev.timestamp_ms).toLocaleTimeString()}</span>
                        </div>
                        <pre className="selectable whitespace-pre-wrap break-all text-foreground">{ev.data}</pre>
                    </div>
                ))}
            </div>
        );
    }

    async function handleCopyText() {
        await copyToClipboard(parsed!.text);
        setCopied(true);
        toast.success('Copied assembled AI output');
        window.setTimeout(() => setCopied(false), 1500);
    }

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="default" className="gap-1 text-[10px] uppercase">
                        <Sparkles className="size-3" />
                        {parsed.provider}
                    </Badge>
                    {parsed.model && (
                        <Badge variant="outline" className="font-mono text-[10px]">
                            {parsed.model}
                        </Badge>
                    )}
                    {parsed.ttftMs !== null && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            TTFT {parsed.ttftMs}ms
                        </span>
                    )}
                    {parsed.totalMs !== null && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            Total {parsed.totalMs}ms
                        </span>
                    )}
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {parsed.chunkCount} chunks
                    </span>
                    {parsed.usage?.total && (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {parsed.usage.total} tokens
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1.5">
                    <div className="inline-flex rounded-lg border border-border/70 bg-background/70 p-0.5">
                        <button
                            type="button"
                            onClick={() => setMode('assembled')}
                            className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                mode === 'assembled'
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Assembled
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('raw')}
                            className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                mode === 'raw'
                                    ? 'bg-primary text-primary-foreground'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Raw ({events.length})
                        </button>
                    </div>
                    {mode === 'assembled' && parsed.text && (
                        <Button variant="ghost" size="icon-xs" onClick={() => void handleCopyText()} title="Copy output">
                            {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                        </Button>
                    )}
                </div>
            </div>

            {mode === 'assembled' ? (
                <div className="space-y-3">
                    {parsed.text && (
                        <div className="selectable whitespace-pre-wrap rounded-xl border border-border/70 bg-background/60 p-3.5 text-xs leading-relaxed text-foreground">
                            {parsed.text}
                        </div>
                    )}
                    {parsed.toolCalls.length > 0 && (
                        <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                Streamed Tool Calls ({parsed.toolCalls.length})
                            </p>
                            <CodeEditor
                                value={parsed.toolCalls.join('\n')}
                                language="json"
                                readOnly
                                minHeight="100px"
                                maxHeight="260px"
                            />
                        </div>
                    )}
                </div>
            ) : (
                <div className="space-y-2">
                    {events.map((ev, i) => (
                        <div
                            key={i}
                            className="rounded-xl border border-border/70 bg-muted/20 p-2.5 font-mono text-[11px]"
                        >
                            <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
                                <span>{ev.event ?? 'message'}</span>
                                <span>{new Date(ev.timestamp_ms).toLocaleTimeString()}</span>
                            </div>
                            <pre className="selectable whitespace-pre-wrap break-all text-foreground">{ev.data}</pre>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
