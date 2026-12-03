import { formatTime, prettyBody } from '../lib/format';
import type { SseEvent } from '../types';

export function SseViewer({ events }: { events: SseEvent[] }) {
    if (events.length === 0) {
        return <p class="text-xs text-muted-foreground">Waiting for Server-Sent Events...</p>;
    }

    return (
        <div class="space-y-2">
            {events.map((evt, idx) => (
                <div key={`${evt.timestamp_ms}-${idx}`} class="rounded-md border border-border bg-background p-2.5">
                    <div class="flex items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground">
                        <div class="flex items-center gap-2">
                            <span class="rounded bg-muted px-1.5 py-0.5 text-accent">{evt.event || 'message'}</span>
                            {evt.id ? <span>id: {evt.id}</span> : null}
                        </div>
                        <span>{formatTime(evt.timestamp_ms)}</span>
                    </div>
                    <pre class="mt-2 overflow-x-auto font-mono text-xs text-foreground">{prettyBody(evt.data)}</pre>
                </div>
            ))}
        </div>
    );
}
