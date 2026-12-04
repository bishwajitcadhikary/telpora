import { useEffect, useState } from 'react';

import type { DocTocItem } from '@/content/docs/types';

export function DocsToc({ items }: { items: DocTocItem[] }) {
    const [activeId, setActiveId] = useState<string>(items[0]?.id ?? '');

    useEffect(() => {
        if (items.length === 0) return;
        setActiveId(items[0].id);

        const elements = items
            .map((item) => document.getElementById(item.id))
            .filter((el): el is HTMLElement => el !== null);

        if (elements.length === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries.find((entry) => entry.isIntersecting);
                if (visible?.target.id) {
                    setActiveId(visible.target.id);
                }
            },
            { rootMargin: '-88px 0px -65% 0px', threshold: 0 },
        );

        for (const el of elements) {
            observer.observe(el);
        }

        return () => observer.disconnect();
    }, [items]);

    if (items.length === 0) return null;

    return (
        <aside className="hidden xl:block">
            <div className="sticky top-24 space-y-3">
                <p className="text-xs font-semibold tracking-wide text-foreground">On this page</p>
                <ul className="space-y-1.5 border-l border-border text-xs">
                    {items.map((item) => {
                        const active = activeId === item.id;
                        return (
                            <li key={item.id}>
                                <a
                                    href={`#${item.id}`}
                                    className={`-ml-px block border-l py-1 transition-colors ${
                                        item.level === 3 ? 'pl-5' : 'pl-3'
                                    } ${
                                        active
                                            ? 'border-foreground font-medium text-foreground'
                                            : 'border-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                                    }`}
                                >
                                    {item.text}
                                </a>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </aside>
    );
}
