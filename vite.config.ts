import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

/**
 * Removes redundant hashed onnxruntime-web WASM binaries from `dist/assets/`
 * because `scripts/sync-worker-assets.mjs` serves exact un-hashed runtime WASM
 * files from `public/ort/` -> `dist/ort/`, where `maiaHumanService` points
 * `ort.env.wasm.wasmPaths = './ort/'`.
 */
function excludeDuplicateOrtWasmPlugin(): Plugin {
  return {
    name: 'exclude-duplicate-ort-wasm',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/^assets\/ort-wasm-.*\.wasm$/i.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), excludeDuplicateOrtWasmPlugin()],
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('openingsData.json')) {
            return 'openings-db';
          }
          if (id.includes('node_modules/maia3-js') || id.includes('node_modules/onnxruntime-web')) {
            return 'maia';
          }
          if (id.includes('node_modules/recharts')) {
            return 'charts';
          }
          if (id.includes('node_modules/chess.js')) {
            return 'chess';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'icons';
          }
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react-router-dom')
          ) {
            return 'vendor';
          }
        },
      },
    },
  },
  // @ts-expect-error vitest config
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './tests/setup.ts',
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'],
  },
});
