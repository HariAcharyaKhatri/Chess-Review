import '@testing-library/jest-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  hydrateOpeningDatabase,
  type OpeningGraphNode,
  type OpeningInfo,
  type OpeningManifest,
} from '../src/chess/openings';

// Polyfill structuredClone and fake IndexedDB if needed in jsdom
if (typeof globalThis.structuredClone === 'undefined') {
  globalThis.structuredClone = (val: any) => JSON.parse(JSON.stringify(val));
}

// Hydrate the real expanded Phase 11.1 opening database once for all Vitest suites
try {
  const baseDir = resolve(process.cwd(), 'public/openings');
  const manifest = JSON.parse(readFileSync(resolve(baseDir, 'manifest.json'), 'utf8')) as OpeningManifest;
  const lines = JSON.parse(readFileSync(resolve(baseDir, 'openingsData.json'), 'utf8')) as OpeningInfo[];
  const graph = JSON.parse(readFileSync(resolve(baseDir, 'openingGraph.json'), 'utf8')) as OpeningGraphNode[];
  hydrateOpeningDatabase(lines, graph, manifest, 0);
} catch (err) {
  console.warn('Failed to hydrate opening database in test setup:', err);
}
