export {
    formatBytes,
    formatDuration,
    formatTime,
    methodTone,
    prettyJson as prettyBody,
    statusTone,
} from '@telpora/shared/format';

export function cn(...parts: Array<string | false | null | undefined>): string {
    return parts.filter(Boolean).join(' ');
}
