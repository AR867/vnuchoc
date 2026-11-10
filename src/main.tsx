import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { purgeLegacySeeds } from './utils/legacySeeds.ts';

// Proactively unregister any stale Workbox service workers & caches that could serve outdated asset hashes
if (typeof window !== 'undefined') {
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const reg of registrations) {
            reg.unregister().catch(() => {});
          }
        })
        .catch(() => {});
    }
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => {
          for (const key of keys) {
            caches.delete(key).catch(() => {});
          }
        })
        .catch(() => {});
    }
  } catch {
    // ignore in restricted environments
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
  // Remove reminders / notifications that older versions invented (only untouched copies; see utils/legacySeeds.ts).
  try {
    purgeLegacySeeds(window.localStorage);
  } catch {
    /* storage blocked */
  }
  createRoot(rootElement).render(<App />);
}

