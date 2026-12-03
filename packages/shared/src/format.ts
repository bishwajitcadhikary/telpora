export function prettyJson(raw: string | null | undefined): string {
    if (!raw) return '';
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
            return JSON.stringify(JSON.parse(trimmed), null, 2);
        } catch {
            return raw;
        }
    }
    return raw;
}

export function formatBytes(bytes: number, binary = false): string {
    if (bytes <= 0) return '0 B';
    const units = binary ? ['B', 'KiB', 'MiB', 'GiB', 'TiB'] : ['B', 'KB', 'MB', 'GB', 'TB'];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** exponent;
    return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`;
}

export function formatDuration(ms: number | null | undefined): string {
    if (ms === null || ms === undefined) return '—';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
}

export function formatTime(ms: number): string {
    return new Date(ms).toLocaleTimeString([], {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
}

export function statusTone(status: number | null): string {
    if (status === null) return 'text-muted-foreground';
    if (status < 300) return 'text-emerald-600 dark:text-emerald-400';
    if (status < 400) return 'text-sky-600 dark:text-sky-400';
    if (status < 500) return 'text-amber-600 dark:text-amber-400';
    return 'text-red-600 dark:text-red-400';
}

export function methodTone(method: string): string {
    switch (method.toUpperCase()) {
        case 'GET':
            return 'text-sky-600 dark:text-sky-400';
        case 'POST':
            return 'text-emerald-600 dark:text-emerald-400';
        case 'PUT':
        case 'PATCH':
            return 'text-amber-600 dark:text-amber-400';
        case 'DELETE':
            return 'text-red-600 dark:text-red-400';
        default:
            return 'text-muted-foreground';
    }
}
