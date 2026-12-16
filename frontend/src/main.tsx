import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initAutoHideScrollbar } from './utils/initAutoHideScrollbar';
import { initWebVitals } from './utils/webVitals';

initAutoHideScrollbar();
initWebVitals();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);