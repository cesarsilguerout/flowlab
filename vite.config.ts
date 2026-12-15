import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // Without this the minifier drops -webkit-backdrop-filter, and Safari before 18 shows no blur.
    cssTarget: ['chrome107', 'safari15', 'firefox104'],
    chunkSizeWarningLimit: 1600,
    rollupOptions: { output: { manualChunks: { three: ['three'], katex: ['katex'] } } },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
