import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base './' erlaubt GitHub Pages, Vercel und jeden anderen Webspace ohne Anpassung.
export default defineConfig({ base: './', define: { __BUILD__: JSON.stringify(new Date().toISOString()) }, plugins: [react(), tailwindcss()] });
