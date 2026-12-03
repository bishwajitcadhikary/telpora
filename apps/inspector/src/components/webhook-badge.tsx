import type { DecodedWebhook } from '../types';

export function WebhookBadge({ webhook, compact = false }: { webhook: DecodedWebhook; compact?: boolean }) {
    if (compact) {
        return (
            <span
                class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium text-white"
                style={{ backgroundColor: webhook.badge_color }}
            >
                {webhook.title}
                {webhook.event_label ? <span class="opacity-80">· {webhook.event_label}</span> : null}
            </span>
        );
    }

    return (
        <div class="rounded-md border border-border bg-card p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                    <span
                        class="inline-flex items-center rounded px-2 py-0.5 font-mono text-xs font-semibold text-white"
                        style={{ backgroundColor: webhook.badge_color }}
                    >
                        {webhook.title}
                    </span>
                    {webhook.event_label ? (
                        <span class="font-mono text-xs text-foreground">{webhook.event_label}</span>
                    ) : null}
                </div>
                {webhook.event_id ? (
                    <span class="font-mono text-[11px] text-muted-foreground">{webhook.event_id}</span>
                ) : null}
            </div>
            {webhook.summary.length > 0 ? (
                <dl class="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-border pt-2.5 sm:grid-cols-3">
                    {webhook.summary.map(([label, value]) => (
                        <div key={label} class="min-w-0">
                            <dt class="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</dt>
                            <dd class="truncate font-mono text-xs text-foreground" title={value}>
                                {value}
                            </dd>
                        </div>
                    ))}
                </dl>
            ) : null}
        </div>
    );
}
