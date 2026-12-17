/**
 * Golden dust and lavender sparkles drifting around the book. One draw call: every particle's
 * path is computed on the GPU from a few random numbers and the time, so there is no per-frame
 * work on the CPU. They gather in as the book awakens and burst outwards as it opens.
 */
import { useEffect, useMemo, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { SceneShared } from './MagicalBook3D';

const VERT = /* glsl */ `
attribute float aSeed;
attribute float aRadius;
attribute float aAngle;
attribute float aHeight;
attribute float aSpeed;
attribute float aSize;
attribute vec3 aColor;
uniform float uTime;
uniform float uGather;
uniform float uBurst;
uniform float uOpacity;
uniform float uScale;
uniform vec3 uCenter;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float dir = aSeed > 0.5 ? 1.0 : -1.0;
  float ang = aAngle + uTime * (0.12 + aSpeed * 0.35) * dir;
  float r = aRadius * mix(1.0, 0.5, uGather) + uBurst * (0.5 + aSeed * 1.1);
  float h = mod(aHeight + uTime * aSpeed + uBurst * aSeed * 0.6, 3.4) - 1.3;
  vec3 p = uCenter + vec3(cos(ang) * r, h, sin(ang) * r * 0.55);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.4 + aSeed * 3.0) + aSeed * 40.0);
  float ends = smoothstep(-1.3, -0.9, h) * (1.0 - smoothstep(1.6, 2.1, h));
  vAlpha = uOpacity * twinkle * ends;
  vColor = aColor;
  gl_PointSize = aSize * uScale * (1.0 + uBurst * 0.5) / max(0.1, -mv.z);
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float core = smoothstep(0.5, 0.0, d);
  core *= core;
  // A faint four-point twinkle.
  float cross = max(0.0, 1.0 - abs(c.x) * 12.0) * max(0.0, 1.0 - abs(c.y) * 2.4)
              + max(0.0, 1.0 - abs(c.y) * 12.0) * max(0.0, 1.0 - abs(c.x) * 2.4);
  float a = vAlpha * (core + cross * 0.3);
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * a, a);
}`;

const COLORS = ['#ffe09a', '#ffd27a', '#d9c8ff', '#bba5ff', '#9fe6ff', '#ffc4e6'].map((c) => new THREE.Color(c));

export function MagicalParticles({ scene, count, center }: { scene: MutableRefObject<SceneShared>; count: number; center: [number, number, number] }) {
  const dpr = useThree((s) => s.viewport.dpr);
  const height = useThree((s) => s.size.height);
  const fov = useThree((s) => (s.camera as THREE.PerspectiveCamera).fov ?? 32);
  const geometry = useMemo(() => {
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const g = new THREE.BufferGeometry();
    const attr = (n: number) => new Float32Array(count * n);
    const aSeed = attr(1), aRadius = attr(1), aAngle = attr(1), aHeight = attr(1), aSpeed = attr(1), aSize = attr(1), aColor = attr(3);
    const pos = attr(3);
    for (let i = 0; i < count; i++) {
      aSeed[i] = rand();
      aRadius[i] = 0.55 + rand() * 1.5;
      aAngle[i] = rand() * Math.PI * 2;
      aHeight[i] = rand() * 3.4;
      aSpeed[i] = 0.12 + rand() * 0.32;
      // Mostly tiny dust, a few larger sparkles.
      aSize[i] = rand() < 0.1 ? 16 + rand() * 12 : 6 + rand() * 10;
      // Gold and lavender first, with a little cyan and pink.
      const c = COLORS[rand() < 0.42 ? Math.floor(rand() * 2) : rand() < 0.75 ? 2 + Math.floor(rand() * 2) : 4 + Math.floor(rand() * 2)];
      aColor.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
    g.setAttribute('aRadius', new THREE.BufferAttribute(aRadius, 1));
    g.setAttribute('aAngle', new THREE.BufferAttribute(aAngle, 1));
    g.setAttribute('aHeight', new THREE.BufferAttribute(aHeight, 1));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
    g.setAttribute('aColor', new THREE.BufferAttribute(aColor, 3));
    // Positions are computed in the shader: keep the points from being culled.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), 6);
    return g;
  }, [count, center]);

  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uGather: { value: 0 }, uBurst: { value: 0 }, uOpacity: { value: 0 },
      uScale: { value: 1 }, uCenter: { value: new THREE.Vector3(...center) },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    // Premultiplied additive: glows add light over the sky behind the transparent canvas.
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  }), [center]);

  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  useFrame(() => {
    const { frame: f, t } = scene.current;
    const u = material.uniforms;
    u.uTime.value = t;
    u.uGather.value = f.gather;
    u.uBurst.value = Math.max(f.burst, 0);
    // A few tiny motes at first, more as the magic wakes, all of them once the book is open.
    u.uOpacity.value = (0.3 * f.appear + 0.35 * f.awaken + 0.35 * Math.max(f.rays, f.reveal)) * (1 - f.out * 0.4);
    // aSize is in units of 0.006 world units; convert to pixels at distance 1.
    u.uScale.value = (dpr * height * 0.006) / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />;
}
