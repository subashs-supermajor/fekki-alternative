import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import arServer from './arServer.js';
import guideServer from './guideServer.js';

export default defineConfig({
  base: './',
  plugins: [react(), arServer(), guideServer()],
  // Newer syntax is rewritten so that browsers from about 2020 can still run the app
  build: { target: ['es2020', 'chrome80', 'edge80', 'firefox78', 'safari14'] },
});
