import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './globals.css';
import { App } from '@/features/app/App';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element to draw the game in');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
