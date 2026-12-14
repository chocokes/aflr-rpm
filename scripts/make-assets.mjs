// Generates web-optimised derivatives of the ORIGINAL HIMMEL avatar.
// The original file in assets/original/ is never modified: we only resize it
// (square source -> square outputs, so proportions are preserved exactly).
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const SRC = 'assets/original/kyle-avatar-original.png';
mkdirSync('public/kyle', { recursive: true });

const meta = await sharp(SRC).metadata();
if (meta.width !== meta.height) throw new Error('Avatar is not square; refusing to resize to avoid distortion.');

for (const size of [640, 256, 128]) {
  await sharp(SRC).resize(size, size, { fit: 'fill' }).webp({ quality: 86 }).toFile(`public/kyle/kyle-${size}.webp`);
}
await sharp(SRC).resize(256, 256).png({ compressionLevel: 9 }).toFile('public/kyle/kyle-256.png');

// App icons come from the official master artwork: see scripts/generate-icons.mjs.
console.log('Assets generated from', SRC, `${meta.width}x${meta.height}`);
