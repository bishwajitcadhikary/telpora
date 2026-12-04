import { resolve } from 'node:path';
import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig, lazyPlugins } from 'vite-plus';
import { defineTelporaEnv } from '../../packages/shared/vite-env.mjs';

const uiRoot = resolve(import.meta.dirname, '../../packages/ui');

export default defineConfig({
    define: defineTelporaEnv(resolve(import.meta.dirname, '../..')),
    resolve: {
        alias: [
            { find: '@telpora/ui/styles', replacement: resolve(uiRoot, 'src/styles') },
            { find: '@telpora/ui/cn', replacement: resolve(uiRoot, 'src/cn.ts') },
            { find: '@telpora/ui/hooks', replacement: resolve(uiRoot, 'src/hooks') },
            { find: '@telpora/ui/lib', replacement: resolve(uiRoot, 'src/lib') },
            { find: /^@telpora\/ui\/(.+)$/, replacement: `${resolve(uiRoot, 'src/components/ui')}/$1` },
            { find: '@telpora/ui', replacement: resolve(uiRoot, 'src/index.ts') },
            { find: '@telpora/shared', replacement: resolve(import.meta.dirname, '../../packages/shared/src') },
            { find: 'tw-animate-css', replacement: resolve(uiRoot, 'node_modules/tw-animate-css') },
            { find: 'shadcn/tailwind.css', replacement: resolve(uiRoot, 'node_modules/shadcn/dist/tailwind.css') },
            {
                find: '@fontsource-variable/inter',
                replacement: resolve(uiRoot, 'node_modules/@fontsource-variable/inter'),
            },
            { find: '@base-ui/react', replacement: resolve(import.meta.dirname, 'node_modules/@base-ui/react') },
            {
                find: 'class-variance-authority',
                replacement: resolve(import.meta.dirname, 'node_modules/class-variance-authority'),
            },
            { find: 'clsx', replacement: resolve(import.meta.dirname, 'node_modules/clsx') },
            { find: 'lucide-react', replacement: resolve(import.meta.dirname, 'node_modules/lucide-react') },
            { find: 'tailwind-merge', replacement: resolve(import.meta.dirname, 'node_modules/tailwind-merge') },
            { find: 'react', replacement: resolve(import.meta.dirname, 'node_modules/react') },
            { find: 'react-dom', replacement: resolve(import.meta.dirname, 'node_modules/react-dom') },
        ],
    },
    lint: {
        ignorePatterns: ['public/**', 'bootstrap/ssr/**', 'storage/**', 'target/**'],
        options: { denyWarnings: true, typeAware: true, typeCheck: true },
    },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        ignorePatterns: ['**/*.md', 'resources/views/**'],
    },
    plugins: lazyPlugins(() => [
        laravel({
            input: 'resources/js/app.tsx',
            refresh: ['resources/views/**'],
            // The Rust server uses HTTP by default.
            detectTls: false,
        }),
        inertia(),
        react(),
        tailwindcss(),
    ]),
    server: {
        host: 'localhost',
        fs: {
            allow: [resolve(import.meta.dirname, '../..')],
        },
        // The app writes to storage/ and Cargo to target/: neither is a change to the frontend.
        watch: { ignored: ['**/storage/**', '**/target/**'] },
    },
});
