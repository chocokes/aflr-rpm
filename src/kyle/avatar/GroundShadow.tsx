/**
 * A soft shadow on the ground under HIMMEL's shoes. It is a small gradient, not a shadow map, so
 * it costs almost nothing on phones; it shrinks and fades while he is in the air.
 */
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

function gradient() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    r.addColorStop(0, 'rgba(24,16,60,0.55)');
    r.addColorStop(0.55, 'rgba(24,16,60,0.28)');
    r.addColorStop(1, 'rgba(24,16,60,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function GroundShadow({ root }: { root: THREE.Object3D }) {
  const mesh = useRef<THREE.Mesh>(null);
  const texture = useMemo(gradient, []);
  const feet = useMemo(() => root.getObjectByName('Root'), [root]);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => {
    if (!mesh.current) return;
    const air = Math.min(1, Math.max(0, (feet?.position.y ?? 0) / 0.08));
    mesh.current.scale.set(1.12 - 0.2 * air, 0.72 - 0.15 * air, 1);
    (mesh.current.material as THREE.MeshBasicMaterial).opacity = 1 - 0.45 * air;
  });
  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} position={[0.04, 0.004, 0.02]} renderOrder={-1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
