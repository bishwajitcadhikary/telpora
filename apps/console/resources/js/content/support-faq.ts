export interface SupportTopic {
    id: string;
    category: 'Installation' | 'Tunnels & Networking' | 'Custom Domains' | 'Security & Auth';
    question: string;
    answer: string;
    command?: string;
}

export const SUPPORT_TOPICS: SupportTopic[] = [
    {
        id: 'macos-damaged',
        category: 'Installation',
        question: 'macOS says "Telpora.app is damaged and can’t be opened" after downloading the .dmg',
        answer: 'Alpha macOS builds are not Apple-notarized yet, so browsers attach the com.apple.quarantine extended attribute to downloaded .dmg files. Install via Homebrew Cask (which clears it automatically) or clear the quarantine attribute once in Terminal:',
        command: 'xattr -cr /Applications/Telpora.app',
    },
    {
        id: 'daemon-socket',
        category: 'Tunnels & Networking',
        question: 'CLI says it cannot reach the local telporad daemon or port 4040 is busy',
        answer: 'Telpora automatically increments the Local Inspector port if 4040 is taken, and auto-spawns telporad when needed. If a previous crash left a stale socket, restart the daemon cleanly or inspect its runtime logs:',
        command: 'telpora daemon restart && telpora logs -n 50',
    },
    {
        id: 'vite-public-hot',
        category: 'Tunnels & Networking',
        question: 'Vite assets fail to load over my public tunnel URL',
        answer: 'Run `telpora share` inside your project root (where `public/hot` exists) without `--no-vite`. Telpora detects Vite automatically, opens a paired tunnel for the dev server, rewrites `public/hot`, and restores it when you exit.',
        command: 'telpora share --subdomain my-vite-app',
    },
    {
        id: 'custom-domain-verify',
        category: 'Custom Domains',
        question: 'My custom domain DNS verification stays pending',
        answer: 'Ensure both the CNAME record pointing to your tunnel domain and the `_telpora-verify.<host>` TXT record match the exact token shown in Console. DNS TTL propagation usually completes within 1–5 minutes; verify from your terminal using dig:',
        command: 'dig +short TXT _telpora-verify.hooks.yourdomain.com',
    },
    {
        id: 'webhook-hmac-401',
        category: 'Security & Auth',
        question: 'Webhooks return 401 Unauthorized when `--verify-webhook` is enabled',
        answer: 'Verify that the signing secret matches the exact endpoint secret from Stripe (`whsec_...`), GitHub, Slack, Shopify, or Paddle, and that no intermediate proxy modifies the raw request body before it reaches `telpora-edge`.',
    },
    {
        id: 'ci-auth-token',
        category: 'Security & Auth',
        question: 'How do I authenticate Telpora in GitHub Actions or Docker without a browser?',
        answer: 'Mint a scoped API token (`tunnel:http`) in the Telpora Console, export it as `TELPORA_TOKEN`, and pass `--standalone` so the CLI runs directly inside the container without spawning a background daemon:',
        command: 'TELPORA_TOKEN="$SECRET" telpora share 3000 --standalone --json',
    },
];
