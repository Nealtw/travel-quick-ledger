import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Cloudflare Pages & GitHub Pages compatible static build
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2020',
  },
});
