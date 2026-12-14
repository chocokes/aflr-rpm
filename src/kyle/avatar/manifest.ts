/**
 * The avatar model manifest (public/kyle/model/manifest.json), written by
 * scripts/prepare-kyle-model.mjs. The app only treats a model as HIMMEL's official look when the
 * manifest records the project owner's approval.
 */
export interface AvatarManifest {
  name: string;
  file: string;
  format: 'glb';
  bytes: number;
  sha256: string;
  triangles: number;
  compression?: string;
  rig: string;
  morphTargets: string[];
  clips: string[];
  status: 'approved' | 'pending-approval' | 'rejected';
  approval?: { approved: boolean; by: string; how: string; date: string };
}

export const MODEL_BASE = '/kyle/model/';
let cached: Promise<AvatarManifest | null> | null = null;

/** Loads the manifest once per session. Resolves to null if no model is installed. */
export function fetchAvatarManifest(): Promise<AvatarManifest | null> {
  cached ??= fetch(`${MODEL_BASE}manifest.json`, { cache: 'no-cache' })
    .then(async (r) => {
      if (!r.ok) return null;
      const m = (await r.json()) as AvatarManifest;
      return m && m.file && m.format === 'glb' ? m : null;
    })
    .catch(() => null);
  return cached;
}

export function modelUrl(m: AvatarManifest) {
  return `${MODEL_BASE}${m.file}?v=${m.sha256.slice(0, 12)}`;
}

export function isApproved(m: AvatarManifest | null): boolean {
  return !!m && m.status === 'approved' && !!m.approval?.approved;
}

/** For tests. */
export function resetAvatarManifestCache() { cached = null; }
