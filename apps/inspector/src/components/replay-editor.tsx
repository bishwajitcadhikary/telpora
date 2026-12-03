import { useState } from 'preact/hooks';
import { replayModified } from '../api';
import type { TrafficEntry } from '../types';

interface ReplayEditorProps {
    entry: TrafficEntry;
    onReplayed: (created: TrafficEntry) => void;
    onCancel: () => void;
}

export function ReplayEditor({ entry, onReplayed, onCancel }: ReplayEditorProps) {
    const [method, setMethod] = useState(entry.method);
    const [path, setPath] = useState(entry.query ? `${entry.path}?${entry.query}` : entry.path);
    const [headersText, setHeadersText] = useState(
        entry.request_headers.map(([k, v]) => `${k}: ${v}`).join('\n'),
    );
    const [body, setBody] = useState(entry.request_body ?? '');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: Event) => {
        e.preventDefault();
        setSubmitting(true);
        setError(null);
        try {
            const [cleanPath, query] = path.includes('?') ? path.split('?', 2) : [path, null];
            const headers: [string, string][] = headersText
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line) => {
                    const idx = line.indexOf(':');
                    if (idx === -1) return [line, ''] as [string, string];
                    return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()] as [string, string];
                });

            const created = await replayModified({
                parent_entry_id: entry.id,
                method,
                path: cleanPath,
                query: query && query.length > 0 ? query : null,
                headers,
                body: body.length > 0 ? body : null,
            });
            onReplayed(created);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Replay failed');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} class="space-y-3 rounded-md border border-border bg-card p-3">
            <div class="flex items-center justify-between">
                <h3 class="text-xs font-semibold text-foreground">Edit &amp; Replay Request</h3>
                <button
                    type="button"
                    onClick={onCancel}
                    class="text-xs text-muted-foreground hover:text-foreground"
                >
                    Cancel
                </button>
            </div>
            {error ? (
                <div class="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-300">
                    {error}
                </div>
            ) : null}
            <div class="flex gap-2">
                <select
                    value={method}
                    onChange={(e) => setMethod((e.target as HTMLSelectElement).value)}
                    class="h-8 rounded border border-input bg-background px-2 font-mono text-xs text-foreground"
                >
                    {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => (
                        <option key={m} value={m}>
                            {m}
                        </option>
                    ))}
                </select>
                <input
                    type="text"
                    value={path}
                    onInput={(e) => setPath((e.target as HTMLInputElement).value)}
                    class="h-8 flex-1 rounded border border-input bg-background px-2.5 font-mono text-xs text-foreground"
                />
            </div>
            <div>
                <label class="mb-1 block text-[11px] text-muted-foreground">Headers (Name: Value per line)</label>
                <textarea
                    rows={4}
                    value={headersText}
                    onInput={(e) => setHeadersText((e.target as HTMLTextAreaElement).value)}
                    class="w-full rounded border border-input bg-background p-2 font-mono text-xs text-foreground"
                />
            </div>
            <div>
                <label class="mb-1 block text-[11px] text-muted-foreground">Body</label>
                <textarea
                    rows={6}
                    value={body}
                    onInput={(e) => setBody((e.target as HTMLTextAreaElement).value)}
                    class="w-full rounded border border-input bg-background p-2 font-mono text-xs text-foreground"
                />
            </div>
            <div class="flex justify-end gap-2">
                <button
                    type="button"
                    onClick={onCancel}
                    class="h-8 rounded border border-border px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={submitting}
                    class="h-8 rounded bg-accent px-3 text-xs font-semibold text-zinc-950 transition hover:opacity-90 disabled:opacity-50"
                >
                    {submitting ? 'Sending...' : 'Send Replay'}
                </button>
            </div>
        </form>
    );
}
