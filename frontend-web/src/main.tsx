import 'leaflet/dist/leaflet.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { I18nProvider } from './lib/i18n';
import { listenForInstall } from './lib/install';
import { registerServiceWorker } from './lib/push';

listenForInstall();
// Without it the site still works, only not offline and without alerts.
if ('serviceWorker' in navigator) registerServiceWorker().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>
);
