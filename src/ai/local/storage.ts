/**
 * Browser-managed storage for offline model files.
 *  - Preferred: Origin Private File System (OPFS) with resumable, append-able writes.
 *  - Fallback:  Cache API (no partial resume) for browsers without OPFS writable streams.
 * Usable from both the main thread and the local-AI worker.
 */

export interface FileWriter {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface ModelStore {
  kind: 'opfs' | 'cache';
  size(key: string): Promise<number>;
  read(key: string): Promise<Blob | null>;
  writer(key: string, append: boolean): Promise<FileWriter>;
  remove(key: string): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
  usage(prefix: string): Promise<number>;
}

const CACHE_NAME = 'aflr-models-v1';
const CACHE_ORIGIN = 'https://aflr-model-store.invalid/';

function segments(key: string): string[] {
  return key.split('/').filter(Boolean).map((s) => s.replace(/[^\w.@-]/g, '_'));
}

async function opfsRoot(): Promise<FileSystemDirectoryHandle> {
  return navigator.storage.getDirectory();
}

async function dirFor(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
  let dir = await opfsRoot();
  for (const p of parts) {
    try {
      dir = await dir.getDirectoryHandle(p, { create });
    } catch {
      return null;
    }
  }
  return dir;
}

async function fileHandle(key: string, create: boolean): Promise<FileSystemFileHandle | null> {
  const parts = segments(key);
  const name = parts.pop()!;
  const dir = await dirFor(parts, create);
  if (!dir) return null;
  try {
    return await dir.getFileHandle(name, { create });
  } catch {
    return null;
  }
}

async function dirSize(dir: FileSystemDirectoryHandle): Promise<number> {
  let total = 0;
  // @ts-expect-error: async iteration of directory handles is not in all TS DOM libs yet
  for await (const [, h] of dir.entries()) {
    if (h.kind === 'file') total += (await (h as FileSystemFileHandle).getFile()).size;
    else total += await dirSize(h as FileSystemDirectoryHandle);
  }
  return total;
}

export async function opfsWritableSupported(): Promise<boolean> {
  try {
    if (!navigator.storage?.getDirectory) return false;
    if (typeof FileSystemFileHandle === 'undefined' || !('createWritable' in FileSystemFileHandle.prototype)) return false;
    await opfsRoot();
    return true;
  } catch {
    return false;
  }
}

const opfsStore: ModelStore = {
  kind: 'opfs',
  async size(key) {
    const h = await fileHandle(key, false);
    return h ? (await h.getFile()).size : 0;
  },
  async read(key) {
    const h = await fileHandle(key, false);
    return h ? h.getFile() : null;
  },
  async writer(key, append) {
    const h = await fileHandle(key, true);
    if (!h) throw new Error('Could not create file in browser storage');
    const existing = append ? (await h.getFile()).size : 0;
    const w = await h.createWritable({ keepExistingData: append });
    if (append) await w.seek(existing);
    else await w.truncate(0);
    return {
      write: (chunk) => w.write(chunk as unknown as BufferSource),
      close: () => w.close(),
      abort: async () => { try { await w.close(); } catch { /* already closed */ } },
    };
  },
  async remove(key) {
    const parts = segments(key);
    const name = parts.pop()!;
    const dir = await dirFor(parts, false);
    await dir?.removeEntry(name).catch(() => {});
  },
  async removePrefix(prefix) {
    const parts = segments(prefix);
    const name = parts.pop()!;
    const dir = await dirFor(parts, false);
    await dir?.removeEntry(name, { recursive: true }).catch(() => {});
  },
  async usage(prefix) {
    const dir = await dirFor(segments(prefix), false);
    return dir ? dirSize(dir) : 0;
  },
};

const cacheStore: ModelStore = {
  kind: 'cache',
  async size(key) {
    const r = await (await caches.open(CACHE_NAME)).match(CACHE_ORIGIN + key);
    return r ? Number(r.headers.get('x-size') || 0) : 0;
  },
  async read(key) {
    const r = await (await caches.open(CACHE_NAME)).match(CACHE_ORIGIN + key);
    return r ? r.blob() : null;
  },
  async writer(key) {
    // Cache API cannot append: buffer as Blob parts (browsers may back these by disk) and store on close.
    const parts: BlobPart[] = [];
    let size = 0;
    return {
      async write(chunk) { parts.push(chunk.slice() as unknown as BlobPart); size += chunk.byteLength; },
      async close() {
        const blob = new Blob(parts);
        await (await caches.open(CACHE_NAME)).put(CACHE_ORIGIN + key, new Response(blob, { headers: { 'x-size': String(size) } }));
      },
      async abort() { parts.length = 0; },
    };
  },
  async remove(key) {
    await (await caches.open(CACHE_NAME)).delete(CACHE_ORIGIN + key);
  },
  async removePrefix(prefix) {
    const c = await caches.open(CACHE_NAME);
    for (const req of await c.keys()) if (req.url.startsWith(CACHE_ORIGIN + prefix)) await c.delete(req);
  },
  async usage(prefix) {
    const c = await caches.open(CACHE_NAME);
    let n = 0;
    for (const req of await c.keys()) if (req.url.startsWith(CACHE_ORIGIN + prefix)) n += Number((await c.match(req))?.headers.get('x-size') || 0);
    return n;
  },
};

let chosen: Promise<ModelStore> | null = null;
export function getModelStore(): Promise<ModelStore> {
  chosen ??= opfsWritableSupported().then((ok) => (ok ? opfsStore : cacheStore));
  return chosen;
}

export function getStoreOfKind(kind: 'opfs' | 'cache'): ModelStore {
  return kind === 'opfs' ? opfsStore : cacheStore;
}
