import { Check, Copy, GitCompareArrows, RotateCcw } from 'lucide-react';
import { useState } from 'react';

type ExportFmt = 'curl' | 'httpie' | 'fetch' | 'pest' | 'reqwest' | 'har' | 'ai';

const EXPORTS: Record<ExportFmt, { label: string; code: string }> = {
    curl: {
        label: 'cURL',
        code: `curl -X POST 'http://127.0.0.1:3000/webhooks/stripe' \\
  -H 'Content-Type: application/json' \\
  -H 'Stripe-Signature: t=1733336102,v1=8d4f...a12c' \\
  -d '{"id":"evt_1QW92x","type":"invoice.paid","data":{"object":{"amount_paid":4900}}}'`,
    },
    httpie: {
        label: 'HTTPie',
        code: `http POST http://127.0.0.1:3000/webhooks/stripe \\
  Stripe-Signature:'t=1733336102,v1=8d4f...a12c' \\
  id=evt_1QW92x type=invoice.paid`,
    },
    fetch: {
        label: 'fetch()',
        code: `await fetch('http://127.0.0.1:3000/webhooks/stripe', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ id: 'evt_1QW92x', type: 'invoice.paid' }),
});`,
    },
    pest: {
        label: 'Pest (Laravel)',
        code: `it('handles stripe invoice.paid webhook', function () {
    $this->withHeaders(['Stripe-Signature' => 't=1733336102,v1=8d4f...'])
        ->postJson('/webhooks/stripe', ['id' => 'evt_1QW92x', 'type' => 'invoice.paid'])
        ->assertOk();
});`,
    },
    reqwest: {
        label: 'Rust reqwest',
        code: `reqwest::Client::new()
    .post("http://127.0.0.1:3000/webhooks/stripe")
    .header("Stripe-Signature", "t=1733336102,v1=8d4f...")
    .json(&serde_json::json!({ "id": "evt_1QW92x", "type": "invoice.paid" }))
    .send()
    .await?;`,
    },
    har: {
        label: 'HAR',
        code: `{
  "log": {
    "version": "1.2",
    "creator": { "name": "telpora", "version": "0.1.0-alpha.3" },
    "entries": [{ "request": { "method": "POST", "url": "http://127.0.0.1:3000/webhooks/stripe" } }]
  }
}`,
    },
    ai: {
        label: 'AI Markdown',
        code: `### POST /webhooks/stripe -> 200 OK (28ms)
- Decoder: Stripe (\`invoice.paid\`)
- Secrets: Authorization & Cookie headers redacted automatically
- Response: \`{"received": true, "invoice": "in_1QW92x"}\``,
    },
};

export function InspectorReplica() {
    const [pane, setPane] = useState<'diff' | 'export'>('diff');
    const [fmt, setFmt] = useState<ExportFmt>('curl');
    const [copied, setCopied] = useState(false);

    const activeExport = EXPORTS[fmt];

    const copySnippet = () => {
        void navigator.clipboard?.writeText(activeExport.code);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    };

    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/35 px-4 py-2.5">
                <div className="flex items-center gap-2 font-mono text-xs">
                    <span className="text-foreground">127.0.0.1:4040</span>
                    <span className="text-muted-foreground">/</span>
                    <span className="text-muted-foreground">Local Web Inspector</span>
                </div>
                <div className="inline-flex rounded-full border border-border bg-background p-0.5 text-xs">
                    <button
                        type="button"
                        onClick={() => setPane('diff')}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                            pane === 'diff'
                                ? 'bg-foreground/[0.08] text-foreground'
                                : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        <GitCompareArrows className="size-3" />
                        Replay Diff
                    </button>
                    <button
                        type="button"
                        onClick={() => setPane('export')}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                            pane === 'export'
                                ? 'bg-foreground/[0.08] text-foreground'
                                : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        <RotateCcw className="size-3" />7 Exporters
                    </button>
                </div>
            </div>

            {pane === 'diff' ? (
                <div className="grid divide-y divide-border/70 font-mono text-xs md:grid-cols-2 md:divide-x md:divide-y-0">
                    <div className="p-4">
                        <div className="mb-2 flex items-center justify-between">
                            <span className="text-muted-foreground">Original · #req_9a2</span>
                            <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
                                500 Internal Server Error
                            </span>
                        </div>
                        <pre className="overflow-x-auto leading-6 text-foreground">
                            <span className="block text-muted-foreground">{'{'}</span>
                            <span className="block bg-destructive/10 px-1.5 text-destructive">
                                - &quot;ok&quot;: false,
                            </span>
                            <span className="block bg-destructive/10 px-1.5 text-destructive">
                                - &quot;error&quot;: &quot;missing_vat_id&quot;
                            </span>
                            <span className="block text-muted-foreground">{'}'}</span>
                        </pre>
                    </div>
                    <div className="p-4">
                        <div className="mb-2 flex items-center justify-between">
                            <span className="text-muted-foreground">Replayed · #req_9a3</span>
                            <span className="rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
                                200 OK · 31ms
                            </span>
                        </div>
                        <pre className="overflow-x-auto leading-6 text-foreground">
                            <span className="block text-muted-foreground">{'{'}</span>
                            <span className="block bg-success/10 px-1.5 text-success">+ &quot;ok&quot;: true,</span>
                            <span className="block bg-success/10 px-1.5 text-success">
                                + &quot;order_id&quot;: &quot;ord_49201&quot;
                            </span>
                            <span className="block text-muted-foreground">{'}'}</span>
                        </pre>
                    </div>
                </div>
            ) : (
                <div className="p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1">
                            {(Object.keys(EXPORTS) as ExportFmt[]).map((key) => (
                                <button
                                    key={key}
                                    type="button"
                                    onClick={() => setFmt(key)}
                                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                                        fmt === key
                                            ? 'bg-primary text-primary-foreground'
                                            : 'bg-muted text-muted-foreground hover:text-foreground'
                                    }`}
                                >
                                    {EXPORTS[key].label}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={copySnippet}
                            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                        >
                            {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                            {copied ? 'Copied' : 'Copy'}
                        </button>
                    </div>
                    <pre className="overflow-x-auto rounded-xl bg-muted/50 p-3.5 font-mono text-xs leading-6 text-foreground">
                        {activeExport.code}
                    </pre>
                </div>
            )}
        </div>
    );
}
