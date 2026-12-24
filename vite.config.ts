import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    allowedHosts: ['.tlragso.cc.cd', '.trycloudflare.com'],
  },
  preview: {
    allowedHosts: ['.tlragso.cc.cd', '.trycloudflare.com'],
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vite-preload',
              test: /vite\/preload-helper/,
              priority: 50,
            },
            {
              name: 'vendor-pixi',
              test: /node_modules[\\/]pixi\.js[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-react',
              test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-zod',
              test: /node_modules[\\/]zod[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    maxWorkers: 2,
  },
});
