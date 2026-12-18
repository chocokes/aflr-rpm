/**
 * The 3D view of HIMMEL (lazy-loaded: three.js and React Three Fiber are only downloaded when an
 * avatar is actually shown).
 *
 * Rendering is on demand at a capped frame rate (lower when idle, lower on the "low" tier),
 * and stops completely while the view is off-screen or the app is in the background.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { kyleSpeech } from '@/kyle/speech/controller';
import { emptyWeights } from '@/kyle/visemes';
import type { Expression } from '@/kyle/expressions';
import { KyleRig } from './rig';
import { cueIndex } from './rigMap';
import { QUALITY, type QualityTier } from './capabilities';
import type { LoadedModel } from './loadModel';

export type Framing = 'portrait' | 'upper';

const FRAMES: Record<Framing, { cy: number; h: number; w: number }> = {
  // Head and shoulders, for compact views.
  portrait: { cy: 1.62, h: 0.46, w: 0.46 },
  // Upper body with room for gestures, for the large intro / chat panel.
  upper: { cy: 1.38, h: 1.04, w: 0.9 },
};
const FOV = 30;
const NEUTRAL = emptyWeights();

export interface KyleCanvasProps {
  model: LoadedModel;
  framing: Framing;
  quality: QualityTier;
  /** Let the "auto" setting step quality down when frames are slow. */
  adaptive: boolean;
  /** Follow the shared speech controller (lip sync, speech expressions). */
  bindSpeech: boolean;
  /** Expression shown when HIMMEL is not speaking (or always, if not bound to speech). */
  expression?: Expression;
  reducedMotion: boolean;
  /** False while off-screen or hidden: no frames are drawn. */
  active: boolean;
  debugId?: string;
  onFirstFrame?: () => void;
  onContextLost?: () => void;
  onDowngrade?: (tier: QualityTier) => void;
}

export default function KyleCanvas(props: KyleCanvasProps) {
  const q = QUALITY[props.quality];
  return (
    <Canvas
      flat
      frameloop="demand"
      dpr={q.dpr}
      camera={{ fov: FOV, near: 0.05, far: 20, position: [0, 1.5, 2.2] }}
      gl={{ alpha: true, antialias: q.antialias, powerPreference: 'low-power', preserveDrawingBuffer: false }}
      style={{ pointerEvents: 'none', background: 'transparent' }}
      aria-hidden
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); props.onContextLost?.(); });
      }}
    >
      <hemisphereLight args={[0xffffff, 0x7d86c4, 1.9]} />
      <directionalLight position={[1.2, 2.2, 2.5]} intensity={1.8} />
      <directionalLight position={[-1.6, 1.9, -1.4]} intensity={1.2} color={0x9db8ff} />
      <Kyle {...props} />
    </Canvas>
  );
}

function Kyle({ model, framing, quality, adaptive, bindSpeech, expression, reducedMotion, active, debugId, onFirstFrame, onDowngrade }: KyleCanvasProps) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const setDpr = useThree((s) => s.setDpr);
  const rig = useMemo(() => new KyleRig(model.scene, model.animations), [model]);
  const talking = useRef(false);
  const frames = useRef(0);
  // The utterance and first sentence not yet seen by a rendered frame.
  const seen = useRef({ loadId: -1, next: 0 });
  const tier = useRef<QualityTier>(quality);
  const perf = useRef({ sum: 0, n: 0, strikes: 0 });
  const props = useRef({ bindSpeech, expression, reducedMotion });
  props.current = { bindSpeech, expression, reducedMotion };

  useEffect(() => () => rig.dispose(), [rig]);

  // Camera framing that fits both the height and the width of the view.
  useLayoutEffect(() => {
    const f = FRAMES[framing];
    const aspect = size.width / Math.max(1, size.height);
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const dist = Math.max(f.h / 2 / t, f.w / 2 / (t * aspect));
    camera.position.set(0, f.cy, dist + 0.02);
    camera.lookAt(0, f.cy, 0);
    camera.updateProjectionMatrix();
    invalidate();
  }, [framing, size.width, size.height, camera, invalidate]);

  // Frame driver: capped frame rate, none while inactive.
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const q = QUALITY[tier.current];
      const interval = 1000 / (talking.current ? q.fpsTalking : q.fpsIdle);
      if (now - last >= interval - 1.5) { last = now; invalidate(); }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, invalidate]);

  // Diagnostics hook for automated tests (development builds or the debug flag only).
  useEffect(() => {
    if (!debugId) return;
    const w = window as unknown as { __kyleAvatar?: Record<string, unknown> };
    w.__kyleAvatar ??= {};
    w.__kyleAvatar[debugId] = { state: () => ({ ...rig.debugState(), frames: frames.current, tier: tier.current }), capabilities: () => rig.capabilities() };
    return () => { delete w.__kyleAvatar?.[debugId]; };
  }, [debugId, rig]);

  useFrame((_state, delta) => {
    const p = props.current;
    let visemes = NEUTRAL;
    let isTalking = false;
    let expr: Expression = p.expression ?? 'friendly';
    let intent;
    let cue;
    if (p.bindSpeech) {
      const snap = kyleSpeech.getSnapshot();
      const f = kyleSpeech.frame();
      visemes = f.weights;
      isTalking = f.talking;
      const inUtterance = snap.state === 'speaking' || snap.state === 'paused' || snap.state === 'preparing' || snap.state === 'resuming';
      expr = inUtterance || !p.expression ? snap.expression : p.expression;
      if (snap.state === 'speaking') {
        // Sentences spoken entirely between two frames still get their gesture (see cueIndex).
        const s = seen.current;
        const firstUnseen = s.loadId === snap.loadId ? s.next : 0;
        const i = delta < 1 ? cueIndex(snap.segments, snap.index, firstUnseen) : snap.index;
        intent = snap.segments[i]?.intent;
        cue = `${snap.loadId}:${i}`;
        seen.current = { loadId: snap.loadId, next: snap.index + 1 };
      }
    }
    rig.update({ dt: delta, visemes, talking: isTalking, expression: expr, intent, cue, reducedMotion: p.reducedMotion });
    talking.current = isTalking;
    frames.current++;
    if (frames.current === 2) onFirstFrame?.();

    // Adaptive quality: if frames take far longer than the target for a few seconds, step down.
    if (adaptive && tier.current === 'high' && frames.current > 30) {
      const pr = perf.current;
      pr.sum += delta;
      pr.n++;
      if (pr.n >= 90) {
        const avg = pr.sum / pr.n;
        const target = 1 / (talking.current ? QUALITY.high.fpsTalking : QUALITY.high.fpsIdle);
        pr.strikes = avg > target * 1.8 ? pr.strikes + 1 : 0;
        pr.sum = 0;
        pr.n = 0;
        if (pr.strikes >= 2) {
          tier.current = 'low';
          setDpr(QUALITY.low.dpr[1]);
          onDowngrade?.('low');
        }
      }
    }
  });

  return <primitive object={model.scene} />;
}
