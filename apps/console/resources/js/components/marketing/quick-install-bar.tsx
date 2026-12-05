import { Check, Copy, Terminal } from 'lucide-react';
import { useState } from 'react';

type InstallTab = 'brew' | 'curl' | 'run';

const SNIPPETS: Record<InstallTab, { label: string; cmd: string }> = {
    brew: { label: 'Homebrew', cmd: 'brew install telpora/telpora/telpora' },
    curl: {
        label: 'Shell',
        cmd: 'curl -fsSL https://raw.githubusercontent.com/telpora/telpora/main/infra/distribution/install.sh | sh',
    },
    run: { label: 'Run', cmd: 'telpora share 3000 --subdomain my-app' },
};

export function QuickInstallBar() {
    const [tab, setTab] = useState<InstallTab>('brew');
    const [copied, setCopied] = useState(false);

    const active = SNIPPETS[tab];

    const handleCopy = () => {
        void navigator.clipboard?.writeText(active.cmd);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    };

    return (
        <div className="mx-auto mt-5 w-full max-w-2xl overflow-hidden rounded-2xl border border-border bg-card/90 shadow-[0_8px_30px_rgba(0,0,0,0.04)] backdrop-blur-sm dark:shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3.5 py-2">
                <div role="tablist" aria-label="Install method" className="flex items-center gap-1">
                    {(['brew', 'curl', 'run'] as InstallTab[]).map((key) => {
                        const selected = tab === key;
                        return (
                            <button
                                key={key}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                onClick={() => setTab(key)}
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                                    selected
                                        ? 'bg-foreground text-background'
                                        : 'text-muted-foreground hover:text-foreground'
                                }`}
                            >
                                {SNIPPETS[key].label}
                            </button>
                        );
                    })}
                </div>
                <button
                    type="button"
                    onClick={handleCopy}
                    aria-label={copied ? 'Copied command' : 'Copy command'}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                    {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                    {copied ? 'Copied' : 'Copy'}
                </button>
            </div>
            <div className="flex items-center gap-2.5 px-4 py-2.5 text-left font-mono text-xs text-foreground">
                <Terminal className="size-3.5 shrink-0 text-brand-moss" aria-hidden="true" />
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap">{active.cmd}</code>
            </div>
        </div>
    );
}
