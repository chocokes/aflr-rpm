// Generates every AFLR RPm icon from the official master artwork.
//   Source (never modified): public/assets/aflr-app-icon-master.png (square, 1254×1254)
//   Run: node scripts/generate-icons.mjs
//
// Variants
//  - Standard ("any") icons keep the artwork's own rounded tile; the pure-black corners of the
//    master become transparent so the tile sits cleanly on any background (Windows, Chrome).
//  - Apple sizes (152/167/180, apple-touch-icon) are opaque: iOS fills transparency with black
//    and applies its own corner mask, so the corners are filled with the brand navy instead.
//  - Maskable icons scale the artwork to 78% over a blurred, darkened copy of itself, so HIMMEL's
//    face and the AFLR RPm lettering sit inside the 80% safe-zone circle. A circular launcher
//    mask can trim the ends of the small tagline and the tile's corners (checked visually).
//  - 16 and 32 px favicons use a simplified variant: a crop of HIMMEL's face from the same master
//    (at those sizes the full artwork's lettering is unreadable). The master is not altered.
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const MASTER = 'public/assets/aflr-app-icon-master.png';
const NAVY = { r: 0x05, g: 0x0d, b: 0x24 }; // #050D24 (manifest background)
const FACE = { left: 330, top: 40, width: 600, height: 600 }; // HIMMEL's face in master coordinates
mkdirSync('public/icons', { recursive: true });

const meta = await sharp(MASTER).metadata();
if (meta.width !== meta.height) throw new Error(`Master must be square, got ${meta.width}×${meta.height}`);
const N = meta.width;
const scale = N / 1254;

/* ---------- Transparency mask for the rounded tile ---------- */
// Flood-fill the near-black area from the four corners (only pixels connected to a corner, so
// dark pixels inside the artwork are untouched), then soften the edge by one pixel.
const { data } = await sharp(MASTER).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const outside = new Uint8Array(N * N);
const dark = (i) => data[i * 3] + data[i * 3 + 1] + data[i * 3 + 2] <= 40;
const stack = [0, N - 1, N * (N - 1), N * N - 1];
while (stack.length) {
  const i = stack.pop();
  if (outside[i] || !dark(i)) continue;
  outside[i] = 1;
  const x = i % N, y = (i / N) | 0;
  if (x > 0) stack.push(i - 1);
  if (x < N - 1) stack.push(i + 1);
  if (y > 0) stack.push(i - N);
  if (y < N - 1) stack.push(i + N);
}
const alpha = Buffer.alloc(N * N);
for (let i = 0; i < N * N; i++) alpha[i] = outside[i] ? 0 : 255;
const softAlpha = await sharp(alpha, { raw: { width: N, height: N, channels: 1 } }).blur(0.8 * scale + 0.3).extractChannel(0).raw().toBuffer();
const rgba = Buffer.alloc(N * N * 4);
for (let i = 0; i < N * N; i++) {
  rgba[i * 4] = data[i * 3]; rgba[i * 4 + 1] = data[i * 3 + 1]; rgba[i * 4 + 2] = data[i * 3 + 2]; rgba[i * 4 + 3] = softAlpha[i];
}
const tile = await sharp(rgba, { raw: { width: N, height: N, channels: 4 } }).png().toBuffer();
const opaqueTile = await sharp(tile).flatten({ background: NAVY }).png().toBuffer();

/* ---------- Writers ---------- */
const png = (img) => img.png({ compressionLevel: 9, adaptiveFiltering: true, effort: 10 });
const written = [];
async function out(path, img) {
  await png(img).toFile(path);
  written.push(path);
}
const resize = (buf, size) => sharp(buf).resize(size, size, { kernel: 'lanczos3' });

// Standard icons (transparent corners).
for (const size of [72, 96, 128, 144, 192, 384, 512]) await out(`public/icons/icon-${size}.png`, resize(tile, size));
// Apple sizes (opaque, iOS masks the corners itself).
for (const size of [152, 167, 180]) await out(`public/icons/icon-${size}.png`, resize(opaqueTile, size));
await out('public/apple-touch-icon.png', resize(opaqueTile, 180));

// Maskable icons: artwork at 78% over a blurred copy of itself.
for (const size of [192, 512]) {
  const inner = Math.round(size * 0.78);
  const bg = await sharp(opaqueTile).resize(size, size, { kernel: 'lanczos3' }).blur(size * 0.06).modulate({ brightness: 0.55, saturation: 1.1 }).png().toBuffer();
  const fg = await sharp(tile).resize(inner, inner, { kernel: 'lanczos3' }).png().toBuffer();
  const off = Math.round((size - inner) / 2);
  await out(`public/icons/icon-maskable-${size}.png`, sharp(bg).composite([{ input: fg, left: off, top: off }]));
}

// Favicons: simplified face mark for 16/32 (rounded corners), full tile for 48 inside the .ico.
const faceRegion = { left: Math.round(FACE.left * scale), top: Math.round(FACE.top * scale), width: Math.round(FACE.width * scale), height: Math.round(FACE.height * scale) };
async function faceMark(size) {
  const r = Math.round(size * 0.22);
  const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" ry="${r}"/></svg>`);
  return sharp(MASTER).extract(faceRegion).resize(size, size, { kernel: 'lanczos3' }).ensureAlpha()
    .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
}
const face16 = await faceMark(16);
const face32 = await faceMark(32);
await out('public/favicon-16x16.png', sharp(face16));
await out('public/favicon-32x32.png', sharp(face32));
const full48 = await png(resize(tile, 48)).toBuffer();

// favicon.ico with PNG-encoded entries (supported by every current browser and Windows).
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, buf }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e); header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2); header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(buf.length, e + 8); header.writeUInt32LE(offset, e + 12);
    offset += buf.length;
  });
  return Buffer.concat([header, ...images.map((im) => im.buf)]);
}
writeFileSync('public/favicon.ico', ico([{ size: 16, buf: face16 }, { size: 32, buf: face32 }, { size: 48, buf: full48 }]));
written.push('public/favicon.ico');

const masterHash = createHash('sha256').update(readFileSync(MASTER)).digest('hex');
console.log(`Master ${MASTER} ${N}×${N} sha256 ${masterHash.slice(0, 16)}…`);
for (const f of written) console.log(`  ${f}  ${(readFileSync(f).length / 1024).toFixed(1)} KB`);
