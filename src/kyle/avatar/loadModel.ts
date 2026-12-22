/**
 * Loads HIMMEL's GLB once per session (meshopt-compressed) and hands each avatar view its own
 * skinned clone, so two views never fight over one skeleton. Geometry and textures are shared.
 */
import type * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Also used by the service worker (vite.config.ts), which serves the model from it. */
const OFFLINE_CACHE = 'aflr-himmel-model';

const cache = new Map<string, Promise<GLTF>>();

export interface LoadedModel { scene: THREE.Object3D; animations: THREE.AnimationClip[] }

export function loadHimmelModel(url: string, onProgress?: (fraction: number) => void): Promise<LoadedModel> {
  let p = cache.get(url);
  if (!p) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    p = new Promise<GLTF>((resolve, reject) => {
      loader.load(url, resolve, (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); }, reject);
    });
    // A failed download can be retried later.
    p.then(() => keepForLater(url), () => cache.delete(url));
    cache.set(url, p);
  }
  return p.then((gltf) => ({ scene: cloneSkinned(gltf.scene), animations: gltf.animations }));
}

/**
 * Keeps the downloaded model for offline use and later visits. The service worker does this by
 * itself once it is running; on the very first visit it is not yet, so the page does it (the file
 * comes from the browser's own cache, not the network again).
 */
async function keepForLater(url: string) {
  try {
    if (!('caches' in window) || navigator.serviceWorker?.controller) return;
    const store = await caches.open(OFFLINE_CACHE);
    if (!(await store.match(url))) await store.add(new Request(url, { cache: 'force-cache' }));
    const current = new URL(url, location.href).href;
    for (const r of await store.keys()) if (r.url !== current) await store.delete(r);
  } catch { /* storage full or blocked: the model is simply downloaded again next time */ }
}
