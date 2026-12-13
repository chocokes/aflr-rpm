import { createSHA256 } from 'hash-wasm';
import { db } from '@/db/db';
import { getModelStore, getStoreOfKind, type ModelStore } from './storage';
import { getModel, modelFiles, runtimeFiles, type Backend, type PlannedFile, type RuntimeManifest } from './catalog';
import type { InstalledModel } from '@/types';

export interface InstallProgress { modelId: string; bytesDone: number; bytesTotal: number; file?: string; phase: 'download' | 'verify' | 'done' | 'paused' | 'error'; message?: string }
type Listener = (p: InstallProgress) => void;

let runtimeManifest: RuntimeManifest | null = null;
export async function getRuntimeManifest(): Promise<RuntimeManifest> {
  if (runtimeManifest) return runtimeManifest;
  const res = await fetch('/ort/manifest.json');
  if (!res.ok) throw new Error('Local AI runtime manifest is unavailable. Reconnect to the internet and try again.');
  runtimeManifest = (await res.json()) as RuntimeManifest;
  return runtimeManifest;
}

export async function plannedFiles(modelId: string, backend: Backend): Promise<PlannedFile[]> {
  const model = getModel(modelId);
  if (!model) throw new Error(`Unknown model ${modelId}`);
  return [...runtimeFiles(await getRuntimeManifest(), backend), ...modelFiles(model, backend)];
}

/** Streams the existing partial bytes of a file back through the hasher (needed to resume). */
async function rehashPartial(store: ModelStore, key: string, hasher: Awaited<ReturnType<typeof createSHA256>>): Promise<number> {
  const blob = await store.read(key);
  if (!blob || !blob.size) return 0;
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    hasher.update(value);
  }
  return blob.size;
}

class InstallerImpl {
  private controller: AbortController | null = null;
  private listeners = new Set<Listener>();
  active: string | null = null;

  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit(p: InstallProgress) { this.listeners.forEach((l) => l(p)); }

  /** Downloads (or resumes) every file, verifying SHA-256 against the pinned catalog. */
  async install(modelId: string, backend: Backend): Promise<void> {
    if (this.active) throw new Error('Another download is already running');
    const model = getModel(modelId);
    if (!model) throw new Error('Unknown model');
    const store = await getModelStore();
    const files = await plannedFiles(modelId, backend);
    const bytesTotal = files.reduce((n, f) => n + f.size, 0);

    // Check free space before starting.
    const est = await navigator.storage?.estimate?.().catch(() => undefined);
    const prev = await db.aiModels.get(modelId);
    const already = prev?.backend === backend ? prev.bytesDone : 0;
    if (est?.quota && est.usage != null && est.quota - est.usage < (bytesTotal - already) * 1.05) {
      throw new Error(`Not enough browser storage: needs about ${Math.ceil((bytesTotal - already) / 1e6)} MB free.`);
    }
    if (prev && prev.backend !== backend) await this.remove(modelId);

    const record: InstalledModel = prev && prev.backend === backend ? { ...prev, status: 'downloading', error: undefined } : {
      id: modelId, backend, dtype: model.variants[backend].dtype, revision: model.revision, status: 'downloading',
      bytesTotal, bytesDone: 0, storage: store.kind, files: files.map((f) => ({ path: f.key, size: f.size, sha256: f.sha256, done: false })),
    };
    await db.aiModels.put(record);
    this.active = modelId;
    this.controller = new AbortController();
    const signal = this.controller.signal;
    let bytesDone = record.files.filter((f) => f.done).reduce((n, f) => n + f.size, 0);

    try {
      for (const f of files) {
        const entry = record.files.find((x) => x.path === f.key)!;
        if (entry.done && (await store.size(f.key)) === f.size) continue;
        entry.done = false;
        const hasher = await createSHA256();
        hasher.init();
        let offset = store.kind === 'opfs' ? await rehashPartial(store, f.key, hasher) : 0;
        if (offset > f.size) { await store.remove(f.key); hasher.init(); offset = 0; }
        let fileDone = offset;
        if (offset < f.size) {
          const headers: Record<string, string> = offset ? { Range: `bytes=${offset}-` } : {};
          const res = await fetch(f.url, { signal, headers, cache: 'no-store' });
          if (!res.ok && res.status !== 206) throw new Error(`Download failed (${res.status}) for ${f.path}`);
          let append = offset > 0;
          if (offset && res.status !== 206) { hasher.init(); append = false; fileDone = 0; } // server ignored Range
          const writer = await store.writer(f.key, append);
          const reader = res.body!.getReader();
          let lastEmit = 0;
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              await writer.write(value);
              hasher.update(value);
              fileDone += value.byteLength;
              const now = performance.now();
              if (now - lastEmit > 250) {
                lastEmit = now;
                this.emit({ modelId, bytesDone: bytesDone + fileDone, bytesTotal, file: f.path, phase: 'download' });
              }
            }
            await writer.close();
          } catch (e) {
            await writer.abort();
            throw e;
          }
        }
        this.emit({ modelId, bytesDone: bytesDone + fileDone, bytesTotal, file: f.path, phase: 'verify' });
        const digest = hasher.digest('hex');
        if (digest !== f.sha256) {
          await store.remove(f.key);
          throw new Error(`Integrity check failed for ${f.path} (SHA-256 mismatch). The file was deleted; please retry.`);
        }
        entry.done = true;
        bytesDone += f.size;
        await db.aiModels.update(modelId, { files: record.files, bytesDone });
      }
      const now = new Date().toISOString();
      await db.aiModels.update(modelId, { status: 'installed', bytesDone: bytesTotal, installedAt: now, verifiedAt: now, error: undefined });
      this.emit({ modelId, bytesDone: bytesTotal, bytesTotal, phase: 'done' });
    } catch (e) {
      const aborted = signal.aborted || (e as Error)?.name === 'AbortError';
      const message = aborted ? 'Paused' : e instanceof Error ? e.message : String(e);
      const interrupted = !aborted && /network|fetch|failed to fetch|load failed/i.test(message);
      await db.aiModels.update(modelId, { status: aborted || interrupted ? 'paused' : 'error', bytesDone, error: aborted ? undefined : interrupted ? 'Download interrupted (connection lost or app backgrounded). Tap Resume to continue.' : message });
      this.emit({ modelId, bytesDone, bytesTotal, phase: aborted || interrupted ? 'paused' : 'error', message });
      if (!aborted && !interrupted) throw e;
    } finally {
      this.active = null;
      this.controller = null;
    }
  }

  pause() { this.controller?.abort(new DOMException('Paused', 'AbortError')); }

  async remove(modelId: string) {
    if (this.active === modelId) this.pause();
    const rec = await db.aiModels.get(modelId);
    const store = rec ? getStoreOfKind(rec.storage) : await getModelStore();
    await store.removePrefix(`models/${modelId}`);
    await db.aiModels.delete(modelId);
    // The runtime files are shared by all models; remove them with the last model.
    if ((await db.aiModels.count()) === 0) await store.removePrefix('runtime/');
    const { unloadLocalModel } = await import('./client');
    await unloadLocalModel();
  }

  /** Re-verifies every installed file's SHA-256 (e.g. after browser storage pressure). */
  async verify(modelId: string): Promise<{ ok: boolean; bad: string[] }> {
    const rec = await db.aiModels.get(modelId);
    if (!rec) return { ok: false, bad: ['not installed'] };
    const store = getStoreOfKind(rec.storage);
    const bad: string[] = [];
    for (const f of rec.files) {
      const blob = await store.read(f.path);
      if (!blob || blob.size !== f.size) { bad.push(f.path); continue; }
      const h = await createSHA256();
      h.init();
      const reader = blob.stream().getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; h.update(value); }
      if (h.digest('hex') !== f.sha256) bad.push(f.path);
    }
    const ok = bad.length === 0;
    await db.aiModels.update(modelId, ok ? { verifiedAt: new Date().toISOString(), status: 'installed' } : { status: 'error', error: `Missing or corrupted files: ${bad.length}. Resume the download to repair.`, files: rec.files.map((f) => ({ ...f, done: !bad.includes(f.path) })) });
    return { ok, bad };
  }
}

export const installer = new InstallerImpl();

export async function installedModel(): Promise<InstalledModel | undefined> {
  const settings = await db.settings.get('app');
  const all = await db.aiModels.where('status').equals('installed').toArray();
  return all.find((m) => m.id === settings?.preferredLocalModel) ?? all[0];
}
