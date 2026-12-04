export interface DocCodeTab {
    label: string;
    language: string;
    code: string;
    title?: string;
}

export type DocBlock =
    | { type: 'heading'; id: string; level: 2 | 3; text: string }
    | { type: 'paragraph'; text: string }
    | { type: 'list'; ordered?: boolean; items: string[] }
    | { type: 'code'; language: string; code: string; title?: string }
    | { type: 'code-tabs'; tabs: DocCodeTab[] }
    | { type: 'callout'; tone: 'note' | 'warning'; title: string; text: string }
    | { type: 'table'; columns: string[]; rows: string[][] };

export interface DocPage {
    section: string;
    slug: string;
    href: string;
    group: string;
    title: string;
    description: string;
    keywords: string[];
    blocks: DocBlock[];
}

export interface DocNavGroup {
    title: string;
    items: Array<{
        href: string;
        title: string;
        section: string;
        slug: string;
    }>;
}

export interface DocTocItem {
    id: string;
    text: string;
    level: 2 | 3;
}
