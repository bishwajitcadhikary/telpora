import type { ReactNode } from 'react';

import { HeroSignalCanvas } from '@/components/marketing/hero-signal-canvas';
import { HeroMaskLine, HeroSettle } from '@/components/marketing/motion-primitives';

interface MarketingPageHeroProps {
    eyebrow: string;
    title: string;
    subtitle?: string;
    description: ReactNode;
    actions?: ReactNode;
    centered?: boolean;
    withCanvas?: boolean;
    children?: ReactNode;
}

export function MarketingPageHero({
    eyebrow,
    title,
    subtitle,
    description,
    actions,
    centered = false,
    withCanvas = true,
    children,
}: MarketingPageHeroProps) {
    return (
        <section className="telpora-hero-ambient relative overflow-x-clip pt-12 pb-16 sm:pt-18 sm:pb-22">
            {withCanvas ? <HeroSignalCanvas /> : null}
            <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
                <div className={centered ? 'mx-auto max-w-3xl text-center' : 'max-w-3xl'}>
                    <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-moss">{eyebrow}</p>
                    <h1 className="mt-3 text-4xl font-semibold tracking-[-0.035em] text-foreground sm:text-5xl lg:text-6xl lg:leading-[1.06]">
                        <HeroMaskLine delay={0}>{title}</HeroMaskLine>
                        {subtitle ? (
                            <HeroMaskLine delay={0.06} className="font-normal text-muted-foreground">
                                {subtitle}
                            </HeroMaskLine>
                        ) : null}
                    </h1>
                    <HeroSettle delay={0.08}>
                        <div
                            className={`mt-5 text-base leading-relaxed text-muted-foreground ${
                                centered ? 'mx-auto max-w-2xl' : 'max-w-2xl'
                            }`}
                        >
                            {description}
                        </div>
                        {actions ? (
                            <div
                                className={`mt-7 flex flex-wrap items-center gap-4 ${centered ? 'justify-center' : ''}`}
                            >
                                {actions}
                            </div>
                        ) : null}
                    </HeroSettle>
                </div>

                {children ? <div className="mt-12">{children}</div> : null}
            </div>
        </section>
    );
}
