import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AppProvider } from './state';
import { SyncProvider } from './sync';
import { captureAuthCallback } from './lib/authUrl';
import './styles.css';

// Consume + strip Supabase auth-callback params (?code=…, #error=…) before the
// hash router reads location.hash for the first time.
captureAuthCallback();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProvider>
      <SyncProvider>
        <App />
      </SyncProvider>
    </AppProvider>
  </StrictMode>,
);

// Relative URL + relative scope: works at "/" and under a GitHub Pages subpath.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { /* offline support is best-effort */ });
  });
}
