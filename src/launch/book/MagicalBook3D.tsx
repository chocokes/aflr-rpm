/**
 * The launch-screen Psychology book: real 3D geometry.
 *
 *  - Two leaves hinged at the spine. Each leaf is a hardcover board plus half of the page block;
 *    the front leaf swings open around the spine's hinge axis, and the back leaf tilts a little so
 *    the open book sits in a gentle V.
 *  - A spine that stays joined to both boards at every angle.
 *  - Five separate pages that peel off one by one and turn with a paper-like bend.
 *  - The opened page "writes" Ψ and "Psychometrician" onto itself.
 *
 * All motion comes from bookFrame() (bookTimeline.ts) through the shared `scene` ref, so the
 * animation is a pure function of time and is tested without WebGL.
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FLYING_PAGES, idleFlutter, pageTurn, type BookFrame } from './bookTimeline';
import {
  backCoverTexture, disposeTextures, frontCoverTextures, glowTexture, pageEdgeTexture, pageTexture, revealTexture, spineTexture,
} from './bookTextures';

export const PAGE_W = 1.25;
export const PAGE_H = 1.72;
/** Thickness of each half of the page block. */
export const HALF_BLOCK = 0.1;
export const BOARD = 0.05;
export const COVER_W = PAGE_W + 0.06;
export const COVER_H = PAGE_H + 0.09;
/** Each half of the open book rises this far above flat (radians): a gentle V. */
export const OPEN_V = 0.2;

export interface SceneShared {
  frame: BookFrame;
  /** Seconds since the book appeared. */
  t: number;
  /** Live angles, for the debug read-out. */
  angles: { front: number; back: number; pages: number[] };
}

export interface BookProps {
  scene: MutableRefObject<SceneShared>;
  /** Texture resolution (0.5 on low-end devices). */
  textureScale: number;
  /** Columns per turning page (fewer on low-end devices). */
  pageSegments: number;
}

const REVEAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const REVEAL_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float uReveal;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(map, vUv);
  // Written from left to right with a slight slant, like ink appearing.
  float x = vUv.x + (1.0 - vUv.y) * 0.08;
  float edge = uReveal * 1.3 - 0.12;
  float m = 1.0 - smoothstep(edge - 0.12, edge, x);
  float band = (1.0 - smoothstep(0.0, 0.1, abs(x - edge))) * (1.0 - step(0.999, uReveal));
  vec3 col = c.rgb + vec3(1.0, 0.82, 0.45) * band * 0.7;
  gl_FragColor = vec4(col, c.a * m * uOpacity);
  #include <colorspace_fragment>
}`;

export function MagicalBook3D({ scene, textureScale, pageSegments }: BookProps) {
  const tx = useMemo(() => {
    const front = frontCoverTextures(textureScale);
    const leftPage = pageTexture('left', textureScale);
    const leftPageFlipped = leftPage.clone();
    leftPageFlipped.repeat.x = -1;
    leftPageFlipped.offset.x = 1;
    leftPageFlipped.needsUpdate = true;
    return {
      front,
      back: backCoverTexture(textureScale),
      spine: spineTexture(textureScale),
      edgeU: pageEdgeTexture('u'),
      edgeV: pageEdgeTexture('v'),
      rightPage: pageTexture('right', textureScale),
      leftPage,
      leftPageFlipped,
      plainPage: pageTexture('plain', textureScale),
      reveal: revealTexture(textureScale),
      glow: glowTexture(),
    };
  }, [textureScale]);

  const mats = useMemo(() => {
    const leather = new THREE.MeshStandardMaterial({ color: '#4a26b0', roughness: 0.5, metalness: 0.25 });
    const pastedown = new THREE.MeshStandardMaterial({ color: '#d9ccff', roughness: 0.8 });
    const frontOuter = new THREE.MeshStandardMaterial({
      map: tx.front.map, emissiveMap: tx.front.emissive, emissive: new THREE.Color('#ffcf7a'), emissiveIntensity: 0.15, roughness: 0.42, metalness: 0.3,
    });
    const backOuter = new THREE.MeshStandardMaterial({ map: tx.back, roughness: 0.45, metalness: 0.3 });
    const spine = new THREE.MeshStandardMaterial({ map: tx.spine, roughness: 0.45, metalness: 0.3 });
    const edgeU = new THREE.MeshStandardMaterial({ map: tx.edgeU, roughness: 0.7, emissive: new THREE.Color('#f2c46a'), emissiveIntensity: 0.06 });
    const edgeV = new THREE.MeshStandardMaterial({ map: tx.edgeV, roughness: 0.7, emissive: new THREE.Color('#f2c46a'), emissiveIntensity: 0.06 });
    const paper = new THREE.MeshStandardMaterial({ color: '#fbf4e4', roughness: 0.85 });
    const rightPage = new THREE.MeshStandardMaterial({ map: tx.rightPage, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const leftPage = new THREE.MeshStandardMaterial({ map: tx.leftPage, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const flyFront = new THREE.MeshStandardMaterial({ map: tx.plainPage, roughness: 0.85, side: THREE.FrontSide });
    const flyBack = new THREE.MeshStandardMaterial({ map: tx.leftPageFlipped, roughness: 0.85, side: THREE.BackSide });
    const reveal = new THREE.ShaderMaterial({
      uniforms: { map: { value: tx.reveal }, uReveal: { value: 0 }, uOpacity: { value: 1 } },
      vertexShader: REVEAL_VERT,
      fragmentShader: REVEAL_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const halo = new THREE.MeshBasicMaterial({ map: tx.glow, color: '#ffd98a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const pageGlow = new THREE.MeshBasicMaterial({ map: tx.glow, color: '#ffe2a6', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    return { leather, pastedown, frontOuter, backOuter, spine, edgeU, edgeV, paper, rightPage, leftPage, flyFront, flyBack, reveal, halo, pageGlow };
  }, [tx]);

  // BoxGeometry face order: +x, -x, +y, -y, +z, -z.
  const boardGeo = useMemo(() => new THREE.BoxGeometry(COVER_W, COVER_H, BOARD), []);
  const blockGeo = useMemo(() => new THREE.BoxGeometry(PAGE_W, PAGE_H, HALF_BLOCK), []);
  const spineGeo = useMemo(() => new THREE.BoxGeometry(BOARD, COVER_H, 1), []);
  const frontBoardMats = useMemo(() => [mats.leather, mats.leather, mats.leather, mats.leather, mats.frontOuter, mats.pastedown], [mats]);
  const backBoardMats = useMemo(() => [mats.leather, mats.leather, mats.leather, mats.leather, mats.pastedown, mats.backOuter], [mats]);
  const rightBlockMats = useMemo(() => [mats.edgeU, mats.edgeU, mats.edgeV, mats.edgeV, mats.rightPage, mats.paper], [mats]);
  const frontBlockMats = useMemo(() => [mats.edgeU, mats.edgeU, mats.edgeV, mats.edgeV, mats.paper, mats.leftPage], [mats]);
  const spineMats = useMemo(() => [mats.spine, mats.spine, mats.leather, mats.leather, mats.leather, mats.leather], [mats]);
  const quad = useMemo(() => new THREE.PlaneGeometry(1, 1), []);

  // Turning pages: one strip each, bent on the CPU every frame (a few dozen vertices).
  const pages = useMemo(() => Array.from({ length: FLYING_PAGES }, () => makePageGeometry(pageSegments)), [pageSegments]);

  useEffect(() => () => {
    disposeTextures([tx.front.map, tx.front.emissive, tx.back, tx.spine, tx.edgeU, tx.edgeV, tx.rightPage, tx.leftPage, tx.leftPageFlipped, tx.plainPage, tx.reveal, tx.glow]);
    Object.values(mats).forEach((m) => m.dispose());
    [boardGeo, blockGeo, spineGeo, quad, ...pages].forEach((g) => g.dispose());
  }, [tx, mats, boardGeo, blockGeo, spineGeo, quad, pages]);

  const shift = useRef<THREE.Group>(null);
  const backLeaf = useRef<THREE.Group>(null);
  const frontLeaf = useRef<THREE.Group>(null);
  const spine = useRef<THREE.Mesh>(null);

  useFrame(() => {
    const s = scene.current;
    const f = s.frame;
    const back = OPEN_V * f.open;
    const front = (Math.PI - OPEN_V) * f.open;
    s.angles.front = front;
    s.angles.back = back;
    if (shift.current) shift.current.position.x = -(COVER_W / 2) * (1 - f.open);
    if (backLeaf.current) backLeaf.current.rotation.y = -back;
    if (frontLeaf.current) frontLeaf.current.rotation.y = -front;

    // Spine: a strip joining the two boards' hinge edges, always just outside the binding.
    if (spine.current) {
      const r = HALF_BLOCK + BOARD / 2;
      const ax = r * Math.sin(back);
      const az = -r * Math.cos(back);
      const bx = -r * Math.sin(front);
      const bz = r * Math.cos(front);
      let ox = -(Math.cos(back) + Math.cos(front));
      let oz = -(Math.sin(back) + Math.sin(front));
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol;
      oz /= ol;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      spine.current.position.set((ax + bx) / 2 + (ox * BOARD) / 2, 0, (az + bz) / 2 + (oz * BOARD) / 2);
      spine.current.rotation.y = Math.atan2(dx, dz);
      spine.current.scale.z = len + BOARD;
    }

    // Turning pages.
    const flutter = idleFlutter(f.idle);
    for (let k = 0; k < FLYING_PAGES; k++) {
      let turn = pageTurn(k, f.pages);
      if (k === FLYING_PAGES - 1 && f.pages >= 1) turn = 1 - flutter;
      s.angles.pages[k] = turn;
      bendPage(pages[k], turn, back, front, k, pageSegments);
    }

    // The cover's Ψ glows as the book awakens, and fades from view as the cover swings away.
    mats.frontOuter.emissiveIntensity = 0.12 + f.glow * 1.5 + Math.sin(s.t * 3.2) * 0.12 * f.glow;
    mats.halo.opacity = f.glow * 0.75 * (1 - Math.min(1, f.open * 1.6)) * (0.85 + 0.15 * Math.sin(s.t * 3.2));
    // The page: ink appears, then the Ψ on the page pulses softly.
    const u = mats.reveal.uniforms;
    u.uReveal.value = f.reveal;
    mats.pageGlow.opacity = (f.reveal * (0.14 + 0.06 * Math.sin(s.t * 2.4)) + f.burst * 0.25) * (1 - f.out * 0.3);
    const shimmer = 0.06 + 0.06 * f.rays + 0.05 * Math.sin(s.t * 2.1);
    mats.edgeU.emissiveIntensity = shimmer;
    mats.edgeV.emissiveIntensity = shimmer;
  });

  const blockX = PAGE_W / 2;
  const boardX = COVER_W / 2;
  return (
    <group ref={shift}>
      {/* Back leaf: board and the back half of the pages (the page that reveals the word). */}
      <group ref={backLeaf}>
        <mesh geometry={boardGeo} material={backBoardMats} position={[boardX, 0, -HALF_BLOCK - BOARD / 2]} />
        <mesh geometry={blockGeo} material={rightBlockMats} position={[blockX, 0, -HALF_BLOCK / 2]} />
        <mesh geometry={quad} material={mats.pageGlow} position={[blockX, 0.36, 0.004]} scale={[1.05, 1.05, 1]} renderOrder={2} />
        <mesh geometry={quad} material={mats.reveal} position={[blockX, 0.08, 0.0026]} scale={[PAGE_W * 0.96, PAGE_W * 0.96 * (640 / 512), 1]} renderOrder={3} />
      </group>
      {/* Front leaf: board (Ψ and title outside) and the front half of the pages. */}
      <group ref={frontLeaf}>
        <mesh geometry={boardGeo} material={frontBoardMats} position={[boardX, 0, HALF_BLOCK + BOARD / 2]} />
        <mesh geometry={blockGeo} material={frontBlockMats} position={[blockX, 0, HALF_BLOCK / 2]} />
        <mesh geometry={quad} material={mats.halo} position={[boardX, 0.16, HALF_BLOCK + BOARD + 0.004]} scale={[1.15, 1.15, 1]} renderOrder={2} />
      </group>
      <mesh ref={spine} geometry={spineGeo} material={spineMats} />
      {pages.map((g, k) => (
        <group key={k}>
          <mesh geometry={g} material={mats.flyFront} />
          <mesh geometry={g} material={mats.flyBack} />
        </group>
      ))}
    </group>
  );
}

/** A page strip: SEG columns along its width, two rows (bottom, top). */
function makePageGeometry(seg: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = (seg + 1) * 2;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    uv.set([i / seg, 0, i / seg, 1], i * 4);
    if (i < seg) {
      const b0 = i * 2;
      idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const STACK_GAP = 0.005;

/**
 * Bends page k for a turn of `turn` (0 lying on the right, 1 lying on the left). The page leaves
 * the spine at an angle between the two halves; its free edge lags behind while it moves, so it
 * curves like paper, and lies flat again when it lands.
 */
function bendPage(g: THREE.BufferGeometry, turn: number, back: number, front: number, k: number, seg: number) {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const arr = pos.array as Float32Array;
  const base = back + (front - back) * turn;
  const lift = Math.sin(Math.PI * turn);
  const curl = -0.9 * lift;
  const offset = (FLYING_PAGES - k) * STACK_GAP * (1 - turn) - (k + 1) * STACK_GAP * turn;
  const ds = PAGE_W / seg;
  let x = 0;
  let z = 0;
  for (let i = 0; i <= seg; i++) {
    const s = i / seg;
    const a = base + curl * Math.pow(s, 1.5);
    // Normal of the page at this point (towards its front side).
    const nx = -Math.sin(a);
    const nz = Math.cos(a);
    const px = x + nx * offset;
    const pz = z + nz * offset;
    arr[i * 6 + 0] = px;
    arr[i * 6 + 1] = -PAGE_H / 2;
    arr[i * 6 + 2] = pz;
    arr[i * 6 + 3] = px;
    arr[i * 6 + 4] = PAGE_H / 2;
    arr[i * 6 + 5] = pz;
    x += Math.cos(a) * ds;
    z += Math.sin(a) * ds;
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
}
