import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { defineTelporaEnv } from '../../packages/shared/vite-env.mjs';

const uiRoot = resolve(import.meta.dirname, '../../packages/ui');

export default defineConfig({
    clearScreen: false,
    define: defineTelporaEnv(resolve(import.meta.dirname, '../..')),
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: [
            { find: '@', replacement: resolve(import.meta.dirname, 'src') },
            { find: '@telpora/ui/styles', replacement: resolve(uiRoot, 'src/styles') },
            { find: '@telpora/ui/cn', replacement: resolve(uiRoot, 'src/cn.ts') },
            { find: '@telpora/ui/hooks', replacement: resolve(uiRoot, 'src/hooks') },
            { find: '@telpora/ui/lib', replacement: resolve(uiRoot, 'src/lib') },
            { find: /^@telpora\/ui\/(.+)$/, replacement: `${resolve(uiRoot, 'src/components/ui')}/$1` },
            { find: '@telpora/ui', replacement: resolve(uiRoot, 'src/index.ts') },
            { find: '@telpora/shared', replacement: resolve(import.meta.dirname, '../../packages/shared/src') },
            { find: 'tw-animate-css', replacement: resolve(uiRoot, 'node_modules/tw-animate-css') },
            { find: 'shadcn/tailwind.css', replacement: resolve(uiRoot, 'node_modules/shadcn/dist/tailwind.css') },
            { find: '@fontsource-variable/inter', replacement: resolve(uiRoot, 'node_modules/@fontsource-variable/inter') },
            { find: '@base-ui/react', replacement: resolve(import.meta.dirname, 'node_modules/@base-ui/react') },
            { find: 'class-variance-authority', replacement: resolve(import.meta.dirname, 'node_modules/class-variance-authority') },
            { find: 'clsx', replacement: resolve(import.meta.dirname, 'node_modules/clsx') },
            { find: 'lucide-react', replacement: resolve(import.meta.dirname, 'node_modules/lucide-react') },
            { find: 'tailwind-merge', replacement: resolve(import.meta.dirname, 'node_modules/tailwind-merge') },
            { find: 'react', replacement: resolve(import.meta.dirname, 'node_modules/react') },
            { find: 'react-dom', replacement: resolve(import.meta.dirname, 'node_modules/react-dom') },
        ],
    },
    server: {
        port: 1420,
        strictPort: true,
        host: '127.0.0.1',
        fs: {
            allow: [resolve(import.meta.dirname, '../..')],
        },
    },
    build: {
        target: ['es2022', 'safari16'],
        rollupOptions: {
            input: {
                main: resolve(import.meta.dirname, 'index.html'),
                tray: resolve(import.meta.dirname, 'tray.html'),
            },
        },
    },
});
