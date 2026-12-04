import {
    CodeBlock,
    CodeBlockActions,
    CodeBlockContent,
    CodeBlockCopyButton,
    CodeBlockHeader,
    CodeBlockTitle,
} from '@telpora/ui/code-block';
import { useHighlightedCode } from '@telpora/ui/hooks/use-highlighted-code';

interface SiteCodeBlockProps {
    code: string;
    language?: string;
    title?: string;
    size?: 'default' | 'sm';
    className?: string;
}

export function SiteCodeBlock({ code, language = 'bash', title, size = 'sm', className }: SiteCodeBlockProps) {
    const trimmed = code.replace(/\n$/, '');
    const lines = useHighlightedCode(trimmed, language);

    return (
        <CodeBlock size={size} className={className}>
            {title ? (
                <CodeBlockHeader className="border-b border-border/60 pb-2.5">
                    <CodeBlockTitle className="font-mono text-xs text-muted-foreground">{title}</CodeBlockTitle>
                    <CodeBlockActions>
                        <CodeBlockCopyButton value={trimmed} />
                    </CodeBlockActions>
                </CodeBlockHeader>
            ) : (
                <CodeBlockActions>
                    <CodeBlockCopyButton value={trimmed} />
                </CodeBlockActions>
            )}
            <CodeBlockContent className="text-xs leading-6">
                {lines.map((line, index) => (
                    <span key={index} className="block min-h-[1.5em]">
                        {line}
                    </span>
                ))}
            </CodeBlockContent>
        </CodeBlock>
    );
}
