export type BrandIconName =
    | 'anthropic'
    | 'apple'
    | 'claude'
    | 'claude-code'
    | 'clerk'
    | 'cloudflare'
    | 'cursor'
    | 'docker'
    | 'gemini'
    | 'github'
    | 'go'
    | 'homebrew'
    | 'laravel'
    | 'linear'
    | 'linux-tux'
    | 'nextjs'
    | 'openai'
    | 'postgres'
    | 'react'
    | 'redis'
    | 'resend'
    | 'rust'
    | 'shopify'
    | 'slack'
    | 'stripe'
    | 'tailscale'
    | 'twilio'
    | 'typescript'
    | 'vitejs'
    | 'windows';

const INK_ICONS = new Set<BrandIconName>([
    'anthropic',
    'apple',
    'cursor',
    'github',
    'linear',
    'nextjs',
    'openai',
    'resend',
    'rust',
    'tailscale',
]);

interface BrandIconProps {
    name: BrandIconName;
    alt?: string;
    className?: string;
    /** Force inverted light mark when rendered on an always-dark band */
    onDarkSurface?: boolean;
}

export function BrandIcon({ name, alt = name, className = 'size-5', onDarkSurface = false }: BrandIconProps) {
    const isInk = INK_ICONS.has(name);
    const invertClass = isInk ? (onDarkSurface ? 'invert' : 'dark:invert') : '';

    return (
        <img
            src={`/icons/${name}.svg`}
            alt={alt}
            loading="lazy"
            decoding="async"
            className={`object-contain select-none ${invertClass} ${className}`}
        />
    );
}
