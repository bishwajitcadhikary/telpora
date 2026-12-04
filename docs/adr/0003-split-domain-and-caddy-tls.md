# ADR-0003: Split-Domain Topology and Caddy On-Demand TLS

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
Public tunneling SaaS platforms host arbitrary, untrusted third-party web applications on user subdomains. Serving tunnels on the same root domain as the SaaS web dashboard creates two major hazards:
1. **Cookie / Session Exposure:** Compromised or malicious tunnel pages on `evil.telpora.io` can attempt cookie tossing against `telpora.io`.
2. **Domain Reputation Risk:** If an abuser hosts phishing content on a tunnel subdomain, Google Safe Browsing may flag the entire root domain, taking down the SaaS dashboard and docs.

Separately, users bring custom domains that require automated HTTPS certificate issuance without manual cert management or wildcard cert limits.

## Decision
1. **Configurable Split-Domain Routing:**
   - `TELPORA_APP_HOST`: Dedicated domain for the SaaS landing page, User Portal, API, and Super-Admin Panel (e.g., `telpora.frolax.agency`).
   - `TELPORA_TUNNEL_DOMAIN`: Separate root domain for untrusted user tunnels (e.g., `telpora.qzz.io` -> `*.telpora.qzz.io`).
   - **Local Dev Support:** Both settings may point to `telpora.localhost` (with `*.telpora.localhost` for tunnels) so developers don't need two domains locally.
2. **Caddy Reverse Proxy + On-Demand TLS:**
   - Caddy terminates TLS at the edge using a wildcard certificate for `*.TELPORA_TUNNEL_DOMAIN`, a standard cert for `TELPORA_APP_HOST`, and Caddy **On-Demand TLS** for user custom domains.
   - Caddy queries `GET /internal/can-issue-certificate?domain=<host>` (gated to loopback or `X-Telpora-Internal-Secret`) before issuing any certificate.
   - Telpora only returns `200 OK` for configured infrastructure hosts, DNS-verified custom domains, or hosts with a live tunnel; all others receive `404`.
3. **No Layer-4 TLS Passthrough:** All HTTP/WS/SSE tunnel traffic terminates TLS at Caddy, keeping edge policy enforcement (auth, IP filtering, HMAC, rate limiting, interstitial) uniform and simple.

## Consequences
- Session cookies and SaaS domain reputation remain strictly isolated from user tunnel traffic.
- Automated Let's Encrypt/ZeroSSL certificates work seamlessly for arbitrary custom domains without custom ACME state synchronization in Rust.
