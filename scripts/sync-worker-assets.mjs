import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyIfChanged(src, dest) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required source asset: ${src}`);
  }
  const srcStat = fs.statSync(src);
  if (fs.existsSync(dest)) {
    const destStat = fs.statSync(dest);
    if (destStat.size === srcStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
      return false;
    }
  }
  fs.copyFileSync(src, dest);
  return true;
}

function removeIfExists(filePath) {
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, { force: true });
  }
}

function main() {
  const enginesDir = path.join(ROOT, 'public', 'engines');
  const modelsDir = path.join(ROOT, 'public', 'models');
  const ortDir = path.join(ROOT, 'public', 'ort');

  ensureDir(enginesDir);
  ensureDir(modelsDir);
  ensureDir(ortDir);

  // Clean legacy Stockfish 10 files if still present
  removeIfExists(path.join(enginesDir, 'stockfish.js'));
  removeIfExists(path.join(enginesDir, 'stockfish.wasm'));
  removeIfExists(path.join(enginesDir, 'stockfish.wasm.js'));

  const sfBinDir = path.join(ROOT, 'node_modules', 'stockfish', 'bin');
  const engineFiles = [
    'stockfish-19-lite-single.js',
    'stockfish-19-lite-single.wasm',
    'stockfish-19-single.js',
    'stockfish-19-single.wasm',
    'stockfish-19-asm.js',
  ];
  for (const file of engineFiles) {
    copyIfChanged(path.join(sfBinDir, file), path.join(enginesDir, file));
  }
  copyIfChanged(
    path.join(ROOT, 'node_modules', 'stockfish', 'Copying.txt'),
    path.join(enginesDir, 'STOCKFISH_LICENSE.txt')
  );

  // Sync Maia3-5M ONNX checkpoint + metadata
  const maiaModelsDir = path.join(ROOT, 'node_modules', 'maia3-js', 'models');
  copyIfChanged(path.join(maiaModelsDir, 'maia3_5m.onnx'), path.join(modelsDir, 'maia3_5m.onnx'));
  copyIfChanged(path.join(maiaModelsDir, 'maia3_5m.onnx.json'), path.join(modelsDir, 'maia3_5m.onnx.json'));

  // Sync onnxruntime-web WASM glue assets (both standard and JSEP builds used by modern ORT)
  const ortDistDir = path.join(ROOT, 'node_modules', 'onnxruntime-web', 'dist');
  const ortFiles = [
    'ort-wasm-simd-threaded.mjs',
    'ort-wasm-simd-threaded.wasm',
    'ort-wasm-simd-threaded.jsep.mjs',
    'ort-wasm-simd-threaded.jsep.wasm',
  ];
  for (const file of ortFiles) {
    copyIfChanged(path.join(ortDistDir, file), path.join(ortDir, file));
  }

  console.log('[sync-worker-assets] Synced Stockfish 19 NNUE, Maia-3 5M ONNX, and ONNX Runtime Web assets.');
}

main();
