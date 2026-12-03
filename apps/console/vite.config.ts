import { resolve } from 'node:path';
import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig, lazyPlugins } from 'vite-plus';

export default defineConfig({
    resolve: {
        alias: {
            '@telpora/ui': resolve(import.meta.dirname, '../../packages/ui/src'),
            '@telpora/shared': resolve(import.meta.dirname, '../../packages/shared/src'),
            '@base-ui/react': resolve(import.meta.dirname, 'node_modules/@base-ui/react'),
            'class-variance-authority': resolve(import.meta.dirname, 'node_modules/class-variance-authority'),
            clsx: resolve(import.meta.dirname, 'node_modules/clsx'),
            'lucide-react': resolve(import.meta.dirname, 'node_modules/lucide-react'),
            'tailwind-merge': resolve(import.meta.dirname, 'node_modules/tailwind-merge'),
            react: resolve(import.meta.dirname, 'node_modules/react'),
            'react-dom': resolve(import.meta.dirname, 'node_modules/react-dom'),
        },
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
        // The app writes to storage/ and Cargo to target/: neither is a change to the frontend.
        watch: { ignored: ['**/storage/**', '**/target/**'] },
    },
});
