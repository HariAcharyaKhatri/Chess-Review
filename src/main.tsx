import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import {
  applyThemeMode,
  ensureSystemThemeListener,
  getStoredThemeMode,
} from './utils/themeManager';
import { loadAppearancePreferences, preloadPieceSet } from './utils/appearancePreferences';

applyThemeMode(getStoredThemeMode(), false);
ensureSystemThemeListener();
preloadPieceSet(loadAppearancePreferences().pieceStyle);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
