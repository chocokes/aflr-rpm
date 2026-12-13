import raw from './catalog.json';

export type Backend = 'webgpu' | 'wasm';
export interface CatalogFile { path: string; size: number; sha256: string }
export interface CatalogModel {
  id: string;
  repo: string;
  revision: string;
  baseRepo: string;
  name: string;
  license: string;
  languages: string;
  recommended: boolean;
  note: string;
  shared: CatalogFile[];
  variants: Record<Backend, { dtype: string; files: CatalogFile[] }>;
}

export const CATALOG = raw as CatalogModel[];

export interface RuntimeManifest { version: string; webgpu: CatalogFile[]; wasm: CatalogFile[] }

export interface PlannedFile { key: string; url: string; size: number; sha256: string; path: string }

export function modelFiles(model: CatalogModel, backend: Backend): PlannedFile[] {
  const v = model.variants[backend];
  return [...model.shared, ...v.files].map((f) => ({
    key: `models/${model.id}/${backend}/${f.path}`,
    url: `https://huggingface.co/${model.repo}/resolve/${model.revision}/${f.path}`,
    size: f.size,
    sha256: f.sha256,
    path: f.path,
  }));
}

export function runtimeFiles(manifest: RuntimeManifest, backend: Backend): PlannedFile[] {
  return manifest[backend].map((f) => ({ key: `runtime/${manifest.version}/${f.path.split('/').pop()}`, url: f.path, size: f.size, sha256: f.sha256, path: f.path }));
}

export function totalSize(model: CatalogModel, backend: Backend): number {
  return [...model.shared, ...model.variants[backend].files].reduce((n, f) => n + f.size, 0);
}

export function getModel(id: string): CatalogModel | undefined {
  return CATALOG.find((m) => m.id === id);
}

export interface DeviceCapabilities {
  webgpu: boolean;
  webgpuInfo?: string;
  wasm: boolean;
  opfs: boolean;
  crossOriginIsolated: boolean;
  deviceMemoryGB?: number;
  cores?: number;
  storageQuota?: number;
  storageUsage?: number;
  persisted?: boolean;
  isIOS: boolean;
  backend: Backend | null;
  warnings: string[];
}

export async function detectCapabilities(): Promise<DeviceCapabilities> {
  const warnings: string[] = [];
  let webgpu = false;
  let webgpuInfo: string | undefined;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    const adapter = (await gpu?.requestAdapter()) as { info?: { vendor?: string; architecture?: string }; features?: Set<string> } | null | undefined;
    if (adapter) {
      webgpu = true;
      webgpuInfo = [adapter.info?.vendor, adapter.info?.architecture].filter(Boolean).join(' ') || 'available';
      if (!adapter.features?.has?.('shader-f16')) {
        webgpu = false;
        warnings.push('WebGPU is available but lacks 16-bit float support; using the CPU (WASM) build instead.');
      }
    }
  } catch { /* no WebGPU */ }
  const wasm = typeof WebAssembly === 'object';
  const { opfsWritableSupported } = await import('./storage');
  const opfs = await opfsWritableSupported();
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  const persisted = await navigator.storage?.persisted?.().catch(() => undefined);
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const deviceMemoryGB = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (!wasm) warnings.push('WebAssembly is not available, so local AI cannot run in this browser.');
  if (!opfs) warnings.push('This browser lacks resumable file storage (OPFS); downloads will restart if interrupted.');
  if (isIOS) warnings.push('iPhone/iPad limit how much memory a web app can use. The smaller model is more reliable, and very large replies may stop early. Keep the app open while downloading.');
  if (deviceMemoryGB && deviceMemoryGB < 4) warnings.push(`This device reports about ${deviceMemoryGB} GB of memory; local AI may be slow or fail to load.`);
  if (!crossOriginIsolated) warnings.push('Multi-threading is unavailable here, so local AI will run single-threaded (slower).');
  return {
    webgpu, webgpuInfo, wasm, opfs, crossOriginIsolated: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
    deviceMemoryGB, cores: navigator.hardwareConcurrency, storageQuota: est?.quota, storageUsage: est?.usage, persisted, isIOS,
    backend: webgpu ? 'webgpu' : wasm ? 'wasm' : null,
    warnings,
  };
}
