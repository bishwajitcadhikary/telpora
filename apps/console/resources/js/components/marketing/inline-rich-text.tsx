import { Fragment } from 'react';

function InlineCodeTokens({ text }: { text: string }) {
    const parts = text.split(/(`[^`]+`)/g);
    return (
        <>
            {parts.map((part, index) => {
                if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
                    return (
                        <code
                            key={index}
                            className="rounded-md border border-border/75 bg-muted/75 px-1.5 py-[1px] font-mono text-[0.84em] font-medium text-foreground"
                        >
                            {part.slice(1, -1)}
                        </code>
                    );
                }
                return <Fragment key={index}>{part}</Fragment>;
            })}
        </>
    );
}

export function InlineRichText({ text }: { text: string }) {
    const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
        <>
            {tokens.map((token, index) => {
                if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
                    return (
                        <strong key={index} className="font-semibold text-foreground">
                            <InlineCodeTokens text={token.slice(2, -2)} />
                        </strong>
                    );
                }
                if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
                    return (
                        <code
                            key={index}
                            className="rounded-md border border-border/75 bg-muted/75 px-1.5 py-[1px] font-mono text-[0.84em] font-medium text-foreground"
                        >
                            {token.slice(1, -1)}
                        </code>
                    );
                }
                return <Fragment key={index}>{token}</Fragment>;
            })}
        </>
    );
}
