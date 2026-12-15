import '@fontsource/wix-madefor-display/600.css';
import '@fontsource/wix-madefor-display/700.css';
import '@fontsource/instrument-sans/400.css';
import '@fontsource/instrument-sans/500.css';
import '@fontsource/instrument-sans/600.css';
import '@fontsource/instrument-sans/700.css';
import '@fontsource/spline-sans-mono/500.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { browser } from 'wxt/browser';
import { installGlobalErrorCapture, recordRecentError } from '../../lib/storage/error-log';
import App from './App';
import './styles.css';

installGlobalErrorCapture('sidepanel', {
  onEntry: (entry) => {
    browser.runtime.sendMessage({ type: 'RECORD_RUNTIME_ERROR', entry }).catch(() => {
      void recordRecentError(entry);
    });
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
