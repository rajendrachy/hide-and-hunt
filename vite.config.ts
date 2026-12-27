import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Stamps the service worker with this build's files so each release gets its own cache.
const swAssets = (): Plugin => ({
  name: 'sw-assets', apply: 'build',
  writeBundle(o, bundle) {
    const files = Object.keys(bundle).map(f => '/' + f);
    const file = path.join(o.dir!, 'sw.js');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('__VERSION__', Date.now().toString(36)).replace('__ASSETS__', JSON.stringify(files)));
  },
});

export default defineConfig({
  root: 'client',
  plugins: [react(), swAssets()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          colyseus: ['colyseus.js'],
        },
      },
    },
  },
  server: { host: true, fs: { allow: ['..'] } },
});
