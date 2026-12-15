/**
 * Procedural life for the avatar: blinking, eye saccades, breathing, slow head drift and
 * speech-linked nods. Pure maths (no three.js), deterministic for a given random source, so it
 * can be unit-tested.
 *
 * Nods are driven by rises in the mouth's openness (stressed syllables in the actual lip-sync
 * signal), not by a free-running oscillator, so the head only "talks" when speech is playing.
 */
import { EXPRESSION_PRESETS, type Expression } from '@/kyle/expressions';

export interface MotionInput {
  dt: number;
  talking: boolean;
  /** Current mouth openness 0–1 from the lip-sync signal. */
  speechEnergy: number;
  expression: Expression;
  reducedMotion: boolean;
}

export interface MotionOutput {
  /** 0 open – 1 closed. */
  blink: number;
  /** Gaze offset, roughly −1…1 (positive x = HIMMEL looks to his left / viewer's right, positive y = up). */
  gazeX: number;
  gazeY: number;
  /** Head rotation offsets in radians, split later between neck and head. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Breathing phase offset for the chest, radians. */
  breath: number;
}

const BLINK_CLOSE = 0.07;
const BLINK_HOLD = 0.03;
const BLINK_OPEN = 0.09;
const BLINK_TOTAL = BLINK_CLOSE + BLINK_HOLD + BLINK_OPEN;

const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

export class ProceduralMotion {
  private t = 0;
  private nextBlink: number;
  private blinkT = -1;
  private pendingDouble = false;
  private nextSaccade: number;
  private gazeTarget = { x: 0, y: 0 };
  private gaze = { x: 0, y: 0 };
  private energy = 0;
  private prevEnergy = 0;
  private nod = 0;
  private nodVel = 0;
  private tilt = 0;
  private pitchBias = 0;
  private gazeUp = 0;
  private liveliness = 0.5;

  /** firstBlink: seconds until the first blink (default 0.8–2.8 s, at random). */
  constructor(private rand: () => number = Math.random, firstBlink?: number) {
    this.nextBlink = firstBlink ?? 0.8 + rand() * 2;
    this.nextSaccade = 0.6 + rand();
  }

  /** Seconds since start (for tests). */
  get time() { return this.t; }

  update(input: MotionInput): MotionOutput {
    const dt = Math.max(0, Math.min(0.1, input.dt));
    this.t += dt;
    const preset = EXPRESSION_PRESETS[input.expression] ?? EXPRESSION_PRESETS.neutral;
    const calm = input.reducedMotion ? 0.25 : 1;

    // --- Blinking: every 2–5.5 s (a little more often while talking), sometimes doubled.
    if (this.blinkT < 0 && this.t >= this.nextBlink) {
      this.blinkT = 0;
    }
    let blink = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const b = this.blinkT;
      if (b < BLINK_CLOSE) blink = easeInOut(b / BLINK_CLOSE);
      else if (b < BLINK_CLOSE + BLINK_HOLD) blink = 1;
      else if (b < BLINK_TOTAL) blink = 1 - easeInOut((b - BLINK_CLOSE - BLINK_HOLD) / BLINK_OPEN);
      else {
        this.blinkT = -1;
        if (this.pendingDouble) {
          this.pendingDouble = false;
          this.nextBlink = this.t + 0.12;
        } else {
          const [lo, hi] = input.talking ? [1.8, 4.5] : [2.2, 5.5];
          this.nextBlink = this.t + lo + this.rand() * (hi - lo);
          this.pendingDouble = this.rand() < 0.15;
        }
      }
    }

    // --- Eye saccades: small, quick re-fixations; mostly on the viewer while talking.
    this.gazeUp = approach(this.gazeUp, preset.gazeUp, 3, dt);
    if (this.t >= this.nextSaccade) {
      const range = input.talking ? 0.18 : 0.32;
      this.gazeTarget = { x: (this.rand() * 2 - 1) * range, y: (this.rand() * 2 - 1) * range * 0.6 };
      this.nextSaccade = this.t + (input.talking ? 0.9 : 1.2) + this.rand() * (input.reducedMotion ? 4 : 2.4);
    }
    // Thinking looks up and to one side.
    const gx = this.gazeTarget.x - this.gazeUp * 0.45;
    const gy = this.gazeTarget.y + this.gazeUp * 0.7;
    this.gaze.x = approach(this.gaze.x, gx, 22, dt);
    this.gaze.y = approach(this.gaze.y, gy, 22, dt);

    // --- Expression posture (tilt / pitch), eased.
    this.tilt = approach(this.tilt, preset.headTilt, 3, dt);
    this.pitchBias = approach(this.pitchBias, preset.headPitch, 3, dt);
    this.liveliness = approach(this.liveliness, preset.energy, 2, dt);

    // --- Speech-linked nods: a damped spring kicked by rises in mouth openness.
    const e = input.talking ? Math.max(0, Math.min(1, input.speechEnergy)) : 0;
    this.prevEnergy = this.energy;
    this.energy = approach(this.energy, e, 18, dt);
    const rise = dt > 0 ? Math.max(0, this.energy - this.prevEnergy) / dt : 0;
    if (!input.reducedMotion) this.nodVel += Math.min(rise, 12) * 0.006 * (0.6 + this.liveliness);
    const k = 60;
    const c = 11;
    this.nodVel += (-k * this.nod - c * this.nodVel) * dt;
    this.nod = Math.max(-0.09, Math.min(0.09, this.nod + this.nodVel * dt));

    // --- Idle drift: layered slow sines (never perfectly periodic).
    const amp = (input.talking ? 1.4 : 1) * calm;
    const t = this.t;
    const yaw = amp * (0.045 * Math.sin(t * 0.43) + 0.02 * Math.sin(t * 1.07 + 1.3));
    const driftPitch = amp * (0.022 * Math.sin(t * 0.31 + 0.7) + 0.01 * Math.sin(t * 0.83));
    const driftRoll = amp * (0.018 * Math.sin(t * 0.37 + 2.1));

    // --- Breathing: ~14 breaths per minute.
    const breath = 0.012 * calm * Math.sin(t * 1.47);

    return {
      blink,
      gazeX: this.gaze.x,
      gazeY: this.gaze.y,
      yaw,
      pitch: driftPitch + this.pitchBias + this.nod,
      roll: driftRoll + this.tilt,
      breath,
    };
  }
}

function easeInOut(x: number) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}
