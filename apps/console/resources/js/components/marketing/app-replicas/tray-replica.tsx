import { TelporaMark } from '@telpora/ui/app-shell';
import { Check, Copy, FolderUp, LayoutDashboard, Plus, Square } from 'lucide-react';
import { useState } from 'react';

interface TrayReplicaProps {
    tunnelDomain?: string;
}

export function TrayReplica({ tunnelDomain = 'telpora.qzz.io' }: TrayReplicaProps) {
    const [copied, setCopied] = useState(false);
    const [viteShared, setViteShared] = useState(false);

    const activeUrl = `https://shop.${tunnelDomain}`;

    const handleCopy = () => {
        void navigator.clipboard?.writeText(activeUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    };

    return (
        <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border border-border bg-card shadow-[0_20px_50px_rgba(0,0,0,0.12)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
            {/* Tray Header matching apps/desktop/src/tray-app.tsx */}
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
                <span className="inline-flex items-baseline gap-1.5 text-foreground">
                    <TelporaMark className="h-4 w-7 translate-y-[1px]" />
                    <span className="text-xs font-semibold lowercase">telpora</span>
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">eu-central · 18ms</span>
            </div>

            <div className="space-y-3 p-3.5">
                {/* Active Tunnels */}
                <div className="space-y-1.5">
                    <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Active Tunnels ({viteShared ? 2 : 1})
                    </p>
                    <div className="rounded-xl border border-border/70 bg-background/80 p-2.5">
                        <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                                <span className="size-1.5 rounded-full bg-success-solid" />
                                shop.test
                            </span>
                            <button
                                type="button"
                                onClick={handleCopy}
                                aria-label="Copy active URL"
                                className="text-muted-foreground transition-colors hover:text-foreground"
                            >
                                {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                            </button>
                        </div>
                        <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">{activeUrl}</p>
                    </div>

                    {viteShared ? (
                        <div className="rounded-xl border border-border/70 bg-background/80 p-2.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                                    <span className="size-1.5 rounded-full bg-success-solid" />
                                    vite :5173
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setViteShared(false)}
                                    aria-label="Stop Vite tunnel"
                                    className="text-muted-foreground transition-colors hover:text-destructive"
                                >
                                    <Square className="size-3" />
                                </button>
                            </div>
                            <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                                https://vite-demo.{tunnelDomain}
                            </p>
                        </div>
                    ) : null}
                </div>

                {/* Local Services Auto-Detected */}
                <div className="space-y-1.5">
                    <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Detected Local Services
                    </p>
                    <div className="divide-y divide-border/50 rounded-xl border border-border/70 bg-background/60">
                        <div className="flex items-center justify-between px-2.5 py-2 text-xs">
                            <div>
                                <p className="font-medium text-foreground">Vite Dev Server</p>
                                <p className="font-mono text-[10px] text-muted-foreground">127.0.0.1:5173</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setViteShared((prev) => !prev)}
                                className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                            >
                                <Plus className="size-3" />
                                {viteShared ? 'Active' : 'Share'}
                            </button>
                        </div>
                        <div className="flex items-center justify-between px-2.5 py-2 text-xs">
                            <div>
                                <p className="font-medium text-foreground">PostgreSQL (Docker)</p>
                                <p className="font-mono text-[10px] text-muted-foreground">tcp 127.0.0.1:5432</p>
                            </div>
                            <span className="font-mono text-[10px] text-muted-foreground">TCP</span>
                        </div>
                    </div>
                </div>

                {/* Drop Folder & Workbench Footer */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-2.5 py-2 text-[11px] text-muted-foreground">
                        <FolderUp className="size-3.5" />
                        Drop folder
                    </div>
                    <div className="flex items-center justify-center gap-1.5 rounded-xl bg-brand-accent px-2.5 py-2 text-[11px] font-semibold text-brand-accent-foreground">
                        <LayoutDashboard className="size-3.5" />
                        Workbench
                    </div>
                </div>
            </div>
        </div>
    );
}
