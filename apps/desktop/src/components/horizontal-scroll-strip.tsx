import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

interface HorizontalScrollStripProps {
    children: ReactNode;
    className?: string;
    contentClassName?: string;
    ariaLabel?: string;
}

/**
 * Horizontal scroll & swipe strip for action bars and filter groups.
 * - Supports native trackpad / touch horizontal swipe.
 * - Converts vertical mouse wheel to horizontal scroll when overflowing.
 * - Shows subtle edge fades + clickable left/right chevron buttons only when overflowing.
 */
export function HorizontalScrollStrip({
    children,
    className = '',
    contentClassName = '',
    ariaLabel,
}: HorizontalScrollStripProps) {
    const scrollerRef = useRef<HTMLDivElement>(null);
    const [canLeft, setCanLeft] = useState(false);
    const [canRight, setCanRight] = useState(false);

    const updateOverflow = useCallback(() => {
        const el = scrollerRef.current;
        if (!el) return;
        const maxScroll = el.scrollWidth - el.clientWidth;
        if (maxScroll <= 1) {
            setCanLeft(false);
            setCanRight(false);
            return;
        }
        setCanLeft(el.scrollLeft > 2);
        setCanRight(el.scrollLeft < maxScroll - 2);
    }, []);

    useEffect(() => {
        const el = scrollerRef.current;
        if (!el) return;
        updateOverflow();

        const ro = new ResizeObserver(() => updateOverflow());
        ro.observe(el);
        const firstChild = el.firstElementChild;
        if (firstChild) ro.observe(firstChild);

        const mo = new MutationObserver(() => updateOverflow());
        mo.observe(el, { childList: true, subtree: true, characterData: true });

        el.addEventListener('scroll', updateOverflow, { passive: true });
        window.addEventListener('resize', updateOverflow);
        return () => {
            ro.disconnect();
            mo.disconnect();
            el.removeEventListener('scroll', updateOverflow);
            window.removeEventListener('resize', updateOverflow);
        };
    }, [updateOverflow]);

    function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
        const el = scrollerRef.current;
        if (!el) return;
        const maxScroll = el.scrollWidth - el.clientWidth;
        if (maxScroll <= 1) return;

        // If user is scrolling primarily vertically with a mouse wheel, pan horizontally.
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
            const next = el.scrollLeft + e.deltaY;
            const willMove = (e.deltaY > 0 && el.scrollLeft < maxScroll - 1) || (e.deltaY < 0 && el.scrollLeft > 1);
            if (willMove) {
                e.preventDefault();
                el.scrollLeft = Math.max(0, Math.min(maxScroll, next));
            }
        }
    }

    function scrollByDirection(dir: -1 | 1) {
        const el = scrollerRef.current;
        if (!el) return;
        const delta = Math.max(140, Math.round(el.clientWidth * 0.65)) * dir;
        el.scrollBy({ left: delta, behavior: 'smooth' });
    }

    return (
        <div className={`relative flex min-w-0 items-center ${className}`}>
            {canLeft && (
                <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center bg-gradient-to-r from-card via-card/90 to-transparent pr-3">
                    <button
                        type="button"
                        aria-label="Scroll left"
                        onClick={() => scrollByDirection(-1)}
                        className="pointer-events-auto flex size-6 items-center justify-center rounded-full border border-border/70 bg-background/95 text-muted-foreground shadow-xs transition-colors hover:text-foreground"
                    >
                        <ChevronLeft className="size-3.5" />
                    </button>
                </div>
            )}

            <div
                ref={scrollerRef}
                aria-label={ariaLabel}
                onWheel={handleWheel}
                className="min-w-0 flex-1 overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                style={{ WebkitOverflowScrolling: 'touch' }}
            >
                <div className={`inline-flex min-w-max items-center gap-1.5 ${contentClassName}`}>{children}</div>
            </div>

            {canRight && (
                <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center bg-gradient-to-l from-card via-card/90 to-transparent pl-3">
                    <button
                        type="button"
                        aria-label="Scroll right"
                        onClick={() => scrollByDirection(1)}
                        className="pointer-events-auto flex size-6 items-center justify-center rounded-full border border-border/70 bg-background/95 text-muted-foreground shadow-xs transition-colors hover:text-foreground"
                    >
                        <ChevronRight className="size-3.5" />
                    </button>
                </div>
            )}
        </div>
    );
}
