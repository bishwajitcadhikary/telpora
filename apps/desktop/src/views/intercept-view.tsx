import {
    ArrowUpRight,
    ChevronDown,
    ChevronRight,
    Edit3,
    Globe,
    Loader2,
    PauseCircle,
    Play,
    Plus,
    Send,
    ShieldAlert,
    Sparkles,
    Trash2,
    Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input } from '@telpora/ui/input';
import { PageHeader } from '@telpora/ui/page-header';
import { Switch } from '@telpora/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import { UnderlineTabs } from '@telpora/ui/underline-tabs';
import { AppSelect } from '@/components/app-select';
import { CodeEditor, type CodeLanguage, detectCodeLanguage } from '@/components/code-editor';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilterGroup } from '@/components/filter-group';
import {
    HeaderKvEditor,
    type KeyValueRow,
    pairsToRows,
    queryStringToRows,
    rowsToPairs,
    rowsToQueryString,
} from '@/components/header-kv-editor';
import {
    aiGenerateMock,
    breakpointsDelete,
    breakpointsList,
    breakpointsPaused,
    breakpointsResolve,
    breakpointsUpsert,
    mocksDelete,
    mocksList,
    mocksUpsert,
} from '@/lib/tauri';
import {
    formatScopeLabel,
    getTunnelScopeKey,
    pausedMatchesScope,
    ruleMatchesScope,
} from '@/lib/tunnel-scope';
import type {
    BreakpointRule,
    ManagedTunnelSnapshot,
    MockRule,
    PausedRequest,
    TunnelScopeContext,
} from '@/lib/types';

interface InterceptViewProps {
    pausedFromEvents: PausedRequest[];
    onPausedChanged: (paused: PausedRequest[]) => void;
    embedded?: boolean;
    tunnelScope?: TunnelScopeContext;
    tunnels?: ManagedTunnelSnapshot[];
    onOpenTunnelDetail?: (tunnelId: string) => void;
}

const RULE_METHOD_OPTIONS = [
    { value: 'ANY', label: 'ANY' },
    { value: 'GET', label: 'GET' },
    { value: 'POST', label: 'POST' },
    { value: 'PUT', label: 'PUT' },
    { value: 'PATCH', label: 'PATCH' },
    { value: 'DELETE', label: 'DELETE' },
    { value: 'OPTIONS', label: 'OPTIONS' },
];

const HTTP_METHOD_OPTIONS = RULE_METHOD_OPTIONS.filter((o) => o.value !== 'ANY');

const STATUS_PRESET_OPTIONS = [
    { value: '200', label: '200 OK' },
    { value: '201', label: '201 Created' },
    { value: '204', label: '204 No Content' },
    { value: '400', label: '400 Bad Request' },
    { value: '401', label: '401 Unauthorized' },
    { value: '403', label: '403 Forbidden' },
    { value: '404', label: '404 Not Found' },
    { value: '422', label: '422 Unprocessable' },
    { value: '429', label: '429 Too Many Requests' },
    { value: '500', label: '500 Server Error' },
    { value: '503', label: '503 Unavailable' },
];

const BODY_LANG_OPTIONS = [
    { value: 'json', label: 'JSON' },
    { value: 'html', label: 'HTML' },
    { value: 'xml', label: 'XML' },
    { value: 'text', label: 'Plain Text' },
];

export function InterceptView({
    pausedFromEvents,
    onPausedChanged,
    embedded = false,
    tunnelScope,
    tunnels = [],
    onOpenTunnelDetail,
}: InterceptViewProps) {
    const [tab, setTab] = useState<'breakpoints' | 'mocks'>('breakpoints');
    const [bpRules, setBpRules] = useState<BreakpointRule[]>([]);
    const [mockRules, setMockRules] = useState<MockRule[]>([]);
    const [busyAction, setBusyAction] = useState<string | null>(null);
    const [scopeFilter, setScopeFilter] = useState<string>('all'); // 'all' | 'global' | scopeKey
    const [showInheritedBp, setShowInheritedBp] = useState(false);
    const [showInheritedMocks, setShowInheritedMocks] = useState(false);

    // New Breakpoint form
    const [bpName, setBpName] = useState('');
    const [bpMethod, setBpMethod] = useState('ANY');
    const [bpPath, setBpPath] = useState('/webhooks/*');
    const [bpTargetScope, setBpTargetScope] = useState<string>('');

    // Active Paused Request Editor
    const [activePauseId, setActivePauseId] = useState<string | null>(null);
    const [editMethod, setEditMethod] = useState('POST');
    const [editPath, setEditPath] = useState('/');
    const [editQueryRows, setEditQueryRows] = useState<KeyValueRow[]>([]);
    const [editHeaderRows, setEditHeaderRows] = useState<KeyValueRow[]>([]);
    const [editBody, setEditBody] = useState('');
    const [editBodyLang, setEditBodyLang] = useState<CodeLanguage>('json');

    // Synthetic Mock Response (for paused request)
    const [mockStatus, setMockStatus] = useState('200');
    const [mockRespHeaderRows, setMockRespHeaderRows] = useState<KeyValueRow[]>([
        { id: 'mr-ct', enabled: true, key: 'Content-Type', value: 'application/json' },
    ]);
    const [mockBody, setMockBody] = useState('{\n  "ok": true\n}');
    const [mockBodyLang, setMockBodyLang] = useState<CodeLanguage>('json');

    // Mock Rule Editor (create or edit existing)
    const [editingMockId, setEditingMockId] = useState<string>('');
    const [mName, setMName] = useState('');
    const [mMethod, setMMethod] = useState('ANY');
    const [mPath, setMPath] = useState('/api/mock/*');
    const [mTargetScope, setMTargetScope] = useState<string>('');
    const [mStatus, setMStatus] = useState('200');
    const [mDelay, setMDelay] = useState('0');
    const [mHeaderRows, setMHeaderRows] = useState<KeyValueRow[]>([
        { id: 'm-ct', enabled: true, key: 'Content-Type', value: 'application/json' },
    ]);
    const [mBody, setMBody] = useState('{\n  "mocked": true,\n  "source": "telpora-desktop"\n}');
    const [mBodyLang, setMBodyLang] = useState<CodeLanguage>('json');
    const [aiMockPrompt, setAiMockPrompt] = useState('');

    // Confirmation modals
    const [confirmAbortOpen, setConfirmAbortOpen] = useState(false);
    const [confirmDeleteBp, setConfirmDeleteBp] = useState<BreakpointRule | null>(null);
    const [confirmDeleteMock, setConfirmDeleteMock] = useState<MockRule | null>(null);

    const loadAll = useCallback(async () => {
        const [b, p, m] = await Promise.all([breakpointsList(), breakpointsPaused(), mocksList()]);
        setBpRules(b);
        onPausedChanged(p);
        setMockRules(m);
    }, [onPausedChanged]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const httpTunnels = useMemo(
        () => tunnels.filter((t) => t.kind !== 'tcp' && t.kind !== 'cli-tcp' && !t.id.startsWith('cloud:')),
        [tunnels],
    );

    const targetScopeOptions = useMemo(() => {
        const opts = [{ value: '', label: 'Global (All Tunnels)' }];
        const seen = new Set<string>();
        for (const t of httpTunnels) {
            const sk = getTunnelScopeKey(t);
            if (!seen.has(sk)) {
                seen.add(sk);
                opts.push({ value: sk, label: t.name });
            }
        }
        return opts;
    }, [httpTunnels]);

    const visiblePaused = useMemo(() => {
        if (tunnelScope) {
            return pausedFromEvents.filter((p) => pausedMatchesScope(p, tunnelScope));
        }
        if (scopeFilter === 'all' || scopeFilter === 'global') return pausedFromEvents;
        const matchedTunnel = httpTunnels.find((t) => getTunnelScopeKey(t) === scopeFilter);
        return pausedFromEvents.filter((p) =>
            pausedMatchesScope(p, {
                scopeKey: scopeFilter,
                tunnelKeys: matchedTunnel?.tunnel_keys ?? [],
            }),
        );
    }, [httpTunnels, pausedFromEvents, scopeFilter, tunnelScope]);

    const { visibleBpRules, inheritedGlobalBpRules } = useMemo(() => {
        if (tunnelScope) {
            return {
                visibleBpRules: bpRules.filter((r) => ruleMatchesScope(r.tunnel_key, tunnelScope)),
                inheritedGlobalBpRules: bpRules.filter((r) => !r.tunnel_key),
            };
        }
        if (scopeFilter === 'global') {
            return { visibleBpRules: bpRules.filter((r) => !r.tunnel_key), inheritedGlobalBpRules: [] };
        }
        if (scopeFilter !== 'all') {
            const matchedTunnel = httpTunnels.find((t) => getTunnelScopeKey(t) === scopeFilter);
            return {
                visibleBpRules: bpRules.filter((r) =>
                    ruleMatchesScope(r.tunnel_key, {
                        scopeKey: scopeFilter,
                        tunnelKeys: matchedTunnel?.tunnel_keys ?? [],
                    }),
                ),
                inheritedGlobalBpRules: bpRules.filter((r) => !r.tunnel_key),
            };
        }
        return { visibleBpRules: bpRules, inheritedGlobalBpRules: [] };
    }, [bpRules, httpTunnels, scopeFilter, tunnelScope]);

    const { visibleMockRules, inheritedGlobalMockRules } = useMemo(() => {
        if (tunnelScope) {
            return {
                visibleMockRules: mockRules.filter((r) => ruleMatchesScope(r.tunnel_key, tunnelScope)),
                inheritedGlobalMockRules: mockRules.filter((r) => !r.tunnel_key),
            };
        }
        if (scopeFilter === 'global') {
            return { visibleMockRules: mockRules.filter((r) => !r.tunnel_key), inheritedGlobalMockRules: [] };
        }
        if (scopeFilter !== 'all') {
            const matchedTunnel = httpTunnels.find((t) => getTunnelScopeKey(t) === scopeFilter);
            return {
                visibleMockRules: mockRules.filter((r) =>
                    ruleMatchesScope(r.tunnel_key, {
                        scopeKey: scopeFilter,
                        tunnelKeys: matchedTunnel?.tunnel_keys ?? [],
                    }),
                ),
                inheritedGlobalMockRules: mockRules.filter((r) => !r.tunnel_key),
            };
        }
        return { visibleMockRules: mockRules, inheritedGlobalMockRules: [] };
    }, [httpTunnels, mockRules, scopeFilter, tunnelScope]);

    const selectedPause =
        visiblePaused.find((p) => p.id === activePauseId) ?? visiblePaused[0] ?? null;

    useEffect(() => {
        if (selectedPause) {
            setEditMethod(selectedPause.method);
            setEditPath(selectedPause.path);
            setEditQueryRows(queryStringToRows(selectedPause.query));
            setEditHeaderRows(pairsToRows(selectedPause.headers));
            setEditBody(selectedPause.body);
            const ct = selectedPause.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1];
            setEditBodyLang(detectCodeLanguage(ct, selectedPause.body));
        }
    }, [selectedPause?.id]);

    async function handleAddBreakpoint() {
        if (!bpPath.trim()) return;
        setBusyAction('add-bp');
        try {
            const resolvedScope = tunnelScope
                ? tunnelScope.scopeKey
                : bpTargetScope.trim() || (scopeFilter !== 'all' && scopeFilter !== 'global' ? scopeFilter : null);
            await breakpointsUpsert({
                id: '',
                name: bpName.trim() || `${bpMethod} ${bpPath}`,
                enabled: true,
                method: bpMethod === 'ANY' ? null : bpMethod,
                path_pattern: bpPath.trim(),
                tunnel_key: resolvedScope,
            });
            setBpName('');
            await loadAll();
            toast.success('Breakpoint rule added', { description: `${bpMethod} ${bpPath.trim()}` });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleToggleBreakpoint(rule: BreakpointRule, enabled: boolean) {
        await breakpointsUpsert({ ...rule, enabled });
        await loadAll();
        toast.info(enabled ? `Enabled "${rule.name}"` : `Disabled "${rule.name}"`, { duration: 2200 });
    }

    async function handleConfirmDeleteBreakpoint() {
        if (!confirmDeleteBp) return;
        setBusyAction('del-bp');
        try {
            await breakpointsDelete(confirmDeleteBp.id);
            const name = confirmDeleteBp.name;
            setConfirmDeleteBp(null);
            await loadAll();
            toast.success(`Deleted breakpoint "${name}"`);
        } finally {
            setBusyAction(null);
        }
    }

    async function handleResolveForward() {
        if (!selectedPause) return;
        setBusyAction('forward');
        try {
            const qStr = rowsToQueryString(editQueryRows);
            await breakpointsResolve(selectedPause.id, {
                action: 'forward',
                method: editMethod,
                path: editPath,
                query: qStr || null,
                headers: rowsToPairs(editHeaderRows),
                body: editBody,
            });
            await loadAll();
            toast.success('Forwarded mutated request to localhost');
        } finally {
            setBusyAction(null);
        }
    }

    async function handleResolveMock() {
        if (!selectedPause) return;
        setBusyAction('mock');
        try {
            const hdrs = rowsToPairs(mockRespHeaderRows);
            await breakpointsResolve(selectedPause.id, {
                action: 'mock_response',
                status: Number.parseInt(mockStatus, 10) || 200,
                headers: hdrs.length > 0 ? hdrs : [['content-type', 'application/json']],
                body: mockBody,
            });
            await loadAll();
            toast.success(`Returned synthetic HTTP ${mockStatus}`);
        } finally {
            setBusyAction(null);
        }
    }

    async function handleConfirmAbort() {
        if (!selectedPause) return;
        setBusyAction('abort');
        try {
            await breakpointsResolve(selectedPause.id, {
                action: 'abort',
                status: 502,
                message: 'Aborted by Telpora Desktop Breakpoint',
            });
            setConfirmAbortOpen(false);
            await loadAll();
            toast.warning('Aborted paused request with HTTP 502');
        } finally {
            setBusyAction(null);
        }
    }

    function resetMockForm() {
        setEditingMockId('');
        setMName('');
        setMMethod('ANY');
        setMPath('/api/mock/*');
        setMTargetScope('');
        setMStatus('200');
        setMDelay('0');
        setMHeaderRows([{ id: 'm-ct', enabled: true, key: 'Content-Type', value: 'application/json' }]);
        setMBody('{\n  "mocked": true,\n  "source": "telpora-desktop"\n}');
        setMBodyLang('json');
    }

    function startEditMock(rule: MockRule) {
        setEditingMockId(rule.id);
        setMName(rule.name);
        setMMethod(rule.method ?? 'ANY');
        setMPath(rule.path_pattern);
        setMTargetScope(rule.tunnel_key ?? '');
        setMStatus(String(rule.status));
        setMDelay(String(rule.delay_ms));
        setMHeaderRows(pairsToRows(rule.headers));
        setMBody(rule.body);
        const ct = rule.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1];
        setMBodyLang(detectCodeLanguage(ct, rule.body));
    }

    async function handleGenerateMockWithAi() {
        if (!aiMockPrompt.trim()) return;
        setBusyAction('ai-mock');
        try {
            const generated = await aiGenerateMock(aiMockPrompt.trim(), tunnelScope?.scopeKey ?? null);
            setMName(generated.name);
            setMMethod(generated.method ?? 'ANY');
            setMPath(generated.path_pattern);
            setMStatus(String(generated.status));
            setMDelay(String(generated.delay_ms));
            setMHeaderRows(pairsToRows(generated.headers));
            setMBody(generated.body);
            setAiMockPrompt('');
            toast.success('AI generated mock rule draft', {
                description: 'Review the fields below and click Add Mock Rule to save.',
            });
        } catch (err) {
            toast.error('AI mock generation failed', { description: String(err) });
        } finally {
            setBusyAction(null);
        }
    }

    async function handleSaveMock() {
        if (!mPath.trim()) return;
        setBusyAction('save-mock');
        try {
            const hdrs = rowsToPairs(mHeaderRows);
            const resolvedScope = tunnelScope
                ? tunnelScope.scopeKey
                : mTargetScope.trim() || (scopeFilter !== 'all' && scopeFilter !== 'global' ? scopeFilter : null);
            await mocksUpsert({
                id: editingMockId,
                name: mName.trim() || `${mMethod} ${mPath}`,
                enabled: true,
                method: mMethod === 'ANY' ? null : mMethod,
                path_pattern: mPath.trim(),
                tunnel_key: resolvedScope,
                status: Number.parseInt(mStatus, 10) || 200,
                headers: hdrs.length > 0 ? hdrs : [['content-type', 'application/json']],
                body: mBody,
                delay_ms: Number.parseInt(mDelay, 10) || 0,
            });
            const wasEditing = Boolean(editingMockId);
            resetMockForm();
            await loadAll();
            toast.success(wasEditing ? 'Mock rule updated' : 'Mock rule added');
        } finally {
            setBusyAction(null);
        }
    }

    async function handleToggleMock(rule: MockRule, enabled: boolean) {
        await mocksUpsert({ ...rule, enabled });
        await loadAll();
        toast.info(enabled ? `Enabled mock "${rule.name}"` : `Disabled mock "${rule.name}"`, { duration: 2200 });
    }

    async function handleConfirmDeleteMock() {
        if (!confirmDeleteMock) return;
        setBusyAction('del-mock');
        try {
            const name = confirmDeleteMock.name;
            await mocksDelete(confirmDeleteMock.id);
            if (editingMockId === confirmDeleteMock.id) resetMockForm();
            setConfirmDeleteMock(null);
            await loadAll();
            toast.success(`Deleted mock rule "${name}"`);
        } finally {
            setBusyAction(null);
        }
    }

    const pauseOptions = visiblePaused.map((p) => ({
        value: p.id,
        label: `${p.method} ${p.path}`,
        description: p.rule_name,
    }));

    const selectedScopeTunnel = useMemo(
        () => httpTunnels.find((t) => getTunnelScopeKey(t) === scopeFilter) ?? null,
        [httpTunnels, scopeFilter],
    );

    return (
        <div className={embedded ? 'h-full overflow-y-auto py-1 pr-1' : undefined}>
            {!embedded && (
                <PageHeader
                    title="Intercept"
                    description="Pause live requests with breakpoints or return custom mock responses locally."
                />
            )}

            {!embedded && (
                <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-card px-3.5 py-2.5">
                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                        Scope
                    </span>
                    <FilterGroup
                        ariaLabel="Filter rules by tunnel scope"
                        value={scopeFilter}
                        onValueChange={setScopeFilter}
                        items={[
                            { id: 'all', label: 'All Rules' },
                            { id: 'global', label: 'Global Only', icon: <Globe className="size-3" /> },
                            ...httpTunnels.map((t) => ({
                                id: getTunnelScopeKey(t),
                                label: t.name,
                            })),
                        ]}
                    />
                    {selectedScopeTunnel && onOpenTunnelDetail && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="ml-auto h-7 gap-1 px-2 text-xs text-primary"
                            onClick={() => onOpenTunnelDetail(selectedScopeTunnel.id)}
                        >
                            Open {selectedScopeTunnel.name} Workspace
                            <ArrowUpRight className="size-3.5" />
                        </Button>
                    )}
                </div>
            )}

            <UnderlineTabs
                className="mb-6"
                value={tab}
                onChange={setTab}
                tabs={[
                    {
                        key: 'breakpoints',
                        label: 'Breakpoints',
                        icon: <PauseCircle className="size-4" />,
                        count: visiblePaused.length > 0 ? visiblePaused.length : visibleBpRules.length,
                    },
                    {
                        key: 'mocks',
                        label: 'Mock Rules',
                        icon: <Wrench className="size-4" />,
                        count: visibleMockRules.length,
                    },
                ]}
            />

            {tab === 'breakpoints' && (
                <div className="space-y-5">
                    {/* Advanced Paused Request Inspector & Mutator */}
                    {selectedPause && (
                        <Card className="border-amber-500/40 ring-1 ring-amber-500/20">
                            <CardHeader className="flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Badge variant="warning">PAUSED MID-FLIGHT</Badge>
                                        <CardTitle className="truncate font-mono text-sm">
                                            {selectedPause.method} {selectedPause.path}
                                        </CardTitle>
                                    </div>
                                    <CardDescription className="truncate font-mono text-[11px]">
                                        Rule: {selectedPause.rule_name} · Tunnel:{' '}
                                        {formatScopeLabel(selectedPause.scope_key ?? selectedPause.tunnel_key, tunnels)}
                                    </CardDescription>
                                </div>
                                {visiblePaused.length > 1 && (
                                    <AppSelect
                                        size="sm"
                                        value={selectedPause.id}
                                        onValueChange={setActivePauseId}
                                        options={pauseOptions}
                                        className="w-64 font-mono"
                                        aria-label="Select paused request"
                                    />
                                )}
                            </CardHeader>

                            <CardContent>
                                <Tabs defaultValue="forward" className="space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <TabsList>
                                            <TabsTrigger value="forward">Mutate &amp; Forward</TabsTrigger>
                                            <TabsTrigger value="mock">Return Synthetic Mock</TabsTrigger>
                                        </TabsList>
                                        <Button
                                            variant="destructive"
                                            size="sm"
                                            disabled={busyAction !== null}
                                            onClick={() => setConfirmAbortOpen(true)}
                                        >
                                            <ShieldAlert className="size-3.5" /> Abort (502)
                                        </Button>
                                    </div>

                                    <TabsContent value="forward" className="space-y-3.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <AppSelect
                                                value={editMethod}
                                                onValueChange={setEditMethod}
                                                options={HTTP_METHOD_OPTIONS}
                                                className="w-28 font-mono"
                                                aria-label="Request method"
                                            />
                                            <Input
                                                value={editPath}
                                                onChange={(e) => setEditPath(e.target.value)}
                                                className="min-w-[200px] flex-1 font-mono text-xs"
                                                placeholder="/webhooks/stripe"
                                            />
                                        </div>

                                        <HeaderKvEditor
                                            mode="query"
                                            title="Query Parameters"
                                            rows={editQueryRows}
                                            onChange={setEditQueryRows}
                                        />

                                        <HeaderKvEditor
                                            mode="headers"
                                            title="Request Headers"
                                            rows={editHeaderRows}
                                            onChange={setEditHeaderRows}
                                        />

                                        <div className="space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                                    Request Body
                                                </span>
                                                <AppSelect
                                                    size="sm"
                                                    value={editBodyLang}
                                                    onValueChange={(v) => setEditBodyLang(v as CodeLanguage)}
                                                    options={BODY_LANG_OPTIONS}
                                                    className="w-28"
                                                    aria-label="Request body language"
                                                />
                                            </div>
                                            <CodeEditor
                                                value={editBody}
                                                onChange={setEditBody}
                                                language={editBodyLang}
                                                minHeight="160px"
                                                maxHeight="340px"
                                            />
                                        </div>

                                        <div className="flex justify-end border-t border-border/60 pt-3">
                                            <Button
                                                variant="default"
                                                size="default"
                                                disabled={busyAction !== null}
                                                onClick={() => void handleResolveForward()}
                                            >
                                                {busyAction === 'forward' ? (
                                                    <Loader2 className="size-4 animate-spin" />
                                                ) : (
                                                    <Play className="size-4" />
                                                )}
                                                {busyAction === 'forward' ? 'Forwarding…' : 'Forward to Localhost'}
                                            </Button>
                                        </div>
                                    </TabsContent>

                                    <TabsContent value="mock" className="space-y-3.5">
                                        <div className="flex flex-wrap items-center gap-2.5">
                                            <div className="w-48">
                                                <AppSelect
                                                    value={
                                                        STATUS_PRESET_OPTIONS.some((o) => o.value === mockStatus)
                                                            ? mockStatus
                                                            : '200'
                                                    }
                                                    onValueChange={setMockStatus}
                                                    options={STATUS_PRESET_OPTIONS}
                                                    aria-label="Response status preset"
                                                />
                                            </div>
                                            <Input
                                                type="number"
                                                value={mockStatus}
                                                onChange={(e) => setMockStatus(e.target.value)}
                                                className="w-24 font-mono text-xs"
                                                placeholder="200"
                                            />
                                            <div className="ml-auto w-28">
                                                <AppSelect
                                                    size="sm"
                                                    value={mockBodyLang}
                                                    onValueChange={(v) => setMockBodyLang(v as CodeLanguage)}
                                                    options={BODY_LANG_OPTIONS}
                                                    aria-label="Mock body language"
                                                />
                                            </div>
                                        </div>

                                        <HeaderKvEditor
                                            mode="headers"
                                            title="Synthetic Response Headers"
                                            rows={mockRespHeaderRows}
                                            onChange={setMockRespHeaderRows}
                                        />

                                        <CodeEditor
                                            label="Synthetic Response Body"
                                            value={mockBody}
                                            onChange={setMockBody}
                                            language={mockBodyLang}
                                            minHeight="150px"
                                            maxHeight="300px"
                                        />

                                        <div className="flex justify-end border-t border-border/60 pt-3">
                                            <Button
                                                variant="default"
                                                size="default"
                                                disabled={busyAction !== null}
                                                onClick={() => void handleResolveMock()}
                                            >
                                                {busyAction === 'mock' ? (
                                                    <Loader2 className="size-4 animate-spin" />
                                                ) : (
                                                    <Send className="size-4" />
                                                )}
                                                {busyAction === 'mock' ? 'Returning…' : `Return HTTP ${mockStatus}`}
                                            </Button>
                                        </div>
                                    </TabsContent>
                                </Tabs>
                            </CardContent>
                        </Card>
                    )}

                    {/* Create Breakpoint Rule */}
                    <Card>
                        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <CardTitle>
                                    {tunnelScope ? `${tunnelScope.label} Breakpoint Rules` : 'Breakpoint Rules'}
                                </CardTitle>
                                <CardDescription>
                                    {tunnelScope
                                        ? `Rules added here apply only to "${tunnelScope.label}" and automatically re-attach on restart.`
                                        : 'Matching inbound requests pause up to 120s for live inspection & mutation.'}
                                </CardDescription>
                            </div>
                            {tunnelScope && (
                                <Badge variant="secondary" className="font-mono text-[10px]">
                                    Scope: {tunnelScope.scopeKey}
                                </Badge>
                            )}
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <Input
                                    placeholder="Rule label (e.g. Stripe Checkout)"
                                    value={bpName}
                                    onChange={(e) => setBpName(e.target.value)}
                                    className="min-w-[160px] flex-1"
                                />
                                <AppSelect
                                    value={bpMethod}
                                    onValueChange={setBpMethod}
                                    options={RULE_METHOD_OPTIONS}
                                    className="w-28 font-mono"
                                    aria-label="Breakpoint HTTP method"
                                />
                                <Input
                                    placeholder="/webhooks/*"
                                    value={bpPath}
                                    onChange={(e) => setBpPath(e.target.value)}
                                    className="min-w-[160px] flex-1 font-mono"
                                />
                                {!tunnelScope && (
                                    <AppSelect
                                        value={bpTargetScope}
                                        onValueChange={setBpTargetScope}
                                        options={targetScopeOptions}
                                        className="w-44"
                                        aria-label="Breakpoint target tunnel scope"
                                    />
                                )}
                                <Button
                                    variant="default"
                                    size="default"
                                    disabled={busyAction === 'add-bp' || !bpPath.trim()}
                                    onClick={() => void handleAddBreakpoint()}
                                >
                                    {busyAction === 'add-bp' ? (
                                        <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                        <Plus className="size-4" />
                                    )}
                                    Add Rule
                                </Button>
                            </div>

                            {visibleBpRules.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    {tunnelScope
                                        ? `No tunnel-specific breakpoint rules for "${tunnelScope.label}".`
                                        : 'No breakpoint rules configured.'}
                                </p>
                            ) : (
                                <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                    {visibleBpRules.map((rule) => (
                                        <div
                                            key={rule.id}
                                            className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                                        >
                                            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                                                <Switch
                                                    checked={rule.enabled}
                                                    onCheckedChange={(checked) =>
                                                        void handleToggleBreakpoint(rule, checked)
                                                    }
                                                />
                                                <span className="truncate text-xs font-medium">{rule.name}</span>
                                                <Badge variant="outline" className="font-mono text-[10px]">
                                                    {rule.method ?? 'ANY'} {rule.path_pattern}
                                                </Badge>
                                                {!tunnelScope && (
                                                    <Badge
                                                        variant={rule.tunnel_key ? 'default' : 'secondary'}
                                                        className="text-[10px]"
                                                    >
                                                        {formatScopeLabel(rule.tunnel_key, tunnels)}
                                                    </Badge>
                                                )}
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Delete ${rule.name}`}
                                                onClick={() => setConfirmDeleteBp(rule)}
                                            >
                                                <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {inheritedGlobalBpRules.length > 0 && (
                                <div className="rounded-xl border border-dashed border-border/80 bg-muted/20">
                                    <button
                                        type="button"
                                        onClick={() => setShowInheritedBp((v) => !v)}
                                        className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                                    >
                                        <span className="flex items-center gap-1.5">
                                            {showInheritedBp ? (
                                                <ChevronDown className="size-3.5" />
                                            ) : (
                                                <ChevronRight className="size-3.5" />
                                            )}
                                            Inherited Global Breakpoints ({inheritedGlobalBpRules.length})
                                        </span>
                                        <span className="text-[10px] font-normal">
                                            Apply across all tunnels unless overridden
                                        </span>
                                    </button>
                                    {showInheritedBp && (
                                        <div className="divide-y divide-border/50 border-t border-border/60">
                                            {inheritedGlobalBpRules.map((rule) => (
                                                <div
                                                    key={rule.id}
                                                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2"
                                                >
                                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                                        <Switch
                                                            checked={rule.enabled}
                                                            onCheckedChange={(checked) =>
                                                                void handleToggleBreakpoint(rule, checked)
                                                            }
                                                        />
                                                        <span className="truncate text-xs text-foreground">
                                                            {rule.name}
                                                        </span>
                                                        <Badge variant="outline" className="font-mono text-[10px]">
                                                            {rule.method ?? 'ANY'} {rule.path_pattern}
                                                        </Badge>
                                                        <Badge variant="secondary" className="text-[10px]">
                                                            Global
                                                        </Badge>
                                                    </div>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon-sm"
                                                        aria-label={`Delete ${rule.name}`}
                                                        onClick={() => setConfirmDeleteBp(rule)}
                                                    >
                                                        <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            )}

            {tab === 'mocks' && (
                <div className="space-y-5">
                    <Card>
                        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <CardTitle>
                                    {editingMockId
                                        ? 'Edit Local Mock Rule'
                                        : tunnelScope
                                          ? `Create Mock Rule for ${tunnelScope.label}`
                                          : 'Create Local Mock Rule'}
                                </CardTitle>
                                <CardDescription>
                                    {tunnelScope
                                        ? `Short-circuit matching requests on "${tunnelScope.label}" before dialing localhost.`
                                        : 'Short-circuit matching requests before dialing localhost — ideal for testing webhook consumers even while your app is stopped.'}
                                </CardDescription>
                            </div>
                            <div className="flex items-center gap-2">
                                {tunnelScope && (
                                    <Badge variant="secondary" className="font-mono text-[10px]">
                                        Scope: {tunnelScope.scopeKey}
                                    </Badge>
                                )}
                                {editingMockId && (
                                    <Button variant="outline" size="sm" onClick={resetMockForm}>
                                        Cancel Edit
                                    </Button>
                                )}
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3.5">
                            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-muted/25 p-2">
                                <Sparkles className="ml-1 size-3.5 shrink-0 text-amber-500" />
                                <Input
                                    value={aiMockPrompt}
                                    onChange={(e) => setAiMockPrompt(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && aiMockPrompt.trim()) {
                                            e.preventDefault();
                                            void handleGenerateMockWithAi();
                                        }
                                    }}
                                    placeholder="Describe a mock with AI (e.g. 'Return 429 rate limit with Retry-After 30 on POST /api/orders/*')…"
                                    className="h-8 min-w-[200px] flex-1 border-0 bg-transparent text-xs shadow-none focus-visible:ring-0"
                                />
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    disabled={busyAction === 'ai-mock' || !aiMockPrompt.trim()}
                                    onClick={() => void handleGenerateMockWithAi()}
                                >
                                    {busyAction === 'ai-mock' ? (
                                        <Loader2 className="size-3.5 animate-spin" />
                                    ) : (
                                        <Sparkles className="size-3.5 text-amber-500" />
                                    )}
                                    Generate
                                </Button>
                            </div>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
                                <Input
                                    placeholder="Mock name"
                                    value={mName}
                                    onChange={(e) => setMName(e.target.value)}
                                    className="lg:col-span-3"
                                />
                                <div className="lg:col-span-2">
                                    <AppSelect
                                        value={mMethod}
                                        onValueChange={setMMethod}
                                        options={RULE_METHOD_OPTIONS}
                                        className="font-mono"
                                        aria-label="Mock rule method"
                                    />
                                </div>
                                <Input
                                    placeholder="/api/health*"
                                    value={mPath}
                                    onChange={(e) => setMPath(e.target.value)}
                                    className="font-mono lg:col-span-3"
                                />
                                <div className="lg:col-span-2">
                                    <AppSelect
                                        value={
                                            STATUS_PRESET_OPTIONS.some((o) => o.value === mStatus) ? mStatus : '200'
                                        }
                                        onValueChange={setMStatus}
                                        options={STATUS_PRESET_OPTIONS}
                                        aria-label="Mock status preset"
                                    />
                                </div>
                                <Input
                                    type="number"
                                    placeholder="Delay ms"
                                    value={mDelay}
                                    onChange={(e) => setMDelay(e.target.value)}
                                    className="font-mono lg:col-span-2"
                                    title="Simulated latency (ms)"
                                />
                            </div>

                            {!tunnelScope && (
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs text-muted-foreground">Target Tunnel:</span>
                                    <AppSelect
                                        size="sm"
                                        value={mTargetScope}
                                        onValueChange={setMTargetScope}
                                        options={targetScopeOptions}
                                        className="w-56"
                                        aria-label="Mock rule target tunnel scope"
                                    />
                                </div>
                            )}

                            <HeaderKvEditor
                                mode="headers"
                                title="Mock Response Headers"
                                rows={mHeaderRows}
                                onChange={setMHeaderRows}
                            />

                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                                        Mock Response Body
                                    </span>
                                    <AppSelect
                                        size="sm"
                                        value={mBodyLang}
                                        onValueChange={(v) => setMBodyLang(v as CodeLanguage)}
                                        options={BODY_LANG_OPTIONS}
                                        className="w-28"
                                        aria-label="Mock body syntax mode"
                                    />
                                </div>
                                <CodeEditor
                                    value={mBody}
                                    onChange={setMBody}
                                    language={mBodyLang}
                                    minHeight="140px"
                                    maxHeight="280px"
                                    placeholder='{"status":"ok"}'
                                />
                            </div>

                            <div className="flex justify-end">
                                <Button
                                    variant="default"
                                    size="default"
                                    disabled={busyAction === 'save-mock' || !mPath.trim()}
                                    onClick={() => void handleSaveMock()}
                                >
                                    {busyAction === 'save-mock' ? (
                                        <Loader2 className="size-4 animate-spin" />
                                    ) : (
                                        <Plus className="size-4" />
                                    )}
                                    {editingMockId ? 'Update Mock Rule' : 'Add Mock Rule'}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle>
                                {tunnelScope
                                    ? `${tunnelScope.label} Mock Rules (${visibleMockRules.length})`
                                    : `Configured Mock Rules (${visibleMockRules.length})`}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3 p-4">
                            {visibleMockRules.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    {tunnelScope
                                        ? `No tunnel-specific mock rules for "${tunnelScope.label}".`
                                        : 'No local mock rules defined.'}
                                </p>
                            ) : (
                                <div className="divide-y divide-border/60 rounded-xl border border-border/70">
                                    {visibleMockRules.map((rule) => (
                                        <div
                                            key={rule.id}
                                            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                                        >
                                            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                                                <Switch
                                                    checked={rule.enabled}
                                                    onCheckedChange={(checked) =>
                                                        void handleToggleMock(rule, checked)
                                                    }
                                                />
                                                <span className="truncate text-xs font-medium">{rule.name}</span>
                                                <Badge variant="outline" className="font-mono text-[10px]">
                                                    {rule.method ?? 'ANY'} {rule.path_pattern}
                                                </Badge>
                                                <Badge
                                                    variant={
                                                        rule.status >= 500
                                                            ? 'destructive'
                                                            : rule.status >= 400
                                                              ? 'warning'
                                                              : 'success'
                                                    }
                                                    className="font-mono text-[10px]"
                                                >
                                                    HTTP {rule.status}
                                                </Badge>
                                                {!tunnelScope && (
                                                    <Badge
                                                        variant={rule.tunnel_key ? 'default' : 'secondary'}
                                                        className="text-[10px]"
                                                    >
                                                        {formatScopeLabel(rule.tunnel_key, tunnels)}
                                                    </Badge>
                                                )}
                                                {rule.delay_ms > 0 && (
                                                    <span className="font-mono text-[10px] text-muted-foreground">
                                                        +{rule.delay_ms}ms
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={`Edit ${rule.name}`}
                                                    onClick={() => startEditMock(rule)}
                                                >
                                                    <Edit3 className="size-3.5 text-muted-foreground" />
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label={`Delete ${rule.name}`}
                                                    onClick={() => setConfirmDeleteMock(rule)}
                                                >
                                                    <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {inheritedGlobalMockRules.length > 0 && (
                                <div className="rounded-xl border border-dashed border-border/80 bg-muted/20">
                                    <button
                                        type="button"
                                        onClick={() => setShowInheritedMocks((v) => !v)}
                                        className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                                    >
                                        <span className="flex items-center gap-1.5">
                                            {showInheritedMocks ? (
                                                <ChevronDown className="size-3.5" />
                                            ) : (
                                                <ChevronRight className="size-3.5" />
                                            )}
                                            Inherited Global Mocks ({inheritedGlobalMockRules.length})
                                        </span>
                                        <span className="text-[10px] font-normal">
                                            Tunnel-specific mocks override matching global rules
                                        </span>
                                    </button>
                                    {showInheritedMocks && (
                                        <div className="divide-y divide-border/50 border-t border-border/60">
                                            {inheritedGlobalMockRules.map((rule) => (
                                                <div
                                                    key={rule.id}
                                                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2"
                                                >
                                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                                        <Switch
                                                            checked={rule.enabled}
                                                            onCheckedChange={(checked) =>
                                                                void handleToggleMock(rule, checked)
                                                            }
                                                        />
                                                        <span className="truncate text-xs text-foreground">
                                                            {rule.name}
                                                        </span>
                                                        <Badge variant="outline" className="font-mono text-[10px]">
                                                            {rule.method ?? 'ANY'} {rule.path_pattern}
                                                        </Badge>
                                                        <Badge variant="secondary" className="font-mono text-[10px]">
                                                            HTTP {rule.status}
                                                        </Badge>
                                                        <Badge variant="secondary" className="text-[10px]">
                                                            Global
                                                        </Badge>
                                                    </div>
                                                    <div className="flex items-center gap-1">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            aria-label={`Edit ${rule.name}`}
                                                            onClick={() => startEditMock(rule)}
                                                        >
                                                            <Edit3 className="size-3.5 text-muted-foreground" />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            aria-label={`Delete ${rule.name}`}
                                                            onClick={() => setConfirmDeleteMock(rule)}
                                                        >
                                                            <Trash2 className="size-3.5 text-muted-foreground hover:text-destructive" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            )}

            <ConfirmDialog
                open={confirmAbortOpen}
                onOpenChange={setConfirmAbortOpen}
                title="Abort paused request with HTTP 502?"
                description="The waiting client will immediately receive a 502 Bad Gateway error and this request will not reach your local server."
                detail={
                    selectedPause && (
                        <span className="block truncate font-mono text-[11px]">
                            {selectedPause.method} {selectedPause.path}
                        </span>
                    )
                }
                confirmLabel="Abort Request"
                busy={busyAction === 'abort'}
                onConfirm={handleConfirmAbort}
            />

            <ConfirmDialog
                open={Boolean(confirmDeleteBp)}
                onOpenChange={(open) => !open && setConfirmDeleteBp(null)}
                title="Delete breakpoint rule?"
                description="Future matching requests will pass straight through to localhost without pausing."
                detail={
                    confirmDeleteBp && (
                        <span className="block truncate font-mono text-[11px]">
                            {confirmDeleteBp.name} ({confirmDeleteBp.method ?? 'ANY'} {confirmDeleteBp.path_pattern})
                        </span>
                    )
                }
                confirmLabel="Delete Rule"
                busy={busyAction === 'del-bp'}
                onConfirm={handleConfirmDeleteBreakpoint}
            />

            <ConfirmDialog
                open={Boolean(confirmDeleteMock)}
                onOpenChange={(open) => !open && setConfirmDeleteMock(null)}
                title="Delete mock rule?"
                description="Requests matching this path will no longer receive a synthetic local response."
                detail={
                    confirmDeleteMock && (
                        <span className="block truncate font-mono text-[11px]">
                            {confirmDeleteMock.name} ({confirmDeleteMock.method ?? 'ANY'}{' '}
                            {confirmDeleteMock.path_pattern})
                        </span>
                    )
                }
                confirmLabel="Delete Mock"
                busy={busyAction === 'del-mock'}
                onConfirm={handleConfirmDeleteMock}
            />
        </div>
    );
}
