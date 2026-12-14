#!/usr/bin/env node
/**
 * Builds the web copy of HIMMEL's official 3D model from the owner-supplied source.
 *
 *   assets/original/Kyle_rig.glb  →  public/kyle/model/kyle.glb + manifest.json
 *
 * Steps (geometry, rig, morph targets, animations and textures are preserved):
 *  1. Resets the face's default morph-target weights to 0. The source export stores every
 *     shape key at weight 1, which shows all expressions at once ("melted" face) in viewers
 *     that honour default weights. The app drives these weights itself.
 *  2. Removes unused data and applies meshopt compression (EXT_meshopt_compression), which
 *     three.js decodes with its bundled MeshoptDecoder.
 *  3. Writes a manifest with size, SHA-256, morph targets, clips and the approval record.
 *
 * Run: node scripts/prepare-kyle-model.mjs
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const SRC = 'assets/original/Kyle_rig.glb';
const OUT_DIR = 'public/kyle/model';
const OUT = `${OUT_DIR}/kyle.glb`;

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(SRC);
const root = doc.getRoot();

const morphs = new Set();
for (const mesh of root.listMeshes()) {
  const w = mesh.getWeights();
  if (w.length) mesh.setWeights(w.map(() => 0));
  const names = mesh.getExtras()?.targetNames;
  if (Array.isArray(names)) names.forEach((n) => morphs.add(n));
}
for (const node of root.listNodes()) {
  const w = node.getWeights();
  if (w.length) node.setWeights(w.map(() => 0));
}

await doc.transform(dedup(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
mkdirSync(OUT_DIR, { recursive: true });
await io.write(OUT, doc);

const srcBytes = readFileSync(SRC);
const outBytes = readFileSync(OUT);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const clips = root.listAnimations().map((a) => a.getName());
const triangles = root.listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);

const manifest = {
  name: 'HIMMEL',
  file: 'kyle.glb',
  format: 'glb',
  bytes: outBytes.length,
  sha256: sha(outBytes),
  triangles,
  compression: 'EXT_meshopt_compression',
  rig: 'humanoid',
  morphTargets: [...morphs],
  clips,
  source: { file: 'assets/original/Kyle_rig.glb', bytes: srcBytes.length, sha256: sha(srcBytes), generator: 'Khronos glTF Blender I/O', also: ['assets/original/Kyle_rig.blend'] },
  status: 'approved',
  approval: {
    approved: true,
    by: 'Project owner',
    how: 'Owner supplied the rigged model (Kyle_rig.blend / .fbx / .glb) with the instruction "Use these".',
    date: '2026-12-13',
  },
};
writeFileSync(`${OUT_DIR}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
console.log(`HIMMEL model: ${(srcBytes.length / 1e6).toFixed(2)} MB → ${(outBytes.length / 1e6).toFixed(2)} MB, ${triangles} triangles, ${morphs.size} morph targets, clips: ${clips.join(', ')}`);
