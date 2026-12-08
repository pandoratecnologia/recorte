import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Build da extensão do Chrome: npm run build:extension → dist-extension/ (carregar sem compactação).
export default defineConfig({
  root: resolve(__dirname, 'extension'),
  publicDir: resolve(__dirname, 'extension/static'),
  base: './',
  envDir: __dirname,
  plugins: [react()],
  build: {
    outDir: resolve(__dirname, 'dist-extension'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'extension/popup.html'),
        background: resolve(__dirname, 'extension/background.ts'),
      },
      output: { entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js', assetFileNames: 'assets/[name]-[hash][extname]' },
    },
  },
});
