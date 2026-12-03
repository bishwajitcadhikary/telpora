import { PauseCircle, Play, Plus, Send, ShieldAlert, Trash2, Wrench } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { Input, Select, Textarea } from '@telpora/ui/input';
import { Switch } from '@telpora/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@telpora/ui/tabs';
import {
    breakpointsDelete,
    breakpointsList,
    breakpointsPaused,
    breakpointsResolve,
    breakpointsUpsert,
    mocksDelete,
    mocksList,
    mocksUpsert,
} from '@/lib/tauri';
import type { BreakpointRule, MockRule, PausedRequest } from '@/lib/types';

interface InterceptViewProps {
    pausedFromEvents: PausedRequest[];
    onPausedChanged: (paused: PausedRequest[]) => void;
}

export function InterceptView({ pausedFromEvents, onPausedChanged }: InterceptViewProps) {
    const [bpRules, setBpRules] = useState<BreakpointRule[]>([]);
    const [mockRules, setMockRules] = useState<MockRule[]>([]);

    // New Breakpoint form
    const [bpName, setBpName] = useState('');
    const [bpMethod, setBpMethod] = useState('ANY');
    const [bpPath, setBpPath] = useState('/webhooks/*');

    // Active Paused Request Editor
    const [activePauseId, setActivePauseId] = useState<string | null>(null);
    const [editMethod, setEditMethod] = useState('POST');
    const [editPath, setEditPath] = useState('/');
    const [editHeaders, setEditHeaders] = useState('');
    const [editBody, setEditBody] = useState('');
    const [mockStatus, setMockStatus] = useState('200');
    const [mockBody, setMockBody] = useState('{"ok":true}');

    // New Mock Rule form
    const [mName, setMName] = useState('');
    const [mMethod, setMMethod] = useState('ANY');
    const [mPath, setMPath] = useState('/api/mock/*');
    const [mStatus, setMStatus] = useState('200');
    const [mDelay, setMDelay] = useState('0');
    const [mBody, setMBody] = useState('{"mocked":true,"source":"telpora-desktop"}');

    const loadAll = useCallback(async () => {
        const [b, p, m] = await Promise.all([breakpointsList(), breakpointsPaused(), mocksList()]);
        setBpRules(b);
        onPausedChanged(p);
        setMockRules(m);
    }, [onPausedChanged]);

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const selectedPause =
        pausedFromEvents.find((p) => p.id === activePauseId) ?? pausedFromEvents[0] ?? null;

    useEffect(() => {
        if (selectedPause) {
            setEditMethod(selectedPause.method);
            setEditPath(selectedPause.path);
            setEditHeaders(selectedPause.headers.map(([k, v]) => `${k}: ${v}`).join('\n'));
            setEditBody(selectedPause.body);
        }
    }, [selectedPause?.id]);

    async function handleAddBreakpoint() {
        if (!bpPath.trim()) return;
        await breakpointsUpsert({
            id: '',
            name: bpName.trim() || `${bpMethod} ${bpPath}`,
            enabled: true,
            method: bpMethod === 'ANY' ? null : bpMethod,
            path_pattern: bpPath.trim(),
            tunnel_key: null,
        });
        setBpName('');
        await loadAll();
    }

    async function handleToggleBreakpoint(rule: BreakpointRule, enabled: boolean) {
        await breakpointsUpsert({ ...rule, enabled });
        await loadAll();
    }

    async function handleDeleteBreakpoint(id: string) {
        await breakpointsDelete(id);
        await loadAll();
    }

    function parseHeaderLines(raw: string): [string, string][] {
        return raw
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l) => {
                const idx = l.indexOf(':');
                return idx < 0 ? [l, ''] : [l.slice(0, idx).trim(), l.slice(idx + 1).trim()];
            });
    }

    async function handleResolveForward() {
        if (!selectedPause) return;
        await breakpointsResolve(selectedPause.id, {
            action: 'forward',
            method: editMethod,
            path: editPath,
            query: selectedPause.query,
            headers: parseHeaderLines(editHeaders),
            body: editBody,
        });
        await loadAll();
    }

    async function handleResolveMock() {
        if (!selectedPause) return;
        await breakpointsResolve(selectedPause.id, {
            action: 'mock_response',
            status: Number.parseInt(mockStatus, 10) || 200,
            headers: [['content-type', 'application/json']],
            body: mockBody,
        });
        await loadAll();
    }

    async function handleResolveAbort() {
        if (!selectedPause) return;
        await breakpointsResolve(selectedPause.id, {
            action: 'abort',
            status: 502,
            message: 'Aborted by Telpora Desktop Breakpoint',
        });
        await loadAll();
    }

    async function handleAddMock() {
        if (!mPath.trim()) return;
        await mocksUpsert({
            id: '',
            name: mName.trim() || `${mMethod} ${mPath}`,
            enabled: true,
            method: mMethod === 'ANY' ? null : mMethod,
            path_pattern: mPath.trim(),
            tunnel_key: null,
            status: Number.parseInt(mStatus, 10) || 200,
            headers: [['content-type', 'application/json']],
            body: mBody,
            delay_ms: Number.parseInt(mDelay, 10) || 0,
        });
        setMName('');
        await loadAll();
    }

    async function handleToggleMock(rule: MockRule, enabled: boolean) {
        await mocksUpsert({ ...rule, enabled });
        await loadAll();
    }

    async function handleDeleteMock(id: string) {
        await mocksDelete(id);
        await loadAll();
    }

    return (
        <div className="space-y-4">
            <div>
                <h1 className="text-base font-semibold tracking-tight">Breakpoints &amp; Local Mocks</h1>
                <p className="text-xs text-muted-foreground">
                    Pause live inbound HTTP requests mid-flight to inspect or mutate payloads, or synthesize mock responses without running localhost.
                </p>
            </div>

            <Tabs defaultValue="breakpoints">
                <TabsList>
                    <TabsTrigger value="breakpoints">
                        <PauseCircle className="size-3.5" />
                        Live Breakpoints ({bpRules.length})
                        {pausedFromEvents.length > 0 && (
                            <Badge variant="warning" className="ml-1 px-1.5 py-0 text-[10px]">
                                {pausedFromEvents.length} paused
                            </Badge>
                        )}
                    </TabsTrigger>
                    <TabsTrigger value="mocks">
                        <Wrench className="size-3.5" /> Local Mock Rules ({mockRules.length})
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="breakpoints" className="mt-3 space-y-4">
                    {/* Paused Queue */}
                    {selectedPause && (
                        <Card className="border-amber-500/40">
                            <CardHeader>
                                <div className="flex items-center gap-2">
                                    <Badge variant="warning">PAUSED MID-FLIGHT</Badge>
                                    <CardTitle className="font-mono">
                                        {selectedPause.method} {selectedPause.path}
                                    </CardTitle>
                                    <span className="text-[11px] text-muted-foreground">
                                        Rule: {selectedPause.rule_name}
                                    </span>
                                </div>
                                {pausedFromEvents.length > 1 && (
                                    <Select
                                        value={selectedPause.id}
                                        onChange={(e) => setActivePauseId(e.target.value)}
                                        className="font-mono"
                                    >
                                        {pausedFromEvents.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.method} {p.path}
                                            </option>
                                        ))}
                                    </Select>
                                )}
                            </CardHeader>
                            <CardContent className="space-y-3">
                                <div className="grid grid-cols-12 gap-2">
                                    <Select value={editMethod} onChange={(e) => setEditMethod(e.target.value)} className="col-span-2 font-mono">
                                        <option value="GET">GET</option>
                                        <option value="POST">POST</option>
                                        <option value="PUT">PUT</option>
                                        <option value="PATCH">PATCH</option>
                                        <option value="DELETE">DELETE</option>
                                    </Select>
                                    <Input
                                        value={editPath}
                                        onChange={(e) => setEditPath(e.target.value)}
                                        className="col-span-10 font-mono"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <label className="space-y-1">
                                        <span className="text-[11px] text-muted-foreground">Request Headers</span>
                                        <Textarea
                                            rows={5}
                                            value={editHeaders}
                                            onChange={(e) => setEditHeaders(e.target.value)}
                                            className="font-mono text-[11px]"
                                        />
                                    </label>
                                    <label className="space-y-1">
                                        <span className="text-[11px] text-muted-foreground">Request Body</span>
                                        <Textarea
                                            rows={5}
                                            value={editBody}
                                            onChange={(e) => setEditBody(e.target.value)}
                                            className="font-mono text-[11px]"
                                        />
                                    </label>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                                    <div className="flex items-center gap-2">
                                        <Input
                                            value={mockStatus}
                                            onChange={(e) => setMockStatus(e.target.value)}
                                            className="w-16 font-mono"
                                            title="Mock status"
                                        />
                                        <Input
                                            value={mockBody}
                                            onChange={(e) => setMockBody(e.target.value)}
                                            className="w-60 font-mono"
                                            placeholder="Synthetic response body"
                                        />
                                        <Button variant="outline" size="sm" onClick={() => void handleResolveMock()}>
                                            <Send className="size-3.5" /> Return Mock
                                        </Button>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button variant="destructive" size="sm" onClick={() => void handleResolveAbort()}>
                                            <ShieldAlert className="size-3.5" /> Abort (502)
                                        </Button>
                                        <Button variant="accent" size="sm" onClick={() => void handleResolveForward()}>
                                            <Play className="size-3.5" /> Forward to Localhost
                                        </Button>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {/* Create Breakpoint Rule */}
                    <Card>
                        <CardHeader>
                            <CardTitle>Breakpoint Rules</CardTitle>
                            <CardDescription>Matching inbound requests pause up to 120s for live inspection &amp; mutation.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="grid grid-cols-12 gap-2">
                                <Input
                                    placeholder="Rule label (e.g. Stripe Checkout)"
                                    value={bpName}
                                    onChange={(e) => setBpName(e.target.value)}
                                    className="col-span-4"
                                />
                                <Select value={bpMethod} onChange={(e) => setBpMethod(e.target.value)} className="col-span-2 font-mono">
                                    <option value="ANY">ANY</option>
                                    <option value="POST">POST</option>
                                    <option value="GET">GET</option>
                                    <option value="PUT">PUT</option>
                                    <option value="PATCH">PATCH</option>
                                    <option value="DELETE">DELETE</option>
                                </Select>
                                <Input
                                    placeholder="/webhooks/*"
                                    value={bpPath}
                                    onChange={(e) => setBpPath(e.target.value)}
                                    className="col-span-4 font-mono"
                                />
                                <Button variant="accent" className="col-span-2" onClick={() => void handleAddBreakpoint()}>
                                    <Plus className="size-3.5" /> Add Rule
                                </Button>
                            </div>

                            {bpRules.length === 0 ? (
                                <p className="py-4 text-center text-xs text-muted-foreground">No breakpoint rules configured.</p>
                            ) : (
                                <div className="divide-y divide-border rounded-md border border-border">
                                    {bpRules.map((rule) => (
                                        <div key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                                            <div className="flex items-center gap-2.5">
                                                <Switch
                                                    checked={rule.enabled}
                                                    onCheckedChange={(checked) => void handleToggleBreakpoint(rule, checked)}
                                                />
                                                <span className="text-xs font-medium">{rule.name}</span>
                                                <Badge variant="outline" className="font-mono text-[10px]">
                                                    {rule.method ?? 'ANY'} {rule.path_pattern}
                                                </Badge>
                                            </div>
                                            <Button variant="ghost" size="icon" onClick={() => void handleDeleteBreakpoint(rule.id)}>
                                                <Trash2 className="size-3.5 text-muted-foreground" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                <TabsContent value="mocks" className="mt-3">
                    <Card>
                        <CardHeader>
                            <div>
                                <CardTitle>Local Mock Rules</CardTitle>
                                <CardDescription>
                                    Short-circuit matching requests before dialing localhost — ideal for testing webhook consumers even while your app is stopped.
                                </CardDescription>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="grid grid-cols-12 gap-2">
                                <Input placeholder="Mock name" value={mName} onChange={(e) => setMName(e.target.value)} className="col-span-3" />
                                <Select value={mMethod} onChange={(e) => setMMethod(e.target.value)} className="col-span-2 font-mono">
                                    <option value="ANY">ANY</option>
                                    <option value="GET">GET</option>
                                    <option value="POST">POST</option>
                                    <option value="PUT">PUT</option>
                                    <option value="DELETE">DELETE</option>
                                </Select>
                                <Input placeholder="/api/health*" value={mPath} onChange={(e) => setMPath(e.target.value)} className="col-span-3 font-mono" />
                                <Input placeholder="Status 200" value={mStatus} onChange={(e) => setMStatus(e.target.value)} className="col-span-2 font-mono" />
                                <Input placeholder="Delay ms" value={mDelay} onChange={(e) => setMDelay(e.target.value)} className="col-span-2 font-mono" />
                            </div>
                            <div className="flex gap-2">
                                <Textarea
                                    rows={3}
                                    value={mBody}
                                    onChange={(e) => setMBody(e.target.value)}
                                    className="flex-1 font-mono text-[11px]"
                                    placeholder='{"status":"ok"}'
                                />
                                <Button variant="accent" className="self-end" onClick={() => void handleAddMock()}>
                                    <Plus className="size-3.5" /> Add Mock
                                </Button>
                            </div>

                            {mockRules.length === 0 ? (
                                <p className="py-4 text-center text-xs text-muted-foreground">No local mock rules defined.</p>
                            ) : (
                                <div className="divide-y divide-border rounded-md border border-border">
                                    {mockRules.map((rule) => (
                                        <div key={rule.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                                            <div className="flex min-w-0 items-center gap-2.5">
                                                <Switch
                                                    checked={rule.enabled}
                                                    onCheckedChange={(checked) => void handleToggleMock(rule, checked)}
                                                />
                                                <span className="truncate text-xs font-medium">{rule.name}</span>
                                                <Badge variant="outline" className="font-mono text-[10px]">
                                                    {rule.method ?? 'ANY'} {rule.path_pattern}
                                                </Badge>
                                                <Badge variant="success" className="font-mono text-[10px]">
                                                    HTTP {rule.status}
                                                </Badge>
                                                {rule.delay_ms > 0 && (
                                                    <span className="font-mono text-[10px] text-muted-foreground">{rule.delay_ms}ms</span>
                                                )}
                                            </div>
                                            <Button variant="ghost" size="icon" onClick={() => void handleDeleteMock(rule.id)}>
                                                <Trash2 className="size-3.5 text-muted-foreground" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    );
}
