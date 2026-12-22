#!/usr/bin/env node
/**
 * Renders HIMMEL's 2D portraits (public/himmel/himmel-{128,256,640}.webp) from his 3D model, with
 * the app's own rig, face and camera code. They are shown while the 3D model loads, when 3D is
 * turned off or unavailable, and in small static places such as chat rows.
 *
 * Run after `npm run himmel:model`: npm run himmel:portraits (uses the Chromium that Playwright installs).
 */
import sharp from 'sharp';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const SHOTS = [
  { out: 'himmel-640', framing: 'upper', size: 640 },
  { out: 'himmel-256', framing: 'portrait', size: 256 },
  { out: 'himmel-128', framing: 'portrait', size: 128 },
];

async function draw({ framing, size }) {
  const THREE = await import('/@id/three');
  const [{ loadHimmelModel }, { HimmelRig }, { cameraFor, FOV }, { emptyWeights }] = await Promise.all(
    ['/src/kyle/avatar/loadModel.ts', '/src/kyle/avatar/rig.ts', '/src/kyle/avatar/framing.ts', '/src/kyle/visemes.ts'].map((p) => import(/* @vite-ignore */ p)));
  const px = size * 2; // drawn at twice the size and scaled down, for clean edges
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(px, px);
  renderer.setClearColor(0x000000, 0);
  const { scene: figure, animations } = await loadHimmelModel('/assets/models/himmel.glb');
  const rig = new HimmelRig(figure, animations, { rand: () => 0.5 });
  // One second in: smiling, eyes open, looking at the viewer.
  for (let i = 0; i < 30; i++) rig.update({ dt: 1 / 30, visemes: emptyWeights(), talking: false, expression: 'friendly', reducedMotion: true });
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(1.2, 3, 2.8);
  const back = new THREE.DirectionalLight(0x9db8ff, 1.2); back.position.set(-1.6, 1.9, -1.4);
  scene.add(figure, new THREE.HemisphereLight(0xffffff, 0xa79fd0, 2.3), key, back);
  const shot = cameraFor(framing, size, size);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 20);
  camera.position.set(...shot.position);
  camera.lookAt(...shot.target);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL('image/png').split(',')[1];
}

const server = await createServer({ logLevel: 'warn', server: { port: 5198, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.route('**/portrait.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>portrait</title>' }));
  await page.goto('http://localhost:5198/portrait.html');
  for (const shot of SHOTS) {
    const png = Buffer.from(await page.evaluate(draw, shot), 'base64');
    const info = await sharp(png).resize(shot.size, shot.size).webp({ quality: 88, alphaQuality: 95 }).toFile(`public/himmel/${shot.out}.webp`);
    console.log(`${shot.out}.webp ${info.size} bytes`);
  }
} finally {
  await browser.close();
  await server.close();
}
