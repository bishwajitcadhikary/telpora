import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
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

const telporaLightTheme = EditorView.theme(
    {
        '&': {
            backgroundColor: '#fbfbfb',
            color: 'rgba(0, 0, 0, 0.9)',
        },
        '.cm-content': {
            caretColor: '#18181b',
            padding: '8px 0',
        },
        '.cm-cursor, .cm-dropCursor': {
            borderLeftColor: '#18181b',
            borderLeftWidth: '1.5px',
        },
        '.cm-gutters': {
            backgroundColor: '#f4f4f5',
            color: 'rgba(0, 0, 0, 0.36)',
            borderRight: '1px solid rgba(0, 0, 0, 0.07)',
            paddingRight: '4px',
        },
        '.cm-activeLineGutter': {
            backgroundColor: 'rgba(0, 0, 0, 0.05)',
            color: 'rgba(0, 0, 0, 0.78)',
        },
        '.cm-activeLine': {
            backgroundColor: 'rgba(0, 0, 0, 0.028)',
        },
        '.cm-selectionMatch': {
            backgroundColor: 'rgba(5, 150, 105, 0.14)',
        },
        '&.cm-focused .cm-matchingBracket': {
            backgroundColor: 'rgba(5, 150, 105, 0.16)',
            outline: '1px solid rgba(5, 150, 105, 0.4)',
            borderRadius: '2px',
        },
        '.cm-foldPlaceholder': {
            backgroundColor: 'rgba(0, 0, 0, 0.06)',
            border: '1px solid rgba(0, 0, 0, 0.1)',
            color: 'rgba(0, 0, 0, 0.6)',
            borderRadius: '4px',
            padding: '0 4px',
        },
        '.cm-tooltip': {
            backgroundColor: '#ffffff',
            border: '1px solid rgba(0, 0, 0, 0.1)',
            borderRadius: '10px',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.1)',
        },
        '.cm-panels': {
            backgroundColor: '#f4f4f5',
            color: '#18181b',
            borderTop: '1px solid rgba(0, 0, 0, 0.08)',
        },
    },
    { dark: false },
);

const telporaLightHighlight = HighlightStyle.define([
    { tag: [t.propertyName, t.attributeName, t.tagName], color: '#0369a1' },
    { tag: [t.string, t.special(t.string), t.inserted], color: '#047857' },
    { tag: [t.number, t.integer, t.float, t.bool, t.atom], color: '#b45309' },
    { tag: [t.keyword, t.operatorKeyword, t.heading, t.labelName], color: '#6d28d9', fontWeight: '500' },
    { tag: [t.variableName, t.function(t.variableName)], color: '#18181b' },
    { tag: [t.typeName, t.className, t.namespace], color: '#0f766e' },
    { tag: [t.comment, t.meta], color: '#71717a', fontStyle: 'italic' },
    { tag: [t.punctuation, t.bracket, t.separator, t.operator], color: '#52525b' },
    { tag: [t.invalid, t.deleted], color: '#dc2626' },
]);

const telporaDarkTheme = EditorView.theme(
    {
        '&': {
            backgroundColor: '#121212',
            color: 'rgba(255, 255, 255, 0.9)',
        },
        '.cm-content': {
            caretColor: 'hsl(82 64% 72%)',
            padding: '8px 0',
        },
        '.cm-cursor, .cm-dropCursor': {
            borderLeftColor: 'hsl(82 64% 72%)',
            borderLeftWidth: '1.5px',
        },
        '.cm-gutters': {
            backgroundColor: '#151515',
            color: 'rgba(255, 255, 255, 0.3)',
            borderRight: '1px solid rgba(255, 255, 255, 0.065)',
            paddingRight: '4px',
        },
        '.cm-activeLineGutter': {
            backgroundColor: 'rgba(255, 255, 255, 0.055)',
            color: 'rgba(255, 255, 255, 0.78)',
        },
        '.cm-activeLine': {
            backgroundColor: 'rgba(255, 255, 255, 0.028)',
        },
        '.cm-selectionMatch': {
            backgroundColor: 'hsla(82, 64%, 72%, 0.16)',
        },
        '&.cm-focused .cm-matchingBracket': {
            backgroundColor: 'hsla(82, 64%, 72%, 0.18)',
            outline: '1px solid hsla(82, 64%, 72%, 0.45)',
            borderRadius: '2px',
        },
        '.cm-foldPlaceholder': {
            backgroundColor: 'rgba(255, 255, 255, 0.07)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            color: 'rgba(255, 255, 255, 0.65)',
            borderRadius: '4px',
            padding: '0 4px',
        },
        '.cm-tooltip': {
            backgroundColor: '#222222',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: '10px',
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.5)',
        },
        '.cm-panels': {
            backgroundColor: '#181818',
            color: 'rgba(255, 255, 255, 0.9)',
            borderTop: '1px solid rgba(255, 255, 255, 0.075)',
        },
    },
    { dark: true },
);

const telporaDarkHighlight = HighlightStyle.define([
    { tag: [t.propertyName, t.attributeName, t.tagName], color: '#93c5fd' },
    { tag: [t.string, t.special(t.string), t.inserted], color: '#c7e589' },
    { tag: [t.number, t.integer, t.float, t.bool, t.atom], color: '#f6c177' },
    { tag: [t.keyword, t.operatorKeyword, t.heading, t.labelName], color: '#c4b5fd', fontWeight: '500' },
    { tag: [t.variableName, t.function(t.variableName)], color: '#f4f4f5' },
    { tag: [t.typeName, t.className, t.namespace], color: '#6ee7b7' },
    { tag: [t.comment, t.meta], color: '#71717a', fontStyle: 'italic' },
    { tag: [t.punctuation, t.bracket, t.separator, t.operator], color: '#a1a1aa' },
    { tag: [t.invalid, t.deleted], color: '#f87171' },
]);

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
        if (isDark) {
            list.push(telporaDarkTheme, syntaxHighlighting(telporaDarkHighlight));
        } else {
            list.push(telporaLightTheme, syntaxHighlighting(telporaLightHighlight));
        }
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
                    theme="none"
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
