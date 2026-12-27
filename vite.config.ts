import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base './' erlaubt GitHub Pages, Vercel und jeden anderen Webspace ohne Anpassung.
export default defineConfig({ base: './', plugins: [react(), tailwindcss()] });
