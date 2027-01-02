import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './styles.css';
import { registerServiceWorker } from './push.js';
import { captureTabletMode, tabletBack } from './tablet.js';

captureTabletMode();
// En la tablet no hace falta el service worker de los avisos.
if (!tabletBack()) registerServiceWorker();

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
