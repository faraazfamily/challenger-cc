import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { startLanguage } from './i18n';
import './safety'; // before React starts, so an early "can be installed" event is not missed
import './base.css';
import './scorer.css';

startLanguage();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Installable, and opens with no network once visited. The PDF maker is loaded quietly too
// (the service worker keeps it), so "Download PDF" also works at a ground with no signal.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
    setTimeout(() => { import('./pdf.js').catch(() => {}); }, 4000);
  });
}
