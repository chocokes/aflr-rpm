export interface StorageInfo {
  supported: boolean;
  usage?: number;
  quota?: number;
  persisted?: boolean;
  /** Fraction of quota used (0..1). */
  ratio?: number;
  low: boolean;
}

const LOW_FREE_BYTES = 300 * 1024 * 1024;

export async function getStorageInfo(): Promise<StorageInfo> {
  const s = navigator.storage;
  if (!s?.estimate) return { supported: false, low: false };
  const [est, persisted] = await Promise.all([s.estimate().catch(() => undefined), s.persisted?.().catch(() => undefined)]);
  const usage = est?.usage;
  const quota = est?.quota;
  const ratio = usage != null && quota ? usage / quota : undefined;
  const low = quota != null && usage != null ? quota - usage < LOW_FREE_BYTES || (ratio ?? 0) > 0.9 : false;
  return { supported: true, usage, quota, persisted, ratio, low };
}

/** Asks the browser not to evict AFLR RPm data under storage pressure. Returns the result. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (await navigator.storage?.persisted?.()) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
