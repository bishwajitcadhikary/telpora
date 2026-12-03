import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';
import { Toaster } from '@telpora/ui/toast';
import { TooltipProvider } from '@telpora/ui/tooltip';

void createInertiaApp({
    serverHead: true,
    progress: {
        color: '#10b981',
    },
    withApp(app) {
        return (
            <TooltipProvider>
                <Toaster>{app}</Toaster>
            </TooltipProvider>
        );
    },
});

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
