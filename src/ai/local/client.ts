import { db } from '@/db/db';
import { getModel, modelFiles } from './catalog';
import { installedModel } from './installer';
import type { InstalledModel } from '@/types';

export type LocalState = 'unloaded' | 'loading' | 'ready' | 'error';

let worker: Worker | null = null;
let state: LocalState = 'unloaded';
let loadedKey: string | null = null;
let loading: Promise<void> | null = null;
const stateListeners = new Set<(s: LocalState, detail?: string) => void>();

function setState(s: LocalState, detail?: string) {
  state = s;
  stateListeners.forEach((l) => l(s, detail));
}
export function onLocalState(l: (s: LocalState, detail?: string) => void) {
  stateListeners.add(l);
  return () => { stateListeners.delete(l); };
}
export const localState = () => state;

function getWorker(): Worker {
  worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'kyle-local-ai' });
  return worker;
}

export class LocalModelMissingError extends Error {
  constructor() {
    super('No offline AI model is installed. Open Settings → HIMMEL AI → Offline AI Model to download one.');
    this.name = 'LocalModelMissingError';
  }
}

/** Loads the installed model into the worker (no-op if already loaded). */
export async function ensureLocalLoaded(rec?: InstalledModel, onProgress?: (detail: string) => void): Promise<void> {
  rec ??= await installedModel();
  if (!rec) throw new LocalModelMissingError();
  const model = getModel(rec.id);
  if (!model) throw new Error('Installed model is not in this version of the catalog. Please reinstall it.');
  const key = `${rec.id}:${rec.backend}`;
  if (loadedKey === key && state === 'ready') return;
  if (loading) return loading;
  // The installed record lists the verified runtime files, so loading needs no network at all.
  const runtime = rec.files.filter((f) => f.path.startsWith('runtime/')).map((f) => ({ key: f.path, url: `/ort/${f.path.split('/').pop()}` }));
  if (!runtime.length) throw new Error('The offline AI runtime is missing. Resume the model download in Settings.');
  const files = modelFiles(model, rec.backend).map((f) => ({ path: f.path, key: f.key }));

  setState('loading', 'Loading HIMMEL’s offline brain…');
  const w = getWorker();
  const t0 = performance.now();
  loading = new Promise<void>((resolve, reject) => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (d.type === 'progress' && d.status === 'progress' && d.file) onProgress?.(`Loading ${d.file} ${Math.round(d.progress ?? 0)}%`);
      if (d.type === 'loaded') {
        w.removeEventListener('message', onMsg);
        loadedKey = key;
        setState('ready');
        void db.aiModels.update(rec!.id, { lastLoadOk: true, lastLoadMs: Math.round(performance.now() - t0) });
        resolve();
      }
      if (d.type === 'load-error') {
        w.removeEventListener('message', onMsg);
        setState('error', d.message);
        void db.aiModels.update(rec!.id, { lastLoadOk: false });
        reject(new Error(`The offline model could not be loaded on this device: ${d.message}`));
      }
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ type: 'load', key, repo: model.repo, revision: model.revision, backend: rec!.backend, dtype: rec!.dtype, storage: rec!.storage, modelFiles: files, runtime });
  }).finally(() => { loading = null; });
  return loading;
}

let seq = 0;
export async function localGenerate(
  messages: { role: string; content: string }[],
  opts: { maxTokens?: number; temperature?: number; signal?: AbortSignal; onToken?: (t: string) => void } = {},
): Promise<{ text: string; ms: number; truncated: boolean }> {
  await ensureLocalLoaded();
  const w = getWorker();
  const id = `g${++seq}`;
  return new Promise((resolve, reject) => {
    const onAbort = () => w.postMessage({ type: 'interrupt' });
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (d.id !== id) return;
      if (d.type === 'token') opts.onToken?.(d.text);
      if (d.type === 'done' || d.type === 'error') {
        w.removeEventListener('message', onMsg);
        opts.signal?.removeEventListener('abort', onAbort);
        if (d.type === 'done') resolve({ text: d.text, ms: d.ms, truncated: d.truncated === true });
        else reject(new Error(d.message));
      }
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ type: 'generate', id, messages, maxTokens: opts.maxTokens ?? 400, temperature: opts.temperature ?? 0.4 });
  });
}

export async function unloadLocalModel() {
  if (!worker) return;
  worker.terminate(); // frees all memory held by the runtime
  worker = null;
  loadedKey = null;
  setState('unloaded');
}

export async function hasInstalledModel(): Promise<boolean> {
  return !!(await installedModel());
}
