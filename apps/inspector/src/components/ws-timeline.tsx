import { cn, formatTime } from '../lib/format';
import type { WsFrame } from '../types';

export function WsTimeline({ frames }: { frames: WsFrame[] }) {
    if (frames.length === 0) {
        return <p class="text-xs text-muted-foreground">Waiting for WebSocket frames...</p>;
    }

    return (
        <div class="divide-y divide-border rounded-md border border-border bg-background">
            {frames.map((frame, idx) => (
                <div key={`${frame.timestamp_ms}-${idx}`} class="flex items-start gap-3 px-3 py-2 font-mono text-xs">
                    <span
                        class={cn(
                            'w-8 shrink-0 rounded px-1 py-0.5 text-center text-[10px] uppercase',
                            frame.direction === 'in'
                                ? 'bg-sky-500/15 text-sky-400'
                                : 'bg-emerald-500/15 text-emerald-400',
                        )}
                    >
                        {frame.direction === 'in' ? 'IN' : 'OUT'}
                    </span>
                    <span class="w-16 shrink-0 text-[11px] text-muted-foreground">{frame.opcode}</span>
                    <span class="min-w-0 flex-1 break-all text-foreground">{frame.preview || '(empty)'}</span>
                    <span class="shrink-0 text-[10px] text-muted-foreground">
                        {frame.size_bytes}B · {formatTime(frame.timestamp_ms)}
                    </span>
                </div>
            ))}
        </div>
    );
}
