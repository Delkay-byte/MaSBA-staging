import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { initSentry } from './lib/sentry';
import { installCspViolationListener } from './cloud/cloudErrors';

installCspViolationListener();
initSentry();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
