import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset addresses, so the build runs from any folder: GitHub Pages serves it from /<repository>/.
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@engine': fileURLToPath(new URL('../src', import.meta.url)),
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
  server: {
    port: 3100,
    strictPort: true,
    // The engine lives in ../src, outside this app's folder.
    fs: { allow: ['.', '../src'] },
  },
});
