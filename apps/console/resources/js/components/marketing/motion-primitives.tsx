import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';
import { type ReactNode, useRef } from 'react';

import { BrandIcon, type BrandIconName } from '@/components/marketing/brand-icon';

const ENTER_EASE = [0.22, 1, 0.36, 1] as const;

export function HeroMaskLine({
    children,
    delay = 0,
    className = '',
}: {
    children: ReactNode;
    delay?: number;
    className?: string;
}) {
    const prefersReduced = useReducedMotion();

    return (
        <span className={`block overflow-hidden pb-[0.06em] ${className}`}>
            <motion.span
                className="block"
                initial={prefersReduced ? false : { y: '102%' }}
                animate={{ y: '0%' }}
                transition={{ duration: 0.7, delay, ease: ENTER_EASE }}
            >
                {children}
            </motion.span>
        </span>
    );
}

export function HeroSettle({
    children,
    delay = 0.24,
    className = '',
}: {
    children: ReactNode;
    delay?: number;
    className?: string;
}) {
    const prefersReduced = useReducedMotion();

    return (
        <motion.div
            className={className}
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.52, delay, ease: ENTER_EASE }}
        >
            {children}
        </motion.div>
    );
}

export function HeroFrameSettle({ children, className = '' }: { children: ReactNode; className?: string }) {
    const prefersReduced = useReducedMotion();

    return (
        <motion.div
            className={className}
            initial={prefersReduced ? false : { scale: 0.975, y: 16 }}
            animate={{ scale: 1, y: 0 }}
            transition={{ duration: 0.9, delay: 0.12, ease: ENTER_EASE }}
        >
            {children}
        </motion.div>
    );
}

function LitWord({
    word,
    range,
    progress,
    reduced,
}: {
    word: string;
    range: [number, number];
    progress: MotionValue<number>;
    reduced: boolean | null;
}) {
    const opacity = useTransform(progress, range, [0.22, 1]);

    if (reduced) {
        return <span className="inline-block text-foreground">{word}&nbsp;</span>;
    }

    return (
        <motion.span style={{ opacity }} className="inline-block text-foreground">
            {word}&nbsp;
        </motion.span>
    );
}

export function WordHighlightStatement({ eyebrow, statement }: { eyebrow: string; statement: string }) {
    const containerRef = useRef<HTMLElement>(null);
    const prefersReduced = useReducedMotion();
    const { scrollYProgress } = useScroll({
        target: containerRef,
        offset: ['start 0.82', 'end 0.48'],
    });

    const words = statement.trim().split(/\s+/);

    return (
        <section ref={containerRef} className="border-t border-border py-24 sm:py-32">
            <div className="mx-auto max-w-5xl px-4 sm:px-6">
                <p className="mb-6 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">{eyebrow}</p>
                <p className="text-3xl leading-[1.2] font-semibold tracking-tight sm:text-5xl sm:leading-[1.15]">
                    {words.map((word, index) => {
                        const start = index / words.length;
                        const end = Math.min(1, start + 1 / Math.max(words.length * 0.45, 1));
                        return (
                            <LitWord
                                key={`${word}-${index}`}
                                word={word}
                                range={[start, end]}
                                progress={scrollYProgress}
                                reduced={prefersReduced}
                            />
                        );
                    })}
                </p>
            </div>
        </section>
    );
}

const MARQUEE_STACK: Array<{ icon: BrandIconName; label: string }> = [
    { icon: 'laravel', label: 'Laravel Herd' },
    { icon: 'nextjs', label: 'Next.js' },
    { icon: 'vitejs', label: 'Vite HMR' },
    { icon: 'rust', label: 'Rust' },
    { icon: 'go', label: 'Go' },
    { icon: 'docker', label: 'Docker' },
    { icon: 'postgres', label: 'PostgreSQL' },
    { icon: 'redis', label: 'Redis' },
    { icon: 'stripe', label: 'Stripe' },
    { icon: 'github', label: 'GitHub' },
    { icon: 'shopify', label: 'Shopify' },
    { icon: 'openai', label: 'OpenAI' },
    { icon: 'claude', label: 'Claude' },
    { icon: 'cursor', label: 'Cursor' },
];

export function BrandMarquee() {
    const doubled = [...MARQUEE_STACK, ...MARQUEE_STACK];

    return (
        <div className="telpora-marquee-mask overflow-hidden py-4">
            <div className="telpora-marquee-track items-center gap-10">
                {doubled.map((item, index) => (
                    <div
                        key={`${item.icon}-${index}`}
                        className="inline-flex shrink-0 items-center gap-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                        <BrandIcon name={item.icon} alt={item.label} className="size-4.5" />
                        <span className="whitespace-nowrap">{item.label}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}
