import { DESKTOP_AND_AI_DOCS } from '@/content/docs/desktop-and-ai';
import { GETTING_STARTED_DOCS } from '@/content/docs/getting-started';
import { INSPECTOR_DOCS } from '@/content/docs/inspector';
import { SECURITY_AND_OPS_DOCS } from '@/content/docs/security-and-ops';
import type { DocNavGroup, DocPage, DocTocItem } from '@/content/docs/types';
import { WORKFLOW_DOCS } from '@/content/docs/workflows';

export const ALL_DOC_PAGES: DocPage[] = [
    ...GETTING_STARTED_DOCS,
    ...WORKFLOW_DOCS,
    ...INSPECTOR_DOCS,
    ...DESKTOP_AND_AI_DOCS,
    ...SECURITY_AND_OPS_DOCS,
];

const GROUP_ORDER = [
    'Getting Started',
    'Core Workflows',
    'Inspection & Debugging',
    'Desktop & AI',
    'Security',
    'Reference',
    'Self-Hosting',
];

export const DOC_NAV_GROUPS: DocNavGroup[] = GROUP_ORDER.map((title) => ({
    title,
    items: ALL_DOC_PAGES.filter((page) => page.group === title).map((page) => ({
        href: page.href,
        title: page.title,
        section: page.section,
        slug: page.slug,
    })),
})).filter((group) => group.items.length > 0);

export function findDocPage(section?: string | null, slug?: string | null): DocPage | null {
    if (!section || !slug) return null;
    return ALL_DOC_PAGES.find((page) => page.section === section && page.slug === slug) ?? null;
}

export function extractToc(page: DocPage | null): DocTocItem[] {
    if (!page) return [];
    return page.blocks
        .filter((block): block is Extract<typeof block, { type: 'heading' }> => block.type === 'heading')
        .map((block) => ({
            id: block.id,
            text: block.text,
            level: block.level,
        }));
}

export function getPrevNextDoc(page: DocPage | null) {
    if (!page) {
        return {
            prev: null,
            next: ALL_DOC_PAGES[0] ? { href: ALL_DOC_PAGES[0].href, title: ALL_DOC_PAGES[0].title } : null,
        };
    }
    const index = ALL_DOC_PAGES.findIndex((item) => item.href === page.href);
    if (index < 0) return { prev: null, next: null };
    const prevPage = index > 0 ? ALL_DOC_PAGES[index - 1] : { href: '/docs', title: 'Documentation Overview' };
    const nextPage = index + 1 < ALL_DOC_PAGES.length ? ALL_DOC_PAGES[index + 1] : null;
    return {
        prev: prevPage ? { href: prevPage.href, title: prevPage.title } : null,
        next: nextPage ? { href: nextPage.href, title: nextPage.title } : null,
    };
}
