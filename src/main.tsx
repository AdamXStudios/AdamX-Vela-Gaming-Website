import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { SiteShutdownGate } from './components/SiteShutdownGate.tsx';
import { initSupportDiagnostics } from './lib/supportDiagnostics.ts';
import './index.css';

try {
  initSupportDiagnostics();
} catch {
  // Never block app boot if diagnostics setup fails
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <SiteShutdownGate>
      <App />
    </SiteShutdownGate>
  </ErrorBoundary>
);
