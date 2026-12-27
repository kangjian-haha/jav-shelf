import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import './styles/components.css';
import { applyThemeConfig, getStoredThemeConfig } from './themes/themes';
import { App } from './App';

applyThemeConfig(getStoredThemeConfig());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
