import { useState } from 'react';

interface PolicyStage {
    step: string;
    name: string;
    rejectCode: string;
    flag: string;
    detail: string;
}

const STAGES: PolicyStage[] = [
    {
        step: '01',
        name: 'Host & Route Lookup',
        rejectCode: '404 / Inbox',
        flag: '--subdomain, --domain',
        detail: 'Resolves the active edge tunnel route. If the developer is offline and Cloud Webhook Inbox is enabled on the reserved subdomain, captures the payload durably for replay.',
    },
    {
        step: '02',
        name: 'IP CIDR & Presets',
        rejectCode: '403 Forbidden',
        flag: '--deny-ip, --allow-ip, --allow-preset stripe',
        detail: 'Extracts the verified client IP from trusted proxy CIDRs. Evaluates explicit deny lists before allow lists and daily-synced provider IP presets (Stripe, GitHub).',
    },
    {
        step: '03',
        name: 'Payload & Rate Limit',
        rejectCode: '413 / 429',
        flag: '--max-body, --rate-limit',
        detail: 'Enforces the stricter of your plan or tunnel body size limit and per-tunnel sliding-window rate limits before opening a Yamux stream to localhost.',
    },
    {
        step: '04',
        name: 'Anti-Phishing Interstitial',
        rejectCode: 'Signed Cookie',
        flag: 'Free tier browser HTML',
        detail: 'On Free-tier browser HTML navigations, displays a host confirmation screen and sets an HMAC-signed 24-hour host-pinned cookie. APIs and Pro plans bypass automatically.',
    },
    {
        step: '05',
        name: 'Edge Webhook HMAC',
        rejectCode: '401 Unauthorized',
        flag: '--verify-webhook stripe:whsec_...',
        detail: 'Verifies Stripe, GitHub, Slack, Shopify, and Paddle webhook HMAC signatures in constant time (with ±5m replay window) at the edge before forwarding.',
    },
    {
        step: '06',
        name: 'Auth Gate',
        rejectCode: '401 / Email OTP',
        flag: '--basic-auth, --bearer-token, --email-auth',
        detail: 'Gates browser or API traffic with constant-time Basic Auth, Bearer tokens, or 6-digit Email OTP + Magic Link pinned to a host-scoped HttpOnly cookie.',
    },
    {
        step: '07',
        name: 'Header Rewrite & Yamux',
        rejectCode: 'Proxied Stream',
        flag: '--host-header, --request-header, --response-header',
        detail: 'Applies configured request/response header mutations, injects X-Forwarded-* and X-Telpora-Request-Id, and opens a multiplexed Yamux binary stream to your machine.',
    },
];

export function PolicyPipelineDiagram() {
    const [activeStep, setActiveStep] = useState<string>('05');
    const selected = STAGES.find((stage) => stage.step === activeStep) ?? STAGES[0];

    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="border-b border-border/70 px-5 py-3.5">
                <p className="text-xs font-medium text-foreground">
                    Edge Policy Pipeline — exact evaluation order on telpora-edge
                </p>
            </div>

            <div className="grid gap-6 p-5 lg:grid-cols-12">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:col-span-7 lg:grid-cols-1">
                    {STAGES.map((stage) => {
                        const isActive = stage.step === activeStep;
                        return (
                            <button
                                key={stage.step}
                                type="button"
                                onClick={() => setActiveStep(stage.step)}
                                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                                    isActive
                                        ? 'border-foreground/25 bg-muted/80 text-foreground'
                                        : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                                }`}
                            >
                                <span className="flex items-center gap-3 text-xs font-medium">
                                    <span className="font-mono text-[11px] text-muted-foreground">{stage.step}</span>
                                    <span className={isActive ? 'text-foreground' : ''}>{stage.name}</span>
                                </span>
                                <span className="font-mono text-[11px] text-muted-foreground">{stage.rejectCode}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-border/70 bg-background p-5 lg:col-span-5">
                    <div className="space-y-3">
                        <p className="font-mono text-xs text-muted-foreground">Stage {selected.step} of 07</p>
                        <h3 className="text-lg font-semibold text-foreground">{selected.name}</h3>
                        <p className="text-sm leading-relaxed text-muted-foreground">{selected.detail}</p>
                    </div>

                    <div className="mt-6 space-y-2 border-t border-border/70 pt-4 font-mono text-xs">
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-muted-foreground">Short-circuit</span>
                            <span className="text-foreground">{selected.rejectCode}</span>
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-muted-foreground">CLI configuration</span>
                            <code className="rounded-lg bg-muted/60 px-2.5 py-1.5 text-[11px] text-foreground">
                                {selected.flag}
                            </code>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
