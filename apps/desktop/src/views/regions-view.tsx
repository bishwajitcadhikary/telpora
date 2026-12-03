import { Check, Globe, RefreshCw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { regionsProbe, settingsSave } from '@/lib/tauri';
import type { ProbedRegionsPayload } from '@/lib/types';

interface RegionsViewProps {
    selectedRegion: string;
    onRegionChanged: (region: string) => void;
}

export function RegionsView({ selectedRegion, onRegionChanged }: RegionsViewProps) {
    const [data, setData] = useState<ProbedRegionsPayload | null>(null);
    const [probing, setProbing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const probe = useCallback(async () => {
        setProbing(true);
        setError(null);
        try {
            const res = await regionsProbe();
            setData(res);
        } catch (err) {
            setError(String(err));
        } finally {
            setProbing(false);
        }
    }, []);

    useEffect(() => {
        void probe();
    }, [probe]);

    async function selectRegion(region: string) {
        await settingsSave({ default_region: region });
        onRegionChanged(region);
    }

    const maxRtt = Math.max(100, ...(data?.regions.map((r) => r.rtt_ms ?? 0) ?? [100]));

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-base font-semibold tracking-tight">Regions &amp; Edge Latency</h1>
                    <p className="text-xs text-muted-foreground">
                        Concurrently probes all healthy Telpora edge nodes and lets you pin a region or stay on Auto (Fastest).
                    </p>
                </div>
                <Button variant="outline" size="sm" disabled={probing} onClick={() => void probe()}>
                    <RefreshCw className={`size-3.5 ${probing ? 'animate-spin' : ''}`} /> Refresh Probes
                </Button>
            </div>

            {error && <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">{error}</div>}

            <Card
                className={selectedRegion === 'auto' ? 'border-accent/60 bg-accent/5' : ''}
            >
                <CardContent className="flex items-center justify-between py-3.5">
                    <div className="flex items-center gap-3">
                        <div className="flex size-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
                            <Sparkles className="size-4" />
                        </div>
                        <div>
                            <p className="text-xs font-semibold">Auto (Lowest-Latency Healthy Edge)</p>
                            <p className="text-[11px] text-muted-foreground">
                                Automatically selects the fastest reachable region whenever a tunnel starts.
                            </p>
                        </div>
                    </div>
                    <Button
                        variant={selectedRegion === 'auto' ? 'accent' : 'outline'}
                        size="sm"
                        onClick={() => void selectRegion('auto')}
                    >
                        {selectedRegion === 'auto' && <Check className="size-3.5" />}
                        {selectedRegion === 'auto' ? 'Selected' : 'Use Auto'}
                    </Button>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <div>
                        <CardTitle>Edge Regions</CardTitle>
                        <CardDescription>Live round-trip probe times from your current network.</CardDescription>
                    </div>
                </CardHeader>
                <CardContent className="divide-y divide-border p-0">
                    {!data || data.regions.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-10 text-xs text-muted-foreground">
                            <Globe className="size-6 opacity-50" />
                            <span>{probing ? 'Probing regions…' : 'No edge regions discovered yet.'}</span>
                        </div>
                    ) : (
                        data.regions.map((item) => {
                            const pinned = selectedRegion === item.info.id;
                            const pct = item.rtt_ms != null ? Math.min(100, Math.round((item.rtt_ms / maxRtt) * 100)) : 100;
                            return (
                                <div key={item.info.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-semibold">{item.info.label}</span>
                                            <Badge variant="outline" className="font-mono text-[10px]">
                                                {item.info.id}
                                            </Badge>
                                            <span className="text-[11px] text-muted-foreground tabular-nums">
                                                {item.info.healthy_nodes} nodes · {item.info.active_tunnels} active tunnels
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2.5">
                                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                                <div
                                                    className={`h-full rounded-full ${
                                                        item.rtt_ms == null
                                                            ? 'bg-destructive'
                                                            : item.rtt_ms < 50
                                                              ? 'bg-accent'
                                                              : item.rtt_ms < 120
                                                                ? 'bg-amber-500'
                                                                : 'bg-destructive'
                                                    }`}
                                                    style={{ width: `${Math.max(8, pct)}%` }}
                                                />
                                            </div>
                                            <span className="w-16 text-right font-mono text-xs font-semibold tabular-nums">
                                                {item.rtt_ms != null ? `${item.rtt_ms} ms` : 'timeout'}
                                            </span>
                                        </div>
                                    </div>
                                    <Button
                                        variant={pinned ? 'accent' : 'outline'}
                                        size="xs"
                                        onClick={() => void selectRegion(item.info.id)}
                                    >
                                        {pinned ? 'Pinned' : 'Pin Region'}
                                    </Button>
                                </div>
                            );
                        })
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
