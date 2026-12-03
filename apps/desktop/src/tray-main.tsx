import '@/styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { TrayApp } from '@/tray-app';

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <TrayApp />
    </StrictMode>,
);
