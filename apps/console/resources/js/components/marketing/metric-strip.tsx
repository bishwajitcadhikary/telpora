import { useInView, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

interface MetricItem {
    target: number;
    suffix: string;
    label: string;
    detail: string;
}

const METRICS: MetricItem[] = [
    { target: 18, suffix: 'ms', label: 'Edge Overhead', detail: 'WSS + Yamux binary framing' },
    { target: 14, suffix: '', label: 'Protocol Decoders', detail: '9 webhook + 5 AI/MCP schemas' },
    { target: 18, suffix: '', label: 'MCP Agent Tools', detail: 'Secret-redacted by default' },
    { target: 0, suffix: 'B', label: 'Cloud Body Logs', detail: 'Inspector stays 100% local' },
];

function AnimatedNumber({ target, suffix }: { target: number; suffix: string }) {
    const ref = useRef<HTMLSpanElement>(null);
    const inView = useInView(ref, { once: true, margin: '-40px' });
    const prefersReduced = useReducedMotion();
    const [display, setDisplay] = useState(target === 0 || prefersReduced ? target : target);

    useEffect(() => {
        if (!inView || prefersReduced || target === 0) {
            setDisplay(target);
            return;
        }
        const duration = 680;
        const start = performance.now();
        let raf = 0;

        setDisplay(0);
        const step = (now: number) => {
            const elapsed = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - elapsed, 3);
            setDisplay(Math.round(eased * target));
            if (elapsed < 1) {
                raf = window.requestAnimationFrame(step);
            }
        };

        raf = window.requestAnimationFrame(step);
        return () => window.cancelAnimationFrame(raf);
    }, [inView, prefersReduced, target]);

    return (
        <span
            ref={ref}
            className="font-mono text-3xl font-semibold tracking-tight text-foreground tabular-nums sm:text-4xl"
        >
            {display}
            <span className="text-muted-foreground">{suffix}</span>
        </span>
    );
}

export function MetricStrip() {
    return (
        <section className="border-y border-border bg-card/40">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="grid grid-cols-2 lg:grid-cols-4">
                    {METRICS.map((item) => (
                        <div
                            key={item.label}
                            className="flex flex-col justify-between border-border px-4 py-6 odd:border-r sm:px-6 sm:py-7 [&:nth-child(-n+2)]:border-b lg:border-b-0 lg:border-r lg:last:border-r-0 lg:[&:nth-child(-n+2)]:border-b-0"
                        >
                            <AnimatedNumber target={item.target} suffix={item.suffix} />
                            <div className="mt-3">
                                <p className="text-xs font-semibold text-foreground">{item.label}</p>
                                <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}
