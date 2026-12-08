import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initDb } from './lib/db';
import { isDesktop } from './lib/platform';
import './styles.css';

initDb();

if ('serviceWorker' in navigator && !isDesktop && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => null);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
