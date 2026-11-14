import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './index.css';
import { captureCoordinatorInvitation } from './features/coordinator/coordinator-session';
import { captureGuestInvitation } from './features/guest-registration/guest-session';

captureCoordinatorInvitation();
captureGuestInvitation();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Missing #root element in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
