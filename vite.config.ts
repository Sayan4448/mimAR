import { defineConfig } from 'vite';
export default defineConfig({ base: './', build: { target: 'chrome120', chunkSizeWarningLimit: 3000 }, server: { port: 5199 } });
