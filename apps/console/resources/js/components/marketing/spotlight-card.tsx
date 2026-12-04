import { type PointerEvent, type ReactNode, useRef } from 'react';

interface SpotlightCardProps {
    children: ReactNode;
    className?: string;
    tone?: 'obsidian' | 'surface';
}

export function SpotlightCard({ children, className = '', tone = 'obsidian' }: SpotlightCardProps) {
    const ref = useRef<HTMLDivElement>(null);

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        el.style.setProperty('--mx', `${event.clientX - rect.left}px`);
        el.style.setProperty('--my', `${event.clientY - rect.top}px`);
    };

    const handlePointerLeave = () => {
        const el = ref.current;
        if (!el) return;
        el.style.removeProperty('--mx');
        el.style.removeProperty('--my');
    };

    return (
        <div
            ref={ref}
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            data-spotlight-tone={tone}
            className={`telpora-spotlight-card relative overflow-hidden ${className}`}
        >
            {children}
        </div>
    );
}
