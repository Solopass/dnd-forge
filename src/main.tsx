import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/utilities.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlayerDisplayApp } from './components/PlayerDisplayApp';
import { applyUiSize, readUiSize } from './lib/ui-size';
import { UpdateBanner } from './components/app/UpdateBanner';
import { announceUpdate, watchForServiceWorkerUpdate } from './lib/sw-update';

applyUiSize(readUiSize());

const isPlayerDisplay =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('player') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>{isPlayerDisplay ? <PlayerDisplayApp /> : <App />}</ErrorBoundary>
    {!isPlayerDisplay && <UpdateBanner />}
  </React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => watchForServiceWorkerUpdate(reg, () => Boolean(navigator.serviceWorker.controller), announceUpdate))
      .catch(() => {});
  });
}
