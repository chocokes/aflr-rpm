/// <reference lib="webworker" />
// Genuine on-device inference for HIMMEL (Transformers.js + ONNX Runtime Web) inside a Web Worker.
// Model and runtime files are served exclusively from browser storage (OPFS / Cache API) that the
// installer filled and SHA-256-verified, so generation works with no network connection.
import { env, InterruptableStoppingCriteria, pipeline, TextStreamer, type TextGenerationPipeline } from '@huggingface/transformers';
import { getStoreOfKind, type ModelStore } from './storage';

interface LoadMsg {
  type: 'load';
  key: string;
  repo: string;
  revision: string;
  backend: 'webgpu' | 'wasm';
  dtype: string;
  storage: 'opfs' | 'cache';
  modelFiles: { path: string; key: string }[];
  runtime: { url: string; key: string }[];
}
interface GenerateMsg { type: 'generate'; id: string; messages: { role: string; content: string }[]; maxTokens: number; temperature: number }
type InMsg = LoadMsg | GenerateMsg | { type: 'interrupt' } | { type: 'unload' };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let generator: TextGenerationPipeline | null = null;
let loadedKey: string | null = null;
const stopper = new InterruptableStoppingCriteria();
let store: ModelStore | null = null;
const fileMap = new Map<string, string>();
const runtimeMap = new Map<string, string>();
let repo = '';

function mime(path: string) {
  if (path.endsWith('.json')) return 'application/json';
  if (path.endsWith('.wasm')) return 'application/wasm';
  if (path.endsWith('.mjs') || path.endsWith('.js')) return 'text/javascript';
  return 'application/octet-stream';
}

env.allowLocalModels = false; // never probe same-origin /models/ paths (SPA fallback would answer with HTML)
env.allowRemoteModels = true;
env.useBrowserCache = false;
env.useCustomCache = true;
env.customCache = {
  async match(request: RequestInfo | URL | string) {
    const url = typeof request === 'string' ? request : request instanceof URL ? request.href : (request as Request).url;
    let key: string | undefined;
    const hf = url.match(/huggingface\.co\/(.+?)\/resolve\/[^/]+\/(.+?)(\?.*)?$/);
    if (hf && hf[1] === repo) key = fileMap.get(decodeURIComponent(hf[2]));
    if (!key && url.includes('/ort/')) key = runtimeMap.get(url.split('/').pop()!.split('?')[0]);
    if (!key || !store) return undefined;
    const blob = await store.read(key);
    if (!blob) return undefined;
    return new Response(blob, { headers: { 'content-type': mime(key), 'content-length': String(blob.size) } });
  },
  async put() { /* read-only: the installer owns writes */ },
} as unknown as typeof env.customCache;

async function load(msg: LoadMsg) {
  if (loadedKey === msg.key && generator) { scope.postMessage({ type: 'loaded', ms: 0, cached: true }); return; }
  await unload();
  const t0 = performance.now();
  store = getStoreOfKind(msg.storage);
  repo = msg.repo;
  fileMap.clear();
  runtimeMap.clear();
  for (const f of msg.modelFiles) fileMap.set(f.path, f.key);
  for (const r of msg.runtime) runtimeMap.set(r.url.split('/').pop()!, r.key);
  const mjs = msg.runtime.find((r) => r.url.endsWith('.mjs'))!;
  const wasm = msg.runtime.find((r) => r.url.endsWith('.wasm'))!;
  const onnx = env.backends.onnx as { wasm?: Record<string, unknown> };
  onnx.wasm = onnx.wasm ?? {};
  onnx.wasm.wasmPaths = { mjs: new URL(mjs.url, scope.location.origin).href, wasm: new URL(wasm.url, scope.location.origin).href };
  onnx.wasm.numThreads = scope.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

  generator = (await pipeline('text-generation', msg.repo, {
    dtype: msg.dtype as 'q4f16',
    device: msg.backend,
    revision: msg.revision,
    progress_callback: (p: { status?: string; file?: string; progress?: number }) => scope.postMessage({ type: 'progress', status: p.status, file: p.file, progress: p.progress }),
  })) as TextGenerationPipeline;
  loadedKey = msg.key;
  scope.postMessage({ type: 'loaded', ms: Math.round(performance.now() - t0) });
}

async function generate(msg: GenerateMsg) {
  if (!generator) throw new Error('Local model is not loaded');
  stopper.reset();
  let text = '';
  let written = 0;
  let ended = false; // the model closed its answer itself
  const special = new Set<bigint>(generator.tokenizer.all_special_ids.map(BigInt));
  const streamer = new TextStreamer(generator.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (t: string) => { text += t; scope.postMessage({ type: 'token', id: msg.id, text: t }); },
    token_callback_function: (tokens: bigint[]) => { written += tokens.length; ended = special.has(BigInt(tokens[tokens.length - 1])); },
  });
  const t0 = performance.now();
  const out = await generator(msg.messages as never, {
    max_new_tokens: msg.maxTokens,
    do_sample: msg.temperature > 0.05,
    temperature: Math.max(0.05, msg.temperature),
    top_p: 0.9,
    repetition_penalty: 1.12,
    streamer,
    stopping_criteria: stopper,
  } as never);
  const result = (out as unknown as { generated_text: { role: string; content: string }[] }[])[0]?.generated_text;
  const final = Array.isArray(result) ? result.at(-1)?.content ?? text : text;
  scope.postMessage({ type: 'done', id: msg.id, text: final.trim(), ms: Math.round(performance.now() - t0), truncated: !ended && written >= msg.maxTokens });
}

async function unload() {
  if (generator) {
    try { await (generator as unknown as { dispose?: () => Promise<void> }).dispose?.(); } catch { /* ignore */ }
  }
  generator = null;
  loadedKey = null;
}

scope.onmessage = async (e: MessageEvent<InMsg>) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') await load(msg);
    else if (msg.type === 'generate') await generate(msg);
    else if (msg.type === 'interrupt') stopper.interrupt();
    else if (msg.type === 'unload') { await unload(); scope.postMessage({ type: 'unloaded' }); }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (msg.type === 'load') { loadedKey = null; generator = null; scope.postMessage({ type: 'load-error', message }); }
    else if (msg.type === 'generate') scope.postMessage({ type: 'error', id: msg.id, message });
  }
};
