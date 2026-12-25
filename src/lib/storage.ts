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

/**
 * Asks again each time the app is opened, because browsers judge it anew: Chrome says yes to sites
 * that are installed or often used, Safari mostly to the installed app. A yes makes clearing much less
 * likely; it is not a promise. Firefox would interrupt with a question of its own, so there it is
 * left to the button in Settings.
 */
export async function keepStorage(ua = navigator.userAgent): Promise<boolean> {
  if (/\bFirefox\//.test(ua)) return (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
  return requestPersistentStorage();
}

/** Did saving fail because the device or the browser's share of it is full? (Dexie wraps the browser's error.) */
export function isQuotaError(err: unknown): boolean {
  for (let e = err as { name?: unknown; code?: unknown; message?: unknown; inner?: unknown; cause?: unknown } | undefined, i = 0; e && typeof e === 'object' && i < 5; e = (e.inner ?? e.cause) as typeof e, i++) {
    if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22) return true;
    if (typeof e.message === 'string' && /QuotaExceeded/i.test(e.message)) return true;
  }
  return false;
}
