import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    const isTopWindow = window.self === window.top;
    if (isTopWindow) {
      registerSW({ immediate: true });
    }
  } catch {
    // Abaikan registrasi ServiceWorker saat berada dalam mode blokir cookie pihak ketiga
  }
}

createRoot(document.getElementById('root')!).render(<App />);
