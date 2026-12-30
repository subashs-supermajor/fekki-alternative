import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import arServer from './arServer.js';

export default defineConfig({ base: './', plugins: [react(), arServer()] });
