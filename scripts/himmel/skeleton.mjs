/**
 * The skeleton and body motions the build adds to the uploaded model, which has neither.
 *
 * The upload is one fused mesh with both hands in the pockets, so the added skeleton is a simple
 * spine (hips, spine, chest, neck, head). There are no arm, hand, leg or finger bones, and so no
 * waving or pointing.
 */
import { neighbours, smooth, surfaceDistance, weld } from './geometry.mjs';
import { faceFrame, HEAD_ROLL, HEAD_YAW } from './face.mjs';

const RAD = Math.PI / 180;

/** name, parent, position in the model (1.8 units tall, feet at 0). */
export const BONES = [
  ['Root', null, [0, 0, 0]],
  ['Hips', 'Root', [0, 0.44, 0]],
  ['Spine', 'Hips', [0, 0.56, 0]],
  ['Chest', 'Spine', [0, 0.67, 0]],
  ['Neck', 'Chest', [0.01, 0.79, -0.02]],
  ['Head', 'Neck', [0.01, 0.86, -0.01]],
];

/** How much each vertex follows the head rather than the body, from distances along the surface. */
export function headShare(P, I) {
  const w = weld(P); const adj = neighbours(I, w);
  const y = (i) => P[i * 3 + 1];
  const head = surfaceDistance(P, w, adj, (i) => y(i) > 0.96);
  const body = surfaceDistance(P, w, adj, (i) => y(i) < 0.7 && Math.hypot(P[i * 3], P[i * 3 + 2]) < 0.6);
  return Float32Array.from({ length: P.length / 3 }, (_, i) => {
    const [h, b] = [head[w.of[i]], body[w.of[i]]];
    return smooth(0.25, 0.75, b / (h + b));
  });
}

/** Up to four bone weights per vertex. */
export function skin(P, share) {
  const V = P.length / 3; const id = Object.fromEntries(BONES.map(([n], i) => [n, i]));
  const joints = new Uint8Array(V * 4); const weights = new Float32Array(V * 4);
  for (let i = 0; i < V; i++) {
    const y = P[i * 3 + 1]; const h = share[i];
    const hips = smooth(0.12, 0.42, y); const spine = smooth(0.42, 0.56, y); const chest = smooth(0.54, 0.7, y);
    const neck = smooth(0, 0.55, h); const head = smooth(0.35, 1, h);
    const w = { Root: 1 - hips, Hips: hips * (1 - spine), Spine: spine * (1 - chest), Chest: chest };
    for (const k of Object.keys(w)) w[k] *= 1 - neck;
    w.Neck = neck * (1 - head); w.Head = head;
    const top = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = top.reduce((s, e) => s + e[1], 0);
    top.forEach(([k, v], j) => { joints[i * 4 + j] = v > 0 ? id[k] : 0; weights[i * 4 + j] = v / sum; });
  }
  return { joints, weights };
}

/* ---------------- body motions ---------------- */
const mul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const turn = (axis, deg) => { const s = Math.sin(deg * RAD / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(deg * RAD / 2)]; };
/** Nod (x), turn (y), tilt (z) in degrees, about the model's own axes. */
const pose = ([x = 0, y = 0, z = 0] = []) => mul(mul(turn([0, 1, 0], y), turn([1, 0, 0], x)), turn([0, 0, 1], z));

/** The standing pose: body three-quarter to the viewer, head brought round to look at them. */
const BODY_TURN = 7;
const LEVEL = 0.65; // how much of the head's sideways tilt is taken out
const HEAD_BASE = mul(turn([0, 1, 0], (-HEAD_YAW - BODY_TURN) * 0.68), turn(faceFrame().n, -HEAD_ROLL * LEVEL));
const NECK_BASE = turn([0, 1, 0], (-HEAD_YAW - BODY_TURN) * 0.32);

const wave = (t, times, phase = 0) => Math.sin(2 * Math.PI * (t * times + phase));
/** Smooth rise and fall between points given as [time 0–1, value]. */
const keys = (t, pts) => {
  for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [a, b] = [pts[i - 1], pts[i]]; return a[1] + (b[1] - a[1]) * smooth(a[0], b[0], t); }
  return pts.at(-1)[1];
};

/**
 * Each motion: length in seconds and the pose at time t (0–1). Angles in degrees; `up` lifts the
 * whole figure, `sink` lowers the hips over the feet (0.01 = 1 cm on a 1.8 m figure).
 */
export const MOTIONS = {
  Idle: [4.2, (t) => ({ up: 0, sink: 0.004 - 0.004 * wave(t, 1, 0.25), spine: [0.5 * wave(t, 1)], chest: [0.9 * wave(t, 1), 0, 0.5 * wave(t, 1, 0.2)], neck: [-0.6 * wave(t, 1)], head: [0.8 * wave(t, 1, 0.6), 0, 1.1 * wave(t, 1, 0.35)] })],
  Talk: [3.4, (t) => ({ sink: 0.004 - 0.004 * wave(t, 4), chest: [1.2 + 0.8 * wave(t, 2), 2 * wave(t, 1), 0.8 * wave(t, 1, 0.3)], neck: [0.8 * wave(t, 4)], head: [1.8 * wave(t, 2, 0.1) + 1.3 * wave(t, 5), 3.2 * wave(t, 1, 0.1), 2 * wave(t, 2, 0.4)] })],
  Greet: [1.9, (t) => { const bow = keys(t, [[0, 0], [0.24, 1], [0.38, 1], [0.58, 0], [1, 0]]); const lift = keys(t, [[0, 0], [0.55, 0], [0.68, 1], [0.82, 0], [1, 0]]); const tilt = keys(t, [[0, 0], [0.5, 0], [0.7, 1], [0.86, 1], [1, 0]]); return { up: 0.035 * lift, sink: 0.012 * bow, spine: [5 * bow], chest: [8 * bow - 2 * lift], neck: [5 * bow], head: [9 * bow - 3 * lift, 0, 7 * tilt] }; }],
  Explain: [2.8, (t) => ({ sink: 0.004 - 0.004 * wave(t, 2), spine: [1.5], chest: [3 + 1 * wave(t, 2), 4 * wave(t, 1), 1.5 * wave(t, 1, 0.2)], neck: [1.2 * wave(t, 4), 1.5 * wave(t, 1)], head: [1 + 2.6 * wave(t, 2, 0.2), 5 * wave(t, 1), 3 * wave(t, 1, 0.3)] })],
  Listen: [4.4, (t) => { const nod = keys(t, [[0, 0], [0.42, 0], [0.5, 1], [0.58, 0.1], [0.66, 0.8], [0.76, 0], [1, 0]]); return { sink: 0.003 - 0.003 * wave(t, 1, 0.25), spine: [1.5], chest: [2.5 + 0.7 * wave(t, 1), -2, 0], neck: [1 + 1.5 * nod], head: [1.5 + 4 * nod, 0, 7 + 1.2 * wave(t, 1)] }; }],
  Think: [4.6, (t) => ({ sink: 0.003 - 0.003 * wave(t, 1), chest: [-1 + 0.7 * wave(t, 1), 2, 0], neck: [-2, 3], head: [-5 + 1.2 * wave(t, 1, 0.3), 7 + 2.5 * wave(t, 1), -5 + 1.5 * wave(t, 1, 0.5)] })],
  Celebrate: [1.1, (t) => { const h = Math.abs(wave(t, 1)); const dir = wave(t, 1); return { up: 0.06 * h, sink: 0.022 * (1 - smooth(0, 0.45, h)), spine: [0, 0, 1.5 * dir], chest: [-2 * h, 0, 2 * dir], head: [2 - 4 * h, 0, 5 * dir] }; }],
  Surprised: [1.4, (t) => { const k = keys(t, [[0, 0], [0.14, 1], [0.34, 0.75], [0.8, 0.6], [1, 0]]); const hop = keys(t, [[0, 0], [0.12, 1], [0.28, 0], [1, 0]]); return { up: 0.03 * hop, spine: [-2 * k], chest: [-3 * k], neck: [-1.5 * k], head: [-3.5 * k] }; }],
  Concerned: [4.4, (t) => ({ sink: 0.006 - 0.003 * wave(t, 1), spine: [1], chest: [2 + 0.6 * wave(t, 1)], neck: [2], head: [3.5 + 1 * wave(t, 1, 0.2), 1.8 * wave(t, 2), 4.5 + 0.8 * wave(t, 1)] })],
};

/** Keyframes for one motion: rotations for each bone and the position of the root and hips. */
export function keyframes(name, fps = 15) {
  const [duration, at] = MOTIONS[name];
  const count = Math.round(duration * fps) + 1;
  const times = Float32Array.from({ length: count }, (_, i) => (i / (count - 1)) * duration);
  const rot = { Spine: [], Chest: [], Neck: [], Head: [] }; const root = []; const hips = []; const rootTurn = [];
  const rest = BONES[1][2];
  for (let i = 0; i < count; i++) {
    const p = at((i % (count - 1)) / (count - 1)); // the last key equals the first: a clean loop
    rot.Spine.push(...pose(p.spine)); rot.Chest.push(...pose(p.chest));
    rot.Neck.push(...mul(pose(p.neck), NECK_BASE)); rot.Head.push(...mul(pose(p.head), HEAD_BASE));
    root.push(0, p.up ?? 0, 0); hips.push(rest[0], rest[1] - (p.sink ?? 0), rest[2]); rootTurn.push(...turn([0, 1, 0], BODY_TURN));
  }
  return { times, rotations: { ...rot, Root: rootTurn }, positions: { Root: root, Hips: hips } };
}
