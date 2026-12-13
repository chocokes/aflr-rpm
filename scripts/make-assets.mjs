// Generates web-optimised derivatives of the ORIGINAL KYLE avatar and the app icons.
// The original file in assets/original/ is never modified: we only resize it
// (square source -> square outputs, so proportions are preserved exactly).
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';

const SRC = 'assets/original/kyle-avatar-original.png';
mkdirSync('public/kyle', { recursive: true });
mkdirSync('public/icons', { recursive: true });

const meta = await sharp(SRC).metadata();
if (meta.width !== meta.height) throw new Error('Avatar is not square; refusing to resize to avoid distortion.');

for (const size of [640, 256, 128]) {
  await sharp(SRC).resize(size, size, { fit: 'fill' }).webp({ quality: 86 }).toFile(`public/kyle/kyle-${size}.webp`);
}
await sharp(SRC).resize(256, 256).png({ compressionLevel: 9 }).toFile('public/kyle/kyle-256.png');

// App icon: psi glyph (the symbol of psychology) on the brand gradient.
const glyph = (scale) => `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)" fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round" stroke-linejoin="round">
    <path d="M150 150 V222 Q150 318 256 318 Q362 318 362 222 V150"/>
    <path d="M256 118 V398"/>
    <path d="M196 398 H316"/>
  </g>`;
const bg = `
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2b4dd8"/><stop offset="0.55" stop-color="#5b3fd6"/><stop offset="1" stop-color="#8b5cf6"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.3" cy="0.2" r="0.8">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.35"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>`;
const roundedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg}
  <rect width="512" height="512" rx="112" fill="url(#g)"/><rect width="512" height="512" rx="112" fill="url(#glow)"/>${glyph(1)}</svg>`;
const maskableSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg}
  <rect width="512" height="512" fill="url(#g)"/><rect width="512" height="512" fill="url(#glow)"/>${glyph(0.72)}</svg>`;

writeFileSync('public/icons/favicon.svg', roundedSvg);
for (const size of [192, 512]) await sharp(Buffer.from(roundedSvg)).resize(size, size).png().toFile(`public/icons/icon-${size}.png`);
for (const size of [192, 512]) await sharp(Buffer.from(maskableSvg)).resize(size, size).png().toFile(`public/icons/maskable-${size}.png`);
await sharp(Buffer.from(maskableSvg)).resize(180, 180).png().toFile('public/icons/apple-touch-icon.png');
await sharp(Buffer.from(roundedSvg)).resize(32, 32).png().toFile('public/icons/favicon-32.png');
console.log('Assets generated from', SRC, `${meta.width}x${meta.height}`);
