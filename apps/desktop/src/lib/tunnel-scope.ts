import { appConfig } from '@telpora/shared/config';
import type { ManagedTunnelSnapshot, PausedRequest, TrafficEntry, TunnelScopeContext } from '@/lib/types';

export function getTunnelScopeKey(tunnel: ManagedTunnelSnapshot): string {
    if (tunnel.scope_key && tunnel.scope_key.trim().length > 0) {
        return tunnel.scope_key;
    }
    if (tunnel.subdomain && tunnel.subdomain.trim().length > 0) {
        return `${tunnel.kind}:${tunnel.subdomain.trim().toLowerCase()}`;
    }
    return `${tunnel.kind}:${tunnel.name.trim().toLowerCase()}`;
}

export function getTunnelScopeContext(tunnel: ManagedTunnelSnapshot): TunnelScopeContext {
    return {
        tunnelId: tunnel.id,
        scopeKey: getTunnelScopeKey(tunnel),
        tunnelKeys: tunnel.tunnel_keys ?? [],
        label: tunnel.name,
        publicUrl: tunnel.public_urls[0],
        localTarget: tunnel.local_target,
    };
}

export function getEntryScopeKey(entry: TrafficEntry): string {
    if (entry.scope_key && entry.scope_key.trim().length > 0) {
        return entry.scope_key;
    }
    return entry.tunnel_key;
}

export function entryMatchesScope(
    entry: TrafficEntry,
    scope: Pick<TunnelScopeContext, 'scopeKey' | 'tunnelKeys'>,
): boolean {
    const entryScope = getEntryScopeKey(entry);
    if (entryScope === scope.scopeKey || entry.tunnel_key === scope.scopeKey) {
        return true;
    }
    return scope.tunnelKeys.includes(entry.tunnel_key) || scope.tunnelKeys.includes(entryScope);
}

export function entryMatchesTunnel(entry: TrafficEntry, tunnel: ManagedTunnelSnapshot): boolean {
    const ctx = getTunnelScopeContext(tunnel);
    if (entryMatchesScope(entry, ctx)) {
        return true;
    }
    if (entry.public_url && tunnel.public_urls.includes(entry.public_url)) {
        return true;
    }
    return false;
}

export function pausedMatchesScope(
    req: PausedRequest,
    scope: Pick<TunnelScopeContext, 'scopeKey' | 'tunnelKeys'>,
): boolean {
    const reqScope = req.scope_key && req.scope_key.trim().length > 0 ? req.scope_key : req.tunnel_key;
    if (reqScope === scope.scopeKey || req.tunnel_key === scope.scopeKey) {
        return true;
    }
    return scope.tunnelKeys.includes(req.tunnel_key) || scope.tunnelKeys.includes(reqScope);
}

export function pausedMatchesTunnel(req: PausedRequest, tunnel: ManagedTunnelSnapshot): boolean {
    const ctx = getTunnelScopeContext(tunnel);
    if (pausedMatchesScope(req, ctx)) {
        return true;
    }
    if (req.public_url && tunnel.public_urls.includes(req.public_url)) {
        return true;
    }
    return false;
}

export function ruleMatchesScope(
    ruleTunnelKey: string | null | undefined,
    scope: Pick<TunnelScopeContext, 'scopeKey' | 'tunnelKeys'>,
): boolean {
    if (!ruleTunnelKey || !ruleTunnelKey.trim()) {
        return false;
    }
    const trimmed = ruleTunnelKey.trim();
    return trimmed === scope.scopeKey || scope.tunnelKeys.includes(trimmed);
}

export function formatScopeLabel(scopeOrKey: string | null | undefined, tunnels: ManagedTunnelSnapshot[]): string {
    if (!scopeOrKey || !scopeOrKey.trim()) {
        return 'Global (All Tunnels)';
    }
    const match = tunnels.find(
        (t) =>
            getTunnelScopeKey(t) === scopeOrKey ||
            (t.tunnel_keys ?? []).includes(scopeOrKey) ||
            t.name === scopeOrKey,
    );
    if (match) {
        return match.name;
    }
    return scopeOrKey.replace(/^(http|static|tcp|stack):/, '');
}

export function findTunnelByScopeOrName(
    tunnels: ManagedTunnelSnapshot[],
    opts: { scopeKey?: string | null; tunnelName?: string | null; subdomain?: string | null },
): ManagedTunnelSnapshot | undefined {
    if (opts.scopeKey) {
        const byScope = tunnels.find(
            (t) => getTunnelScopeKey(t) === opts.scopeKey || (t.tunnel_keys ?? []).includes(opts.scopeKey!),
        );
        if (byScope) return byScope;
    }
    if (opts.tunnelName) {
        const byName = tunnels.find(
            (t) =>
                t.name === opts.tunnelName ||
                (t.tunnel_keys ?? []).includes(opts.tunnelName!) ||
                getTunnelScopeKey(t) === opts.tunnelName,
        );
        if (byName) return byName;
    }
    if (opts.subdomain) {
        const lower = opts.subdomain.toLowerCase();
        const bySub = tunnels.find(
            (t) =>
                t.subdomain?.toLowerCase() === lower ||
                t.public_urls.some((u) => u.toLowerCase().includes(`://${lower}.`)),
        );
        if (bySub) return bySub;
    }
    return undefined;
}

export function formatUptime(startedAtMs: number, nowMs = Date.now()): string {
    const secs = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m ${secs % 60}s`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ${mins % 60}m`;
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
}

export function detectTcpConnectCommand(publicUrl: string, localTarget: string): { label: string; command: string } {
    const cleaned = publicUrl.replace(/^tcp:\/\//i, '');
    const [host = appConfig.tunnelDomain, port = '10000'] = cleaned.split(':');
    const localPort = localTarget.split(':').pop() ?? '';
    switch (localPort) {
        case '5432':
            return { label: 'PostgreSQL', command: `psql -h ${host} -p ${port} -U postgres` };
        case '3306':
            return { label: 'MySQL', command: `mysql -h ${host} -P ${port} -u root -p` };
        case '6379':
            return { label: 'Redis', command: `redis-cli -h ${host} -p ${port}` };
        case '22':
            return { label: 'SSH', command: `ssh -p ${port} user@${host}` };
        case '27017':
            return { label: 'MongoDB', command: `mongosh "mongodb://${host}:${port}"` };
        default:
            return { label: 'Netcat', command: `nc ${host} ${port}` };
    }
}
