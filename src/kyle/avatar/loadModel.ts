/**
 * Loads HIMMEL's GLB once per session (meshopt-compressed) and hands each avatar view its own
 * skinned clone, so two views never fight over one skeleton.
 */
import type * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const cache = new Map<string, Promise<GLTF>>();

export interface LoadedModel { scene: THREE.Object3D; animations: THREE.AnimationClip[] }

export function loadKyleModel(url: string, onProgress?: (fraction: number) => void): Promise<LoadedModel> {
  let p = cache.get(url);
  if (!p) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    p = new Promise<GLTF>((resolve, reject) => {
      loader.load(url, resolve, (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); }, reject);
    });
    // A failed download can be retried later.
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p.then((gltf) => ({ scene: cloneSkinned(gltf.scene), animations: gltf.animations }));
}
