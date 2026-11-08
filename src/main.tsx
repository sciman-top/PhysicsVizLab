import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// Registered before any scene paints so a capture can never catch a fallback face.
import './design/fonts';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
