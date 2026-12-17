import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import Icons from 'unplugin-icons/vite';

export default defineConfig({
  // Same icon plugin as vite.config.ts: components under test import
  // `~icons/...` virtual modules, which vite resolves at build time.
  plugins: [react(), Icons({ compiler: 'jsx', jsx: 'react' })],
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.{test,spec}.{ts,tsx}', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'text'],
    },
  },
});
