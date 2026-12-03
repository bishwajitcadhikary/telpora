import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    clearScreen: false,
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: {
            '@': resolve(import.meta.dirname, 'src'),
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
    server: {
        port: 1420,
        strictPort: true,
        host: '127.0.0.1',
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
