import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWLIST = [
    'TELPORA_CONSOLE_URL',
    'TELPORA_TUNNEL_DOMAIN',
    'TELPORA_DEFAULT_REGION',
    'TELPORA_INSPECTOR_PORT',
    'TELPORA_MAX_LOGGED_REQUESTS',
    'TELPORA_APP_NAME',
    'TELPORA_APP_IDENTIFIER',
    'TELPORA_GITHUB_REPO',
    'TELPORA_SUPPORT_EMAIL',
];

function parseEnvFile(filePath, target) {
    if (!existsSync(filePath)) return;
    const raw = readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trimStart() : trimmed;
        const eq = normalized.indexOf('=');
        if (eq === -1) continue;
        const key = normalized.slice(0, eq).trim();
        if (!ALLOWLIST.includes(key)) continue;
        let val = normalized.slice(eq + 1).trim();
        if (
            (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
            (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
        ) {
            val = val.slice(1, -1);
        }
        target[key] = val;
    }
}

export function defineTelporaEnv(repoRoot) {
    const resolved = {};
    parseEnvFile(join(repoRoot, '.env.example'), resolved);
    parseEnvFile(join(repoRoot, '.env'), resolved);

    for (const key of ALLOWLIST) {
        const envVal = process.env[key]?.trim();
        if (envVal) {
            resolved[key] = envVal;
        }
    }

    if (!process.env.TELPORA_CONSOLE_URL?.trim() && process.env.VITE_TELPORA_CLOUD_URL?.trim()) {
        resolved.TELPORA_CONSOLE_URL = process.env.VITE_TELPORA_CLOUD_URL.trim();
    }

    return {
        __TELPORA_ENV__: JSON.stringify(resolved),
    };
}
