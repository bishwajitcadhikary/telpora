import { useVirtualizer } from '@tanstack/react-virtual';
import {
    Check,
    Copy,
    CopyPlus,
    FileCode2,
    FilePlus2,
    FolderOpen,
    Layers,
    Loader2,
    Pencil,
    Play,
    Plus,
    Save,
    Search,
    Server,
    Shield,
    SlidersHorizontal,
    Sparkles,
    Square,
    Trash2,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@telpora/ui/dropdown-menu';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { AppSelect } from '@/components/app-select';
import { CodeEditor } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilterGroup } from '@/components/filter-group';
import { HeaderKvEditor, pairsToRows, rowsToPairs } from '@/components/header-kv-editor';
import { SearchableSelect, type SearchableSelectOption } from '@/components/searchable-select';
import {
    aiGenerateStack,
    copyToClipboard,
    pickTomlFileDialog,
    regionsProbe,
    saveTomlFileDialog,
    stackFormatToml,
    stackLoadFile,
    stackParseToml,
    stackSaveFile,
    stackStart,
    stackStop,
} from '@/lib/tauri';
import type {
    DiscoveredService,
    ManagedTunnelSnapshot,
    ProbedRegionsPayload,
    ProjectConfig,
    ProjectTunnelConfig,
} from '@/lib/types';

interface StacksViewProps {
    recentPaths: string[];
    activeTunnels: ManagedTunnelSnapshot[];
    services?: DiscoveredService[];
    onStackStarted: (t: ManagedTunnelSnapshot) => void;
    onRecentPathsChanged?: () => void;
}

interface SavedStackProfile {
    id: string;
    name: string;
    filePath: string | null;
    config: ProjectConfig;
    savedSnapshot: string;
    updatedAtMs: number;
}

interface StoredLibrary {
    activeStackId: string;
    stacks: SavedStackProfile[];
}

const LIBRARY_STORAGE_KEY = 'telpora.stacks.library.v2';

const KIND_OPTIONS = [
    { value: 'http', label: 'HTTP' },
    { value: 'tcp', label: 'TCP' },
];

const HOST_HEADER_OPTIONS = [
    { value: 'rewrite', label: 'Rewrite to target host' },
    { value: 'preserve', label: 'Preserve public host' },
];

function emptyTunnel(kind: 'http' | 'tcp' = 'http'): ProjectTunnelConfig {
    return {
        kind,
        target: kind === 'tcp' ? '127.0.0.1:5432' : 'http://127.0.0.1:8000',
        subdomain: null,
        domain: null,
        port: null,
        host_header: 'rewrite',
        prevent_cors: false,
        spa: false,
        dir_listing: false,
        replay_inbox: true,
        vite: false,
        routes: [],
        headers: { request_set: {}, response_set: {} },
        policy: {
            allow_cidrs: [],
            deny_cidrs: [],
            allow_presets: [],
            basic_auth: null,
            bearer_token: null,
            email_auth: [],
            verify_webhook: null,
            rate_limit_rpm: null,
            max_payload_bytes: null,
        },
    };
}

function defaultStackConfig(): ProjectConfig {
    return {
        version: 1,
        region: 'auto',
        inspector_port: 4040,
        tunnels: {
            app: { ...emptyTunnel('http'), subdomain: 'my-app', target: 'http://127.0.0.1:8000' },
        },
    };
}

function createProfile(name: string, config?: ProjectConfig, filePath: string | null = null): SavedStackProfile {
    const cfg = config ?? defaultStackConfig();
    return {
        id: `stk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        filePath,
        config: cfg,
        savedSnapshot: JSON.stringify(cfg),
        updatedAtMs: Date.now(),
    };
}

function mapToRecord(pairs: [string, string][]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of pairs) {
        if (k.trim()) out[k.trim()] = v;
    }
    return out;
}

function shortStackLabel(path: string): string {
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    return parts[0] ?? path;
}

function nameFromPath(path: string): string {
    const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
    if (parts.length >= 2) {
        const parent = parts[parts.length - 2];
        return parent.charAt(0).toUpperCase() + parent.slice(1);
    }
    return parts[0]?.replace(/\.toml$/i, '') || 'Stack';
}

function countActivePolicies(t: ProjectTunnelConfig): number {
    let n = 0;
    if (t.policy.basic_auth) n++;
    if (t.policy.bearer_token) n++;
    if (t.policy.verify_webhook) n++;
    if (t.policy.email_auth.length > 0) n++;
    if (t.policy.allow_cidrs.length > 0) n++;
    if (t.policy.deny_cidrs.length > 0) n++;
    if (t.policy.allow_presets.length > 0) n++;
    if (t.policy.rate_limit_rpm != null) n++;
    if (t.policy.max_payload_bytes != null) n++;
    return n;
}

function countActiveAdvanced(t: ProjectTunnelConfig): number {
    let n = 0;
    if (t.prevent_cors) n++;
    if (t.spa) n++;
    if (t.dir_listing) n++;
    if (t.vite) n++;
    if (!t.replay_inbox) n++;
    if (t.host_header && t.host_header !== 'rewrite') n++;
    n += Object.keys(t.headers.request_set).length;
    n += Object.keys(t.headers.response_set).length;
    return n;
}

function loadStoredLibrary(): StoredLibrary {
    try {
        const raw = window.localStorage.getItem(LIBRARY_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<StoredLibrary>;
            if (Array.isArray(parsed.stacks) && parsed.stacks.length > 0) {
                const activeId =
                    typeof parsed.activeStackId === 'string' &&
                    parsed.stacks.some((s) => s.id === parsed.activeStackId)
                        ? parsed.activeStackId
                        : parsed.stacks[0].id;
                return { activeStackId: activeId, stacks: parsed.stacks };
            }
        }
    } catch {
        // Ignore corrupted library
    }
    const starter = createProfile('Default Stack');
    return { activeStackId: starter.id, stacks: [starter] };
}

export function StacksView({
    recentPaths,
    activeTunnels,
    services = [],
    onStackStarted,
    onRecentPathsChanged,
}: StacksViewProps) {
    const [library, setLibrary] = useState<StoredLibrary>(() => loadStoredLibrary());
    const [stackSearch, setStackSearch] = useState('');
    const [studioTab, setStudioTab] = useState<'services' | 'toml'>('services');

    // Service master-detail state (virtualized for 100+ services)
    const [selectedServiceKey, setSelectedServiceKey] = useState<string | null>(null);
    const [serviceSearch, setServiceSearch] = useState('');
    const [serviceKindFilter, setServiceKindFilter] = useState<'all' | 'http' | 'tcp'>('all');
    const [serviceEditorTab, setServiceEditorTab] = useState<'general' | 'security' | 'advanced'>('general');
    const [newServiceKey, setNewServiceKey] = useState('');
    const [renamingKey, setRenamingKey] = useState<string | null>(null);
    const [renameDraft, setRenameDraft] = useState('');

    // Stack name inline edit
    const [editingStackName, setEditingStackName] = useState(false);
    const [stackNameDraft, setStackNameDraft] = useState('');

    // AI generate stack drawer
    const [aiPromptOpen, setAiPromptOpen] = useState(false);
    const [aiPrompt, setAiPrompt] = useState('');

    // TOML editor state (debounced sync)
    const [rawToml, setRawToml] = useState('');
    const [tomlDirty, setTomlDirty] = useState(false);
    const [copiedToml, setCopiedToml] = useState(false);

    // Runtime & Cloud regions
    const [probedRegions, setProbedRegions] = useState<ProbedRegionsPayload | null>(null);
    const [runningByStackId, setRunningByStackId] = useState<Record<string, string>>({});
    const [busyAction, setBusyAction] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Confirmations
    const [confirmStopStack, setConfirmStopStack] = useState<SavedStackProfile | null>(null);
    const [confirmDeleteStack, setConfirmDeleteStack] = useState<SavedStackProfile | null>(null);
    const [confirmRemoveService, setConfirmRemoveService] = useState<string | null>(null);

    const hydratedRecentRef = useRef(false);
    const serviceListRef = useRef<HTMLDivElement>(null);

    // Persist library automatically across view switches & app restarts
    useEffect(() => {
        try {
            window.localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
        } catch {
            // Ignore storage quota errors
        }
    }, [library]);

    const activeStack = useMemo(
        () => library.stacks.find((s) => s.id === library.activeStackId) ?? library.stacks[0],
        [library.activeStackId, library.stacks],
    );

    const config = activeStack.config;
    const isDirty = useMemo(
        () => JSON.stringify(activeStack.config) !== activeStack.savedSnapshot,
        [activeStack.config, activeStack.savedSnapshot],
    );

    // Map each stack profile to its live running ManagedTunnelSnapshot (supports multiple concurrent stacks!)
    const findRunningTunnelForStack = useCallback(
        (stk: SavedStackProfile): ManagedTunnelSnapshot | undefined => {
            const mappedId = runningByStackId[stk.id];
            if (mappedId) {
                const byId = activeTunnels.find((t) => t.id === mappedId);
                if (byId) return byId;
            }
            const label = stk.filePath ? shortStackLabel(stk.filePath) : stk.name;
            return activeTunnels.find(
                (t) => t.kind === 'stack' && (t.name === stk.name || t.name === label),
            );
        },
        [activeTunnels, runningByStackId],
    );

    const activeRunningTunnel = findRunningTunnelForStack(activeStack);

    // Helper to update the active stack cleanly
    const updateActiveStack = useCallback(
        (updater: (stk: SavedStackProfile) => SavedStackProfile) => {
            setLibrary((prev) => ({
                ...prev,
                stacks: prev.stacks.map((s) => (s.id === prev.activeStackId ? updater(s) : s)),
            }));
        },
        [],
    );

    const updateConfig = useCallback(
        (updater: (cfg: ProjectConfig) => ProjectConfig) => {
            updateActiveStack((stk) => ({
                ...stk,
                config: updater(stk.config),
                updatedAtMs: Date.now(),
            }));
        },
        [updateActiveStack],
    );

    // Load probed regions for Region selector
    useEffect(() => {
        void regionsProbe()
            .then((r) => setProbedRegions(r))
            .catch(() => undefined);
    }, []);

    // Auto-import any recent_stack_paths not already in library on first mount
    useEffect(() => {
        if (hydratedRecentRef.current || recentPaths.length === 0) return;
        hydratedRecentRef.current = true;
        const missing = recentPaths.filter((p) => !library.stacks.some((s) => s.filePath === p));
        if (missing.length === 0) return;

        void Promise.allSettled(missing.slice(0, 5).map((p) => stackLoadFile(p))).then((results) => {
            const loadedProfiles: SavedStackProfile[] = [];
            for (const r of results) {
                if (r.status === 'fulfilled') {
                    loadedProfiles.push(createProfile(nameFromPath(r.value.path), r.value.config, r.value.path));
                }
            }
            if (loadedProfiles.length > 0) {
                setLibrary((prev) => {
                    const isOnlyDefault =
                        prev.stacks.length === 1 &&
                        !prev.stacks[0].filePath &&
                        prev.stacks[0].name === 'Default Stack' &&
                        JSON.stringify(prev.stacks[0].config) === prev.stacks[0].savedSnapshot;
                    const merged = isOnlyDefault ? loadedProfiles : [...loadedProfiles, ...prev.stacks];
                    return {
                        activeStackId: isOnlyDefault ? loadedProfiles[0].id : prev.activeStackId,
                        stacks: merged,
                    };
                });
            }
        });
    }, [library.stacks, recentPaths]);

    // Debounced TOML sync (250ms) so editing 100+ service stacks stays buttery 60fps
    useEffect(() => {
        let cancelled = false;
        const timer = window.setTimeout(() => {
            stackFormatToml(config)
                .then((toml) => {
                    if (!cancelled && typeof toml === 'string') {
                        setRawToml(toml);
                        setTomlDirty(false);
                    }
                })
                .catch(() => {});
        }, 250);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [config]);

    const regionOptions = useMemo<SearchableSelectOption[]>(() => {
        const list: SearchableSelectOption[] = [
            {
                value: 'auto',
                label: 'Auto (Lowest Latency)',
                description: 'Pick the fastest healthy edge region automatically',
            },
        ];
        for (const r of probedRegions?.regions ?? []) {
            list.push({
                value: r.info.id,
                label: r.info.label || r.info.id,
                description: r.info.id,
                badge: r.rtt_ms != null ? `${r.rtt_ms}ms` : undefined,
                keywords: `${r.info.id} ${r.info.label ?? ''}`,
            });
        }
        if (config.region && !list.some((o) => o.value === config.region)) {
            list.push({ value: config.region, label: config.region });
        }
        return list;
    }, [config.region, probedRegions]);

    // Filtered stacks in left library rail
    const filteredStacks = useMemo(() => {
        const q = stackSearch.trim().toLowerCase();
        if (!q) return library.stacks;
        return library.stacks.filter(
            (s) =>
                s.name.toLowerCase().includes(q) ||
                (s.filePath?.toLowerCase().includes(q) ?? false) ||
                Object.keys(s.config.tunnels).some((k) => k.toLowerCase().includes(q)),
        );
    }, [library.stacks, stackSearch]);

    // All & filtered services inside the active stack (ready for 100+ services!)
    const allServices = useMemo(() => Object.entries(config.tunnels), [config.tunnels]);

    const serviceKindCounts = useMemo(() => {
        let http = 0;
        let tcp = 0;
        for (const [, t] of allServices) {
            if (t.kind === 'tcp') tcp++;
            else http++;
        }
        return { all: allServices.length, http, tcp };
    }, [allServices]);

    const filteredServices = useMemo(() => {
        const needle = serviceSearch.trim().toLowerCase();
        return allServices.filter(([key, t]) => {
            if (serviceKindFilter !== 'all' && t.kind !== serviceKindFilter) return false;
            if (!needle) return true;
            return (
                key.toLowerCase().includes(needle) ||
                t.target.toLowerCase().includes(needle) ||
                (t.subdomain?.toLowerCase().includes(needle) ?? false) ||
                (t.domain?.toLowerCase().includes(needle) ?? false)
            );
        });
    }, [allServices, serviceKindFilter, serviceSearch]);

    // Keep selectedServiceKey valid when switching stacks or filtering
    const effectiveServiceKey = useMemo(() => {
        if (selectedServiceKey && config.tunnels[selectedServiceKey]) return selectedServiceKey;
        return filteredServices[0]?.[0] ?? allServices[0]?.[0] ?? null;
    }, [allServices, config.tunnels, filteredServices, selectedServiceKey]);

    const selectedService = effectiveServiceKey ? config.tunnels[effectiveServiceKey] : null;

    // Virtualizer for 100+ services list
    const rowVirtualizer = useVirtualizer({
        count: filteredServices.length,
        getScrollElement: () => serviceListRef.current,
        estimateSize: () => 56,
        overscan: 10,
    });

    // Stack actions
    function handleCreateStack() {
        const num = library.stacks.length + 1;
        const created = createProfile(`Stack ${num}`);
        setLibrary((prev) => ({
            activeStackId: created.id,
            stacks: [created, ...prev.stacks],
        }));
        setSelectedServiceKey('app');
        setStudioTab('services');
        toast.success(`Created "${created.name}"`);
    }

    async function handleOpenFile(pathOverride?: string) {
        const path = pathOverride ?? (await pickTomlFileDialog('Open telpora.toml'));
        if (!path) return;
        setError(null);
        setBusyAction('open');
        try {
            const loaded = await stackLoadFile(path);
            setLibrary((prev) => {
                const existing = prev.stacks.find((s) => s.filePath === loaded.path);
                if (existing) {
                    return {
                        activeStackId: existing.id,
                        stacks: prev.stacks.map((s) =>
                            s.id === existing.id
                                ? {
                                      ...s,
                                      config: loaded.config,
                                      savedSnapshot: JSON.stringify(loaded.config),
                                      updatedAtMs: Date.now(),
                                  }
                                : s,
                        ),
                    };
                }
                const created = createProfile(nameFromPath(loaded.path), loaded.config, loaded.path);
                return {
                    activeStackId: created.id,
                    stacks: [created, ...prev.stacks],
                };
            });
            setRawToml(loaded.raw_toml);
            setTomlDirty(false);
            onRecentPathsChanged?.();
            toast.success('Opened stack file', { description: shortStackLabel(loaded.path) });
        } catch (err) {
            setError(String(err));
            toast.error('Failed to open stack file', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    const handleSaveToDisk = useCallback(
        async (saveAs = false) => {
            const targetPath =
                !saveAs && activeStack.filePath
                    ? activeStack.filePath
                    : await saveTomlFileDialog(`${activeStack.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.toml`);
            if (!targetPath) return;
            setError(null);
            setBusyAction('save');
            try {
                const formatted = await stackSaveFile(targetPath, activeStack.config);
                updateActiveStack((stk) => ({
                    ...stk,
                    filePath: targetPath,
                    savedSnapshot: JSON.stringify(stk.config),
                    updatedAtMs: Date.now(),
                }));
                setRawToml(formatted);
                setTomlDirty(false);
                onRecentPathsChanged?.();
                toast.success('Saved to disk', { description: shortStackLabel(targetPath) });
            } catch (err) {
                setError(String(err));
                toast.error('Failed saving stack', { description: String(err) });
            } finally {
                setBusyAction(null);
            }
        },
        [activeStack.config, activeStack.filePath, activeStack.name, onRecentPathsChanged, updateActiveStack],
    );

    // Cmd/Ctrl+S shortcut
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                void handleSaveToDisk(false);
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleSaveToDisk]);

    async function handleStartStack(stk: SavedStackProfile) {
        const count = Object.keys(stk.config.tunnels).length;
        if (count === 0) {
            toast.warning('Add at least one service before starting this stack');
            return;
        }
        setError(null);
        setBusyAction(`start-${stk.id}`);
        try {
            const started = await stackStart(stk.name, stk.config);
            setRunningByStackId((prev) => ({ ...prev, [stk.id]: started.id }));
            onStackStarted(started);
            toast.success(`Started "${stk.name}"`, { description: `${count} services online` });
        } catch (err) {
            setError(String(err));
            toast.error(`Failed starting "${stk.name}"`, { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmStopStack() {
        if (!confirmStopStack) return;
        const running = findRunningTunnelForStack(confirmStopStack);
        if (!running) {
            setConfirmStopStack(null);
            return;
        }
        setBusyAction(`stop-${confirmStopStack.id}`);
        try {
            await stackStop(running.id);
            setRunningByStackId((prev) => {
                const next = { ...prev };
                delete next[confirmStopStack.id];
                return next;
            });
            toast.info(`Stopped "${confirmStopStack.name}"`);
            setConfirmStopStack(null);
        } catch (err) {
            toast.error('Failed to stop stack', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    function handleConfirmDeleteStack() {
        if (!confirmDeleteStack) return;
        const targetId = confirmDeleteStack.id;
        setLibrary((prev) => {
            const remaining = prev.stacks.filter((s) => s.id !== targetId);
            if (remaining.length === 0) {
                const fresh = createProfile('Default Stack');
                return { activeStackId: fresh.id, stacks: [fresh] };
            }
            return {
                activeStackId: prev.activeStackId === targetId ? remaining[0].id : prev.activeStackId,
                stacks: remaining,
            };
        });
        toast.info(`Removed "${confirmDeleteStack.name}" from library`);
        setConfirmDeleteStack(null);
    }

    async function handleApplyRawToml() {
        setError(null);
        setBusyAction('parse');
        try {
            const parsed = await stackParseToml(rawToml);
            updateConfig(() => parsed);
            setTomlDirty(false);
            toast.success('Applied TOML changes');
        } catch (err) {
            setError(String(err));
            toast.error('Invalid TOML', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleGenerateWithAi() {
        if (!aiPrompt.trim()) return;
        setError(null);
        setBusyAction('ai-stack');
        try {
            const generatedToml = await aiGenerateStack(aiPrompt.trim());
            const parsed = await stackParseToml(generatedToml);
            updateConfig(() => parsed);
            setRawToml(generatedToml);
            setTomlDirty(false);
            setAiPrompt('');
            setAiPromptOpen(false);
            toast.success('Generated stack configuration');
        } catch (err) {
            setError(String(err));
            toast.error('AI generation failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    // Service CRUD helpers
    function updateService(key: string, updater: (t: ProjectTunnelConfig) => ProjectTunnelConfig) {
        updateConfig((prev) => ({
            ...prev,
            tunnels: {
                ...prev.tunnels,
                [key]: updater(prev.tunnels[key]),
            },
        }));
    }

    function addService(keyOverride?: string, template?: ProjectTunnelConfig) {
        const base =
            (keyOverride ?? newServiceKey)
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9_-]/g, '-')
                .replace(/^-+|-+$/g, '') || `svc-${allServices.length + 1}`;
        let uniqueKey = base;
        let suffix = 2;
        while (config.tunnels[uniqueKey]) {
            uniqueKey = `${base}-${suffix++}`;
        }
        updateConfig((prev) => ({
            ...prev,
            tunnels: { ...prev.tunnels, [uniqueKey]: template ?? emptyTunnel('http') },
        }));
        setSelectedServiceKey(uniqueKey);
        if (!keyOverride) setNewServiceKey('');
    }

    function importLocalService(svc: DiscoveredService) {
        const isTcp = svc.protocol === 'tcp';
        const sub = (svc.suggested_subdomain ?? svc.name)
            .toLowerCase()
            .replace(/\.test$/i, '')
            .replace(/[^a-z0-9-]/g, '-')
            .replace(/^-+|-+$/g, '');
        addService(sub || 'service', {
            ...emptyTunnel(isTcp ? 'tcp' : 'http'),
            target: svc.target,
            subdomain: isTcp ? null : sub || null,
            vite: svc.source.toLowerCase().includes('vite'),
        });
        toast.success(`Imported ${svc.name}`);
    }

    function duplicateService(key: string) {
        const src = config.tunnels[key];
        if (!src) return;
        addService(`${key}-copy`, structuredClone(src));
    }

    function commitRenameService() {
        if (!renamingKey) return;
        const nextKey = renameDraft
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, '-')
            .replace(/^-+|-+$/g, '');
        if (!nextKey || nextKey === renamingKey) {
            setRenamingKey(null);
            return;
        }
        if (config.tunnels[nextKey]) {
            toast.error(`Service "${nextKey}" already exists in this stack`);
            return;
        }
        updateConfig((prev) => {
            const entries = Object.entries(prev.tunnels).map(([k, v]) =>
                k === renamingKey ? ([nextKey, v] as const) : ([k, v] as const),
            );
            return { ...prev, tunnels: Object.fromEntries(entries) };
        });
        setSelectedServiceKey(nextKey);
        setRenamingKey(null);
    }

    function handleConfirmRemoveService() {
        if (!confirmRemoveService) return;
        const target = confirmRemoveService;
        updateConfig((prev) => {
            const next = { ...prev.tunnels };
            delete next[target];
            return { ...prev, tunnels: next };
        });
        if (selectedServiceKey === target) setSelectedServiceKey(null);
        setConfirmRemoveService(null);
    }

    function commitStackName() {
        const trimmed = stackNameDraft.trim();
        if (trimmed) {
            updateActiveStack((stk) => ({ ...stk, name: trimmed, updatedAtMs: Date.now() }));
        }
        setEditingStackName(false);
    }

    return (
        <div className="flex h-[calc(100dvh-100px)] min-h-[540px] flex-col gap-4">
            <PageHeader
                className="mb-0"
                title="Stacks"
                description="Manage multiple multi-tunnel stacks, scale to 100+ services, and run stacks independently."
                actions={
                    <>
                        <Button
                            variant="outline"
                            size="default"
                            disabled={busyAction !== null}
                            onClick={() => void handleOpenFile()}
                        >
                            {busyAction === 'open' ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : (
                                <FolderOpen className="size-4" />
                            )}
                            Open File
                        </Button>
                        <Button variant="default" size="default" onClick={handleCreateStack}>
                            <FilePlus2 className="size-4" />
                            New Stack
                        </Button>
                    </>
                }
            />

            {error && (
                <div className="rounded-2xl bg-destructive/12 px-4 py-2.5 text-xs font-medium text-destructive">
                    {error}
                </div>
            )}

            {/* Main 2-Pane Multi-Stack Workspace */}
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Left Rail (3/12): Saved Stacks Library */}
                <div className="flex min-h-[180px] min-w-0 flex-col overflow-hidden rounded-2xl bg-card lg:col-span-3 lg:min-h-0">
                    <div className="flex items-center justify-between border-b border-border/50 px-3.5 py-2.5">
                        <span className="text-xs font-semibold text-foreground">
                            Your Stacks ({library.stacks.length})
                        </span>
                        <Button
                            variant="ghost"
                            size="icon-xs"
                            title="New stack"
                            onClick={handleCreateStack}
                        >
                            <Plus className="size-3.5" />
                        </Button>
                    </div>

                    {library.stacks.length > 3 && (
                        <div className="border-b border-border/50 p-2">
                            <div className="relative">
                                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3 -translate-y-1/2 text-muted-foreground" />
                                <Input
                                    value={stackSearch}
                                    onChange={(e) => setStackSearch(e.target.value)}
                                    placeholder="Filter stacks…"
                                    className="h-7 rounded-lg pl-7 pr-6 text-xs"
                                />
                                {stackSearch && (
                                    <button
                                        type="button"
                                        aria-label="Clear stack search"
                                        onClick={() => setStackSearch('')}
                                        className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                    >
                                        <X className="size-3" />
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    <div className="min-h-0 flex-1 divide-y divide-border/40 overflow-y-auto p-1.5">
                        {filteredStacks.map((stk) => {
                            const selected = stk.id === activeStack.id;
                            const running = findRunningTunnelForStack(stk);
                            const dirty = JSON.stringify(stk.config) !== stk.savedSnapshot;
                            const svcCount = Object.keys(stk.config.tunnels).length;
                            return (
                                <div
                                    key={stk.id}
                                    className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors ${
                                        selected ? 'bg-foreground/[0.08]' : 'hover:bg-foreground/[0.04]'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setLibrary((prev) => ({ ...prev, activeStackId: stk.id }));
                                            setSelectedServiceKey(null);
                                            setEditingStackName(false);
                                        }}
                                        className="min-w-0 flex-1 text-left"
                                    >
                                        <div className="flex items-center gap-1.5">
                                            <span
                                                className={`size-1.5 shrink-0 rounded-full ${
                                                    running ? 'bg-success-solid' : 'bg-muted-foreground/35'
                                                }`}
                                            />
                                            <span className="truncate text-xs font-semibold text-foreground">
                                                {stk.name}
                                            </span>
                                            {dirty && (
                                                <span
                                                    className="size-1.5 shrink-0 rounded-full bg-amber-500"
                                                    title="Unsaved changes to disk"
                                                />
                                            )}
                                        </div>
                                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <span className="font-mono tabular-nums">
                                                {svcCount} svc{svcCount === 1 ? '' : 's'}
                                            </span>
                                            <span>·</span>
                                            <span className="truncate font-mono">
                                                {stk.filePath ? shortStackLabel(stk.filePath) : 'Local profile'}
                                            </span>
                                        </div>
                                    </button>

                                    <div className="flex shrink-0 items-center gap-0.5">
                                        {running ? (
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title={`Stop ${stk.name}`}
                                                onClick={() => setConfirmStopStack(stk)}
                                            >
                                                <Square className="size-3 text-destructive" />
                                            </Button>
                                        ) : (
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title={`Start ${stk.name}`}
                                                disabled={busyAction !== null || svcCount === 0}
                                                onClick={() => void handleStartStack(stk)}
                                            >
                                                <Play className="size-3 text-success" />
                                            </Button>
                                        )}
                                        {library.stacks.length > 1 && (
                                            <Button
                                                variant="ghost"
                                                size="icon-xs"
                                                title={`Remove ${stk.name}`}
                                                className="opacity-0 transition-opacity group-hover:opacity-100"
                                                onClick={() => setConfirmDeleteStack(stk)}
                                            >
                                                <Trash2 className="size-3 text-muted-foreground hover:text-destructive" />
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Right Studio (9/12): Active Stack Workbench */}
                <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl bg-card lg:col-span-9">
                    {/* Sticky Active Stack Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-3">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                            {editingStackName ? (
                                <div className="flex items-center gap-1">
                                    <Input
                                        autoFocus
                                        value={stackNameDraft}
                                        onChange={(e) => setStackNameDraft(e.target.value)}
                                        onBlur={commitStackName}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') commitStackName();
                                            if (e.key === 'Escape') setEditingStackName(false);
                                        }}
                                        className="h-7 w-48 text-xs font-semibold"
                                    />
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setStackNameDraft(activeStack.name);
                                        setEditingStackName(true);
                                    }}
                                    className="group inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-sm font-semibold text-foreground hover:bg-muted/60"
                                    title="Click to rename stack"
                                >
                                    <span className="truncate">{activeStack.name}</span>
                                    <Pencil className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                                </button>
                            )}

                            {activeRunningTunnel ? (
                                <Badge variant="success" className="text-[10px]">
                                    Running
                                </Badge>
                            ) : (
                                <Badge variant="secondary" className="text-[10px]">
                                    Stopped
                                </Badge>
                            )}

                            {activeStack.filePath && (
                                <span
                                    className="hidden max-w-[200px] truncate font-mono text-[11px] text-muted-foreground xl:inline"
                                    title={activeStack.filePath}
                                >
                                    {shortStackLabel(activeStack.filePath)}
                                </span>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            <SearchableSelect
                                size="sm"
                                value={config.region || 'auto'}
                                onValueChange={(v) => updateConfig((c) => ({ ...c, region: v || 'auto' }))}
                                options={regionOptions}
                                placeholder="Auto Region"
                                searchPlaceholder="Search regions…"
                                className="w-44"
                                aria-label="Stack region"
                            />
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={busyAction !== null}
                                onClick={() => void handleSaveToDisk(false)}
                                title="Save telpora.toml to disk (⌘S)"
                            >
                                {busyAction === 'save' ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                    <Save className="size-3.5" />
                                )}
                                Save
                                {isDirty && <span className="size-1.5 rounded-full bg-amber-500" />}
                            </Button>
                            {activeRunningTunnel ? (
                                <Button
                                    variant="destructive"
                                    size="sm"
                                    disabled={busyAction !== null}
                                    onClick={() => setConfirmStopStack(activeStack)}
                                >
                                    <Square className="size-3" />
                                    Stop
                                </Button>
                            ) : (
                                <Button
                                    variant="default"
                                    size="sm"
                                    disabled={busyAction !== null || allServices.length === 0}
                                    onClick={() => void handleStartStack(activeStack)}
                                >
                                    {busyAction === `start-${activeStack.id}` ? (
                                        <Loader2 className="size-3.5 animate-spin" />
                                    ) : (
                                        <Play className="size-3.5" />
                                    )}
                                    Start Stack
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Mode Switcher Bar: Services vs telpora.toml */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 bg-background/40 px-4 py-2">
                        <FilterGroup
                            ariaLabel="Stack view mode"
                            value={studioTab}
                            onValueChange={(v) => setStudioTab(v as 'services' | 'toml')}
                            items={[
                                {
                                    id: 'services',
                                    label: 'Services',
                                    count: allServices.length,
                                    icon: <Layers className="size-3" />,
                                },
                                {
                                    id: 'toml',
                                    label: 'telpora.toml',
                                    icon: <FileCode2 className="size-3" />,
                                },
                            ]}
                        />

                        <div className="flex flex-wrap items-center gap-1.5">
                            {services.length > 0 && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger render={<Button variant="outline" size="xs" />}>
                                        <Server className="size-3" />
                                        Import Local
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-64">
                                        <DropdownMenuGroup>
                                            <DropdownMenuLabel>Detected Local Services</DropdownMenuLabel>
                                            {services.slice(0, 12).map((svc) => (
                                                <DropdownMenuItem
                                                    key={`${svc.source}-${svc.target}`}
                                                    onClick={() => importLocalService(svc)}
                                                >
                                                    <Server className="size-3.5 text-muted-foreground" />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="truncate text-xs font-medium">{svc.name}</div>
                                                        <div className="truncate font-mono text-[10px] text-muted-foreground">
                                                            {svc.target}
                                                        </div>
                                                    </div>
                                                </DropdownMenuItem>
                                            ))}
                                        </DropdownMenuGroup>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}
                            <Button
                                variant={aiPromptOpen ? 'secondary' : 'outline'}
                                size="xs"
                                onClick={() => setAiPromptOpen((v) => !v)}
                            >
                                <Sparkles className="size-3 text-amber-500" />
                                AI Generate
                            </Button>
                            {activeStack.filePath && (
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => void handleSaveToDisk(true)}
                                >
                                    Save As…
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Optional AI Generate Prompt Bar */}
                    {aiPromptOpen && (
                        <div className="flex flex-wrap items-center gap-2 border-b border-amber-500/25 bg-amber-500/8 px-4 py-2.5">
                            <Input
                                value={aiPrompt}
                                onChange={(e) => setAiPrompt(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') void handleGenerateWithAi();
                                }}
                                placeholder="Describe services (e.g. Laravel API on 8000, Vite on 5173, Postgres on 5432)…"
                                className="h-8 min-w-[200px] flex-1 text-xs"
                            />
                            <Button
                                size="sm"
                                disabled={busyAction === 'ai-stack' || !aiPrompt.trim()}
                                onClick={() => void handleGenerateWithAi()}
                            >
                                {busyAction === 'ai-stack' ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                    <Sparkles className="size-3.5" />
                                )}
                                Generate
                            </Button>
                        </div>
                    )}

                    {/* Studio Body */}
                    {studioTab === 'services' ? (
                        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border/50 xl:grid-cols-12 xl:divide-x xl:divide-y-0">
                            {/* Master: Virtualized Searchable Service List (Scales to 100+ Services!) */}
                            <div className="flex min-h-[220px] min-w-0 flex-col xl:col-span-5 xl:min-h-0">
                                <div className="space-y-2 border-b border-border/50 p-3">
                                    <div className="flex items-center gap-1.5">
                                        <div className="relative flex-1">
                                            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                                            <Input
                                                value={serviceSearch}
                                                onChange={(e) => setServiceSearch(e.target.value)}
                                                placeholder={`Search ${allServices.length} services…`}
                                                className="h-8 rounded-xl pl-8 pr-7 text-xs"
                                            />
                                            {serviceSearch && (
                                                <button
                                                    type="button"
                                                    aria-label="Clear service search"
                                                    onClick={() => setServiceSearch('')}
                                                    className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                                                >
                                                    <X className="size-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between gap-2">
                                        <FilterGroup
                                            ariaLabel="Filter services by protocol"
                                            value={serviceKindFilter}
                                            onValueChange={(v) => setServiceKindFilter(v as 'all' | 'http' | 'tcp')}
                                            items={[
                                                { id: 'all', label: 'All', count: serviceKindCounts.all },
                                                { id: 'http', label: 'HTTP', count: serviceKindCounts.http },
                                                { id: 'tcp', label: 'TCP', count: serviceKindCounts.tcp },
                                            ]}
                                        />
                                    </div>

                                    {/* Quick Add Service Inline Input */}
                                    <div className="flex items-center gap-1.5">
                                        <Input
                                            value={newServiceKey}
                                            onChange={(e) => setNewServiceKey(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') addService();
                                            }}
                                            placeholder="Add service key (e.g. api, worker)…"
                                            className="h-8 flex-1 rounded-xl font-mono text-xs"
                                        />
                                        <Button variant="secondary" size="sm" onClick={() => addService()}>
                                            <Plus className="size-3.5" />
                                            Add
                                        </Button>
                                    </div>
                                </div>

                                {/* Virtualized Rows */}
                                <div ref={serviceListRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
                                    {filteredServices.length === 0 ? (
                                        <div className="px-4 py-10 text-center text-xs text-muted-foreground">
                                            {allServices.length === 0
                                                ? 'No services yet. Add one above or import a local app.'
                                                : 'No services match your filter.'}
                                        </div>
                                    ) : (
                                        <div
                                            style={{
                                                height: `${rowVirtualizer.getTotalSize()}px`,
                                                position: 'relative',
                                                width: '100%',
                                            }}
                                        >
                                            {rowVirtualizer.getVirtualItems().map((vRow) => {
                                                const [key, svc] = filteredServices[vRow.index];
                                                const isSelected = key === effectiveServiceKey;
                                                const pCount = countActivePolicies(svc);
                                                return (
                                                    <button
                                                        key={key}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedServiceKey(key);
                                                            setRenamingKey(null);
                                                        }}
                                                        style={{
                                                            position: 'absolute',
                                                            top: 0,
                                                            left: 0,
                                                            width: '100%',
                                                            height: `${vRow.size}px`,
                                                            transform: `translateY(${vRow.start}px)`,
                                                        }}
                                                        className={`flex items-center justify-between gap-2 rounded-xl px-3 text-left transition-colors ${
                                                            isSelected
                                                                ? 'bg-foreground/[0.08] text-foreground'
                                                                : 'hover:bg-foreground/[0.04]'
                                                        }`}
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5">
                                                                <Badge
                                                                    variant={svc.kind === 'tcp' ? 'secondary' : 'outline'}
                                                                    className="px-1.5 py-0 font-mono text-[9px] uppercase"
                                                                >
                                                                    {svc.kind}
                                                                </Badge>
                                                                <span className="truncate font-mono text-xs font-semibold text-foreground">
                                                                    {key}
                                                                </span>
                                                                {pCount > 0 && (
                                                                    <span
                                                                        className="inline-flex items-center gap-0.5 rounded bg-muted px-1 py-0.5 font-mono text-[9px] text-muted-foreground"
                                                                        title={`${pCount} active security policies`}
                                                                    >
                                                                        <Shield className="size-2.5" />
                                                                        {pCount}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                                                                {svc.target}
                                                                {svc.subdomain ? ` · ${svc.subdomain}` : ''}
                                                                {svc.port ? ` · :${svc.port}` : ''}
                                                            </p>
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Detail: Single Selected Service Editor */}
                            <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto p-4 xl:col-span-7">
                                {!effectiveServiceKey || !selectedService ? (
                                    <div className="flex flex-1 flex-col items-center justify-center text-center">
                                        <Layers className="mb-2 size-7 text-muted-foreground/50" />
                                        <p className="text-sm font-medium text-foreground">Select a service to edit</p>
                                        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                                            Pick any service from the list on the left or add a new one.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                        {/* Service Editor Header */}
                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
                                            <div className="flex min-w-0 items-center gap-2">
                                                {renamingKey === effectiveServiceKey ? (
                                                    <Input
                                                        autoFocus
                                                        value={renameDraft}
                                                        onChange={(e) => setRenameDraft(e.target.value)}
                                                        onBlur={commitRenameService}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') commitRenameService();
                                                            if (e.key === 'Escape') setRenamingKey(null);
                                                        }}
                                                        className="h-7 w-44 font-mono text-xs font-semibold"
                                                    />
                                                ) : (
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setRenamingKey(effectiveServiceKey);
                                                            setRenameDraft(effectiveServiceKey);
                                                        }}
                                                        className="group inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 font-mono text-sm font-semibold text-foreground hover:bg-muted/60"
                                                        title="Click to rename service key"
                                                    >
                                                        <span>[tunnels.{effectiveServiceKey}]</span>
                                                        <Pencil className="size-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                                                    </button>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <Button
                                                    variant="outline"
                                                    size="xs"
                                                    onClick={() => duplicateService(effectiveServiceKey)}
                                                >
                                                    <CopyPlus className="size-3" />
                                                    Duplicate
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    aria-label={`Remove ${effectiveServiceKey}`}
                                                    onClick={() => setConfirmRemoveService(effectiveServiceKey)}
                                                >
                                                    <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                </Button>
                                            </div>
                                        </div>

                                        {/* Clean Sub-Tabs: General | Security | Advanced */}
                                        <Tabs
                                            value={serviceEditorTab}
                                            onValueChange={(v) =>
                                                setServiceEditorTab(v as 'general' | 'security' | 'advanced')
                                            }
                                        >
                                            <TabsList>
                                                <TabsTrigger value="general">General</TabsTrigger>
                                                <TabsTrigger value="security" className="gap-1.5">
                                                    <Shield className="size-3" />
                                                    Security
                                                    {countActivePolicies(selectedService) > 0 && (
                                                        <Badge variant="secondary" className="px-1.5 py-0 text-[9px]">
                                                            {countActivePolicies(selectedService)}
                                                        </Badge>
                                                    )}
                                                </TabsTrigger>
                                                {selectedService.kind === 'http' && (
                                                    <TabsTrigger value="advanced" className="gap-1.5">
                                                        <SlidersHorizontal className="size-3" />
                                                        Advanced
                                                        {countActiveAdvanced(selectedService) > 0 && (
                                                            <Badge
                                                                variant="secondary"
                                                                className="px-1.5 py-0 text-[9px]"
                                                            >
                                                                {countActiveAdvanced(selectedService)}
                                                            </Badge>
                                                        )}
                                                    </TabsTrigger>
                                                )}
                                            </TabsList>

                                            <TabsContent value="general" className="mt-4 space-y-3.5">
                                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                    <div className="space-y-1">
                                                        <span className="block text-xs font-medium text-muted-foreground">
                                                            Protocol
                                                        </span>
                                                        <AppSelect
                                                            value={selectedService.kind}
                                                            onValueChange={(v) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    kind: v,
                                                                }))
                                                            }
                                                            options={KIND_OPTIONS}
                                                            className="w-full"
                                                            aria-label="Service protocol"
                                                        />
                                                    </div>
                                                    <label className="space-y-1">
                                                        <span className="text-xs font-medium text-muted-foreground">
                                                            Local Target
                                                        </span>
                                                        <Input
                                                            value={selectedService.target}
                                                            placeholder={
                                                                selectedService.kind === 'tcp'
                                                                    ? '127.0.0.1:5432'
                                                                    : 'http://127.0.0.1:8000'
                                                            }
                                                            onChange={(e) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    target: e.target.value,
                                                                }))
                                                            }
                                                            className="font-mono text-xs"
                                                        />
                                                    </label>
                                                </div>

                                                {selectedService.kind === 'http' ? (
                                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                        <label className="space-y-1">
                                                            <span className="text-xs font-medium text-muted-foreground">
                                                                Subdomain
                                                            </span>
                                                            <Input
                                                                placeholder="optional (e.g. api)"
                                                                value={selectedService.subdomain ?? ''}
                                                                onChange={(e) =>
                                                                    updateService(effectiveServiceKey, (x) => ({
                                                                        ...x,
                                                                        subdomain: e.target.value || null,
                                                                    }))
                                                                }
                                                                className="font-mono text-xs"
                                                            />
                                                        </label>
                                                        <label className="space-y-1">
                                                            <span className="text-xs font-medium text-muted-foreground">
                                                                Custom Domain
                                                            </span>
                                                            <Input
                                                                placeholder="optional (e.g. app.acme.dev)"
                                                                value={selectedService.domain ?? ''}
                                                                onChange={(e) =>
                                                                    updateService(effectiveServiceKey, (x) => ({
                                                                        ...x,
                                                                        domain: e.target.value || null,
                                                                    }))
                                                                }
                                                                className="font-mono text-xs"
                                                            />
                                                        </label>
                                                    </div>
                                                ) : (
                                                    <label className="block space-y-1">
                                                        <span className="text-xs font-medium text-muted-foreground">
                                                            Static TCP Port (optional)
                                                        </span>
                                                        <Input
                                                            type="number"
                                                            placeholder="auto-allocate"
                                                            value={selectedService.port ?? ''}
                                                            onChange={(e) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    port: e.target.value
                                                                        ? Number.parseInt(e.target.value, 10)
                                                                        : null,
                                                                }))
                                                            }
                                                            className="w-48 font-mono text-xs"
                                                        />
                                                    </label>
                                                )}
                                            </TabsContent>

                                            <TabsContent value="security" className="mt-4 space-y-3.5">
                                                {selectedService.kind === 'http' && (
                                                    <>
                                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                            <label className="space-y-1">
                                                                <span className="text-xs font-medium text-muted-foreground">
                                                                    Basic Auth
                                                                </span>
                                                                <Input
                                                                    placeholder="user:pass"
                                                                    value={selectedService.policy.basic_auth ?? ''}
                                                                    onChange={(e) =>
                                                                        updateService(effectiveServiceKey, (x) => ({
                                                                            ...x,
                                                                            policy: {
                                                                                ...x.policy,
                                                                                basic_auth: e.target.value || null,
                                                                            },
                                                                        }))
                                                                    }
                                                                    className="font-mono text-xs"
                                                                />
                                                            </label>
                                                            <label className="space-y-1">
                                                                <span className="text-xs font-medium text-muted-foreground">
                                                                    Bearer Token
                                                                </span>
                                                                <Input
                                                                    placeholder="optional-secret"
                                                                    value={selectedService.policy.bearer_token ?? ''}
                                                                    onChange={(e) =>
                                                                        updateService(effectiveServiceKey, (x) => ({
                                                                            ...x,
                                                                            policy: {
                                                                                ...x.policy,
                                                                                bearer_token: e.target.value || null,
                                                                            },
                                                                        }))
                                                                    }
                                                                    className="font-mono text-xs"
                                                                />
                                                            </label>
                                                        </div>
                                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                            <label className="space-y-1">
                                                                <span className="text-xs font-medium text-muted-foreground">
                                                                    Email OTP Allowlist
                                                                </span>
                                                                <Input
                                                                    placeholder="dev@acme.com, @company.com"
                                                                    value={selectedService.policy.email_auth.join(', ')}
                                                                    onChange={(e) =>
                                                                        updateService(effectiveServiceKey, (x) => ({
                                                                            ...x,
                                                                            policy: {
                                                                                ...x.policy,
                                                                                email_auth: e.target.value
                                                                                    .split(',')
                                                                                    .map((s) => s.trim())
                                                                                    .filter(Boolean),
                                                                            },
                                                                        }))
                                                                    }
                                                                    className="font-mono text-xs"
                                                                />
                                                            </label>
                                                            <label className="space-y-1">
                                                                <span className="text-xs font-medium text-muted-foreground">
                                                                    Webhook Signature Verify
                                                                </span>
                                                                <Input
                                                                    placeholder="stripe:whsec_…"
                                                                    value={selectedService.policy.verify_webhook ?? ''}
                                                                    onChange={(e) =>
                                                                        updateService(effectiveServiceKey, (x) => ({
                                                                            ...x,
                                                                            policy: {
                                                                                ...x.policy,
                                                                                verify_webhook: e.target.value || null,
                                                                            },
                                                                        }))
                                                                    }
                                                                    className="font-mono text-xs"
                                                                />
                                                            </label>
                                                        </div>
                                                    </>
                                                )}

                                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                                    <label className="space-y-1">
                                                        <span className="text-xs font-medium text-muted-foreground">
                                                            Allow CIDRs
                                                        </span>
                                                        <Input
                                                            placeholder="203.0.113.0/24"
                                                            value={selectedService.policy.allow_cidrs.join(', ')}
                                                            onChange={(e) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    policy: {
                                                                        ...x.policy,
                                                                        allow_cidrs: e.target.value
                                                                            .split(',')
                                                                            .map((s) => s.trim())
                                                                            .filter(Boolean),
                                                                    },
                                                                }))
                                                            }
                                                            className="font-mono text-xs"
                                                        />
                                                    </label>
                                                    <label className="space-y-1">
                                                        <span className="text-xs font-medium text-muted-foreground">
                                                            Deny CIDRs
                                                        </span>
                                                        <Input
                                                            placeholder="198.51.100.0/24"
                                                            value={selectedService.policy.deny_cidrs.join(', ')}
                                                            onChange={(e) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    policy: {
                                                                        ...x.policy,
                                                                        deny_cidrs: e.target.value
                                                                            .split(',')
                                                                            .map((s) => s.trim())
                                                                            .filter(Boolean),
                                                                    },
                                                                }))
                                                            }
                                                            className="font-mono text-xs"
                                                        />
                                                    </label>
                                                    <label className="space-y-1">
                                                        <span className="text-xs font-medium text-muted-foreground">
                                                            IP Presets
                                                        </span>
                                                        <Input
                                                            placeholder="stripe, github"
                                                            value={selectedService.policy.allow_presets.join(', ')}
                                                            onChange={(e) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    policy: {
                                                                        ...x.policy,
                                                                        allow_presets: e.target.value
                                                                            .split(',')
                                                                            .map((s) => s.trim())
                                                                            .filter(Boolean),
                                                                    },
                                                                }))
                                                            }
                                                            className="font-mono text-xs"
                                                        />
                                                    </label>
                                                </div>

                                                {selectedService.kind === 'http' && (
                                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                        <label className="space-y-1">
                                                            <span className="text-xs font-medium text-muted-foreground">
                                                                Rate Limit (req/min)
                                                            </span>
                                                            <Input
                                                                type="number"
                                                                placeholder="plan default"
                                                                value={selectedService.policy.rate_limit_rpm ?? ''}
                                                                onChange={(e) =>
                                                                    updateService(effectiveServiceKey, (x) => ({
                                                                        ...x,
                                                                        policy: {
                                                                            ...x.policy,
                                                                            rate_limit_rpm: e.target.value
                                                                                ? Number.parseInt(e.target.value, 10)
                                                                                : null,
                                                                        },
                                                                    }))
                                                                }
                                                                className="font-mono text-xs"
                                                            />
                                                        </label>
                                                        <label className="space-y-1">
                                                            <span className="text-xs font-medium text-muted-foreground">
                                                                Max Payload (bytes)
                                                            </span>
                                                            <Input
                                                                type="number"
                                                                placeholder="plan default"
                                                                value={selectedService.policy.max_payload_bytes ?? ''}
                                                                onChange={(e) =>
                                                                    updateService(effectiveServiceKey, (x) => ({
                                                                        ...x,
                                                                        policy: {
                                                                            ...x.policy,
                                                                            max_payload_bytes: e.target.value
                                                                                ? Number.parseInt(e.target.value, 10)
                                                                                : null,
                                                                        },
                                                                    }))
                                                                }
                                                                className="font-mono text-xs"
                                                            />
                                                        </label>
                                                    </div>
                                                )}
                                            </TabsContent>

                                            {selectedService.kind === 'http' && (
                                                <TabsContent value="advanced" className="mt-4 space-y-4">
                                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                        <div className="space-y-1">
                                                            <span className="block text-xs font-medium text-muted-foreground">
                                                                Host Header
                                                            </span>
                                                            <AppSelect
                                                                value={selectedService.host_header || 'rewrite'}
                                                                onValueChange={(v) =>
                                                                    updateService(effectiveServiceKey, (x) => ({
                                                                        ...x,
                                                                        host_header: v,
                                                                    }))
                                                                }
                                                                options={HOST_HEADER_OPTIONS}
                                                                className="w-full"
                                                                aria-label="Host header mode"
                                                            />
                                                        </div>
                                                        <label className="space-y-1">
                                                            <span className="text-xs font-medium text-muted-foreground">
                                                                Stack Inspector Port
                                                            </span>
                                                            <Input
                                                                type="number"
                                                                value={config.inspector_port ?? 4040}
                                                                onChange={(e) =>
                                                                    updateConfig((c) => ({
                                                                        ...c,
                                                                        inspector_port:
                                                                            Number.parseInt(e.target.value, 10) || 4040,
                                                                    }))
                                                                }
                                                                className="font-mono text-xs"
                                                            />
                                                        </label>
                                                    </div>

                                                    <div className="flex flex-wrap gap-x-5 gap-y-2.5 text-xs">
                                                        {(
                                                            [
                                                                ['prevent_cors', 'Prevent CORS'],
                                                                ['spa', 'SPA Fallback'],
                                                                ['dir_listing', 'Directory Listing'],
                                                                ['replay_inbox', 'Replay Inbox'],
                                                                ['vite', 'Vite HMR'],
                                                            ] as const
                                                        ).map(([field, label]) => (
                                                            <label
                                                                key={field}
                                                                className="inline-flex items-center gap-2 text-muted-foreground"
                                                            >
                                                                <Switch
                                                                    size="sm"
                                                                    checked={Boolean(selectedService[field])}
                                                                    onCheckedChange={(v) =>
                                                                        updateService(effectiveServiceKey, (x) => ({
                                                                            ...x,
                                                                            [field]: v,
                                                                        }))
                                                                    }
                                                                />
                                                                <span>{label}</span>
                                                            </label>
                                                        ))}
                                                    </div>

                                                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                                                        <HeaderKvEditor
                                                            title="Request Headers"
                                                            rows={pairsToRows(
                                                                Object.entries(selectedService.headers.request_set),
                                                            )}
                                                            onChange={(rows) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    headers: {
                                                                        ...x.headers,
                                                                        request_set: mapToRecord(rowsToPairs(rows)),
                                                                    },
                                                                }))
                                                            }
                                                        />
                                                        <HeaderKvEditor
                                                            title="Response Headers"
                                                            rows={pairsToRows(
                                                                Object.entries(selectedService.headers.response_set),
                                                            )}
                                                            onChange={(rows) =>
                                                                updateService(effectiveServiceKey, (x) => ({
                                                                    ...x,
                                                                    headers: {
                                                                        ...x.headers,
                                                                        response_set: mapToRecord(rowsToPairs(rows)),
                                                                    },
                                                                }))
                                                            }
                                                        />
                                                    </div>
                                                </TabsContent>
                                            )}
                                        </Tabs>
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : (
                        /* Full-Width Live telpora.toml Editor Tab */
                        <div className="flex min-h-0 flex-1 flex-col p-4">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs text-muted-foreground">
                                    Edit <code className="font-mono text-foreground">telpora.toml</code> directly and
                                    click <strong>Apply TOML</strong> to sync back to the visual editor.
                                </p>
                                <div className="flex items-center gap-1.5">
                                    <Button
                                        variant="outline"
                                        size="xs"
                                        onClick={() => {
                                            void copyToClipboard(rawToml);
                                            setCopiedToml(true);
                                            toast.success('Copied telpora.toml');
                                            window.setTimeout(() => setCopiedToml(false), 1500);
                                        }}
                                    >
                                        {copiedToml ? (
                                            <Check className="size-3 text-success" />
                                        ) : (
                                            <Copy className="size-3" />
                                        )}
                                        Copy
                                    </Button>
                                    <Button
                                        variant={tomlDirty ? 'default' : 'outline'}
                                        size="xs"
                                        disabled={busyAction === 'parse' || !tomlDirty}
                                        onClick={() => void handleApplyRawToml()}
                                    >
                                        {busyAction === 'parse' && <Loader2 className="size-3 animate-spin" />}
                                        Apply TOML
                                    </Button>
                                </div>
                            </div>
                            <div className="min-h-0 flex-1 overflow-hidden">
                                <CodeEditor
                                    value={rawToml}
                                    onChange={(val) => {
                                        setRawToml(val);
                                        setTomlDirty(true);
                                    }}
                                    language="toml"
                                    minHeight="380px"
                                    maxHeight="calc(100dvh - 300px)"
                                />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <ConfirmDialog
                open={Boolean(confirmStopStack)}
                onOpenChange={(open) => !open && setConfirmStopStack(null)}
                title={`Stop "${confirmStopStack?.name ?? ''}"?`}
                description="All tunnels started by this stack will disconnect immediately."
                confirmLabel="Stop Stack"
                busy={busyAction === `stop-${confirmStopStack?.id ?? ''}`}
                onConfirm={handleConfirmStopStack}
            />

            <ConfirmDialog
                open={Boolean(confirmDeleteStack)}
                onOpenChange={(open) => !open && setConfirmDeleteStack(null)}
                title={`Remove "${confirmDeleteStack?.name ?? ''}" from library?`}
                description="This removes the stack from your Desktop library. Any linked telpora.toml file on disk is not deleted."
                confirmLabel="Remove"
                onConfirm={handleConfirmDeleteStack}
            />

            <ConfirmDialog
                open={Boolean(confirmRemoveService)}
                onOpenChange={(open) => !open && setConfirmRemoveService(null)}
                title={`Remove [tunnels.${confirmRemoveService ?? ''}]?`}
                description="This removes the service from the current stack."
                confirmLabel="Remove"
                onConfirm={handleConfirmRemoveService}
            />
        </div>
    );
}
