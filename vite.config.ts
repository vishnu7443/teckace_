import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name(id) {
                if (id.includes('node_modules')) {
                  if (
                    id.includes('react-router') ||
                    id.includes('react-dom') ||
                    id.includes('/react/')
                  ) {
                    return 'vendor-react';
                  }
                  if (id.includes('@tanstack/react-query')) {
                    return 'vendor-query';
                  }
                  if (id.includes('lucide-react')) {
                    return 'vendor-icons';
                  }
                  if (id.includes('zod')) {
                    return 'vendor-zod';
                  }
                }
                return null;
              },
            },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.{test,spec}.{ts,tsx}'],
    css: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
    maxWorkers: 3,
  },
});
