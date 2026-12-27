import { createRoot } from 'react-dom/client';
import { Root } from './ui/Root.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<Root />);
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}));
