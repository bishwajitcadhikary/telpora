import { cn, formatDuration, prettyBody, statusTone } from '../lib/format';
import type { TrafficEntry } from '../types';

function headerMap(headers: [string, string][]): Map<string, string> {
    const map = new Map<string, string>();
    for (const [k, v] of headers) {
        const key = k.toLowerCase();
        const prev = map.get(key);
        map.set(key, prev ? `${prev}, ${v}` : v);
    }
    return map;
}

export function ResponseDiff({ original, replayed }: { original: TrafficEntry; replayed: TrafficEntry }) {
    const origBody = prettyBody(original.response_body);
    const repBody = prettyBody(replayed.response_body);
    const origLines = origBody.split('\n');
    const repLines = repBody.split('\n');
    const maxLen = Math.max(origLines.length, repLines.length);

    const origHeaders = headerMap(original.response_headers);
    const repHeaders = headerMap(replayed.response_headers);
    const allHeaderKeys = Array.from(new Set([...origHeaders.keys(), ...repHeaders.keys()])).sort();
    const changedHeaderKeys = allHeaderKeys.filter((k) => origHeaders.get(k) !== repHeaders.get(k));

    return (
        <div class="space-y-3 rounded-md border border-border bg-card p-3">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <h3 class="text-xs font-semibold text-foreground">Side-by-Side Response Diff</h3>
                <div class="flex items-center gap-3 font-mono text-xs">
                    <span>
                        Original:{' '}
                        <strong class={statusTone(original.status)}>{original.status ?? '—'}</strong> (
                        {formatDuration(original.duration_ms)})
                    </span>
                    <span class="text-muted-foreground">→</span>
                    <span>
                        Replay:{' '}
                        <strong class={statusTone(replayed.status)}>{replayed.status ?? '—'}</strong> (
                        {formatDuration(replayed.duration_ms)})
                    </span>
                </div>
            </div>

            {changedHeaderKeys.length > 0 ? (
                <div class="rounded border border-border bg-background p-2 font-mono text-xs">
                    <div class="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                        Changed Response Headers ({changedHeaderKeys.length})
                    </div>
                    <div class="space-y-1">
                        {changedHeaderKeys.map((key) => {
                            const left = origHeaders.get(key);
                            const right = repHeaders.get(key);
                            return (
                                <div key={key} class="grid grid-cols-1 gap-1 md:grid-cols-2">
                                    <div
                                        class={cn(
                                            'break-all rounded px-1.5 py-0.5',
                                            left !== undefined
                                                ? 'bg-red-500/15 text-red-200'
                                                : 'text-muted-foreground/60',
                                        )}
                                    >
                                        {left !== undefined ? `- ${key}: ${left}` : `(absent)`}
                                    </div>
                                    <div
                                        class={cn(
                                            'break-all rounded px-1.5 py-0.5',
                                            right !== undefined
                                                ? 'bg-emerald-500/15 text-emerald-200'
                                                : 'text-muted-foreground/60',
                                        )}
                                    >
                                        {right !== undefined ? `+ ${key}: ${right}` : `(removed)`}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ) : null}

            <div class="grid grid-cols-1 gap-2 md:grid-cols-2">
                <div class="overflow-auto rounded border border-border bg-background p-2 font-mono text-xs">
                    <div class="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                        Original Response
                    </div>
                    {Array.from({ length: maxLen }).map((_, idx) => {
                        const left = origLines[idx] ?? '';
                        const right = repLines[idx] ?? '';
                        const changed = left !== right;
                        return (
                            <div
                                key={idx}
                                class={cn('whitespace-pre-wrap break-all px-1', changed && 'bg-red-500/15 text-red-200')}
                            >
                                {left || ' '}
                            </div>
                        );
                    })}
                </div>
                <div class="overflow-auto rounded border border-border bg-background p-2 font-mono text-xs">
                    <div class="mb-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                        Replayed Response
                    </div>
                    {Array.from({ length: maxLen }).map((_, idx) => {
                        const left = origLines[idx] ?? '';
                        const right = repLines[idx] ?? '';
                        const changed = left !== right;
                        return (
                            <div
                                key={idx}
                                class={cn(
                                    'whitespace-pre-wrap break-all px-1',
                                    changed && 'bg-emerald-500/15 text-emerald-200',
                                )}
                            >
                                {right || ' '}
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
