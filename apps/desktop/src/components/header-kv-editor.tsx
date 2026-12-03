import { Code2, Plus, Table2, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@telpora/ui/button';
import { Input } from '@telpora/ui/input';
import { cn } from '@telpora/ui/cn';
import { CodeEditor } from '@/components/code-editor';

export interface KeyValueRow {
    id: string;
    enabled: boolean;
    key: string;
    value: string;
}

export function pairsToRows(pairs: [string, string][]): KeyValueRow[] {
    return pairs.map(([key, value], idx) => ({
        id: `kv-${idx}-${key}`,
        enabled: true,
        key,
        value,
    }));
}

export function rowsToPairs(rows: KeyValueRow[]): [string, string][] {
    return rows
        .filter((r) => r.enabled && r.key.trim().length > 0)
        .map((r) => [r.key.trim(), r.value]);
}

export function queryStringToRows(query?: string | null): KeyValueRow[] {
    if (!query || !query.trim()) return [];
    const params = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
    const out: KeyValueRow[] = [];
    let idx = 0;
    params.forEach((value, key) => {
        out.push({ id: `q-${idx++}-${key}`, enabled: true, key, value });
    });
    return out;
}

export function rowsToQueryString(rows: KeyValueRow[]): string {
    const params = new URLSearchParams();
    for (const r of rows) {
        if (r.enabled && r.key.trim()) {
            params.append(r.key.trim(), r.value);
        }
    }
    return params.toString();
}

const COMMON_HTTP_HEADERS = [
    'Accept',
    'Accept-Encoding',
    'Accept-Language',
    'Authorization',
    'Cache-Control',
    'Content-Type',
    'Cookie',
    'Origin',
    'Referer',
    'User-Agent',
    'X-Api-Key',
    'X-Correlation-Id',
    'X-Forwarded-For',
    'X-Frame-Options',
    'X-Request-Id',
    'X-Requested-With',
];

interface HeaderKvEditorProps {
    rows: KeyValueRow[];
    onChange: (next: KeyValueRow[]) => void;
    mode?: 'headers' | 'query';
    title?: string;
    presets?: { label: string; key: string; value: string }[];
    className?: string;
}

const DEFAULT_HEADER_PRESETS = [
    { label: '+ JSON', key: 'Content-Type', value: 'application/json' },
    { label: '+ Bearer', key: 'Authorization', value: 'Bearer ' },
    { label: '+ No-Cache', key: 'Cache-Control', value: 'no-cache' },
];

export function HeaderKvEditor({
    rows,
    onChange,
    mode = 'headers',
    title,
    presets,
    className,
}: HeaderKvEditorProps) {
    const datalistId = useId();
    const [rawMode, setRawMode] = useState(false);

    const activePresets = presets ?? (mode === 'headers' ? DEFAULT_HEADER_PRESETS : []);
    const enabledCount = rows.filter((r) => r.enabled && r.key.trim()).length;

    const rawText = rows
        .filter((r) => r.enabled && r.key.trim())
        .map((r) => (mode === 'headers' ? `${r.key}: ${r.value}` : `${r.key}=${r.value}`))
        .join('\n');

    function handleRawChange(text: string) {
        const next: KeyValueRow[] = [];
        const lines = text.split('\n');
        lines.forEach((line, idx) => {
            const sep = mode === 'headers' ? ':' : '=';
            const pos = line.indexOf(sep);
            if (pos > 0) {
                next.push({
                    id: `raw-${idx}-${Date.now()}`,
                    enabled: true,
                    key: line.slice(0, pos).trim(),
                    value: line.slice(pos + 1).trim(),
                });
            }
        });
        onChange(next);
    }

    function addRow(key = '', value = '') {
        onChange([
            ...rows,
            { id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, enabled: true, key, value },
        ]);
    }

    function updateRow(id: string, patch: Partial<KeyValueRow>) {
        onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    }

    function removeRow(id: string) {
        onChange(rows.filter((r) => r.id !== id));
    }

    return (
        <div className={cn('space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3', className)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                        {title ?? (mode === 'headers' ? 'HTTP Headers' : 'Query Parameters')} ({enabledCount})
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                    {!rawMode &&
                        activePresets.map((preset) => (
                            <button
                                key={preset.label}
                                type="button"
                                onClick={() => addRow(preset.key, preset.value)}
                                className="rounded-md border border-border/70 bg-card px-2 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
                            >
                                {preset.label}
                            </button>
                        ))}
                    <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setRawMode((v) => !v)}
                        title={rawMode ? 'Switch to table editor' : 'Switch to raw text editor'}
                    >
                        {rawMode ? <Table2 className="size-3" /> : <Code2 className="size-3" />}
                        {rawMode ? 'Table' : 'Raw'}
                    </Button>
                    {!rawMode && (
                        <Button type="button" variant="secondary" size="xs" onClick={() => addRow()}>
                            <Plus className="size-3" /> Add
                        </Button>
                    )}
                </div>
            </div>

            {mode === 'headers' && (
                <datalist id={datalistId}>
                    {COMMON_HTTP_HEADERS.map((h) => (
                        <option key={h} value={h} />
                    ))}
                </datalist>
            )}

            {rawMode ? (
                <CodeEditor
                    value={rawText}
                    onChange={handleRawChange}
                    language="text"
                    minHeight="110px"
                    maxHeight="220px"
                    showToolbar={false}
                    placeholder={
                        mode === 'headers'
                            ? 'Content-Type: application/json\nAuthorization: Bearer token'
                            : 'page=1\nlimit=25'
                    }
                />
            ) : rows.length === 0 ? (
                <div className="flex items-center justify-between rounded-lg border border-dashed border-border/70 px-3 py-2.5 text-xs text-muted-foreground">
                    <span>No {mode === 'headers' ? 'headers' : 'query parameters'} set.</span>
                    <Button type="button" variant="ghost" size="xs" onClick={() => addRow()}>
                        <Plus className="size-3" /> Add first row
                    </Button>
                </div>
            ) : (
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                    {rows.map((row) => (
                        <div
                            key={row.id}
                            className={cn(
                                'flex items-center gap-1.5 transition-opacity',
                                !row.enabled && 'opacity-50',
                            )}
                        >
                            <input
                                type="checkbox"
                                checked={row.enabled}
                                onChange={(e) => updateRow(row.id, { enabled: e.target.checked })}
                                aria-label="Toggle row"
                                className="size-3.5 shrink-0 cursor-pointer accent-primary"
                            />
                            <Input
                                list={mode === 'headers' ? datalistId : undefined}
                                value={row.key}
                                onChange={(e) => updateRow(row.id, { key: e.target.value })}
                                placeholder={mode === 'headers' ? 'Header-Name' : 'param'}
                                className="h-8 w-[38%] min-w-0 rounded-lg font-mono text-xs"
                            />
                            <Input
                                value={row.value}
                                onChange={(e) => updateRow(row.id, { value: e.target.value })}
                                placeholder="value"
                                className="h-8 min-w-0 flex-1 rounded-lg font-mono text-xs"
                            />
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label="Remove row"
                                onClick={() => removeRow(row.id)}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                            >
                                <Trash2 className="size-3.5" />
                            </Button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
