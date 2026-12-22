/**
 * Measures the painted face of the uploaded model and prepares what the app needs to move it.
 *
 * The upload has no facial controls: the eyes and mouth are paint on one smooth surface. This
 * module finds that surface ("the face sheet", without the hair strands in front of it), gives it
 * flat face coordinates, marks where the painted eyes and mouth are, and makes a small picture of
 * the bare skin underneath them so the app can close the eyelids and draw other mouth shapes.
 *
 * Landmarks below are measurements of this one model (assets/original/rg141uu1.glb). Another
 * model needs its own.
 */
import { cross, dot, leastSquares, rasterise, smooth } from './geometry.mjs';

const RAD = Math.PI / 180;
/** Half the width of the square face map, in model units (the figure is 1.8 units tall). */
export const FACE_HALF = 0.34;
/** The head of the upload is turned to his right and tilted; measured from the painted face. */
export const HEAD_YAW = -25;
export const HEAD_ROLL = 13;

/** Landmarks were read off an 800 × 800 picture of the face map. */
const at = ([x, y]) => [((x - 400) / 400) * FACE_HALF, ((400 - y) / 400) * FACE_HALF];

/** Outlines of the painted eyes, including the dark lash line. "right" is his right eye (viewer's left). */
const EYE_OUTLINES = {
  right: [[62, 262], [84, 236], [130, 222], [180, 220], [212, 228], [242, 246], [270, 285], [289, 330], [294, 375], [287, 414], [266, 444], [235, 461], [200, 466], [162, 459], [126, 443], [99, 420], [80, 385], [68, 340], [61, 300]].map(at),
  left: [[531, 440], [521, 405], [530, 360], [544, 322], [563, 287], [590, 258], [625, 240], [662, 234], [702, 245], [734, 270], [757, 308], [765, 350], [758, 400], [741, 446], [716, 473], [682, 482], [640, 479], [600, 472], [562, 460]].map(at),
};
/** The painted mouth: a thin frown. */
const MOUTH_LINE = [[343, 583], [362, 568], [385, 562], [410, 565], [440, 587]].map(at);
const MOUTH_RADIUS = 0.013;
/** Painted and raised eyebrows as capsules: outer end, inner end (towards the nose). */
const BROWS = {
  right: { from: at([185, 150]), to: at([290, 215]), radius: 0.045 },
  left: { from: at([735, 165]), to: at([540, 220]), radius: 0.045 },
};
/** Places on the plain face to start fitting its surface from: across, up, radius. */
const SEEDS = [[-0.02, -0.12, 0.09], [-0.17, -0.02, 0.07], [0, 0.02, 0.06], [0.15, -0.12, 0.06]];
/** The nose, eyes and cheeks stand out from the fitted face; no hair hangs in front of them. */
const RAISED = [[-0.01, -0.05, 0.13], [0.2, 0.02, 0.16], [-0.17, -0.03, 0.15], [-0.2, -0.12, 0.12], [0.12, -0.1, 0.14]];

export function faceFrame() {
  const y = HEAD_YAW * RAD; const k = HEAD_ROLL * RAD;
  const n = [Math.sin(y), 0, Math.cos(y)];
  const r0 = [Math.cos(y), 0, -Math.sin(y)];
  const u0 = cross(n, r0);
  const r = r0.map((v, i) => v * Math.cos(k) + u0[i] * Math.sin(k));
  const u = u0.map((v, i) => v * Math.cos(k) - r0[i] * Math.sin(k));
  // Centred between the eyes rather than on the body's axis.
  return { c: [0.05 * r[0], 1.05 + 0.05 * r[1], 0.05 * r[2]], r, u, n };
}

/** Where a point is on the face: across, up, and forward. */
export const toFace = (f, p) => { const q = [p[0] - f.c[0], p[1] - f.c[1], p[2] - f.c[2]]; return [dot(q, f.r), dot(q, f.u), dot(q, f.n)]; };

const poly = (a, b) => { const o = []; for (let i = 0; i <= 5; i++) for (let j = 0; i + j <= 5; j++) o.push((a * 3) ** i * (b * 3) ** j); return o; };

/** For each vertex: face coordinates, and 1 on the smooth face surface, 0 on hair, ears and body. */
export function faceSheet(P, N, frame) {
  const V = P.length / 3;
  const F = Array.from({ length: V }, (_, i) => toFace(frame, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]));
  const facing = (i) => N[i * 3] * frame.n[0] + N[i * 3 + 1] * frame.n[1] + N[i * 3 + 2] * frame.n[2];
  const oval = (f, grow) => Math.hypot(f[0] / (0.33 * grow), (f[1] + 0.02) / (0.24 * grow));
  const slack = (f) => Math.max(0, ...RAISED.map(([a, b, r]) => 1 - smooth(0.75, 1, Math.hypot(f[0] - a, f[1] - b) / r))) * 0.06;
  let keep = [];
  for (let i = 0; i < V; i++) if (F[i][2] > 0.15 && facing(i) > 0.3 && SEEDS.some(([a, b, r]) => Math.hypot(F[i][0] - a, F[i][1] - b) < r)) keep.push(i);
  let k;
  const depth = (f) => poly(f[0], f[1]).reduce((s, v, j) => s + v * k[j], 0);
  for (let it = 0; it < 14; it++) {
    k = leastSquares(keep.map((i) => poly(F[i][0], F[i][1])), keep.map((i) => F[i][2]));
    const grow = Math.min(1, 0.6 + it * 0.05);
    keep = [];
    for (let i = 0; i < V; i++) {
      if (F[i][2] < 0.1 || facing(i) < 0.15 || oval(F[i], grow) >= 1) continue;
      const e = F[i][2] - depth(F[i]);
      if (e < 0.014 && e > -0.03) keep.push(i);
    }
  }
  const sheet = new Float32Array(V); const brow = new Float32Array(V);
  for (let i = 0; i < V; i++) {
    if (F[i][2] < 0.05 || facing(i) < 0.02 || F[i][1] < -0.23) continue;
    const e = F[i][2] - depth(F[i]) - slack(F[i]);
    const smoothFace = (1 - smooth(0.014, 0.022, e)) * smooth(-0.12, -0.09, e);
    sheet[i] = smoothFace * (1 - smooth(0.95, 1.08, oval(F[i], 1)));
    brow[i] = smoothFace * (1 - smooth(1.05, 1.3, oval(F[i], 1))); // the painted eyebrow reaches a little higher
  }
  return { sheet, browSheet: brow, F, facing };
}

/** Closed Catmull-Rom curve through the outline points. */
function curve(points, steps = 8) {
  const out = []; const n = points.length;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [points[(i + n - 1) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t ** 3)));
    }
  }
  return out;
}
const segment = (p, a, b) => {
  const d = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
  return { d: Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t), t };
};
/** Signed distance to a closed outline: negative inside. */
function outlineDistance(p, line) {
  let d = Infinity; let inside = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    d = Math.min(d, segment(p, line[i], line[j]).d);
    if ((line[i][1] > p[1]) !== (line[j][1] > p[1]) && p[0] < ((line[j][0] - line[i][0]) * (p[1] - line[i][1])) / (line[j][1] - line[i][1]) + line[i][0]) inside = !inside;
  }
  return inside ? -d : d;
}
const EYES = Object.fromEntries(Object.entries(EYE_OUTLINES).map(([k, v]) => [k, curve(v)]));
const eyeDistance = (p) => Math.min(...Object.values(EYES).map((l) => outlineDistance(p, l)));
const mouthDistance = (p) => Math.min(...MOUTH_LINE.slice(1).map((b, i) => segment(p, MOUTH_LINE[i], b).d)) - MOUTH_RADIUS;

/** Position and size of the painted features in face coordinates, for the app (manifest.json). */
export function landmarks() {
  const box = (l) => {
    const [xs, ys] = [l.map((p) => p[0]), l.map((p) => p[1])];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2].map((v) => +v.toFixed(4));
  };
  return { half: FACE_HALF, eyeRight: box(EYES.right), eyeLeft: box(EYES.left), mouth: box(MOUTH_LINE) };
}

/**
 * The face map: colour = bare skin with the eyes and mouth filled in from the skin around them,
 * alpha = where the painted eyes and mouth are.
 */
export function faceMap({ P, UV, I, tex, frame, sheet, size = 256 }) {
  const only = [];
  for (let i = 0; i < I.length; i += 3) if (Math.min(sheet[I[i]], sheet[I[i + 1]], sheet[I[i + 2]]) > 0.5) only.push(I[i], I[i + 1], I[i + 2]);
  const S = size * 2;
  const big = rasterise({ P, UV, I: only, tex, frame, half: FACE_HALF, size: S });
  const n = size * size;
  const rgb = new Float64Array(n * 3); const known = new Uint8Array(n); const alpha = new Float32Array(n);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = y * size + x;
    const p = [((x + 0.5) * 2 / size - 1) * FACE_HALF, (1 - (y + 0.5) * 2 / size) * FACE_HALF];
    const d = Math.min(eyeDistance(p), mouthDistance(p));
    alpha[k] = 1 - smooth(-0.001, 0.005, d);
    let c = [0, 0, 0]; let m = 0;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const q = (y * 2 + j) * S + x * 2 + i;
      if (big.depth[q] === -Infinity) continue;
      m++; for (let h = 0; h < 3; h++) c[h] += big.rgb[q * 3 + h];
    }
    if (m < 4) continue;
    c = c.map((v) => v / m);
    // Skin only: not the painted features, brows, or the thin dark and blue marks.
    if (d > 0.016 && c[0] > c[2] - 0.04 && c[0] > 0.66) { known[k] = 1; for (let h = 0; h < 3; h++) rgb[k * 3 + h] = c[h]; }
  }
  // Fill everything else smoothly from the known skin (coarse start, then relaxation).
  const mean = [0, 1, 2].map((h) => { let s = 0; let c = 0; for (let k = 0; k < n; k++) if (known[k]) { s += rgb[k * 3 + h]; c++; } return s / c; });
  for (let k = 0; k < n; k++) if (!known[k]) for (let h = 0; h < 3; h++) rgb[k * 3 + h] = mean[h];
  for (let it = 0; it < 3000; it++) {
    for (let y = 0; y < size; y++) for (let x = (y + it) & 1; x < size; x += 2) {
      const k = y * size + x; if (known[k]) continue;
      const l = x ? k - 1 : k; const r = x < size - 1 ? k + 1 : k; const u = y ? k - size : k; const b = y < size - 1 ? k + size : k;
      for (let h = 0; h < 3; h++) { const v = (rgb[l * 3 + h] + rgb[r * 3 + h] + rgb[u * 3 + h] + rgb[b * 3 + h]) / 4; rgb[k * 3 + h] += (v - rgb[k * 3 + h]) * 1.85; }
    }
  }
  const out = Buffer.alloc(n * 4);
  for (let k = 0; k < n; k++) { for (let h = 0; h < 3; h++) out[k * 4 + h] = Math.round(Math.max(0, Math.min(1, rgb[k * 3 + h])) * 255); out[k * 4 + 3] = Math.round(alpha[k] * 255); }
  return { data: out, size };
}

/**
 * Small surface shifts that slide the painted irises inside their outlines, move the eyebrows
 * and drop the chin a little when the mouth opens.
 * Returned as offsets per vertex (model units), zero everywhere else.
 */
export function faceMorphs({ F, N, sheet, browSheet, facing, frame, share }) {
  const V = F.length;
  const LOOK = 0.013; const BROW = 0.03; const JAW = 0.014;
  const make = (offset) => {
    const out = new Float32Array(V * 3);
    for (let i = 0; i < V; i++) {
      if (F[i][2] < 0.1) continue;
      const o = offset(i, F[i]);
      if (!o) continue;
      const d = [0, 1, 2].map((k) => frame.r[k] * o[0] + frame.u[k] * o[1]);
      const m = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]; const along = dot(d, m);
      for (let k = 0; k < 3; k++) out[i * 3 + k] = d[k] - along * m[k]; // slide along the surface
    }
    return out;
  };
  const inEye = (i, f) => sheet[i] * (1 - smooth(-0.055, -0.006, eyeDistance(f)));
  const look = (x, y) => make((i, f) => { const w = inEye(i, f); return w > 0 && [x * LOOK * w, y * LOOK * w]; });
  const brow = (shape) => make((i, f) => {
    if (facing(i) < 0.02) return null;
    for (const [side, b] of Object.entries(BROWS)) {
      const { d, t } = segment(f, b.from, b.to);
      const w = (1 - smooth(b.radius * 0.6, b.radius * 1.5, d)) * smooth(0, 0.02, eyeDistance(f)) * (side === 'right' ? browSheet[i] : 1);
      if (w > 0) return [0, shape(t) * BROW * w];
    }
    return null;
  });
  return {
    lookRight: look(1, 0), lookLeft: look(-1, 0), lookUp: look(0, 1), lookDown: look(0, -1),
    browUp: brow(() => 1), browInnerUp: brow((t) => t * 1.2 - 0.2), browDown: brow((t) => -0.35 - 0.4 * t),
    jaw: make((i, f) => [0, -JAW * smooth(-0.13, -0.2, f[1]) * smooth(0.1, 0.18, f[2]) * (1 - smooth(0.1, 0.26, Math.abs(f[0]))) * smooth(0.8, 1, share[i])]),
  };
}
