/**
 * The avatar model manifest (public/himmel/avatar.json), written by
 * scripts/prepare-himmel-model.mjs. The app only treats a model as HIMMEL's official look when the
 * manifest records the project owner's approval.
 */
export interface AvatarManifest {
  name: string;
  /** Where the GLB is served from. */
  file: string;
  format: 'glb';
  bytes: number;
  sha256: string;
  triangles: number;
  compression?: string;
  source: { file: string; uploadedAs: string; bytes: number; sha256: string };
  /** What the uploaded file itself contains. */
  native: { vertices: number; triangles: number; bones: number; clips: string[]; morphTargets: number };
  /** What the build script added to it. */
  added: { bones: string[]; clips: string[]; surfaceShifts: string[]; drawnFace: string[] };
  status: 'approved' | 'pending-approval' | 'rejected';
  approval?: { approved: boolean; by: string; how: string; date: string };
}

export const MANIFEST_URL = '/himmel/avatar.json';
let cached: Promise<AvatarManifest | null> | null = null;

/** Frees the storage used by the previous 3D model, which the app no longer shows. */
function dropPreviousModel() {
  if (typeof caches === 'undefined') return;
  for (const name of ['aflr-kyle-model', 'aflr-kyle-model-manifest']) void caches.delete(name).catch(() => false);
}

/** Loads the manifest once per session. Resolves to null if no model is installed. */
export function fetchAvatarManifest(): Promise<AvatarManifest | null> {
  if (!cached) dropPreviousModel();
  cached ??= fetch(MANIFEST_URL, { cache: 'no-cache' })
    .then(async (r) => {
      if (!r.ok) return null;
      const m = (await r.json()) as AvatarManifest;
      return m && m.file && m.format === 'glb' ? m : null;
    })
    .catch(() => null);
  return cached;
}

export function modelUrl(m: AvatarManifest) {
  return `${m.file}?v=${m.sha256.slice(0, 12)}`;
}

export function isApproved(m: AvatarManifest | null): boolean {
  return !!m && m.status === 'approved' && !!m.approval?.approved;
}

/** For tests. */
export function resetAvatarManifestCache() { cached = null; }
