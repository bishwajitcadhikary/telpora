import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { StreamLanguage } from '@codemirror/language';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';
import CodeMirror from '@uiw/react-codemirror';
import { Check, Copy, Sparkles, WrapText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@telpora/ui/button';
import { cn } from '@telpora/ui/cn';
import { copyToClipboard } from '@/lib/tauri';

export type CodeLanguage = 'json' | 'toml' | 'html' | 'javascript' | 'xml' | 'css' | 'text';

export function detectCodeLanguage(contentType?: string | null, content?: string | null): CodeLanguage {
    const ct = (contentType ?? '').toLowerCase();
    if (ct.includes('json')) return 'json';
    if (ct.includes('html')) return 'html';
    if (ct.includes('xml') || ct.includes('svg')) return 'xml';
    if (ct.includes('javascript') || ct.includes('ecmascript')) return 'javascript';
    if (ct.includes('toml')) return 'toml';
    if (ct.includes('css')) return 'css';

    const trimmed = (content ?? '').trim();
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try {
            JSON.parse(trimmed);
            return 'json';
        } catch {
            // Fall through
        }
    }
    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html') || trimmed.startsWith('<div')) {
        return 'html';
    }
    if (trimmed.startsWith('<?xml')) {
        return 'xml';
    }
    return 'text';
}

function formatByteCount(text: string): string {
    const bytes = new TextEncoder().encode(text).length;
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const lightEditorTheme = EditorView.theme(
    {
        '&': {
            backgroundColor: 'transparent',
            color: '#18181b',
        },
        '.cm-gutters': {
            backgroundColor: 'rgba(0, 0, 0, 0.03)',
            color: 'rgba(0, 0, 0, 0.42)',
            borderRight: '1px solid rgba(0, 0, 0, 0.07)',
        },
        '.cm-activeLineGutter': {
            backgroundColor: 'rgba(0, 0, 0, 0.05)',
        },
        '.cm-activeLine': {
            backgroundColor: 'rgba(0, 0, 0, 0.025)',
        },
        '.cm-cursor': {
            borderLeftColor: '#18181b',
        },
    },
    { dark: false },
);

const darkEditorChrome = EditorView.theme(
    {
        '&': {
            backgroundColor: 'transparent',
        },
        '.cm-gutters': {
            backgroundColor: 'rgba(255, 255, 255, 0.025)',
            borderRight: '1px solid rgba(255, 255, 255, 0.07)',
        },
    },
    { dark: true },
);

interface CodeEditorProps {
    value: string;
    onChange?: (next: string) => void;
    language?: CodeLanguage;
    readOnly?: boolean;
    placeholder?: string;
    minHeight?: string;
    maxHeight?: string;
    showToolbar?: boolean;
    label?: string;
    defaultWrap?: boolean;
    defaultPrettyJson?: boolean;
    className?: string;
}

export function CodeEditor({
    value,
    onChange,
    language = 'text',
    readOnly = false,
    placeholder,
    minHeight = '140px',
    maxHeight = '420px',
    showToolbar = true,
    label,
    defaultWrap = true,
    defaultPrettyJson = true,
    className,
}: CodeEditorProps) {
    const [isDark, setIsDark] = useState(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true,
    );
    const [wrap, setWrap] = useState(defaultWrap);
    const [pretty, setPretty] = useState(defaultPrettyJson);
    const [copied, setCopied] = useState(false);
    const [formatErr, setFormatErr] = useState<string | null>(null);

    useEffect(() => {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;
        const sync = () => setIsDark(root.classList.contains('dark'));
        sync();
        const obs = new MutationObserver(sync);
        obs.observe(root, { attributes: true, attributeFilter: ['class'] });
        return () => obs.disconnect();
    }, []);

    const displayValue = useMemo(() => {
        if (readOnly && language === 'json' && pretty && value.trim()) {
            try {
                return JSON.stringify(JSON.parse(value), null, 2);
            } catch {
                return value;
            }
        }
        return value;
    }, [language, pretty, readOnly, value]);

    const extensions = useMemo(() => {
        const list = [];
        switch (language) {
            case 'json':
                list.push(json());
                break;
            case 'html':
                list.push(html());
                break;
            case 'javascript':
                list.push(javascript({ jsx: true, typescript: true }));
                break;
            case 'xml':
                list.push(xml());
                break;
            case 'toml':
                list.push(StreamLanguage.define(toml));
                break;
            default:
                break;
        }
        if (wrap) {
            list.push(EditorView.lineWrapping);
        }
        list.push(isDark ? darkEditorChrome : lightEditorTheme);
        return list;
    }, [isDark, language, wrap]);

    function handleFormatJson() {
        setFormatErr(null);
        if (!value.trim()) return;
        try {
            const formatted = JSON.stringify(JSON.parse(value), null, 2);
            onChange?.(formatted);
        } catch (err) {
            setFormatErr(err instanceof Error ? err.message : 'Invalid JSON');
        }
    }

    async function handleCopy() {
        await copyToClipboard(displayValue);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1400);
    }

    const lineCount = displayValue ? displayValue.split('\n').length : 0;

    return (
        <div
            className={cn(
                'flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-background/75',
                className,
            )}
        >
            {showToolbar && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/35 px-2.5 py-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                        {label && <span className="truncate text-[11px] font-medium text-foreground">{label}</span>}
                        <span className="rounded-md bg-foreground/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground uppercase">
                            {language}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {formatByteCount(displayValue)}
                        </span>
                        {formatErr && (
                            <span className="truncate text-[10px] font-medium text-destructive">{formatErr}</span>
                        )}
                    </div>
                    <div className="flex items-center gap-1">
                        {language === 'json' && readOnly && (
                            <Button
                                type="button"
                                variant={pretty ? 'secondary' : 'ghost'}
                                size="xs"
                                onClick={() => setPretty((p) => !p)}
                                title="Toggle pretty/raw JSON"
                            >
                                <Sparkles className="size-3" />
                                {pretty ? 'Pretty' : 'Raw'}
                            </Button>
                        )}
                        {language === 'json' && !readOnly && onChange && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={handleFormatJson}
                                title="Pretty-format JSON"
                            >
                                <Sparkles className="size-3" />
                                Format
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant={wrap ? 'secondary' : 'ghost'}
                            size="xs"
                            onClick={() => setWrap((w) => !w)}
                            title={wrap ? 'Disable word wrap' : 'Enable word wrap'}
                        >
                            <WrapText className="size-3" />
                            Wrap
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => void handleCopy()}
                            title="Copy contents"
                        >
                            {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                            {copied ? 'Copied' : 'Copy'}
                        </Button>
                    </div>
                </div>
            )}

            <div className="min-w-0 overflow-hidden">
                <CodeMirror
                    value={displayValue}
                    onChange={(val) => {
                        if (!readOnly && onChange) {
                            setFormatErr(null);
                            onChange(val);
                        }
                    }}
                    theme={isDark ? oneDark : 'light'}
                    extensions={extensions}
                    editable={!readOnly}
                    readOnly={readOnly}
                    placeholder={placeholder}
                    minHeight={minHeight}
                    maxHeight={maxHeight}
                    basicSetup={{
                        lineNumbers: true,
                        highlightActiveLine: !readOnly,
                        highlightActiveLineGutter: !readOnly,
                        foldGutter: true,
                        bracketMatching: true,
                        autocompletion: !readOnly,
                        indentOnInput: !readOnly,
                        searchKeymap: true,
                    }}
                />
            </div>
        </div>
    );
}
