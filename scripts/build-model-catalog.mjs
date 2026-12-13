// Pins each offline model to an exact Hugging Face commit and records the SHA-256 of every file
// the browser will download, so the installer can verify integrity and provenance.
// Run: NODE_USE_ENV_PROXY=1 node scripts/build-model-catalog.mjs
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const MODELS = [
  { id: 'qwen2.5-0.5b', repo: 'onnx-community/Qwen2.5-0.5B-Instruct', revision: '22942cb7d7ba4cc81bb4673549ca4d4614469b5e', baseRepo: 'Qwen/Qwen2.5-0.5B-Instruct',
    name: 'Qwen2.5 0.5B Instruct', license: 'Apache-2.0', languages: 'English, Filipino (basic), 25+ languages', recommended: true,
    note: 'Best balance of quality and size. Handles Filipino/Taglish better than smaller models.',
    variants: { webgpu: 'q4f16', wasm: 'int8' } },
  { id: 'smollm2-360m', repo: 'HuggingFaceTB/SmolLM2-360M-Instruct', revision: 'a10cc1512eabd3dde888204e902eca88bddb4951', baseRepo: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    name: 'SmolLM2 360M Instruct', license: 'Apache-2.0', languages: 'English', recommended: false,
    note: 'Smallest and fastest. English-focused; best for older phones or low storage.',
    variants: { webgpu: 'q4f16', wasm: 'int8' } },
];
const SHARED = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json'];

async function json(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }
async function sha256Of(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return { sha256: createHash('sha256').update(buf).digest('hex'), size: buf.length };
}

const out = [];
for (const m of MODELS) {
  const info = await json(`https://huggingface.co/api/models/${m.repo}/revision/${m.revision}`);
  const base = await json(`https://huggingface.co/api/models/${m.baseRepo}`).catch(() => ({}));
  const license = (base.tags ?? []).find((t) => t.startsWith('license:'))?.slice(8) ?? m.license;
  const tree = await json(`https://huggingface.co/api/models/${m.repo}/tree/${m.revision}/onnx`);
  const shared = [];
  for (const f of SHARED) {
    const h = await sha256Of(`https://huggingface.co/${m.repo}/resolve/${m.revision}/${f}`);
    shared.push({ path: f, ...h });
  }
  const variants = {};
  for (const [backend, dtype] of Object.entries(m.variants)) {
    const files = tree.filter((f) => f.path === `onnx/model_${dtype}.onnx` || f.path.startsWith(`onnx/model_${dtype}.onnx_data`));
    if (!files.length) throw new Error(`No ${dtype} files for ${m.repo}`);
    variants[backend] = { dtype, files: files.map((f) => ({ path: f.path, size: f.lfs?.size ?? f.size, sha256: f.lfs?.oid })) };
  }
  out.push({ ...m, license, sha: info.sha, shared, variants });
  console.log(m.id, license, Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, v.files.reduce((n, f) => n + f.size, 0)])));
}
writeFileSync('src/ai/local/catalog.json', JSON.stringify(out, null, 1));
