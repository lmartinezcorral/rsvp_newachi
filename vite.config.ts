import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// Service worker + lista de precache generados en el build (sin vite-plugin-pwa).
// La versión del SW es el hash de los archivos: cada despliegue con cambios produce un SW nuevo (S-40).
const serviceWorker = (): Plugin => ({
  name: 'rsvp-sw',
  apply: 'build',
  generateBundle(_opts, bundle) {
    const files = ['/', ...Object.keys(bundle).map((f) => '/' + f), '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png'];
    const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(files) });
    const template = readFileSync('src/sw.template.js', 'utf8');
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: template.replace('__VERSION__', version) });
  },
});

export default defineConfig({
  plugins: [serviceWorker()],
  clearScreen: false, // Tauri imprime sus errores en la misma terminal
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
});
