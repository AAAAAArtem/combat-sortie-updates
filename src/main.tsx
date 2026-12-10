import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ElectronAuthBridge} from './components/ElectronAuthBridge.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const isExternalAuthBridge =
  params.get('electron_auth') === '1' && !window.desktopAPI?.isDesktop;
const authState = params.get('auth_state') || '';
const includeWorkspaceScopes = params.get('workspace') === '1';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {isExternalAuthBridge ? (
      <ElectronAuthBridge
        authState={authState}
        includeWorkspaceScopes={includeWorkspaceScopes}
      />
    ) : (
      <App />
    )}
  </ErrorBoundary>
);
