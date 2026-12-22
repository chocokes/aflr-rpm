/**
 * Geometry helpers for scripts/prepare-himmel-model.mjs: distances along the surface (to tell the
 * head from the body on one fused mesh) and a small orthographic rasteriser used to measure
 * where the painted eyes and mouth are.
 */

export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Vertices at the same position share one id (the mesh is split along texture seams). */
export function weld(P) {
  const ids = new Map();
  const of = new Uint32Array(P.length / 3);
  const at = [];
  for (let i = 0; i < of.length; i++) {
    const k = `${P[i * 3].toFixed(6)},${P[i * 3 + 1].toFixed(6)},${P[i * 3 + 2].toFixed(6)}`;
    let id = ids.get(k);
    if (id === undefined) { id = at.length; ids.set(k, id); at.push(i); }
    of[i] = id;
  }
  return { of, at };
}

export function neighbours(I, w) {
  const adj = Array.from({ length: w.at.length }, () => new Set());
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [w.of[I[t]], w.of[I[t + 1]], w.of[I[t + 2]]];
    if (a !== b) { adj[a].add(b); adj[b].add(a); }
    if (b !== c) { adj[b].add(c); adj[c].add(b); }
    if (a !== c) { adj[a].add(c); adj[c].add(a); }
  }
  return adj.map((s) => [...s]);
}

/** Shortest distance along the surface from any seed vertex (Dijkstra with a binary heap). */
export function surfaceDistance(P, w, adj, isSeed) {
  const n = w.at.length;
  const D = new Float64Array(n).fill(Infinity);
  const heap = [];
  const push = (d, v) => { let i = heap.push([d, v]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0]; const last = heap.pop();
    if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1; const r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } }
    return top;
  };
  for (let v = 0; v < n; v++) if (isSeed(w.at[v])) { D[v] = 0; push(0, v); }
  while (heap.length) {
    const [d, v] = pop();
    if (d > D[v]) continue;
    const a = w.at[v] * 3;
    for (const u of adj[v]) {
      const b = w.at[u] * 3;
      const e = d + Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]);
      if (e < D[u]) { D[u] = e; push(e, u); }
    }
  }
  return D;
}

/** Colour, texture coordinate and depth of the surface seen straight on along the face direction. */
export function rasterise({ P, UV, I, tex, frame, half, size }) {
  const { c, r, u, n } = frame;
  const V = P.length / 3;
  const X = new Float64Array(V); const Y = new Float64Array(V); const D = new Float64Array(V);
  for (let i = 0; i < V; i++) {
    const q = [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]];
    X[i] = (dot(q, r) / half + 1) * size / 2; Y[i] = (1 - dot(q, u) / half) * size / 2; D[i] = dot(q, n);
  }
  const depth = new Float32Array(size * size).fill(-Infinity);
  const uv = new Float32Array(size * size * 2);
  const rgb = new Float32Array(size * size * 3);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, d] = [I[t], I[t + 1], I[t + 2]];
    const area = (X[b] - X[a]) * (Y[d] - Y[a]) - (X[d] - X[a]) * (Y[b] - Y[a]);
    if (area >= -1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(X[a], X[b], X[d]))); const x1 = Math.min(size - 1, Math.ceil(Math.max(X[a], X[b], X[d])));
    const y0 = Math.max(0, Math.floor(Math.min(Y[a], Y[b], Y[d]))); const y1 = Math.min(size - 1, Math.ceil(Math.max(Y[a], Y[b], Y[d])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5; const py = y + 0.5;
      const w0 = ((X[b] - px) * (Y[d] - py) - (X[d] - px) * (Y[b] - py)) / area;
      const w1 = ((X[d] - px) * (Y[a] - py) - (X[a] - px) * (Y[d] - py)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
      const z = w0 * D[a] + w1 * D[b] + w2 * D[d];
      const k = y * size + x;
      if (z <= depth[k]) continue;
      depth[k] = z;
      uv[k * 2] = w0 * UV[a * 2] + w1 * UV[b * 2] + w2 * UV[d * 2];
      uv[k * 2 + 1] = w0 * UV[a * 2 + 1] + w1 * UV[b * 2 + 1] + w2 * UV[d * 2 + 1];
    }
  }
  for (let k = 0; k < size * size; k++) {
    if (depth[k] === -Infinity) continue;
    const tx = Math.min(tex.width - 1, Math.max(0, Math.floor(uv[k * 2] * tex.width)));
    const ty = Math.min(tex.height - 1, Math.max(0, Math.floor(uv[k * 2 + 1] * tex.height)));
    for (let j = 0; j < 3; j++) rgb[k * 3 + j] = tex.data[(ty * tex.width + tx) * tex.channels + j] / 255;
  }
  const toFace = (x, y) => [((x + 0.5) * 2 / size - 1) * half, (1 - (y + 0.5) * 2 / size) * half];
  return { depth, uv, rgb, size, half, toFace };
}

/** Least squares: rows of features → targets (normal equations, Gaussian elimination). */
export function leastSquares(rows, targets) {
  const m = rows[0].length;
  const A = Array.from({ length: m }, () => new Float64Array(m + 1));
  rows.forEach((f, i) => { for (let a = 0; a < m; a++) { for (let b = 0; b < m; b++) A[a][b] += f[a] * f[b]; A[a][m] += f[a] * targets[i]; } });
  for (let a = 0; a < m; a++) {
    let p = a; for (let b = a + 1; b < m; b++) if (Math.abs(A[b][a]) > Math.abs(A[p][a])) p = b;
    [A[a], A[p]] = [A[p], A[a]];
    for (let b = 0; b < m; b++) { if (b === a) continue; const k = A[b][a] / A[a][a]; for (let j = a; j <= m; j++) A[b][j] -= k * A[a][j]; }
  }
  return A.map((r, i) => r[m] / r[i]);
}
