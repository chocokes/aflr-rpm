#!/usr/bin/env node
/**
 * Builds the web copy of HIMMEL's 3D model from the file the owner uploaded.
 *
 *   assets/original/rg141uu1.glb (never modified)  →  public/assets/models/himmel.glb
 *                                                     public/himmel/avatar.json
 *
 * What stays the uploaded model: every triangle and vertex, the UV layout, the material values and
 * the 2048 × 2048 texture picture (re-encoded as WebP). The figure is scaled ×10 (0.18 → 1.8
 * units), and positions are stored with 14-bit precision.
 *
 * What this script ADDS, because the upload is a static mesh with no skeleton, animation or facial
 * controls: a six-bone spine with weights, nine body motions, eight small surface shifts for the
 * eyes, eyebrows and chin, and a face map that lets the app draw eyelids and mouth shapes. The manifest
 * lists the upload's own capabilities and the added ones separately.
 *
 * Run: npm run himmel:model
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { faceFrame, faceMap, faceMorphs, faceSheet, FACE_HALF, landmarks } from './himmel/face.mjs';
import { weld } from './himmel/geometry.mjs';
import { BONES, headShare, keyframes, MOTIONS, skin } from './himmel/skeleton.mjs';

const SRC = 'assets/original/rg141uu1.glb';
const SRC_SHA256 = '929f1fc12ab6c6fb12e4b0e4534e352b6f779e409e045fcd8a7f448ac595e555';
const OUT = 'public/assets/models/himmel.glb';
const MANIFEST = 'public/himmel/avatar.json';
const SCALE = 10;

const sha = (b) => createHash('sha256').update(b).digest('hex');
const srcBytes = readFileSync(SRC);
// The face landmarks are measurements of this exact file: never build from another model.
if (sha(srcBytes) !== SRC_SHA256) throw new Error(`${SRC} is not the uploaded model this script was written for.`);

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.readBinary(srcBytes);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const [mesh, ...others] = root.listMeshes();
const [prim, ...more] = mesh.listPrimitives();
if (others.length || more.length) throw new Error('Expected one mesh with one primitive.');
const native = {
  vertices: prim.getAttribute('POSITION').getCount(),
  triangles: prim.getIndices().getCount() / 3,
  bones: root.listSkins().reduce((n, s) => n + s.listJoints().length, 0),
  clips: root.listAnimations().map((a) => a.getName()),
  morphTargets: prim.listTargets().length,
};

/* ---------------- geometry ---------------- */
const P = Float32Array.from(prim.getAttribute('POSITION').getArray(), (v) => v * SCALE);
const UV = prim.getAttribute('TEXCOORD_0').getArray();
const I = prim.getIndices().getArray();
const V = P.length / 3;
prim.getAttribute('POSITION').setArray(P);
// One normal per position for measuring (the stored normals are left alone).
const w = weld(P); const sum = new Float64Array(w.at.length * 3); const N0 = prim.getAttribute('NORMAL').getArray();
for (let i = 0; i < V; i++) for (let k = 0; k < 3; k++) sum[w.of[i] * 3 + k] += N0[i * 3 + k];
const N = new Float32Array(V * 3);
for (let i = 0; i < V; i++) { const j = w.of[i] * 3; const l = Math.hypot(sum[j], sum[j + 1], sum[j + 2]) || 1; for (let k = 0; k < 3; k++) N[i * 3 + k] = sum[j + k] / l; }

const material = prim.getMaterial();
const base = material.getBaseColorTexture();
const raw = await sharp(base.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const tex = { data: raw.data, width: raw.info.width, height: raw.info.height, channels: raw.info.channels };

/* ---------------- face ---------------- */
const share = headShare(P, I);
const frame = faceFrame();
const face = faceSheet(P, N, frame);
const accessor = (name, type, array) => doc.createAccessor(name).setType(type).setArray(array).setBuffer(buffer);
const faceUV = new Float32Array(V * 2);
const unit = (v) => Math.max(0, Math.min(1, v));
for (let i = 0; i < V; i++) { faceUV[i * 2] = unit((face.F[i][0] / FACE_HALF + 1) / 2); faceUV[i * 2 + 1] = unit((1 - face.F[i][1] / FACE_HALF) / 2); }
prim.setAttribute('TEXCOORD_1', accessor('face', 'VEC2', faceUV));
prim.setAttribute('_SHEET', accessor('sheet', 'SCALAR', face.sheet));
const morphs = faceMorphs({ ...face, N, frame, share });
for (const [name, offsets] of Object.entries(morphs)) {
  prim.addTarget(doc.createPrimitiveTarget(name).setAttribute('POSITION', accessor(name, 'VEC3', offsets).setSparse(true)));
}
mesh.setExtras({ targetNames: Object.keys(morphs), face: landmarks() }).setWeights(Object.keys(morphs).map(() => 0));

/* ---------------- textures ---------------- */
doc.createExtension(EXTTextureWebP).setRequired(true);
base.setImage(await sharp(base.getImage()).webp({ quality: 90, effort: 6 }).toBuffer()).setMimeType('image/webp').setName('HIMMEL');
// The face map travels in the emissive slot with an emissive factor of zero, so it changes nothing
// in other viewers. The app takes it from there (src/kyle/avatar/faceLayer.ts).
const map = faceMap({ P, UV, I, tex, frame, sheet: face.sheet });
const mapImage = await sharp(map.data, { raw: { width: map.size, height: map.size, channels: 4 } }).webp({ quality: 92, alphaQuality: 100, effort: 6, exact: true }).toBuffer();
material.setEmissiveFactor([0, 0, 0]).setEmissiveTexture(doc.createTexture('HIMMEL face map').setImage(mapImage).setMimeType('image/webp'));
material.getEmissiveTextureInfo().setTexCoord(1);

/* ---------------- skeleton ---------------- */
const weights = skin(P, share);
prim.setAttribute('JOINTS_0', accessor('joints', 'VEC4', weights.joints)).setAttribute('WEIGHTS_0', accessor('weights', 'VEC4', weights.weights));
const at = Object.fromEntries(BONES.map(([n, , p]) => [n, p]));
const joints = Object.fromEntries(BONES.map(([n, parent, p]) => [n, doc.createNode(n).setTranslation(p.map((v, k) => v - (parent ? at[parent][k] : 0)))]));
for (const [n, parent] of BONES) if (parent) joints[parent].addChild(joints[n]);
const inverse = Float32Array.from(BONES.flatMap(([, , p]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1]));
const armature = doc.createSkin('HIMMEL').setSkeleton(joints.Root).setInverseBindMatrices(accessor('inverseBind', 'MAT4', inverse));
for (const [n] of BONES) armature.addJoint(joints[n]);
const holder = root.listNodes().find((n) => n.getMesh() === mesh);
holder.setSkin(armature);
const scene = root.getDefaultScene() ?? root.listScenes()[0];
scene.addChild(joints.Root);

/* ---------------- body motions ---------------- */
for (const name of Object.keys(MOTIONS)) {
  const k = keyframes(name);
  const clip = doc.createAnimation(name);
  const input = accessor(`${name} time`, 'SCALAR', k.times);
  const add = (bone, path, type, values) => {
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(accessor(`${name} ${bone}`, type, Float32Array.from(values)));
    clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(joints[bone]).setTargetPath(path).setSampler(sampler));
  };
  for (const [bone, v] of Object.entries(k.rotations)) add(bone, 'rotation', 'VEC4', v);
  for (const [bone, v] of Object.entries(k.positions)) add(bone, 'translation', 'VEC3', v);
}

await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
mkdirSync('public/assets/models', { recursive: true });
mkdirSync('public/himmel', { recursive: true });
const outBytes = Buffer.from(await io.writeBinary(doc));
writeFileSync(OUT, outBytes);

const manifest = {
  name: 'HIMMEL',
  file: '/assets/models/himmel.glb',
  format: 'glb',
  bytes: outBytes.length,
  sha256: sha(outBytes),
  triangles: prim.getIndices().getCount() / 3,
  compression: 'EXT_meshopt_compression',
  source: { file: SRC, uploadedAs: 'rg141uu1.glb', bytes: srcBytes.length, sha256: SRC_SHA256 },
  /** What the uploaded file itself contains. */
  native,
  /** What the build added, because the upload has none. */
  added: { bones: BONES.map(([n]) => n), clips: Object.keys(MOTIONS), surfaceShifts: Object.keys(morphs), drawnFace: ['eyelids', 'mouth'] },
  status: 'approved',
  approval: { approved: true, by: 'Project owner', how: 'Owner uploaded rg141uu1.glb with the instruction to replace HIMMEL\'s previous 3D model with it throughout the app.', date: '2026-12-22' },
};
writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`HIMMEL model: ${(srcBytes.length / 1e6).toFixed(2)} MB → ${(outBytes.length / 1e6).toFixed(2)} MB, ${manifest.triangles} triangles (upload: ${native.triangles}).`);
console.log('Upload has:', native, '\nAdded:', manifest.added);
if (process.argv.includes('--debug')) writeFileSync(process.argv.at(-1), await sharp(map.data, { raw: { width: map.size, height: map.size, channels: 4 } }).png().toBuffer());
