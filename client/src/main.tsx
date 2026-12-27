import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { unlock } from './sound';

// Browsers only allow audio after a touch or key press.
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);

createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
