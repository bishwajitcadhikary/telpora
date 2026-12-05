export interface EdgePipelineStage {
    step: string;
    name: string;
    shortName: string;
    rejectCode: string;
    flag: string;
    detail: string;
    shortDetail: string;
}

/**
 * Canonical 7-stage evaluation order implemented by `telpora-edge`.
 * Shared across homepage gauntlet, `/features`, and `/security` so copy never drifts.
 */
export const EDGE_PIPELINE_STAGES: EdgePipelineStage[] = [
    {
        step: '01',
        name: 'Host & Route Lookup',
        shortName: 'Host & Route Lookup',
        rejectCode: '404 / Inbox',
        flag: '--subdomain, --domain',
        detail: 'Resolves the active edge tunnel route. If the developer is offline and Cloud Webhook Inbox is enabled on the reserved subdomain, captures the payload durably for replay.',
        shortDetail: 'Resolves active tunnel or queues to offline Webhook Inbox',
    },
    {
        step: '02',
        name: 'IP CIDR & Presets',
        shortName: 'IP CIDR & Presets',
        rejectCode: '403 Forbidden',
        flag: '--deny-ip, --allow-ip, --allow-preset stripe',
        detail: 'Extracts the verified client IP from trusted proxy CIDRs. Evaluates explicit deny lists before allow lists and daily-synced provider IP presets (Stripe, GitHub).',
        shortDetail: 'Evaluates deny/allow CIDRs & Stripe/GitHub IP presets',
    },
    {
        step: '03',
        name: 'Payload & Rate Limit',
        shortName: 'Payload & Rate Limit',
        rejectCode: '413 / 429',
        flag: '--max-body, --rate-limit',
        detail: 'Enforces the stricter of your plan or tunnel body size limit and per-tunnel sliding-window rate limits before opening a Yamux stream to localhost.',
        shortDetail: 'Caps body size & Redis sliding-window requests per minute',
    },
    {
        step: '04',
        name: 'Anti-Phishing Interstitial',
        shortName: 'Browser Interstitial',
        rejectCode: 'Signed Cookie',
        flag: 'Free tier browser HTML',
        detail: 'On Free-tier browser HTML navigations, displays a host confirmation screen and sets an HMAC-signed 24-hour host-pinned cookie. APIs and Pro plans bypass automatically.',
        shortDetail: 'Host confirmation screen on Free-tier browser HTML hits',
    },
    {
        step: '05',
        name: 'Edge Webhook HMAC',
        shortName: 'Edge Webhook HMAC',
        rejectCode: '401 Unauthorized',
        flag: '--verify-webhook stripe:whsec_...',
        detail: 'Verifies Stripe, GitHub, Slack, Shopify, and Paddle webhook HMAC signatures in constant time (with ±5m replay window) at the edge before forwarding.',
        shortDetail: 'Constant-time Stripe/GitHub/Slack/Shopify/Paddle check',
    },
    {
        step: '06',
        name: 'Auth Gate (Basic / Bearer / OTP)',
        shortName: 'Auth Gate',
        rejectCode: '401 / Email OTP',
        flag: '--basic-auth, --bearer-token, --email-auth',
        detail: 'Gates browser or API traffic with constant-time Basic Auth, Bearer tokens, or 6-digit Email OTP + Magic Link pinned to a host-scoped HttpOnly cookie.',
        shortDetail: 'Basic Auth, scoped Bearer token, or Email OTP cookie',
    },
    {
        step: '07',
        name: 'Header Rewrite & Yamux',
        shortName: 'Header Rewrite & Yamux',
        rejectCode: 'Proxied Stream',
        flag: '--host-header, --request-header, --response-header',
        detail: 'Applies configured request/response header mutations, injects X-Forwarded-* and X-Telpora-Request-Id, and opens a multiplexed Yamux binary stream to your machine.',
        shortDetail: 'Mutates headers & streams via Yamux to localhost',
    },
];
