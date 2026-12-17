/**
 * Textures for the launch-screen book, drawn at runtime on canvases: nothing is downloaded, so
 * the book works offline from the first launch and adds no assets to the app. Every texture is
 * created once per scene and disposed with it (see disposeTextures).
 */
import * as THREE from 'three';

const SERIF = 'Georgia, "Times New Roman", "Noto Serif", serif';
const GOLD = ['#fff3c4', '#f6d27e', '#d6a548', '#f3cd78'];

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  return [c, g];
}

function tex(c: HTMLCanvasElement, color = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function goldGradient(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  GOLD.forEach((c, i) => gr.addColorStop(i / (GOLD.length - 1), c));
  return gr;
}

/** A four-pointed sparkle. */
function sparkle(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.moveTo(x, y - r);
  g.quadraticCurveTo(x + r * 0.12, y - r * 0.12, x + r, y);
  g.quadraticCurveTo(x + r * 0.12, y + r * 0.12, x, y + r);
  g.quadraticCurveTo(x - r * 0.12, y + r * 0.12, x - r, y);
  g.quadraticCurveTo(x - r * 0.12, y - r * 0.12, x, y - r);
  g.fill();
}

/** Gold frame with corner flourishes, shared by the covers. */
function ornamentFrame(g: CanvasRenderingContext2D, w: number, h: number, s: number, stroke: CanvasGradient | string) {
  g.save();
  g.strokeStyle = stroke;
  g.fillStyle = stroke;
  g.lineWidth = 5 * s;
  g.strokeRect(22 * s, 22 * s, w - 44 * s, h - 44 * s);
  g.lineWidth = 1.6 * s;
  g.strokeRect(36 * s, 36 * s, w - 72 * s, h - 72 * s);
  const corners: [number, number, number, number][] = [[36, 36, 1, 1], [w / s - 36, 36, -1, 1], [36, h / s - 36, 1, -1], [w / s - 36, h / s - 36, -1, -1]];
  for (const [cx, cy, dx, dy] of corners) {
    const x = cx * s;
    const y = cy * s;
    g.lineWidth = 2.4 * s;
    g.beginPath();
    g.arc(x + dx * 30 * s, y + dy * 30 * s, 24 * s, dx > 0 ? (dy > 0 ? Math.PI : Math.PI / 2) : (dy > 0 ? Math.PI * 1.5 : 0), dx > 0 ? (dy > 0 ? Math.PI * 1.5 : Math.PI) : (dy > 0 ? Math.PI * 2 : Math.PI / 2));
    g.stroke();
    g.beginPath();
    g.moveTo(x + dx * 12 * s, y);
    g.lineTo(x, y + dy * 12 * s);
    g.lineTo(x - dx * 12 * s, y);
    g.lineTo(x, y - dy * 12 * s);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(x + dx * 54 * s, y + dy * 8 * s, 3 * s, 0, Math.PI * 2);
    g.arc(x + dx * 8 * s, y + dy * 54 * s, 3 * s, 0, Math.PI * 2);
    g.fill();
  }
  // Small diamonds halfway along each side.
  for (const [x, y] of [[w / 2, 22 * s], [w / 2, h - 22 * s], [22 * s, h / 2], [w - 22 * s, h / 2]]) {
    g.beginPath();
    g.moveTo(x, y - 10 * s);
    g.lineTo(x + 10 * s, y);
    g.lineTo(x, y + 10 * s);
    g.lineTo(x - 10 * s, y);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function leather(g: CanvasRenderingContext2D, w: number, h: number) {
  const bg = g.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#6a43dc');
  bg.addColorStop(0.45, '#4a27b3');
  bg.addColorStop(1, '#2c1478');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const vign = g.createRadialGradient(w * 0.42, h * 0.36, w * 0.1, w * 0.5, h * 0.5, w * 0.95);
  vign.addColorStop(0, 'rgba(255,255,255,0.10)');
  vign.addColorStop(1, 'rgba(10,0,40,0.35)');
  g.fillStyle = vign;
  g.fillRect(0, 0, w, h);
  // A fine grain, so the cover reads as bound leather rather than flat colour.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < (w * h) / 90; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    g.fillRect(rand() * w, rand() * h, 1.5, 1.5);
  }
}

/**
 * The front cover: Ψ and "Psychometrician" in gold inside an ornamental frame. Returns the colour
 * map and an emissive map holding only the gold, so the gold can glow without the leather glowing.
 */
export function frontCoverTextures(scale = 1): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const w = 512 * scale;
  const h = 700 * scale;
  const s = scale;
  const draw = (g: CanvasRenderingContext2D, glowOnly: boolean) => {
    if (glowOnly) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
    } else leather(g, w, h);
    const gold = glowOnly ? '#ffffff' : goldGradient(g, 0, 0, w, h);
    ornamentFrame(g, w, h, s, glowOnly ? 'rgba(255,255,255,0.55)' : gold);
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    // Ψ
    g.font = `700 ${250 * s}px ${SERIF}`;
    if (!glowOnly) {
      g.shadowColor = 'rgba(255, 214, 140, 0.75)';
      g.shadowBlur = 18 * s;
    }
    g.fillStyle = glowOnly ? '#ffffff' : goldGradient(g, w * 0.3, 130 * s, w * 0.7, 380 * s);
    g.fillText('Ψ', w / 2, 372 * s);
    // Title
    g.shadowBlur = glowOnly ? 0 : 8 * s;
    g.font = `italic 600 ${58 * s}px ${SERIF}`;
    g.fillStyle = glowOnly ? 'rgba(255,255,255,0.8)' : goldGradient(g, 60 * s, 440 * s, w - 60 * s, 500 * s);
    g.fillText('Psychometrician', w / 2, 486 * s, w - 110 * s);
    // Arrow flourish under the title.
    g.shadowBlur = 0;
    g.lineWidth = 3 * s;
    g.strokeStyle = glowOnly ? 'rgba(255,255,255,0.7)' : '#f0c76c';
    g.beginPath();
    g.moveTo(130 * s, 526 * s);
    g.quadraticCurveTo(w / 2, 512 * s, w - 140 * s, 522 * s);
    g.stroke();
    g.beginPath();
    g.moveTo(w - 160 * s, 510 * s);
    g.lineTo(w - 136 * s, 522 * s);
    g.lineTo(w - 162 * s, 532 * s);
    g.stroke();
    // Sparkles
    g.fillStyle = glowOnly ? '#ffffff' : '#fff1c2';
    sparkle(g, w / 2, 590 * s, 14 * s);
    sparkle(g, w / 2 - 44 * s, 592 * s, 7 * s);
    sparkle(g, w / 2 + 44 * s, 592 * s, 7 * s);
    sparkle(g, w / 2, 96 * s, 10 * s);
    g.restore();
  };
  const [c1, g1] = canvas(w, h);
  draw(g1, false);
  const [c2, g2] = canvas(w, h);
  draw(g2, true);
  return { map: tex(c1), emissive: tex(c2) };
}

/** The back cover (seen from behind) and the inside of the boards: leather and the gold frame. */
export function backCoverTexture(scale = 1): THREE.CanvasTexture {
  const w = 256 * scale;
  const h = 350 * scale;
  const [c, g] = canvas(w, h);
  leather(g, w, h);
  ornamentFrame(g, w, h, scale * 0.5, goldGradient(g, 0, 0, w, h));
  return tex(c);
}

/** The spine: leather with gold bands. */
export function spineTexture(scale = 1): THREE.CanvasTexture {
  const w = 64 * scale;
  const h = 512 * scale;
  const [c, g] = canvas(w, h);
  leather(g, w, h);
  g.fillStyle = goldGradient(g, 0, 0, w, 0);
  for (const y of [0.1, 0.16, 0.84, 0.9]) g.fillRect(0, h * y, w, 6 * scale);
  return tex(c);
}

/**
 * Stacked page edges. `across`: 'u' when the stripes must run across u (the fore-edge of the
 * page block), 'v' when they run across v (top and bottom edges).
 */
export function pageEdgeTexture(across: 'u' | 'v'): THREE.CanvasTexture {
  const n = 128;
  const [c, g] = across === 'u' ? canvas(n, 8) : canvas(8, n);
  for (let i = 0; i < n; i++) {
    const shade = 236 - ((i * 37) % 23);
    g.fillStyle = `rgb(${shade + 10}, ${shade + 4}, ${shade - 14})`;
    if (across === 'u') g.fillRect(i, 0, 1, 8);
    else g.fillRect(0, i, 8, 1);
  }
  // A faint gilt sheen.
  const gr = across === 'u' ? g.createLinearGradient(0, 0, n, 0) : g.createLinearGradient(0, 0, 0, n);
  gr.addColorStop(0, 'rgba(240, 200, 110, 0.35)');
  gr.addColorStop(0.5, 'rgba(255, 240, 200, 0.05)');
  gr.addColorStop(1, 'rgba(240, 200, 110, 0.35)');
  g.fillStyle = gr;
  g.fillRect(0, 0, c.width, c.height);
  return tex(c);
}

function paper(g: CanvasRenderingContext2D, w: number, h: number, gutter: 'left' | 'right') {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#fffbf2');
  bg.addColorStop(1, '#f4ead7');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // Shade towards the gutter, where the page curves into the binding.
  const gx = gutter === 'left' ? 0 : w;
  const sh = g.createLinearGradient(gx, 0, gutter === 'left' ? w * 0.22 : w * 0.78, 0);
  sh.addColorStop(0, 'rgba(120, 90, 160, 0.30)');
  sh.addColorStop(1, 'rgba(120, 90, 160, 0)');
  g.fillStyle = sh;
  g.fillRect(0, 0, w, h);
}

function textLines(g: CanvasRenderingContext2D, x: number, y: number, width: number, rows: number, gap: number, s: number) {
  g.strokeStyle = 'rgba(110, 84, 190, 0.32)';
  g.lineWidth = 3 * s;
  g.lineCap = 'round';
  for (let i = 0; i < rows; i++) {
    const len = i % 4 === 3 ? width * 0.55 : width * (0.86 + ((i * 13) % 7) / 50);
    g.beginPath();
    g.moveTo(x, y + i * gap);
    g.lineTo(x + Math.min(width, len), y + i * gap);
    g.stroke();
  }
}

/**
 * Page textures. 'right': the page that reveals "Psychometrician" (blank but for a frame, so the
 * revelation has room). 'left': notes with a normal curve. 'plain': the pages that turn by.
 */
export function pageTexture(kind: 'right' | 'left' | 'plain', scale = 1): THREE.CanvasTexture {
  const w = 512 * scale;
  const h = 700 * scale;
  const s = scale;
  const [c, g] = canvas(w, h);
  paper(g, w, h, kind === 'left' ? 'right' : 'left');
  if (kind === 'right') {
    g.strokeStyle = 'rgba(150, 120, 220, 0.35)';
    g.lineWidth = 2 * s;
    g.strokeRect(38 * s, 40 * s, w - 76 * s, h - 80 * s);
    textLines(g, 70 * s, 560 * s, w - 140 * s, 3, 30 * s, s);
  } else if (kind === 'left') {
    textLines(g, 60 * s, 80 * s, w - 120 * s, 5, 30 * s, s);
    // A normal curve with the mean and ±1σ marked: a nod to psychometrics.
    const x0 = 70 * s;
    const x1 = w - 70 * s;
    const base = 470 * s;
    const peak = 250 * s;
    g.strokeStyle = 'rgba(90, 60, 190, 0.75)';
    g.lineWidth = 4 * s;
    g.beginPath();
    for (let i = 0; i <= 80; i++) {
      const z = -3 + (6 * i) / 80;
      const x = x0 + ((x1 - x0) * i) / 80;
      const y = base - (base - peak) * Math.exp(-(z * z) / 2);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.strokeStyle = 'rgba(90, 60, 190, 0.45)';
    g.lineWidth = 2 * s;
    g.beginPath();
    g.moveTo(x0, base);
    g.lineTo(x1, base);
    for (const z of [-1, 0, 1]) {
      const x = x0 + ((z + 3) / 6) * (x1 - x0);
      g.moveTo(x, base);
      g.lineTo(x, base - (base - peak) * Math.exp(-(z * z) / 2));
    }
    g.stroke();
    g.fillStyle = 'rgba(90, 60, 190, 0.8)';
    g.font = `italic 600 ${30 * s}px ${SERIF}`;
    g.textAlign = 'center';
    g.fillText('μ', x0 + 0.5 * (x1 - x0), base + 40 * s);
    g.fillText('−1σ', x0 + (2 / 6) * (x1 - x0), base + 40 * s);
    g.fillText('+1σ', x0 + (4 / 6) * (x1 - x0), base + 40 * s);
    textLines(g, 60 * s, 560 * s, w - 120 * s, 3, 30 * s, s);
  } else {
    textLines(g, 60 * s, 80 * s, w - 120 * s, 18, 32 * s, s);
  }
  return tex(c);
}

/**
 * What the opened page reveals: a glowing Ψ and "Psychometrician", drawn on a transparent canvas
 * so it can be written onto the page as the book opens. Large and dark enough to read on a phone.
 */
export function revealTexture(scale = 1): THREE.CanvasTexture {
  const w = 512 * scale;
  const h = 640 * scale;
  const s = scale;
  const [c, g] = canvas(w, h);
  g.textAlign = 'center';
  // Ψ with a soft golden halo.
  g.font = `700 ${190 * s}px ${SERIF}`;
  g.shadowColor = 'rgba(255, 196, 90, 0.95)';
  g.shadowBlur = 26 * s;
  const psi = g.createLinearGradient(0, 120 * s, 0, 320 * s);
  psi.addColorStop(0, '#f7c75f');
  psi.addColorStop(1, '#b8811f');
  g.fillStyle = psi;
  g.fillText('Ψ', w / 2, 300 * s);
  // The word, in deep violet ink with a golden glow: readable on cream paper.
  g.font = `italic 700 ${64 * s}px ${SERIF}`;
  g.shadowColor = 'rgba(255, 205, 120, 0.9)';
  g.shadowBlur = 10 * s;
  const ink = g.createLinearGradient(40 * s, 0, w - 40 * s, 0);
  ink.addColorStop(0, '#4b22c4');
  ink.addColorStop(0.5, '#3a1aa6');
  ink.addColorStop(1, '#5a2bd6');
  g.fillStyle = ink;
  g.fillText('Psychometrician', w / 2, 420 * s, w - 50 * s);
  // Flourish
  g.shadowBlur = 6 * s;
  g.strokeStyle = '#c99634';
  g.lineWidth = 3 * s;
  g.beginPath();
  g.moveTo(90 * s, 462 * s);
  g.quadraticCurveTo(w / 2, 444 * s, w - 90 * s, 462 * s);
  g.stroke();
  g.fillStyle = '#d9a442';
  sparkle(g, w / 2, 500 * s, 12 * s);
  return tex(c);
}

/** Soft round glow (white; tinted by the material). */
export function glowTexture(size = 128): THREE.CanvasTexture {
  const [c, g] = canvas(size, size);
  const r = size / 2;
  const gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return tex(c);
}

/** A light ray: bright at the bottom, fading upwards and towards its sides. */
export function rayTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 256);
  const v = g.createLinearGradient(0, 256, 0, 0);
  // Fades in from its base, so rays that start together do not pile up into one bright spot.
  v.addColorStop(0, 'rgba(255,255,255,0)');
  v.addColorStop(0.16, 'rgba(255,255,255,0.8)');
  v.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  v.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = v;
  g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = 'destination-in';
  const hz = g.createLinearGradient(0, 0, 64, 0);
  hz.addColorStop(0, 'rgba(0,0,0,0)');
  hz.addColorStop(0.5, 'rgba(0,0,0,1)');
  hz.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = hz;
  g.fillRect(0, 0, 64, 256);
  return tex(c);
}

/** A comet trail along u: transparent at u=0, bright at u=1 (for the energy rings). */
export function trailTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 4);
  const gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.55, 'rgba(255,255,255,0.25)');
  gr.addColorStop(0.92, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0.2)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 4);
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** The magic circle on top of the platform: rings, ticks and small marks. */
export function magicCircleTexture(scale = 1): THREE.CanvasTexture {
  const size = 512 * scale;
  const [c, g] = canvas(size, size);
  const r = size / 2;
  g.translate(r, r);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (const [rad, lw] of [[0.96, 5], [0.9, 2], [0.66, 3], [0.6, 1.5], [0.3, 2]] as const) {
    g.lineWidth = lw * scale;
    g.beginPath();
    g.arc(0, 0, r * rad, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const long = i % 4 === 0;
    g.lineWidth = (long ? 3 : 1.5) * scale;
    g.beginPath();
    g.moveTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
    g.lineTo(Math.cos(a) * r * (long ? 0.78 : 0.84), Math.sin(a) * r * (long ? 0.78 : 0.84));
    g.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    sparkle(g, Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75, 9 * scale);
  }
  // A star drawn from two squares.
  g.lineWidth = 2 * scale;
  for (const rot of [0, Math.PI / 4]) {
    g.save();
    g.rotate(rot);
    g.strokeRect(-r * 0.42, -r * 0.42, r * 0.84, r * 0.84);
    g.restore();
  }
  return tex(c);
}

/** A glowing symbol for the orbiting runes (σ, μ, α, r). */
export function runeTexture(symbol: string): THREE.CanvasTexture {
  const [c, g] = canvas(96, 96);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `italic 600 64px ${SERIF}`;
  g.shadowColor = 'rgba(255,255,255,0.9)';
  g.shadowBlur = 14;
  g.fillStyle = '#ffffff';
  g.fillText(symbol, 48, 50);
  return tex(c);
}

export function disposeTextures(list: (THREE.Texture | undefined | null)[]) {
  for (const t of list) t?.dispose();
}
