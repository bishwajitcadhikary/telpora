import { AlertCircle, AlertTriangle, Bell, CheckCheck, CheckCircle2, Info, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@telpora/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@telpora/ui/popover';

export interface NotificationAction {
    label: string;
    variant?: 'default' | 'secondary' | 'outline' | 'destructive';
    run: () => void | Promise<void>;
}

export interface NotificationItem {
    id: string;
    severity: 'info' | 'success' | 'warning' | 'error';
    title: string;
    body?: string;
    createdAt: number;
    read: boolean;
    visibleToast: boolean;
    actions?: NotificationAction[];
}

function severityIcon(severity: NotificationItem['severity']) {
    switch (severity) {
        case 'success':
            return <CheckCircle2 className="size-4 shrink-0 text-success" />;
        case 'warning':
            return <AlertTriangle className="size-4 shrink-0 text-warning" />;
        case 'error':
            return <AlertCircle className="size-4 shrink-0 text-destructive" />;
        default:
            return <Info className="size-4 shrink-0 text-muted-foreground" />;
    }
}

function formatRelative(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 10) return 'just now';
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ago`;
}

interface NotificationBellProps {
    items: NotificationItem[];
    onMarkAllRead: () => void;
    onClearAll: () => void;
    onDismissItem: (id: string) => void;
}

export function NotificationBell({ items, onMarkAllRead, onClearAll, onDismissItem }: NotificationBellProps) {
    const [open, setOpen] = useState(false);
    const unread = items.filter((i) => !i.read).length;

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (next && unread > 0) {
                    onMarkAllRead();
                }
            }}
        >
            <PopoverTrigger
                render={
                    <button
                        type="button"
                        aria-label="Notifications"
                        title="Notifications"
                        className="relative inline-flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
                    >
                        <Bell className="size-3.5" />
                        {unread > 0 && (
                            <span className="absolute -top-0.5 -right-0.5 flex min-w-[15px] items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-[15px] text-white tabular-nums">
                                {unread > 9 ? '9+' : unread}
                            </span>
                        )}
                    </button>
                }
            />
            <PopoverContent align="end" sideOffset={8} className="w-[360px] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0">
                <div className="flex items-center justify-between border-b border-border/60 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">Notifications</span>
                        <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {items.length}
                        </span>
                    </div>
                    <div className="flex items-center gap-1">
                        {items.length > 0 && (
                            <>
                                <Button variant="ghost" size="xs" onClick={onMarkAllRead} title="Mark all read">
                                    <CheckCheck className="size-3" /> Read
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={onClearAll}
                                    className="text-muted-foreground hover:text-destructive"
                                    title="Clear notification history"
                                >
                                    <Trash2 className="size-3" /> Clear
                                </Button>
                            </>
                        )}
                    </div>
                </div>

                <div className="max-h-[380px] divide-y divide-border/50 overflow-y-auto">
                    {items.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                            <Bell className="size-5 text-muted-foreground/50" />
                            <p className="text-xs font-medium text-foreground">All caught up</p>
                            <p className="text-[11px] text-muted-foreground">
                                Tunnel events, breakpoints, 5xx errors, and inbox replays will show up here with quick actions.
                            </p>
                        </div>
                    ) : (
                        items.map((item) => (
                            <div
                                key={item.id}
                                className={`space-y-2 px-3.5 py-3 transition-colors ${
                                    item.read ? 'bg-transparent' : 'bg-foreground/[0.03]'
                                }`}
                            >
                                <div className="flex items-start gap-2.5">
                                    <div className="mt-0.5">{severityIcon(item.severity)}</div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="truncate text-xs font-semibold text-foreground">{item.title}</p>
                                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                                                {formatRelative(item.createdAt)}
                                            </span>
                                        </div>
                                        {item.body && (
                                            <p className="mt-0.5 break-words text-[11px] leading-relaxed text-muted-foreground">
                                                {item.body}
                                            </p>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => onDismissItem(item.id)}
                                        aria-label="Remove notification"
                                        className="rounded-md p-0.5 text-muted-foreground/70 hover:bg-muted hover:text-foreground"
                                    >
                                        <X className="size-3" />
                                    </button>
                                </div>
                                {item.actions && item.actions.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pl-6">
                                        {item.actions.map((act, idx) => (
                                            <Button
                                                key={`${item.id}-act-${idx}`}
                                                variant={act.variant ?? 'secondary'}
                                                size="xs"
                                                onClick={() => {
                                                    setOpen(false);
                                                    void act.run();
                                                }}
                                            >
                                                {act.label}
                                            </Button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
}

interface NotificationToastStackProps {
    items: NotificationItem[];
    onDismissToast: (id: string) => void;
}

export function NotificationToastStack({ items, onDismissToast }: NotificationToastStackProps) {
    const visible = items.filter((i) => i.visibleToast).slice(0, 3);
    if (visible.length === 0) return null;

    return (
        <div className="pointer-events-none fixed right-4 bottom-4 z-[65] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2">
            {visible.map((item) => (
                <div
                    key={item.id}
                    className="pointer-events-auto rounded-2xl border border-border/80 bg-popover/95 p-3.5 text-popover-foreground shadow-xl backdrop-blur-md transition-all"
                >
                    <div className="flex items-start gap-2.5">
                        <div className="mt-0.5">{severityIcon(item.severity)}</div>
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-foreground">{item.title}</p>
                            {item.body && (
                                <p className="mt-0.5 line-clamp-2 break-words text-[11px] leading-relaxed text-muted-foreground">
                                    {item.body}
                                </p>
                            )}
                            {item.actions && item.actions.length > 0 && (
                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                    {item.actions.map((act, idx) => (
                                        <Button
                                            key={`${item.id}-toast-act-${idx}`}
                                            variant={act.variant ?? 'secondary'}
                                            size="xs"
                                            onClick={() => {
                                                onDismissToast(item.id);
                                                void act.run();
                                            }}
                                        >
                                            {act.label}
                                        </Button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => onDismissToast(item.id)}
                            aria-label="Dismiss notification"
                            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <X className="size-3.5" />
                        </button>
                    </div>
                </div>
            ))}
        </div>
    );
}
