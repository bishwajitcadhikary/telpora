declare const __TELPORA_ENV__: Record<string, string | undefined> | undefined;

const RAW_ENV: Record<string, string | undefined> = typeof __TELPORA_ENV__ !== 'undefined' ? __TELPORA_ENV__ : {};

function envStr(key: string, fallback: string): string {
    const val = RAW_ENV[key]?.trim();
    return val && val.length > 0 ? val : fallback;
}

function envInt(key: string, fallback: number): number {
    const raw = RAW_ENV[key]?.trim();
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseHost(url: string, fallback: string): string {
    try {
        return new URL(url).host || fallback;
    } catch {
        return fallback;
    }
}

const consoleUrl = envStr('TELPORA_CONSOLE_URL', 'https://telpora.com').replace(/\/+$/, '');
const githubRepo = envStr('TELPORA_GITHUB_REPO', 'telpora/telpora');

export const appConfig = {
    consoleUrl,
    appHost: parseHost(consoleUrl, 'telpora.com'),
    tunnelDomain: envStr('TELPORA_TUNNEL_DOMAIN', 'tlpr.cc'),
    defaultRegion: envStr('TELPORA_DEFAULT_REGION', 'auto'),
    inspectorPort: envInt('TELPORA_INSPECTOR_PORT', 4040),
    maxLoggedRequests: envInt('TELPORA_MAX_LOGGED_REQUESTS', 500),
    appName: envStr('TELPORA_APP_NAME', 'Telpora'),
    appIdentifier: envStr('TELPORA_APP_IDENTIFIER', 'agency.frolax.telpora.desktop'),
    githubRepo,
    githubUrl: `https://github.com/${githubRepo}`,
    releasesUrl: `https://github.com/${githubRepo}/releases`,
    supportEmail: envStr('TELPORA_SUPPORT_EMAIL', 'support@telpora.com'),
} as const;
