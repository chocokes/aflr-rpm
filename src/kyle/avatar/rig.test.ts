/**
 * Exercises the rig adapter against the real, shipped model (public/kyle/model/kyle.glb).
 * Textures are not decoded in Node (no image decoder); geometry, skeleton, blendshapes and
 * animation clips are, which is what the adapter drives.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { emptyWeights, type VisemeWeights } from '@/kyle/visemes';
import { seededRandom } from '@/lib/utils';
import { KyleRig, type RigInput } from './rig';

let scene: THREE.Object3D;
let clips: THREE.AnimationClip[];

beforeAll(async () => {
  (globalThis as { self?: unknown }).self ??= globalThis; // GLTFLoader reads self.URL
  const buf = readFileSync(new URL('../../../public/kyle/model/kyle.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const err = vi.spyOn(console, 'error').mockImplementation(() => {}); // texture decode is unavailable in Node
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const gltf = await loader.parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
  err.mockRestore();
  warn.mockRestore();
  scene = gltf.scene;
  clips = gltf.animations;
});

const A: VisemeWeights = { ...emptyWeights(), A: 1, neutral: 0 };
const input = (p: Partial<RigInput> = {}): RigInput => ({ dt: 1 / 30, visemes: emptyWeights(), talking: false, expression: 'neutral', reducedMotion: false, ...p });
const step = (rig: KyleRig, seconds: number, p: Partial<RigInput> = {}) => { for (let t = 0; t < seconds; t += 1 / 30) rig.update(input(p)); return rig.debugState(); };

describe('KyleRig with the approved model', () => {
  it('finds every blendshape, clip and bone it needs', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(1) });
    const caps = rig.capabilities();
    expect(caps.missing).toEqual({ morphs: [], clips: [], bones: [] });
    expect(caps.morphs.length).toBeGreaterThanOrEqual(33);
    rig.dispose();
  });

  it('starts from a neutral face (the source file stores every weight at 1)', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(1) });
    const s = rig.debugState();
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => { if ((o as THREE.Mesh).morphTargetInfluences) meshes.push(o as THREE.Mesh); });
    expect(meshes.length).toBeGreaterThan(0);
    for (const m of meshes) expect(Math.max(...m.morphTargetInfluences!)).toBe(0);
    expect(s.mouth).toBe(0);
    rig.dispose();
  });

  it('opens the mouth for speech visemes and closes it when speech stops', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(2) });
    const talking = step(rig, 0.3, { visemes: A, talking: true });
    expect(talking.morphs.aa).toBeGreaterThan(0.9);
    expect(talking.actions.Talk).toBeGreaterThan(0.5);
    const stopped = step(rig, 0.5, { visemes: emptyWeights(), talking: false });
    expect(stopped.mouth).toBeLessThan(0.01);
    const settled = step(rig, 0.6);
    expect(settled.actions.Idle).toBeGreaterThan(0.99);
    rig.dispose();
  });

  it('never moves the mouth when there is no speech input', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(3) });
    let max = 0;
    for (let i = 0; i < 300; i++) { rig.update(input({ expression: i < 150 ? 'friendly' : 'thinking' })); max = Math.max(max, rig.debugState().mouth); }
    expect(max).toBe(0);
    rig.dispose();
  });

  it('shows expressions with the model’s own shapes', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(4) });
    expect(step(rig, 1, { expression: 'happy' }).morphs.mouthSmile).toBeGreaterThan(0.6);
    expect(step(rig, 1, { expression: 'concerned' }).morphs.concerned).toBeGreaterThan(0.6);
    const thinking = step(rig, 1, { expression: 'thinking' });
    expect(thinking.morphs.thinking).toBeGreaterThan(0.6);
    expect(thinking.gesture).toBe('Think');
    rig.dispose();
  });

  it('waves on a greeting, gives a thumbs-up for a correct answer, and holds no gesture in reduced motion', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(5) });
    const wave = step(rig, 0.6, { visemes: A, talking: true, intent: 'greeting', cue: '1:0', expression: 'friendly' });
    expect(wave.gesture).toBe('Wave');
    expect(wave.actions.Wave).toBeGreaterThan(0.9);
    const thumbs = step(rig, 0.6, { visemes: A, talking: true, intent: 'correct', cue: '2:0', expression: 'happy' });
    expect(thumbs.gesture).toBe('ThumbsUp');
    const calm = new KyleRig(scene, clips, { rand: seededRandom(5) });
    const r = step(calm, 0.6, { visemes: A, talking: true, intent: 'greeting', cue: '1:0', expression: 'friendly', reducedMotion: true });
    expect(r.gesture).toBeNull();
    expect(r.actions.Talk).toBe(0);
    expect(r.morphs.aa).toBeGreaterThan(0.9); // lip sync is not decoration: it stays on
    rig.dispose();
    calm.dispose();
  });

  it('blinks on its own', () => {
    const rig = new KyleRig(scene, clips, { rand: seededRandom(6) });
    let maxBlink = 0;
    for (let i = 0; i < 30 * 8; i++) { rig.update(input()); maxBlink = Math.max(maxBlink, rig.debugState().morphs.blink ?? 0); }
    expect(maxBlink).toBeGreaterThan(0.95);
    rig.dispose();
  });
});
