// Self-hosts the on-device engines so nothing loads from third-party CDNs and they can work offline:
//  - ONNX Runtime Web (used by Transformers.js for local HIMMEL inference)  -> public/ort/
//  - Tesseract.js worker + core + language data (OCR for reviewer import) -> public/tesseract/
//  - PDF.js character maps, standard fonts and image-decoder wasm (reviewer import) -> public/pdfjs/
// Also writes a manifest with SHA-256 hashes so the app can verify integrity after download.
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function hashFile(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex');
}
function copy(src, destDir, name = src.split('/').pop()) {
  mkdirSync(destDir, { recursive: true });
  const dest = join(destDir, name);
  copyFileSync(src, dest);
  return { path: '/' + dest.replace(/^public\//, ''), size: statSync(dest).size, sha256: hashFile(dest) };
}

const ortDist = 'node_modules/onnxruntime-web/dist';
const ort = {
  // WebGPU-capable build (used when navigator.gpu is available)
  webgpu: [copy(`${ortDist}/ort-wasm-simd-threaded.asyncify.mjs`, 'public/ort'), copy(`${ortDist}/ort-wasm-simd-threaded.asyncify.wasm`, 'public/ort')],
  // CPU-only build (smaller; used when WebGPU is unavailable)
  wasm: [copy(`${ortDist}/ort-wasm-simd-threaded.mjs`, 'public/ort'), copy(`${ortDist}/ort-wasm-simd-threaded.wasm`, 'public/ort')],
};
const ortVersion = JSON.parse(readFileSync('node_modules/onnxruntime-web/package.json', 'utf8')).version;
writeFileSync('public/ort/manifest.json', JSON.stringify({ version: ortVersion, ...ort }, null, 1));

const tessCore = 'node_modules/tesseract.js-core';
const tesseract = [
  copy('node_modules/tesseract.js/dist/worker.min.js', 'public/tesseract'),
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map((f) => copy(`${tessCore}/${f}`, 'public/tesseract/core')),
];
for (const lang of ['eng', 'fil']) {
  const src = `assets/tessdata/${lang}.traineddata.gz`;
  if (!existsSync(src)) throw new Error(`Missing ${src}`);
  tesseract.push(copy(src, 'public/tesseract/lang'));
}
writeFileSync('public/tesseract/manifest.json', JSON.stringify({ files: tesseract }, null, 1));
// PDF.js support data: needed to read PDFs with CJK/legacy encodings, non-embedded fonts and JPEG2000/JBIG2 scans.
const pdfjs = 'node_modules/pdfjs-dist';
for (const dir of ['cmaps', 'standard_fonts', 'iccs']) cpSync(`${pdfjs}/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
mkdirSync('public/pdfjs/wasm', { recursive: true });
for (const f of ['openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'jbig2.wasm', 'jbig2_nowasm_fallback.js', 'qcms_bg.wasm']) copyFileSync(`${pdfjs}/wasm/${f}`, `public/pdfjs/wasm/${f}`);

console.log(`Runtime assets: ORT ${ortVersion} (${ort.webgpu.length + ort.wasm.length} files), Tesseract (${tesseract.length} files)`);
