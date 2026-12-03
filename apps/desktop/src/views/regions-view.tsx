import { Check, Globe, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@telpora/ui/badge';
import { Button } from '@telpora/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@telpora/ui/card';
import { PageHeader } from '@telpora/ui/page-header';
import { regionsProbe, settingsSave } from '@/lib/tauri';
import type { ProbedRegionsPayload } from '@/lib/types';

interface RegionsViewProps {
    selectedRegion: string;
    onRegionChanged: (region: string) => void;
}

export function RegionsView({ selectedRegion, onRegionChanged }: RegionsViewProps) {
    const [data, setData] = useState<ProbedRegionsPayload | null>(null);
    const [probing, setProbing] = useState(false);
    const [savingRegion, setSavingRegion] = useState<string | null>(null);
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
        setSavingRegion(region);
        try {
            await settingsSave({ default_region: region });
            onRegionChanged(region);
            toast.success(
                region === 'auto'
                    ? 'Default region set to Auto'
                    : `Default region set to ${region}`,
            );
        } catch (err) {
            setError(String(err));
            toast.error('Failed to update default region', { description: String(err) });
        } finally {
            setSavingRegion(null);
        }
    }

    const maxRtt = Math.max(100, ...(data?.regions.map((r) => r.rtt_ms ?? 0) ?? [100]));

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                className="mb-0"
                title="Regions"
                description="Concurrently probes healthy Telpora edge nodes so you can choose a default region or stay on Auto."
                actions={
                    <Button
                        variant="outline"
                        size="icon"
                        disabled={probing}
                        aria-label="Refresh latency probes"
                        onClick={() => void probe()}
                    >
                        <RefreshCw className={`size-4 ${probing ? 'animate-spin' : ''}`} />
                    </Button>
                }
            />

            {error && (
                <div className="rounded-2xl bg-destructive/12 px-4 py-3 text-xs font-medium text-destructive">
                    {error}
                </div>
            )}

            <Card
                className={
                    selectedRegion === 'auto' ? 'ring-1 ring-success-solid/40' : undefined
                }
            >
                <CardContent className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div className="flex min-w-0 flex-1 items-center gap-4">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-success">
                            <Sparkles className="size-[18px]" />
                        </div>
                        <div className="min-w-0 space-y-1">
                            <p className="text-sm font-semibold leading-snug text-foreground">
                                Auto (Lowest-Latency Healthy Edge)
                            </p>
                            <p className="text-xs leading-relaxed text-muted-foreground">
                                Automatically selects the fastest reachable region whenever a tunnel starts.
                            </p>
                        </div>
                    </div>
                    <Button
                        variant={selectedRegion === 'auto' ? 'default' : 'outline'}
                        size="sm"
                        className="shrink-0"
                        disabled={savingRegion !== null}
                        onClick={() => void selectRegion('auto')}
                    >
                        {savingRegion === 'auto' ? (
                            <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                            selectedRegion === 'auto' && <Check className="size-3.5" />
                        )}
                        {selectedRegion === 'auto' ? 'Default' : 'Use Auto'}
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
                <CardContent className="divide-y divide-border/60 p-0">
                    {!data || data.regions.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-10 text-xs text-muted-foreground">
                            <Globe className="size-6 opacity-50" />
                            <span>{probing ? 'Probing regions…' : 'No edge regions discovered yet.'}</span>
                        </div>
                    ) : (
                        data.regions.map((item) => {
                            const isDefault = selectedRegion === item.info.id;
                            const pct =
                                item.rtt_ms != null ? Math.min(100, Math.round((item.rtt_ms / maxRtt) * 100)) : 100;
                            return (
                                <div
                                    key={item.info.id}
                                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                                >
                                    <div className="min-w-0 flex-1 space-y-1.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-xs font-semibold">{item.info.label}</span>
                                            <Badge variant="outline" className="font-mono text-[10px]">
                                                {item.info.id}
                                            </Badge>
                                            <span className="text-[11px] text-muted-foreground tabular-nums">
                                                {item.info.healthy_nodes} nodes · {item.info.active_tunnels} active
                                                tunnels
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2.5">
                                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                                <div
                                                    className={`h-full rounded-full ${
                                                        item.rtt_ms == null
                                                            ? 'bg-destructive'
                                                            : item.rtt_ms < 50
                                                              ? 'bg-success-solid'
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
                                        variant={isDefault ? 'default' : 'outline'}
                                        size="sm"
                                        className="shrink-0"
                                        disabled={savingRegion !== null}
                                        onClick={() => void selectRegion(item.info.id)}
                                    >
                                        {savingRegion === item.info.id ? (
                                            <Loader2 className="size-3.5 animate-spin" />
                                        ) : (
                                            isDefault && <Check className="size-3.5" />
                                        )}
                                        {isDefault ? 'Default' : 'Set Default'}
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
