import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { unlock } from './sound';
import { unlockVoice } from './voice';

// Browsers only allow audio after a touch or key press.
const unlockAudio = () => { unlock(); unlockVoice(); };
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);

createRoot(document.getElementById('root')!).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
