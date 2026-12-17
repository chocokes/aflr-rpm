/**
 * The launch screen's 3D scene (a lazily loaded chunk: three.js is never in the main bundle).
 *
 * A floating Psychology book on a glowing platform, magical particles, energy rings, light rays
 * and a soft burst of light. The canvas is transparent: the dreamy sky, clouds, castle and
 * butterflies around it are the launch screen's own HTML and CSS, so they show before any of
 * this has loaded.
 *
 * The animation follows bookFrame() (bookTimeline.ts): CLOSED → AWAKENING → OPENING →
 * REVELATION → IDLE → TRANSITION. It is fitted to the time left on the launch screen when the
 * first frame is drawn, so the book is open before the screen may leave, and it stays open.
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { bookFrame, fitSequence, FLYING_PAGES, type BookFrame, type BookPhase, type BookSequence } from './bookTimeline';
import { MagicalBook3D, type SceneShared } from './MagicalBook3D';
import { MagicalParticles } from './MagicalParticles';
import { MagicalEnergyRings } from './MagicalEnergyRings';
import { disposeTextures, glowTexture, magicCircleTexture, rayTexture } from './bookTextures';
import type { SceneTier } from '../bookMode';


const TIERS: Record<SceneTier, { dpr: [number, number]; particles: number; textureScale: number; pageSegments: number; antialias: boolean; runes: boolean }> = {
  high: { dpr: [1, 2], particles: 220, textureScale: 1, pageSegments: 20, antialias: true, runes: true },
  mid: { dpr: [1, 1.5], particles: 140, textureScale: 1, pageSegments: 14, antialias: true, runes: true },
  low: { dpr: [1, 1], particles: 70, textureScale: 0.5, pageSegments: 10, antialias: false, runes: false },
};

const FOV = 32;
/** World height of the book's centre above the platform. */
const BOOK_Y = 1.45;
const CENTER: [number, number, number] = [0, BOOK_Y, 0];
/** What the camera keeps in view: the open book, its platform and a little air around them. */
const FRAME_BOX = { halfW: 1.62, yMin: -0.3, yMax: 2.64 };
const LOOK_Y = (FRAME_BOX.yMax + FRAME_BOX.yMin) / 2;
const ELEVATION = 0.16;
/** The book leans back like a book on a lectern, so its pages face the viewer. */
const TILT = -0.42;

export interface StartupSceneProps {
  /** Full (first launch) or short sequence, before fitting to the time left. */
  sequence: BookSequence;
  /** performance.now() time when the minimum display time ends. */
  launchEnd: number;
  /** True once the launch screen starts fading into the app (TRANSITION). */
  leaving: boolean;
  tier: SceneTier;
  debug: boolean;
  /** The first frames have been drawn. */
  onReady: () => void;
  /** The WebGL context was lost: the launch screen falls back to its CSS book. */
  onLost: () => void;
}

export default function StartupScene(props: StartupSceneProps) {
  const cfg = TIERS[props.tier];
  const lost = useRef(props.onLost);
  lost.current = props.onLost;
  return (
    <Canvas
      dpr={cfg.dpr}
      flat
      frameloop="always"
      camera={{ fov: FOV, near: 0.1, far: 60, position: [0, 3, 9] }}
      gl={{ alpha: true, antialias: cfg.antialias, powerPreference: 'high-performance', premultipliedAlpha: true }}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      onCreated={({ gl }) => {
        gl.setClearColor(0x000000, 0);
        gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost.current(); }, { once: true });
      }}
    >
      <SceneContents {...props} />
    </Canvas>
  );
}

interface PhaseMark { phase: BookPhase; t: number }

function SceneContents({ sequence, launchEnd, leaving, tier, debug, onReady }: StartupSceneProps) {
  const cfg = TIERS[tier];
  const scene = useRef<SceneShared>({ frame: bookFrame(0, sequence), t: 0, angles: { front: 0, back: 0, pages: Array(FLYING_PAGES).fill(0) } });
  const clock = useRef<{ start: number | null; fitted: ReturnType<typeof fitSequence>; leaveAt: number | null; frames: number; phases: PhaseMark[] }>({
    start: null, fitted: fitSequence(sequence, Infinity), leaveAt: null, frames: 0, phases: [],
  });
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const ready = useRef(onReady);
  ready.current = onReady;
  const perf = useRef({ sum: 0, n: 0, downgraded: false });
  const setDpr = useThree((s) => s.setDpr);
  const gl = useThree((s) => s.gl);

  // The timeline: runs before everything else each frame.
  useFrame((_, delta) => {
    const c = clock.current;
    const now = performance.now();
    if (c.start === null) {
      c.start = now;
      c.fitted = fitSequence(sequence, (launchEnd - now) / 1000);
    }
    const t = (now - c.start) / 1000;
    if (leavingRef.current && c.leaveAt === null) c.leaveAt = t;
    const f = bookFrame(t, c.fitted, c.leaveAt);
    scene.current.frame = f;
    scene.current.t = t;
    if (c.phases.at(-1)?.phase !== f.phase) c.phases.push({ phase: f.phase, t: Math.round(t * 1000) / 1000 });
    c.frames++;
    if (c.frames === 3) ready.current();
    // Slow device: draw at a lower resolution rather than stutter.
    const p = perf.current;
    if (c.frames > 15 && c.frames <= 75 && !p.downgraded) {
      p.sum += delta;
      p.n++;
      if (p.n === 60 && p.sum / p.n > 1 / 26) {
        p.downgraded = true;
        setDpr(1);
      }
    }
  }, -1);

  useEffect(() => {
    if (!debug) return;
    const w = window as Window & { __aflrBook?: unknown };
    w.__aflrBook = {
      state: () => {
        const s = scene.current;
        const c = clock.current;
        const f: BookFrame = s.frame;
        return {
          phase: f.phase, t: s.t, sequence: c.fitted.name, scale: c.fitted.scale, frames: c.frames, tier,
          phases: [...c.phases], open: f.open, frontAngle: s.angles.front, backAngle: s.angles.back, pageTurns: [...s.angles.pages],
          reveal: f.reveal, glow: f.glow, rings: f.rings, burst: f.burst, rays: f.rays, gather: f.gather, out: f.out,
          dpr: gl.getPixelRatio(), downgraded: perf.current.downgraded, particles: cfg.particles,
        };
      },
    };
    return () => { delete w.__aflrBook; };
  }, [debug, tier, gl, cfg.particles]);

  return (
    <>
      <CameraRig scene={scene} />
      <Lights scene={scene} />
      <Platform scene={scene} />
      <BookRoot scene={scene}>
        <MagicalBook3D scene={scene} textureScale={cfg.textureScale} pageSegments={cfg.pageSegments} />
      </BookRoot>
      <LightRays scene={scene} />
      <LightBurst scene={scene} />
      <MagicalEnergyRings scene={scene} center={CENTER} runes={cfg.runes} />
      <MagicalParticles scene={scene} count={cfg.particles} center={CENTER} />
    </>
  );
}

type SceneRef = { scene: MutableRefObject<SceneShared> };

/** Frames the book for any screen shape, with a slow, small dolly while it opens. */
function CameraRig({ scene }: SceneRef) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const base = useMemo(() => {
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const aspect = Math.max(0.3, size.width / Math.max(1, size.height));
    const halfH = (FRAME_BOX.yMax - FRAME_BOX.yMin) / 2;
    return Math.max(halfH / tan, FRAME_BOX.halfW / (tan * aspect)) + 0.35;
  }, [size.width, size.height]);
  useFrame(() => {
    const f = scene.current.frame;
    const d = base * (1.06 - 0.06 * f.open);
    const yaw = 0.11 * (1 - f.open);
    camera.position.set(Math.sin(yaw) * d, LOOK_Y + Math.sin(ELEVATION) * d, Math.cos(yaw) * Math.cos(ELEVATION) * d);
    camera.lookAt(0, LOOK_Y, 0);
  });
  return null;
}

function Lights({ scene }: SceneRef) {
  const page = useRef<THREE.PointLight>(null);
  useFrame(() => {
    const f = scene.current.frame;
    if (page.current) page.current.intensity = 0.25 + f.reveal * 0.8 + f.burst * 1.6 + f.out * 1.2;
  });
  return (
    <>
      <ambientLight color="#c9bbff" intensity={0.45} />
      <hemisphereLight args={['#e0d6ff', '#2c1a78', 0.6]} />
      {/* Key light, warm, from the front. */}
      <directionalLight color="#fff3e2" intensity={1.25} position={[2.6, 4.2, 5]} />
      {/* Purple rim light from behind. */}
      <directionalLight color="#a77bff" intensity={2} position={[-3.5, 3, -4]} />
      {/* A touch of cyan from the side. */}
      <directionalLight color="#8fe3ff" intensity={0.5} position={[4, 1, 1]} />
      {/* Warm light from the pages. */}
      <pointLight ref={page} color="#ffd58a" distance={7} decay={2} position={[0, BOOK_Y + 0.25, 0.95]} />
    </>
  );
}

/** Places the book: rises into view, floats, trembles as it awakens, turns to face the viewer. */
function BookRoot({ scene, children }: SceneRef & { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const { frame: f, t } = scene.current;
    if (!g.current) return;
    const bob = Math.sin(t * 1.25) * 0.05 * f.appear;
    const jitter = f.shake * Math.sin(t * 37);
    g.current.position.set(jitter * 0.012, BOOK_Y - 0.38 * (1 - f.appear) + bob + f.out * 0.08, 0);
    g.current.rotation.set(TILT + f.open * 0.08, -0.38 * (1 - f.open), jitter * 0.03 + Math.sin(t * 0.9) * 0.01);
    g.current.scale.setScalar(1.08 * (0.82 + 0.18 * f.appear));
  });
  return <group ref={g}>{children}</group>;
}

/** The glowing pedestal: a disc with a turning magic circle, a rim of light and a soft shadow. */
function Platform({ scene }: SceneRef) {
  const circle = useMemo(() => magicCircleTexture(), []);
  const glow = useMemo(() => glowTexture(), []);
  const mats = useMemo(() => ({
    base: new THREE.MeshStandardMaterial({ color: '#6a55d8', emissive: new THREE.Color('#4330b8'), emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.35 }),
    circle: new THREE.MeshBasicMaterial({ map: circle, color: '#d8c8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    rim: new THREE.MeshBasicMaterial({ color: '#b9e9ff', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    shadow: new THREE.MeshBasicMaterial({ map: glow, color: '#1a0b5c', transparent: true, opacity: 0, depthWrite: false }),
    under: new THREE.SpriteMaterial({ map: glow, color: '#c4a8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  }), [circle, glow]);
  const geos = useMemo(() => ({
    base: new THREE.CylinderGeometry(1.2, 1.32, 0.16, 64),
    disc: new THREE.CircleGeometry(1.14, 64),
    rim: new THREE.TorusGeometry(1.205, 0.018, 8, 96),
    shadow: new THREE.CircleGeometry(0.95, 48),
  }), []);
  useEffect(() => () => {
    disposeTextures([circle, glow]);
    Object.values(mats).forEach((m) => m.dispose());
    Object.values(geos).forEach((g) => g.dispose());
  }, [circle, glow, mats, geos]);

  const disc = useRef<THREE.Mesh>(null);
  const under = useRef<THREE.Sprite>(null);
  useFrame(() => {
    const { frame: f, t } = scene.current;
    if (disc.current) disc.current.rotation.z = t * 0.18;
    mats.circle.opacity = (0.25 * f.appear + 0.45 * f.awaken + 0.3 * f.burst) * (1 + f.out * 0.5);
    mats.rim.opacity = 0.35 + 0.35 * f.appear + 0.2 * Math.sin(t * 2);
    mats.shadow.opacity = 0.55 * f.appear;
    mats.under.opacity = 0.35 * f.appear + 0.25 * f.awaken + 0.3 * f.burst;
    mats.base.emissiveIntensity = 0.4 + 0.35 * f.awaken + 0.4 * f.burst;
    if (under.current) under.current.scale.set(3.4 + f.burst * 1.2, 1.3, 1);
  });
  return (
    <group>
      <mesh geometry={geos.base} material={mats.base} position={[0, -0.08, 0]} />
      <mesh geometry={geos.rim} material={mats.rim} position={[0, 0, 0]} rotation={[Math.PI / 2, 0, 0]} />
      <mesh ref={disc} geometry={geos.disc} material={mats.circle} position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} />
      <mesh geometry={geos.shadow} material={mats.shadow} position={[0, 0.008, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} />
      <sprite ref={under} material={mats.under} position={[0, 0.28, 0.2]} renderOrder={2} />
    </group>
  );
}

/** Soft light rays rising from the open pages. */
function LightRays({ scene }: SceneRef) {
  const tex = useMemo(() => rayTexture(), []);
  const geo = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), []);
  const rays = useMemo(() => [-0.62, -0.36, -0.12, 0.1, 0.34, 0.6].map((angle, i) => ({
    angle,
    width: 0.22 + (i % 3) * 0.08,
    length: 1.9 + ((i * 7) % 5) * 0.16,
    mat: new THREE.MeshBasicMaterial({ map: tex, color: i % 2 ? '#fff1cf' : '#e4d6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  })), [tex]);
  useEffect(() => () => { tex.dispose(); geo.dispose(); rays.forEach((r) => r.mat.dispose()); }, [tex, geo, rays]);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const { frame: f, t } = scene.current;
    rays.forEach((r, i) => {
      const m = refs.current[i];
      if (!m) return;
      m.rotation.z = r.angle + Math.sin(t * 0.45 + i * 1.7) * 0.05;
      m.scale.set(r.width, r.length * (0.75 + 0.25 * f.rays) * (1 + f.out * 0.3), 1);
      r.mat.opacity = f.rays * (0.11 + 0.05 * Math.sin(t * 1.6 + i * 2.1)) + f.burst * 0.1;
    });
  });
  return (
    <group position={[0, BOOK_Y - 0.1, 0.1]}>
      {rays.map((r, i) => <mesh key={i} ref={(m) => { refs.current[i] = m; }} geometry={geo} material={r.mat} renderOrder={6} />)}
    </group>
  );
}

/** A burst of lavender light as the pages reveal the word, and again on the way into the app. */
function LightBurst({ scene }: SceneRef) {
  const tex = useMemo(() => glowTexture(), []);
  const mat = useMemo(() => new THREE.SpriteMaterial({ map: tex, color: '#c4b2ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [tex]);
  useEffect(() => () => { tex.dispose(); mat.dispose(); }, [tex, mat]);
  const s = useRef<THREE.Sprite>(null);
  useFrame(() => {
    const f = scene.current.frame;
    mat.opacity = Math.min(1, f.burst * 0.55);
    s.current?.scale.setScalar(1.2 + f.burst * 2.8);
  });
  return <sprite ref={s} material={mat} position={[0, BOOK_Y + 0.1, 0.4]} renderOrder={7} />;
}

