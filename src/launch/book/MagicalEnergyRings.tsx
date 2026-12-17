/**
 * Circular energy rings that form around the book as it awakens and orbit it once it is open,
 * plus a few psychometric symbols (σ, μ, α, r) drifting on an outer orbit, used sparingly.
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { SceneShared } from './MagicalBook3D';
import { disposeTextures, runeTexture, trailTexture } from './bookTextures';

const RINGS = [
  { radius: 1.55, tilt: 1.18, roll: 0.22, speed: 0.9, color: '#b49cff', delay: 0 },
  { radius: 1.72, tilt: 1.32, roll: -0.3, speed: -0.65, color: '#7fd6ff', delay: 0.25 },
  { radius: 1.45, tilt: 1.05, roll: -0.08, speed: 1.25, color: '#ffd58a', delay: 0.5 },
];
const RUNES = ['σ', 'μ', 'α', 'r'];

export function MagicalEnergyRings({ scene, center, runes = true }: { scene: MutableRefObject<SceneShared>; center: [number, number, number]; runes?: boolean }) {
  const trail = useMemo(() => trailTexture(), []);
  const ringGeo = useMemo(() => RINGS.map((r) => new THREE.TorusGeometry(r.radius, 0.011, 6, 160)), []);
  const ringMats = useMemo(() => RINGS.map((r) => new THREE.MeshBasicMaterial({
    map: trail, color: r.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  })), [trail]);
  const runeTex = useMemo(() => (runes ? RUNES.map(runeTexture) : []), [runes]);
  const runeMats = useMemo(() => runeTex.map((t) => new THREE.SpriteMaterial({
    map: t, color: '#efe6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  })), [runeTex]);

  useEffect(() => () => {
    disposeTextures([trail, ...runeTex]);
    ringGeo.forEach((g) => g.dispose());
    [...ringMats, ...runeMats].forEach((m) => m.dispose());
  }, [trail, ringGeo, ringMats, runeTex, runeMats]);

  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const runeRefs = useRef<(THREE.Sprite | null)[]>([]);

  useFrame(() => {
    const { frame: f, t } = scene.current;
    RINGS.forEach((r, i) => {
      const m = ringRefs.current[i];
      if (!m) return;
      // Each ring forms a moment after the one before it.
      const k = Math.min(1, Math.max(0, (f.rings - r.delay * 0.6) / (1 - r.delay * 0.6)));
      m.rotation.z = r.roll + t * r.speed;
      m.scale.setScalar(0.72 + 0.28 * k + f.burst * 0.12 + f.out * 0.2);
      ringMats[i].opacity = k * (0.42 + 0.12 * f.rays) * (1 - f.out * 0.5);
    });
    runeRefs.current.forEach((s, i) => {
      if (!s) return;
      const a = t * 0.32 + (i / RUNES.length) * Math.PI * 2;
      s.position.set(center[0] + Math.cos(a) * 1.85, center[1] + 0.15 + Math.sin(a * 2 + i) * 0.18, center[2] + Math.sin(a) * 0.9);
      runeMats[i].opacity = f.rays * 0.5 * (0.7 + 0.3 * Math.sin(t * 2 + i));
    });
  });

  return (
    <>
      {RINGS.map((r, i) => (
        <group key={i} position={center} rotation={[r.tilt, 0, 0]}>
          <mesh ref={(m) => { ringRefs.current[i] = m; }} geometry={ringGeo[i]} material={ringMats[i]} renderOrder={4} />
        </group>
      ))}
      {runeMats.map((m, i) => (
        <sprite key={i} ref={(s) => { runeRefs.current[i] = s; }} material={m} scale={[0.22, 0.22, 1]} renderOrder={4} />
      ))}
    </>
  );
}
