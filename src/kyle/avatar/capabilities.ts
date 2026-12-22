/**
 * Device checks for the 3D avatar: WebGL support, network cost, quality tier and whether the
 * model must wait for the user's go-ahead before downloading.
 */

export type QualityTier = 'low' | 'high';

export const QUALITY: Record<QualityTier, { dpr: [number, number]; fpsTalking: number; fpsIdle: number; antialias: boolean }> = {
  // Avatar views are small, so pixel cost is modest next to skinning; keep edges smooth.
  low: { dpr: [1, 1.5], fpsTalking: 30, fpsIdle: 24, antialias: true },
  high: { dpr: [1, 2], fpsTalking: 60, fpsIdle: 30, antialias: true },
};

let webgl: 'webgl2' | 'webgl' | null | undefined;

/** Which WebGL version this browser can create (checked once). */
export function detectWebGL(): 'webgl2' | 'webgl' | null {
  if (webgl !== undefined) return webgl;
  try {
    const c = document.createElement('canvas');
    webgl = c.getContext('webgl2') ? 'webgl2' : c.getContext('webgl') ? 'webgl' : null;
  } catch {
    webgl = null;
  }
  return webgl;
}

interface NetworkInformationLike { saveData?: boolean; type?: string; effectiveType?: string }

export interface NetworkCost {
  saveData: boolean;
  /** yes = cellular or very slow; no = Wi-Fi/ethernet; unknown = the browser does not say (e.g. Safari). */
  metered: 'yes' | 'no' | 'unknown';
}

export function networkCost(): NetworkCost {
  const c = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (!c) return { saveData: false, metered: 'unknown' };
  const slow = c.effectiveType === 'slow-2g' || c.effectiveType === '2g';
  let metered: NetworkCost['metered'] = 'unknown';
  if (c.type === 'cellular' || slow) metered = 'yes';
  else if (c.type === 'wifi' || c.type === 'ethernet') metered = 'no';
  else if (c.type === undefined && c.effectiveType) metered = 'unknown';
  return { saveData: !!c.saveData, metered };
}

/** Phones and tablets (touch-first), where the connection may be mobile data. */
export function isHandheld(): boolean {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  const hover = window.matchMedia?.('(hover: hover)').matches;
  return !!coarse && !hover;
}

export async function isCached(url: string): Promise<boolean> {
  try {
    if (!('caches' in window)) return false;
    // Exact address, version included: another version's file would still have to be downloaded.
    return !!(await caches.match(url));
  } catch {
    return false;
  }
}

/**
 * Whether to ask before downloading the model. Never auto-downloads on Save-Data or mobile
 * data; on a handheld device whose connection type is unknown (iPhone/iPad Safari) it asks
 * too, because mobile data cannot be ruled out.
 */
export function needsDownloadConsent(o: { net: NetworkCost; handheld: boolean; allowMetered: boolean; cached: boolean; sessionConsent: boolean }): boolean {
  if (o.cached || o.sessionConsent) return false;
  if (o.net.saveData) return true;
  if (o.allowMetered) return false;
  if (o.net.metered === 'yes') return true;
  if (o.net.metered === 'unknown' && o.handheld) return true;
  return false;
}

/** Starting quality tier; "auto" may still step down at runtime if frames are slow. */
export function pickQuality(pref: 'auto' | 'low' | 'high' | undefined, o: { handheld: boolean; saveData: boolean }): QualityTier {
  if (pref === 'low' || pref === 'high') return pref;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (o.saveData || o.handheld) return 'low';
  if ((nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4)) return 'low';
  return 'high';
}

export function prefersReducedMotion(appSetting: boolean): boolean {
  return appSetting || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Session-scoped "yes, download it now" from the consent prompt. */
let consented = false;
export const downloadConsent = { get: () => consented, set: (v: boolean) => { consented = v; } };

export function formatMB(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
