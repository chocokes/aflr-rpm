/**
 * Draws HIMMEL's eyelids and mouth on the uploaded model, which has neither (its face is a
 * painted texture on a fused mesh). This is an added layer, not facial animation in the file.
 *
 * The build (scripts/prepare-himmel-model.mjs) gives the face flat coordinates (second UV set),
 * marks which vertices are face and not hair (`_SHEET`), and stores a small picture of the bare
 * skin under the eyes and mouth in the otherwise unused emissive slot. The model's own material is
 * extended here: where a lid or mouth shape is needed the skin picture covers the paint and the
 * shape is drawn on top; everywhere else, and whenever all shapes are zero, the original texture
 * shows unchanged.
 */
import * as THREE from 'three';
import { DRAWN_SHAPES, faceDrawing, type DrawnShape, type DrawnWeights, type FaceDrawing } from './faceShape';

/** Where the painted features are, in face coordinates: centre across, centre up, half width, half height. */
export interface FaceLandmarks { half: number; eyeRight: number[]; eyeLeft: number[]; mouth: number[] }

const VERTEX_HEAD = /* glsl */ `
#ifndef USE_UV1
attribute vec2 uv1;
#endif
attribute float _sheet;
varying vec2 vFaceUv;
varying float vSheet;
`;

const FRAGMENT_HEAD = /* glsl */ `
varying vec2 vFaceUv;
varying float vSheet;
uniform sampler2D uFaceMap;
uniform float uFaceHalf;
uniform vec4 uEyeRight;
uniform vec4 uEyeLeft;
uniform vec4 uMouthBox;
uniform vec4 uLids;   // right, left, happy
uniform vec4 uMouthA; // show, half width, curve, skew
uniform vec4 uMouthB; // up, down, roundness, teeth
uniform vec3 uLash;
uniform vec3 uLip;
uniform vec3 uInside;
uniform vec3 uTongue;
uniform vec3 uTeeth;

vec3 himmelEye(vec3 col, vec4 skin, vec2 f, vec4 eye, float lid, float px) {
  vec2 q = (f - eye.xy) / eye.zw;
  if (lid < 0.004 || abs(q.x) > 1.1 || abs(q.y) > 1.35) return col;
  float xx = q.x * q.x;
  float down = -0.30 - 0.26 * (1.0 - xx);
  float arch = -0.34 + 0.46 * (1.0 - xx);
  float closed = mix(down, arch, uLids.z);
  float top = mix(1.12 * sqrt(max(0.0, 1.0 - 0.72 * xx)), closed, lid);
  float bottom = mix(-1.3, closed, smoothstep(0.55, 1.0, lid));
  float soft = 1.2 * px / eye.w;
  float cover = max(smoothstep(-soft, soft, q.y - top), smoothstep(-soft, soft, bottom - q.y));
  // The lid is the skin around the eye, a touch darker towards the lashes.
  vec3 lidSkin = skin.rgb * (0.93 + 0.07 * smoothstep(0.0, 0.5, abs(q.y - top)));
  col = mix(col, lidSkin, cover * skin.a);
  float thick = max(0.0062 * (1.0 - 0.55 * xx * xx), 0.7 * px);
  float line = 1.0 - smoothstep(thick - px, thick + px, abs(q.y - top) * eye.w);
  return mix(col, uLash, line * smoothstep(0.95, 0.86, abs(q.x)) * smoothstep(0.0, 0.2, lid));
}

vec3 himmelMouth(vec3 col, vec4 skin, vec2 f, float px) {
  float show = uMouthA.x;
  vec2 q = f - uMouthBox.xy;
  if (show < 0.004 || abs(q.x) > 0.1 || abs(q.y) > 0.12) return col;
  // Cover the painted mouth (the skin mask also marks the eyes, which are far above).
  vec3 face = mix(col, skin.rgb, skin.a);
  float x = q.x / uMouthA.y;
  float xx = x * x;
  float rest = uMouthA.z * (xx - 0.4) + uMouthA.w * x;
  float bell = pow(max(1e-4, 1.0 - xx), mix(0.95, 0.5, uMouthB.z));
  float upper = rest + uMouthB.x * bell;
  float lower = rest - uMouthB.y * bell;
  float gap = upper - lower;
  // Distance to each lip line, corrected for its slope.
  float a = q.y - upper;
  float b = q.y - lower;
  float da = abs(a) * px / max(length(vec2(dFdx(a), dFdy(a))), 1e-6);
  float db = abs(b) * px / max(length(vec2(dFdx(b), dFdy(b))), 1e-6);
  float thick = max(0.0036 * (1.0 - 0.45 * xx), 0.6 * px);
  float within = smoothstep(1.0, 0.97, abs(x));
  if (gap > 0.0015) {
    float inner = smoothstep(px, -px, a) * smoothstep(-px, px, b) * within;
    vec3 fill = uInside;
    float tongue = smoothstep(px * 1.5, -px * 1.5, b - gap * (0.42 - 0.5 * xx));
    fill = mix(fill, uTongue, tongue * smoothstep(0.012, 0.024, gap));
    float teeth = smoothstep(-px * 1.5, px * 1.5, a + min(0.0125, gap * 0.42)) * uMouthB.w * smoothstep(0.008, 0.016, gap);
    fill = mix(fill, uTeeth, teeth);
    face = mix(face, fill, inner * smoothstep(0.0015, 0.006, gap));
  }
  float near = smoothstep(thick * 1.6, thick, max(a, -b)); // the slope is unreliable right at the corners
  float line = (1.0 - smoothstep(thick - px * 0.8, thick + px * 0.8, min(da, db))) * within * near;
  face = mix(face, uLip, line * 0.92);
  return mix(col, face, show);
}
`;

const FRAGMENT_BODY = /* glsl */ `
{
  vec4 skin = texture2D(uFaceMap, vFaceUv);
  vec2 f = vec2(vFaceUv.x * 2.0 - 1.0, 1.0 - vFaceUv.y * 2.0) * uFaceHalf;
  float px = max(max(length(dFdx(f)), length(dFdy(f))), 1e-5);
  if (vSheet > 0.35) { // the face only: hair, clothes and shoes skip all of this
    vec3 col = himmelEye(diffuseColor.rgb, skin, f, uEyeRight, uLids.x, px);
    col = himmelEye(col, skin, f, uEyeLeft, uLids.y, px);
    col = himmelMouth(col, skin, f, px);
    diffuseColor.rgb = mix(diffuseColor.rgb, col, smoothstep(0.35, 0.65, vSheet));
  }
}
`;

const srgb = (hex: number) => ({ value: new THREE.Color(hex) });

export class FaceLayer {
  /** One weight per DRAWN_SHAPES entry, written by the rig every frame. */
  readonly weights: number[] = DRAWN_SHAPES.map(() => 0);
  drawing: FaceDrawing = faceDrawing({});
  private materials: THREE.Material[] = [];
  private uniforms: Record<string, THREE.IUniform>;

  /** Extends the face material found under `root`; null if this model carries no face map. */
  static attach(root: THREE.Object3D): FaceLayer | null {
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry.getAttribute('_sheet') && m.geometry.getAttribute('uv1') && m.userData.face) meshes.push(m);
    });
    return meshes.length ? new FaceLayer(meshes, meshes[0].userData.face as FaceLandmarks) : null;
  }

  private constructor(meshes: THREE.Mesh[], face: FaceLandmarks) {
    const vec = (v: number[]) => ({ value: new THREE.Vector4(...v) });
    this.uniforms = {
      uFaceMap: { value: null }, uFaceHalf: { value: face.half },
      uEyeRight: vec(face.eyeRight), uEyeLeft: vec(face.eyeLeft), uMouthBox: vec(face.mouth),
      uLids: vec([0, 0, 0, 0]), uMouthA: vec([0, 0.041, 0, 0]), uMouthB: vec([0, 0, 0, 0]),
      uLash: srgb(0x231332), uLip: srgb(0xb4585f), uInside: srgb(0x5c1420), uTongue: srgb(0xe07882), uTeeth: srgb(0xfffaf6),
    };
    for (const mesh of meshes) {
      // Each view has its own copy of the material (textures stay shared), so views do not
      // overwrite each other's face.
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      this.uniforms.uFaceMap.value ??= m.emissiveMap;
      m.emissiveMap = null;
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceUv = uv1;\nvSheet = _sheet;');
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', `${FRAGMENT_HEAD}\nvoid main() {`)
          .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAGMENT_BODY}`);
      };
      m.customProgramCacheKey = () => 'himmel-face';
      mesh.material = m;
      this.materials.push(m);
    }
  }

  /** Turns the current weights into eyelids and a mouth for the next frame. */
  update() {
    const w: DrawnWeights = {};
    DRAWN_SHAPES.forEach((k: DrawnShape, i) => { w[k] = this.weights[i]; });
    const d = faceDrawing(w);
    this.drawing = d;
    (this.uniforms.uLids.value as THREE.Vector4).set(d.lidRight, d.lidLeft, d.happyEyes, 0);
    (this.uniforms.uMouthA.value as THREE.Vector4).set(d.show, d.halfWidth, d.curve, d.skew);
    (this.uniforms.uMouthB.value as THREE.Vector4).set(d.openUp, d.openDown, d.round, d.teeth);
  }

  dispose() { this.materials.forEach((m) => m.dispose()); }
}
