import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { swPrecachePlugin } from './scripts/sw-plugin.mjs';

// base './' => every asset URL is relative, so the same build works from `/`
// and from a GitHub Pages subpath like https://user.github.io/<repo>/.
export default defineConfig({
  base: './',
  plugins: [react(), swPrecachePlugin()],
  build: { outDir: 'dist', emptyOutDir: true },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
