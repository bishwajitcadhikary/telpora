import { Play, Send, ShieldAlert } from 'lucide-react';
import { useState } from 'react';

type BreakpointState = 'paused' | 'forwarded' | 'mocked' | 'aborted';

export function InterceptReplica() {
    const [status, setStatus] = useState<BreakpointState>('paused');
    const [overrideHeader, setOverrideHeader] = useState('X-Debug-Bypass: true');
    const [ruleEnabled, setRuleEnabled] = useState(true);

    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/35 px-4 py-2.5 text-xs">
                <span className="font-medium text-foreground">Intercept · Breakpoints &amp; Local Mocks</span>
                <button
                    type="button"
                    onClick={() => setRuleEnabled((prev) => !prev)}
                    className="inline-flex items-center gap-2 font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                >
                    <span
                        className={`size-2 rounded-full ${ruleEnabled ? 'bg-success-solid' : 'bg-muted-foreground/40'}`}
                    />
                    {ruleEnabled ? 'Rule active: POST /api/checkout*' : 'Rule paused'}
                </button>
            </div>

            <div className="grid divide-y divide-border/70 md:grid-cols-12 md:divide-x md:divide-y-0">
                <div className="space-y-3 p-4 md:col-span-5">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Active Rules
                    </p>
                    <div className="space-y-2 text-xs">
                        <div className="rounded-xl border border-border bg-background/80 p-3">
                            <div className="flex items-center justify-between font-mono text-[11px]">
                                <span className="font-semibold text-foreground">POST /api/checkout*</span>
                                <span className="text-warning">Breakpoint</span>
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                                Pause request before forwarding to 127.0.0.1:3000
                            </p>
                        </div>

                        <div className="rounded-xl border border-border bg-background/80 p-3">
                            <div className="flex items-center justify-between font-mono text-[11px]">
                                <span className="font-semibold text-foreground">GET /api/feature-flags</span>
                                <span className="text-muted-foreground">Mock 200</span>
                            </div>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                                Returns local JSON override without hitting upstream
                            </p>
                        </div>
                    </div>
                </div>

                <div className="space-y-3 p-4 md:col-span-7">
                    <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-foreground">
                            POST /api/checkout/confirm
                        </span>
                        {status !== 'paused' ? (
                            <button
                                type="button"
                                onClick={() => setStatus('paused')}
                                className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                            >
                                Pause next request
                            </button>
                        ) : (
                            <span className="font-mono text-[11px] text-warning">Waiting for action</span>
                        )}
                    </div>

                    <div className="space-y-1.5">
                        <label
                            htmlFor="replica-header-input"
                            className="block text-[11px] font-medium text-muted-foreground"
                        >
                            Inject request header before forward
                        </label>
                        <input
                            id="replica-header-input"
                            type="text"
                            value={overrideHeader}
                            onChange={(e) => setOverrideHeader(e.target.value)}
                            className="w-full rounded-xl border border-border bg-background px-3 py-1.5 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring/30"
                        />
                    </div>

                    {status === 'paused' ? (
                        <div className="flex flex-wrap gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setStatus('forwarded')}
                                className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                            >
                                <Play className="size-3" />
                                Forward
                            </button>
                            <button
                                type="button"
                                onClick={() => setStatus('mocked')}
                                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                            >
                                <Send className="size-3" />
                                Mock 200 OK
                            </button>
                            <button
                                type="button"
                                onClick={() => setStatus('aborted')}
                                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3.5 py-1.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                            >
                                <ShieldAlert className="size-3" />
                                Abort 502
                            </button>
                        </div>
                    ) : (
                        <div className="rounded-xl bg-muted/60 px-3 py-2.5 font-mono text-xs text-foreground">
                            {status === 'forwarded'
                                ? `Forwarded to 127.0.0.1:3000 with header "${overrideHeader}" -> 200 OK (24ms)`
                                : status === 'mocked'
                                  ? 'Returned local synthetic 200 OK JSON response (upstream bypassed)'
                                  : 'Aborted stream at local proxy -> returned 502 Bad Gateway'}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
