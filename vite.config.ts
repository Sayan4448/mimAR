import { defineConfig } from 'vite';
import { version } from './package.json';
export default defineConfig({ base: './', define: { __VERSION__: JSON.stringify(version) }, build: { target: 'chrome120', chunkSizeWarningLimit: 3000 }, server: { port: 5199 } });
