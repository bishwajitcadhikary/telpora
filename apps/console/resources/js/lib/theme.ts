import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'telpora-theme';
const THEME_EVENT = 'telpora:theme-change';

function getSystemDark(): boolean {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function getStoredThemeMode(): ThemeMode {
    if (typeof window === 'undefined') return 'system';
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === 'light' || stored === 'dark' || stored === 'system') {
            return stored;
        }
    } catch {
        // Ignore storage restrictions
    }
    return 'system';
}

export function resolveIsDark(mode: ThemeMode): boolean {
    return mode === 'dark' || (mode === 'system' && getSystemDark());
}

export function applyThemeMode(mode: ThemeMode): void {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', resolveIsDark(mode));
}

export function setStoredThemeMode(mode: ThemeMode): void {
    if (typeof window !== 'undefined') {
        try {
            if (mode === 'system') {
                window.localStorage.removeItem(STORAGE_KEY);
            } else {
                window.localStorage.setItem(STORAGE_KEY, mode);
            }
        } catch {
            // Ignore storage restrictions
        }
        window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_EVENT, { detail: mode }));
    }
    applyThemeMode(mode);
}

export function useTheme() {
    const [mode, setModeState] = useState<ThemeMode>(() => getStoredThemeMode());
    const [isDark, setIsDark] = useState<boolean>(() =>
        typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
    );

    const setMode = useCallback((next: ThemeMode) => {
        setModeState(next);
        setStoredThemeMode(next);
        setIsDark(resolveIsDark(next));
    }, []);

    const toggleLightDark = useCallback(() => {
        const currentlyDark = resolveIsDark(getStoredThemeMode());
        setMode(currentlyDark ? 'light' : 'dark');
    }, [setMode]);

    useEffect(() => {
        applyThemeMode(mode);
        setIsDark(resolveIsDark(mode));

        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onMediaChange = () => {
            if (getStoredThemeMode() === 'system') {
                applyThemeMode('system');
                setIsDark(mq.matches);
            }
        };
        const onThemeEvent = (event: Event) => {
            const detail = (event as CustomEvent<ThemeMode>).detail;
            if (detail === 'system' || detail === 'light' || detail === 'dark') {
                setModeState(detail);
                setIsDark(resolveIsDark(detail));
            }
        };

        mq.addEventListener('change', onMediaChange);
        window.addEventListener(THEME_EVENT, onThemeEvent);
        return () => {
            mq.removeEventListener('change', onMediaChange);
            window.removeEventListener(THEME_EVENT, onThemeEvent);
        };
    }, [mode]);

    return {
        mode,
        isDark,
        setMode,
        toggleLightDark,
    };
}
