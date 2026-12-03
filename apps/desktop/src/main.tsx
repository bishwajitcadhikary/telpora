import '@/styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { WorkbenchApp } from '@/workbench-app';

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <WorkbenchApp />
    </StrictMode>,
);
