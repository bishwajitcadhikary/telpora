import {
    Activity,
    Bell,
    Copy,
    FlaskConical,
    FolderUp,
    Globe,
    Inbox,
    Layers,
    LayoutDashboard,
    PauseCircle,
    Plus,
    Radio,
    RotateCcw,
    Search,
    Settings,
    Shield,
    Sparkles,
    Square,
    Zap,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Dialog, DialogContent } from '@telpora/ui/dialog';
import type { DiscoveredService, ManagedTunnelSnapshot, TrafficEntry, WorkbenchViewId } from '@/lib/types';

interface CommandAction {
    id: string;
    group: string;
    label: string;
    detail?: string;
    icon: React.ReactNode;
    run: () => void | Promise<void>;
}

interface CommandPaletteProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    tunnels: ManagedTunnelSnapshot[];
    services: DiscoveredService[];
    entries: TrafficEntry[];
    demoMode?: boolean;
    onToggleDemoMode?: (enabled: boolean) => void;
    onOpenWizard?: () => void;
    onNavigate: (view: WorkbenchViewId) => void;
    onOpenTunnelDetail?: (tunnelId: string) => void;
    onOpenQuickShare: () => void;
    onShareFolder: () => void;
    onShareService: (svc: DiscoveredService) => void;
    onCopyUrl: (url: string) => void;
    onStopAll: () => void;
    onReplayEntry: (id: string) => void;
}

export function CommandPalette({
    open,
    onOpenChange,
    tunnels,
    services,
    entries,
    demoMode = false,
    onToggleDemoMode,
    onOpenWizard,
    onNavigate,
    onOpenTunnelDetail,
    onOpenQuickShare,
    onShareFolder,
    onShareService,
    onCopyUrl,
    onStopAll,
    onReplayEntry,
}: CommandPaletteProps) {
    const [query, setQuery] = useState('');
    const [activeIdx, setActiveIdx] = useState(0);

    useEffect(() => {
        if (open) {
            setQuery('');
            setActiveIdx(0);
        }
    }, [open]);

    const actions = useMemo<CommandAction[]>(() => {
        const list: CommandAction[] = [
            {
                id: 'quick-share',
                group: 'Actions',
                label: 'Share Local Port or Service…',
                detail: 'Open HTTP / TCP / Static Quick Share',
                icon: <Plus className="size-3.5 text-brand-accent" />,
                run: onOpenQuickShare,
            },
            {
                id: 'share-folder',
                group: 'Actions',
                label: 'Publish Static Folder…',
                detail: 'Pick directory & share over HTTPS',
                icon: <FolderUp className="size-3.5 text-brand-accent" />,
                run: onShareFolder,
            },
        ];

        if (onToggleDemoMode) {
            list.push({
                id: 'toggle-demo-mode',
                group: 'Actions',
                label: demoMode ? 'Exit Demo Mode (Switch to Live Runtime)' : 'Enable Demo Mode (Full Sample Data)',
                detail: demoMode ? 'Return to real background service & tunnels' : 'Explore every screen with sample data',
                icon: <FlaskConical className="size-3.5 text-amber-500" />,
                run: () => onToggleDemoMode(!demoMode),
            });
        }

        if (onOpenWizard) {
            list.push({
                id: 'open-setup-wizard',
                group: 'Actions',
                label: 'Open Setup Wizard…',
                detail: 'Walk through welcome, account connection, and workspace defaults',
                icon: <Sparkles className="size-3.5 text-primary" />,
                run: onOpenWizard,
            });
        }

        const last5xx = entries.find((e) => (e.status ?? 0) >= 500);
        if (last5xx) {
            list.push({
                id: 'replay-5xx',
                group: 'Actions',
                label: `Replay Last 5xx (${last5xx.method} ${last5xx.path})`,
                detail: `HTTP ${last5xx.status}`,
                icon: <RotateCcw className="size-3.5 text-destructive" />,
                run: () => onReplayEntry(last5xx.id),
            });
        }

        if (tunnels.length > 0) {
            list.push({
                id: 'stop-all',
                group: 'Actions',
                label: `Stop All Active Tunnels (${tunnels.length})`,
                icon: <Square className="size-3.5 text-destructive" />,
                run: onStopAll,
            });
        }

        for (const t of tunnels) {
            if (onOpenTunnelDetail) {
                list.push({
                    id: `workspace-${t.id}`,
                    group: 'Active Tunnels',
                    label: `Inspect Workspace: ${t.name}`,
                    detail: t.public_urls[0] || t.local_target,
                    icon: <Activity className="size-3.5 text-brand-accent" />,
                    run: () => onOpenTunnelDetail(t.id),
                });
            }
            const url = t.public_urls[0];
            if (url) {
                list.push({
                    id: `copy-${t.id}`,
                    group: 'Active Tunnels',
                    label: `Copy URL: ${t.name}`,
                    detail: url,
                    icon: <Copy className="size-3.5 text-brand-accent" />,
                    run: () => onCopyUrl(url),
                });
            }
        }

        for (const svc of services.slice(0, 6)) {
            list.push({
                id: `svc-${svc.id}`,
                group: 'Detected Local Services',
                label: `Share ${svc.name}`,
                detail: svc.detail,
                icon: <Zap className="size-3.5 text-amber-500" />,
                run: () => onShareService(svc),
            });
        }

        const navItems: [WorkbenchViewId, string, React.ReactNode][] = [
            ['overview', 'Go to Overview', <LayoutDashboard className="size-3.5" />],
            ['tunnels', 'Go to Tunnels & Services', <Radio className="size-3.5" />],
            ['inspector', 'Go to Live Inspector', <Activity className="size-3.5" />],
            ['intercept', 'Go to Breakpoints & Mocks', <PauseCircle className="size-3.5" />],
            ['inbox', 'Go to Inbox', <Inbox className="size-3.5" />],
            ['stacks', 'Go to Stacks (telpora.toml)', <Layers className="size-3.5" />],
            ['resources', 'Go to Cloud Resources', <Shield className="size-3.5" />],
            ['alerts', 'Go to Alerts & Webhooks', <Bell className="size-3.5" />],
            ['regions', 'Go to Regions & Latency', <Globe className="size-3.5" />],
            ['settings', 'Go to Settings', <Settings className="size-3.5" />],
        ];
        for (const [view, label, icon] of navItems) {
            list.push({
                id: `nav-${view}`,
                group: 'Navigation',
                label,
                icon,
                run: () => onNavigate(view),
            });
        }

        return list;
    }, [demoMode, entries, onCopyUrl, onNavigate, onOpenQuickShare, onOpenTunnelDetail, onOpenWizard, onReplayEntry, onShareFolder, onShareService, onStopAll, onToggleDemoMode, services, tunnels]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return actions;
        return actions.filter(
            (a) =>
                a.label.toLowerCase().includes(needle) ||
                a.group.toLowerCase().includes(needle) ||
                (a.detail?.toLowerCase().includes(needle) ?? false),
        );
    }, [actions, query]);

    function execute(action: CommandAction) {
        onOpenChange(false);
        void action.run();
    }

    function handleKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
        } else if (e.key === 'Enter' && filtered[activeIdx]) {
            e.preventDefault();
            execute(filtered[activeIdx]);
        }
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent showCloseButton={false} className="max-w-lg gap-0 overflow-hidden p-0">
                <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
                    <Search className="size-4 text-muted-foreground" />
                    <input
                        autoFocus
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setActiveIdx(0);
                        }}
                        onKeyDown={handleKeyDown}
                        placeholder="Type a command, local service, tunnel, or view…"
                        className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
                    />
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        ESC
                    </kbd>
                </div>

                <div className="max-h-80 overflow-y-auto p-1.5">
                    {filtered.length === 0 ? (
                        <div className="py-8 text-center text-xs text-muted-foreground">No matching commands.</div>
                    ) : (
                        filtered.map((item, idx) => (
                            <button
                                key={item.id}
                                type="button"
                                onMouseEnter={() => setActiveIdx(idx)}
                                onClick={() => execute(item)}
                                className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                                    idx === activeIdx ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60'
                                }`}
                            >
                                <span className="flex min-w-0 items-center gap-2.5">
                                    {item.icon}
                                    <span className="truncate font-medium text-foreground">{item.label}</span>
                                </span>
                                <span className="shrink-0 truncate font-mono text-[11px] text-muted-foreground">
                                    {item.detail ?? item.group}
                                </span>
                            </button>
                        ))
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
