/**
 * Drives the rigged HIMMEL model: face blendshapes (visemes, expressions, blinks, gaze), body
 * clips (idle / talking / gestures, crossfaded) and procedural head and breathing motion
 * layered on top of the clips.
 *
 * Inputs come from the shared speech controller each frame. The mouth channel only ever
 * receives the lip-sync weights the controller produces, so when speech stops or pauses the
 * mouth returns to rest.
 */
import * as THREE from 'three';
import { jawOpen, VISEMES, type VisemeWeights } from '@/kyle/visemes';
import type { Expression, Intent } from '@/kyle/expressions';
import { ProceduralMotion } from './motion';
import {
  BLINK, BONES, CLIPS, EXPRESSION_ACCENT, EXPRESSION_MORPHS, EYES_CLOSED, GAZE, gestureForCue, MOUTH_AFFECTING,
  restingGesture, VISEME_CHANNEL, VISEME_MORPHS, type ClipKey, type Gesture,
} from './rigMap';

export interface RigInput {
  dt: number;
  visemes: VisemeWeights;
  /** True only while speech audio is actually playing. */
  talking: boolean;
  expression: Expression;
  /** Intent of the sentence being spoken (gesture choice). */
  intent?: Intent;
  /** Changes once per spoken sentence; a new cue may start a gesture. */
  cue?: string;
  reducedMotion: boolean;
}

export interface RigCapabilities {
  morphs: string[];
  clips: string[];
  bones: string[];
  missing: { morphs: string[]; clips: string[]; bones: string[] };
}

type Binding = { arr: number[]; index: number };

const FADE = 0.4;
const VISEME_SET = new Set<string>(VISEME_CHANNEL);
const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _root = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _pInv = new THREE.Quaternion();

export class KyleRig {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  private bindings = new Map<string, Binding[]>();
  private current = new Map<string, number>();
  private actions = new Map<ClipKey, { action: THREE.AnimationAction; w: number }>();
  private bones: Partial<Record<keyof typeof BONES, THREE.Object3D>> = {};
  private motion: ProceduralMotion;
  private t = 0;
  private talkBlend = 0;
  private lastExpression: Expression | null = null;
  private lastCue: string | undefined;
  private accent: { morph: string; peak: number; start: number; duration: number } | null = null;
  private gesture: (Gesture & { until: number; held: boolean }) | null = null;
  private lastTargets: Record<string, number> = {};

  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[], opts: { rand?: () => number; firstBlink?: number } = {}) {
    this.root = root;
    this.motion = new ProceduralMotion(opts.rand, opts.firstBlink);
    // Face blendshapes. The source file stores every default weight at 1, so start from rest.
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.morphTargetDictionary || !m.morphTargetInfluences) return;
      m.morphTargetInfluences.fill(0);
      for (const [name, index] of Object.entries(m.morphTargetDictionary)) {
        const list = this.bindings.get(name) ?? [];
        list.push({ arr: m.morphTargetInfluences, index });
        this.bindings.set(name, list);
      }
    });
    for (const [key, name] of Object.entries(BONES) as [keyof typeof BONES, string][]) {
      const b = root.getObjectByName(name);
      if (b) this.bones[key] = b;
    }
    this.mixer = new THREE.AnimationMixer(root);
    for (const [key, name] of Object.entries(CLIPS) as [ClipKey, string][]) {
      const clip = clips.find((c) => c.name === name);
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.enabled = true;
      action.setEffectiveWeight(key === 'idle' ? 1 : 0);
      action.play();
      this.actions.set(key, { action, w: key === 'idle' ? 1 : 0 });
    }
    // Settle into the first idle frame so nothing renders in the bind (T) pose.
    this.mixer.update(0);
  }

  capabilities(): RigCapabilities {
    const wantMorphs = new Set<string>([...VISEME_CHANNEL, BLINK, ...Object.values(GAZE)]);
    Object.values(EXPRESSION_MORPHS).forEach((m) => Object.keys(m).forEach((k) => wantMorphs.add(k)));
    return {
      morphs: [...this.bindings.keys()],
      clips: [...this.actions.keys()].map((k) => CLIPS[k]),
      bones: Object.values(this.bones).map((b) => b!.name),
      missing: {
        morphs: [...wantMorphs].filter((m) => !this.bindings.has(m)),
        clips: (Object.keys(CLIPS) as ClipKey[]).filter((k) => !this.actions.has(k)).map((k) => CLIPS[k]),
        bones: (Object.keys(BONES) as (keyof typeof BONES)[]).filter((k) => !this.bones[k]).map((k) => BONES[k]),
      },
    };
  }

  update(input: RigInput) {
    const dt = Math.max(0, Math.min(0.1, input.dt));
    this.t += dt;
    this.talkBlend = approach(this.talkBlend, input.talking ? 1 : 0, 6, dt);

    // ---------------- face ----------------
    const targets: Record<string, number> = {};
    for (const v of VISEMES) {
      const w = input.visemes[v];
      if (!w) continue;
      for (const [m, k] of Object.entries(VISEME_MORPHS[v])) targets[m] = Math.min(1, (targets[m] ?? 0) + w * (k ?? 0));
    }
    if (input.expression !== this.lastExpression) {
      const accent = EXPRESSION_ACCENT[input.expression];
      this.accent = accent && !input.reducedMotion && this.lastExpression !== null ? { ...accent, start: this.t } : null;
      this.lastExpression = input.expression;
    }
    const soften = 1 - 0.45 * this.talkBlend;
    for (const [k, v] of Object.entries(EXPRESSION_MORPHS[input.expression] ?? {})) {
      targets[k] = Math.min(1, (targets[k] ?? 0) + (v ?? 0) * (MOUTH_AFFECTING.has(k) ? soften : 1));
    }
    const m = this.motion.update({ dt, talking: input.talking, speechEnergy: jawOpen(input.visemes), expression: input.expression, reducedMotion: input.reducedMotion });
    const eyesClosed = Math.max(0, ...EYES_CLOSED.map((k) => targets[k] ?? 0));
    targets[BLINK] = Math.max(targets[BLINK] ?? 0, m.blink * (1 - eyesClosed));
    targets[GAZE.right] = Math.max(0, m.gazeX) * 0.8;
    targets[GAZE.left] = Math.max(0, -m.gazeX) * 0.8;
    targets[GAZE.up] = Math.max(0, m.gazeY) * 0.8;
    targets[GAZE.down] = Math.max(0, -m.gazeY) * 0.6;
    if (this.accent) {
      const p = (this.t - this.accent.start) / this.accent.duration;
      if (p >= 1) this.accent = null;
      else targets[this.accent.morph] = Math.max(targets[this.accent.morph] ?? 0, this.accent.peak * Math.sin(Math.PI * Math.max(0, p)));
    }
    this.lastTargets = targets;

    for (const [name, list] of this.bindings) {
      const target = targets[name] ?? 0;
      const prev = this.current.get(name) ?? 0;
      // Mouth shapes follow speech closely; blinks are already shaped; expressions ease in.
      const next = name === BLINK || (this.accent && name === this.accent.morph)
        ? target
        : approach(prev, target, VISEME_SET.has(name) ? 30 : 7, dt);
      const v = next < 1e-4 ? 0 : next;
      this.current.set(name, v);
      for (const b of list) b.arr[b.index] = v;
    }

    // ---------------- body ----------------
    if (input.reducedMotion) {
      this.gesture = null;
    } else {
      if (input.cue && input.cue !== this.lastCue) {
        this.lastCue = input.cue;
        const g = gestureForCue(input.intent, input.expression);
        if (g) this.startGesture(g);
        else if (this.gesture?.held) this.gesture = null;
      }
      if (!input.talking) {
        const rest = restingGesture(input.expression);
        if (rest && this.gesture?.clip !== rest.clip) this.startGesture(rest);
      }
      if (this.gesture?.held && restingGesture(input.expression)?.clip !== this.gesture.clip) this.gesture = null;
      if (this.gesture && this.t >= this.gesture.until) this.gesture = null;
    }
    const base: ClipKey = input.talking && !input.reducedMotion && this.actions.has('talk') ? 'talk' : 'idle';
    const active: ClipKey = this.gesture && this.actions.has(this.gesture.clip) ? this.gesture.clip : base;
    let sum = 0;
    for (const [key, a] of this.actions) {
      const target = key === active ? 1 : 0;
      const step = dt / FADE;
      a.w = target > a.w ? Math.min(target, a.w + step) : Math.max(target, a.w - step);
      sum += a.w;
    }
    // Weights below 1 would blend toward the bind pose, so normalise.
    for (const [key, a] of this.actions) {
      const eff = sum > 1e-3 ? a.w / sum : key === 'idle' ? 1 : 0;
      a.action.setEffectiveWeight(eff);
    }
    this.mixer.update(dt);

    // ---------------- procedural head, neck and breathing (after the clips) ----------------
    const { head, neck, chest } = this.bones;
    if (neck) this.rotateInRootSpace(neck, m.pitch * 0.4, m.yaw * 0.4, m.roll * 0.4);
    if (head) this.rotateInRootSpace(head, m.pitch * 0.6, m.yaw * 0.6, m.roll * 0.6);
    if (chest) this.rotateInRootSpace(chest, -m.breath, 0, 0);
  }

  private startGesture(g: Gesture) {
    const a = this.actions.get(g.clip);
    if (!a) return;
    if (a.w < 0.05) a.action.time = 0;
    this.gesture = { ...g, held: g.hold === 0, until: g.hold === 0 ? Infinity : this.t + g.hold };
  }

  /**
   * Rotates a bone about the model's own axes (x = nod, y = turn, z = tilt), whatever the
   * bone's local orientation in the exported skeleton.
   */
  private rotateInRootSpace(bone: THREE.Object3D, pitch: number, yaw: number, roll: number) {
    const parent = bone.parent;
    if (!parent || (!pitch && !yaw && !roll)) return;
    this.root.getWorldQuaternion(_root);
    parent.getWorldQuaternion(_parent);
    _p.copy(_root).invert().multiply(_parent); // parent orientation in root space
    _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
    _pInv.copy(_p).invert();
    _q.premultiply(_pInv).multiply(_p); // P⁻¹ · q · P
    bone.quaternion.premultiply(_q);
    bone.updateMatrixWorld(true);
  }

  /** Current state for diagnostics and automated tests. */
  debugState() {
    const morphs: Record<string, number> = {};
    for (const [k, v] of this.current) morphs[k] = Math.round(v * 1000) / 1000;
    const actions: Record<string, number> = {};
    for (const [k, a] of this.actions) actions[CLIPS[k]] = Math.round(a.action.getEffectiveWeight() * 1000) / 1000;
    const mouth = VISEME_CHANNEL.reduce((s, k) => Math.max(s, morphs[k] ?? 0), 0);
    return { morphs, actions, mouth, gesture: this.gesture ? CLIPS[this.gesture.clip] : null, targets: { ...this.lastTargets } };
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
