import { useState } from 'preact/hooks';
import { cn, prettyBody } from '../lib/format';
import type { TrafficEntry } from '../types';

function HeaderTable({ headers }: { headers: [string, string][] }) {
    if (headers.length === 0) {
        return <p class="text-xs text-muted-foreground">No headers recorded.</p>;
    }
    return (
        <div class="overflow-x-auto rounded-md border border-border">
            <table class="w-full text-left font-mono text-xs">
                <tbody class="divide-y divide-border/60">
                    {headers.map(([k, v], idx) => (
                        <tr key={`${k}-${idx}`} class="hover:bg-muted/30">
                            <td class="whitespace-nowrap px-3 py-1.5 text-muted-foreground align-top">{k}</td>
                            <td class="break-all px-3 py-1.5 text-foreground">{v}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function HttpViewer({ entry }: { entry: TrafficEntry }) {
    const [section, setSection] = useState<'request' | 'response'>('response');
    const [view, setView] = useState<'body' | 'headers'>('body');

    const headers = section === 'request' ? entry.request_headers : entry.response_headers;
    const body = section === 'request' ? entry.request_body : entry.response_body;
    const skipped = section === 'request' ? entry.request_body_skipped : entry.response_body_skipped;

    return (
        <div class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <div class="inline-flex rounded-md border border-border bg-muted/50 p-0.5 text-xs">
                    {(['request', 'response'] as const).map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            onClick={() => setSection(tab)}
                            class={cn(
                                'rounded px-2.5 py-1 capitalize transition',
                                section === tab ? 'bg-card text-foreground font-medium' : 'text-muted-foreground hover:text-foreground',
                            )}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
                <div class="inline-flex rounded-md border border-border bg-muted/50 p-0.5 text-xs">
                    <button
                        type="button"
                        onClick={() => setView('body')}
                        class={cn(
                            'rounded px-2.5 py-1 transition',
                            view === 'body' ? 'bg-card text-foreground font-medium' : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        Body
                    </button>
                    <button
                        type="button"
                        onClick={() => setView('headers')}
                        class={cn(
                            'rounded px-2.5 py-1 transition',
                            view === 'headers' ? 'bg-card text-foreground font-medium' : 'text-muted-foreground hover:text-foreground',
                        )}
                    >
                        Headers ({headers.length})
                    </button>
                </div>
            </div>

            {view === 'headers' ? (
                <HeaderTable headers={headers} />
            ) : skipped ? (
                <div class="rounded-md border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
                    {skipped}
                </div>
            ) : body && body.length > 0 ? (
                <pre class="max-h-[480px] overflow-auto rounded-md border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground">
                    {prettyBody(body)}
                </pre>
            ) : (
                <p class="text-xs text-muted-foreground">Empty {section} body.</p>
            )}
        </div>
    );
}
