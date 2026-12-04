import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './index.css';
import { coordinatorInvitations } from './features/coordinator/coordinator-session';
import { guestInvitations } from './features/guest-registration/guest-session';

coordinatorInvitations.capture();
guestInvitations.capture();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Missing #root element in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
