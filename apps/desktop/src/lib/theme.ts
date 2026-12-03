export type ThemeMode = 'system' | 'light' | 'dark';

export function applyTheme(mode: ThemeMode): void {
    const root = document.documentElement;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
    root.classList.toggle('dark', isDark);
}

export function watchSystemTheme(getMode: () => ThemeMode): () => void {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme(getMode());
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
}
