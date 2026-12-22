/**
 * Exercises the rig adapter against the real, shipped model (public/assets/models/himmel.glb) and
 * checks that it is the owner's upload. Textures are not decoded in Node (no image decoder);
 * geometry, skeleton, surface shifts and motions are, which is what the adapter drives.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { emptyWeights, type VisemeWeights } from '@/kyle/visemes';
import { seededRandom } from '@/lib/utils';
import { HimmelRig, type RigInput } from './rig';
import type { AvatarManifest } from './manifest';

const file = (path: string) => new URL(`../../../${path}`, import.meta.url);
const sha256 = (path: string) => createHash('sha256').update(readFileSync(file(path))).digest('hex');
const manifest = JSON.parse(readFileSync(file('public/himmel/avatar.json'), 'utf8')) as AvatarManifest;

let scene: THREE.Object3D;
let clips: THREE.AnimationClip[];
let upload: THREE.Object3D;
let uploadClips: THREE.AnimationClip[];

async function parse(path: string) {
  const buf = readFileSync(file(path));
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const err = vi.spyOn(console, 'error').mockImplementation(() => {}); // texture decode is unavailable in Node
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
  err.mockRestore();
  warn.mockRestore();
  return gltf;
}

beforeAll(async () => {
  (globalThis as { self?: unknown }).self ??= globalThis; // GLTFLoader reads self.URL
  ({ scene, animations: clips } = await parse(`public${manifest.file}`));
  ({ scene: upload, animations: uploadClips } = await parse('assets/original/rg141uu1.glb'));
});

const meshOf = (root: THREE.Object3D) => { let m: THREE.Mesh | undefined; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) m = o as THREE.Mesh; }); return m!; };
/** Bounds and surface area of a mesh in its rest pose. */
function measure(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const mesh = meshOf(root); const pos = mesh.geometry.getAttribute('position'); const index = mesh.geometry.index!;
  const point = (i: number) => { const v = new THREE.Vector3().fromBufferAttribute(pos, i); return (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh).applyBoneTransform(i, v) : v; };
  const box = new THREE.Box3(); const points = Array.from({ length: pos.count }, (_, i) => { const p = point(i).clone(); box.expandByPoint(p); return p; });
  let area = 0;
  for (let t = 0; t < index.count; t += 3) area += new THREE.Triangle(points[index.getX(t)], points[index.getX(t + 1)], points[index.getX(t + 2)]).getArea();
  return { vertices: pos.count, triangles: index.count / 3, box, area };
}

const A: VisemeWeights = { ...emptyWeights(), A: 1, neutral: 0 };
const input = (p: Partial<RigInput> = {}): RigInput => ({ dt: 1 / 30, visemes: emptyWeights(), talking: false, expression: 'neutral', reducedMotion: false, ...p });
const step = (rig: HimmelRig, seconds: number, p: Partial<RigInput> = {}) => { for (let t = 0; t < seconds; t += 1 / 30) rig.update(input(p)); return rig.debugState(); };

describe('HIMMEL’s model file', () => {
  it('is built from the exact file the owner uploaded, and the previous model is gone', () => {
    expect(sha256('assets/original/rg141uu1.glb')).toBe('929f1fc12ab6c6fb12e4b0e4534e352b6f779e409e045fcd8a7f448ac595e555');
    expect(manifest.source).toMatchObject({ uploadedAs: 'rg141uu1.glb', sha256: sha256('assets/original/rg141uu1.glb') });
    expect(manifest.sha256).toBe(sha256(`public${manifest.file}`));
    expect(existsSync(file('public/kyle'))).toBe(false);
  });

  it('keeps every triangle, the proportions and the material of the upload', () => {
    const [a, b] = [measure(upload), measure(scene)];
    expect(b.vertices).toBe(a.vertices);
    expect(b.triangles).toBe(a.triangles);
    for (const end of ['min', 'max'] as const) for (const k of ['x', 'y', 'z'] as const) expect(b.box[end][k]).toBeCloseTo(a.box[end][k] * 10, 2);
    expect(b.area / a.area).toBeCloseTo(100, 0);
    const [m, n] = [meshOf(upload).material, meshOf(scene).material] as THREE.MeshStandardMaterial[];
    expect([n.roughness, n.metalness, n.color.getHex()]).toEqual([m.roughness, m.metalness, m.color.getHex()]);
  });

  it('records honestly that the upload has no skeleton, animations or facial controls', () => {
    const mesh = meshOf(upload);
    expect((mesh as THREE.SkinnedMesh).isSkinnedMesh ?? false).toBe(false);
    expect(uploadClips).toHaveLength(0);
    expect(mesh.geometry.morphAttributes.position ?? []).toHaveLength(0);
    expect(manifest.native).toEqual({ vertices: 23642, triangles: 38845, bones: 0, clips: [], morphTargets: 0 });
  });
});

describe('HimmelRig with the shipped model', () => {
  it('finds every shape, motion and bone it needs', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(1) });
    const caps = rig.capabilities();
    expect(caps.missing).toEqual({ morphs: [], clips: [], bones: [] });
    // Eyelids and mouth are drawn by the app; only the small surface shifts are in the file.
    expect(caps.morphs).toEqual(manifest.added.surfaceShifts);
    expect(caps.drawn).toEqual(expect.arrayContaining(['blink', 'aa', 'ih', 'ou', 'ee', 'oh', 'mouthSmile']));
    expect(caps.clips.sort()).toEqual([...manifest.added.clips].sort());
    rig.dispose();
  });

  it('starts from the painted face, with nothing drawn over it', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(1) });
    const s = rig.debugState();
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => { if ((o as THREE.Mesh).morphTargetInfluences) meshes.push(o as THREE.Mesh); });
    expect(meshes.length).toBeGreaterThan(0);
    for (const m of meshes) expect(Math.max(...m.morphTargetInfluences!)).toBe(0);
    expect(s.mouth).toBe(0);
    rig.dispose();
  });

  it('opens the mouth for speech visemes and closes it when speech stops', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(2) });
    const talking = step(rig, 0.3, { visemes: A, talking: true });
    expect(talking.morphs.aa).toBeGreaterThan(0.9);
    expect(talking.face?.openDown).toBeGreaterThan(0.02);
    expect(talking.morphs.jaw).toBeGreaterThan(0.9);
    expect(talking.actions.Talk).toBeGreaterThan(0.5);
    const stopped = step(rig, 0.5, { visemes: emptyWeights(), talking: false });
    expect(stopped.mouth).toBeLessThan(0.01);
    expect(stopped.face?.openDown).toBeLessThan(0.001);
    const settled = step(rig, 0.6);
    expect(settled.actions.Idle).toBeGreaterThan(0.99);
    rig.dispose();
  });

  it('never moves the mouth when there is no speech input', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(3) });
    let max = 0;
    for (let i = 0; i < 300; i++) { rig.update(input({ expression: i < 150 ? 'friendly' : 'thinking' })); max = Math.max(max, rig.debugState().mouth); }
    expect(max).toBe(0);
    rig.dispose();
  });

  it('shows expressions, and nods along while listening', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(4) });
    expect(step(rig, 1, { expression: 'happy' }).morphs.mouthSmile).toBeGreaterThan(0.6);
    const concerned = step(rig, 1, { expression: 'concerned' });
    expect(concerned.morphs.browInnerUp).toBeGreaterThan(0.6);
    expect(concerned.face?.curve).toBeLessThan(0);
    expect(step(rig, 1, { expression: 'thinking' }).gesture).toBe('Think');
    const listening = step(rig, 1, { expression: 'listening' });
    expect(listening.gesture).toBe('Listen');
    expect(listening.actions.Listen).toBeGreaterThan(0.99);
    const back = step(rig, 1, { expression: 'friendly' });
    expect(back.gesture).toBeNull();
    expect(back.actions.Idle).toBeGreaterThan(0.99);
    rig.dispose();
  });

  it('bows on a greeting, hops for a correct answer, and holds no gesture in reduced motion', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(5) });
    const greet = step(rig, 0.6, { visemes: A, talking: true, intent: 'greeting', cue: '1:0', expression: 'friendly' });
    expect(greet.gesture).toBe('Greet');
    expect(greet.actions.Greet).toBeGreaterThan(0.9);
    const hop = step(rig, 0.6, { visemes: A, talking: true, intent: 'correct', cue: '2:0', expression: 'happy' });
    expect(hop.gesture).toBe('Celebrate');
    const calm = new HimmelRig(scene, clips, { rand: seededRandom(5) });
    const r = step(calm, 0.6, { visemes: A, talking: true, intent: 'greeting', cue: '1:0', expression: 'friendly', reducedMotion: true });
    expect(r.gesture).toBeNull();
    expect(r.actions.Talk).toBe(0);
    expect(r.morphs.aa).toBeGreaterThan(0.9); // lip sync is not decoration: it stays on
    rig.dispose();
    calm.dispose();
  });

  it('keeps his head steady however long a pose is held', () => {
    // The animation mixer skips bones whose value does not change; procedural movement must not add up on them.
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(8) });
    const up = new THREE.Vector3(); const q = new THREE.Quaternion();
    for (const expression of ['thinking', 'listening', 'concerned', 'friendly'] as const) {
      let least = 1;
      for (let i = 0; i < 30 * 20; i++) {
        rig.update(input({ expression }));
        scene.getObjectByName('Head')!.getWorldQuaternion(q);
        least = Math.min(least, up.set(0, 1, 0).applyQuaternion(q).y);
      }
      expect(least, expression).toBeGreaterThan(Math.cos((22 * Math.PI) / 180));
    }
    rig.dispose();
  });

  it('blinks on its own', () => {
    const rig = new HimmelRig(scene, clips, { rand: seededRandom(6) });
    let maxBlink = 0;
    for (let i = 0; i < 30 * 8; i++) { rig.update(input()); maxBlink = Math.max(maxBlink, rig.debugState().morphs.blink ?? 0); }
    expect(maxBlink).toBeGreaterThan(0.95);
    rig.dispose();
  });
});
