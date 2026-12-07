import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
// Registered before any scene paints so a capture can never catch a fallback face.
import './design/fonts';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Register zero-dependency offline PWA Service Worker only on HTTP(S) production web builds
// (strictly excluded from standalone `file://` single-file HTML deliverables).
if (
  (typeof __PVL_OFFLINE__ === 'undefined' || !__PVL_OFFLINE__)
  && import.meta.env.PROD
  && 'serviceWorker' in navigator
  && window.location.protocol !== 'file:'
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Ignore registration failure on restricted intranet origins.
    });
  });
}
