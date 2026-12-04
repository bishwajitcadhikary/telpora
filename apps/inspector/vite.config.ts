import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { defineTelporaEnv } from '../../packages/shared/vite-env.mjs';

export default defineConfig({
    define: defineTelporaEnv(resolve(import.meta.dirname, '../..')),
    plugins: [preact(), tailwindcss()],
    resolve: {
        alias: {
            '@telpora/shared': resolve(import.meta.dirname, '../../packages/shared/src'),
        },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        assetsDir: 'assets',
        target: 'es2022',
    },
    server: {
        proxy: {
            '/api': { target: 'http://127.0.0.1:4040', ws: true },
        },
    },
});
