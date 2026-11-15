/**
 * Loading and checking Vinni's GLB. Works in the browser and in Node (the tests load the real file).
 *
 * `inspectRig` is the gatekeeper: a file that lacks a REQUIRED bone, or a skinned vertex influenced by more than four
 * bones, or contains NaN, is refused — the app then shows the flat Vinni instead of a broken character.
 * Optional parts (fingers, antenna, brows, morph targets) may be missing; the engine skips what is not there.
 */
import {
  Box3,
  Bone,
  Color,
  Material,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ALL_MORPH_NAMES, BONE_NAMES, MESH, MODEL_BUDGET, MORPHS, REQUIRED_BONES } from './rigContract.ts';

export type QualityTier = 'high' | 'medium' | 'low';

export interface RigReport {
  ok: boolean;
  /** why the file was refused (empty when ok) */
  problems: string[];
  missingBones: string[];
  missingOptionalBones: string[];
  missingMorphs: string[];
  triangles: number;
  vertices: number;
  maxInfluences: number;
  hasNaN: boolean;
  bounds: { size: [number, number, number]; center: [number, number, number] };
}

export interface VinniModel {
  root: Object3D;
  bones: Record<string, Bone>;
  /** rest position of every bone, local to its parent (copied at load) */
  restPos: Record<string, Vector3>;
  meshes: Record<string, SkinnedMesh | Mesh>;
  materials: Record<string, Material>;
  report: RigReport;
  /** frees geometries, materials and textures of this model */
  dispose(): void;
}

export function inspectRig(root: Object3D): RigReport {
  const bones: Record<string, Bone> = {};
  const meshes: Record<string, Mesh> = {};
  root.traverse((o) => {
    if ((o as Bone).isBone) bones[o.name] = o as Bone;
    if ((o as Mesh).isMesh) meshes[o.name] = o as Mesh;
  });
  const missingBones = REQUIRED_BONES.filter((n) => !bones[n]);
  const missingOptionalBones = BONE_NAMES.filter((n) => !bones[n] && !REQUIRED_BONES.includes(n));
  const missingMorphs: string[] = [];
  for (const [meshName, names] of Object.entries(MORPHS)) {
    const dict = (meshes[meshName] as Mesh | undefined)?.morphTargetDictionary ?? {};
    for (const n of names) if (!(n in dict)) missingMorphs.push(`${meshName}.${n}`);
  }
  let triangles = 0;
  let vertices = 0;
  let maxInfluences = 0;
  let hasNaN = false;
  const box = new Box3();
  for (const m of Object.values(meshes)) {
    const g = m.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    vertices += g.attributes.position.count;
    const pos = g.attributes.position.array as ArrayLike<number>;
    for (let i = 0; i < pos.length; i++) if (!Number.isFinite(pos[i])) hasNaN = true;
    const w = g.attributes.skinWeight;
    if (w) {
      for (let i = 0; i < w.count; i++) {
        let n = 0;
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const x = w.getComponent(i, k);
          if (x > 1e-5) n++;
          sum += x;
        }
        if (Math.abs(sum - 1) > 0.02) hasNaN = true; // weights must sum to one
        if (n > maxInfluences) maxInfluences = n;
      }
    }
    g.computeBoundingBox();
    if (g.boundingBox) box.union(g.boundingBox);
  }
  const problems: string[] = [];
  if (missingBones.length) problems.push(`нет обязательных костей: ${missingBones.join(', ')}`);
  if (hasNaN) problems.push('в геометрии или весах есть некорректные числа');
  if (maxInfluences > MODEL_BUDGET.maxInfluences) problems.push(`вершина зависит от ${maxInfluences} костей (допустимо ${MODEL_BUDGET.maxInfluences})`);
  if (!Object.keys(meshes).length) problems.push('в файле нет мешей');
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  return {
    ok: problems.length === 0,
    problems,
    missingBones,
    missingOptionalBones,
    missingMorphs,
    triangles: Math.round(triangles),
    vertices,
    maxInfluences,
    hasNaN,
    bounds: { size: [size.x, size.y, size.z], center: [center.x, center.y, center.z] },
  };
}

/**
 * glTF stores one «skin» per skinned mesh, so the loader hands back a separate Skeleton for every part (eleven of them for
 * Vinni), each updating its own bone texture every frame. They describe the same bones, so they are merged into ONE
 * skeleton — one update and one GPU upload per frame. Skeletons that differ (an artist's file with other joint order)
 * are left alone.
 */
function shareSkeleton(root: Object3D): void {
  const skinned: SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) skinned.push(o as SkinnedMesh);
  });
  if (skinned.length < 2) return;
  const first = skinned[0].skeleton;
  const key = (s: Skeleton) => s.bones.map((b) => b.name).join('|');
  const same = (a: Skeleton, b: Skeleton) => {
    if (key(a) !== key(b)) return false;
    for (let i = 0; i < a.boneInverses.length; i++) if (!a.boneInverses[i].equals(b.boneInverses[i])) {
      const x = a.boneInverses[i].elements;
      const y = b.boneInverses[i].elements;
      for (let k = 0; k < 16; k++) if (Math.abs(x[k] - y[k]) > 1e-5) return false;
    }
    return true;
  };
  for (const m of skinned.slice(1)) {
    if (m.skeleton === first || !same(first, m.skeleton)) continue;
    const old = m.skeleton;
    m.bind(first, m.bindMatrix);
    old.dispose();
  }
}

export function buildModel(root: Object3D): VinniModel {
  shareSkeleton(root);
  const report = inspectRig(root);
  const bones: Record<string, Bone> = {};
  const restPos: Record<string, Vector3> = {};
  const meshes: Record<string, SkinnedMesh | Mesh> = {};
  const materials: Record<string, Material> = {};
  root.traverse((o) => {
    if ((o as Bone).isBone) {
      bones[o.name] = o as Bone;
      restPos[o.name] = o.position.clone();
    }
    const m = o as Mesh;
    if (m.isMesh) {
      meshes[o.name] = m;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) materials[mat.name || `${o.name}_mat`] = mat;
    }
  });
  return {
    root,
    bones,
    restPos,
    meshes,
    materials,
    report,
    dispose() {
      const seen = new Set<unknown>();
      root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m as SkinnedMesh).skeleton?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (seen.has(mat)) continue;
          seen.add(mat);
          for (const v of Object.values(mat)) if (v && (v as { isTexture?: boolean }).isTexture) (v as { dispose(): void }).dispose();
          mat.dispose();
        }
      });
    },
  };
}

/** Parses GLB bytes (the same path in the browser and in Node). */
export function parseModel(bytes: ArrayBuffer): Promise<VinniModel> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(
      bytes,
      '',
      (gltf) => {
        const model = buildModel(gltf.scene);
        if (!model.report.ok) {
          model.dispose();
          reject(new Error(`модель отклонена: ${model.report.problems.join('; ')}`));
        } else resolve(model);
      },
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
    );
  });
}

/** Downloads and parses the model. Aborting stops the download; a failure rejects (the caller shows the flat Vinni). */
export async function loadModel(url: string, signal?: AbortSignal, onProgress?: (loaded: number, total: number) => void): Promise<VinniModel> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`модель недоступна (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  let bytes: ArrayBuffer;
  if (res.body && onProgress) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress(loaded, total || loaded);
    }
    const all = new Uint8Array(loaded);
    let o = 0;
    for (const c of chunks) {
      all.set(c, o);
      o += c.length;
    }
    bytes = all.buffer;
  } else bytes = await res.arrayBuffer();
  return parseModel(bytes);
}

// ------------------------------------------------------------------------------------------------ the look

/**
 * A soft light-blue rim on the edges of the body (a fresnel term added to the lit colour). It is what makes the silhouette
 * glow gently; one uniform controls every material that has it, so the glow level of an emotion can drive it.
 */
export interface RimControl {
  strength: { value: number };
  base: number;
}

function addRim(material: MeshStandardMaterial, rim: RimControl, power: number): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimStrength = rim.strength;
    shader.uniforms.uRimColor = { value: new Color(0x8fdcff) };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uRimStrength;\nuniform vec3 uRimColor;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `{
          float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          outgoingLight += uRimColor * pow(rimF, ${power.toFixed(1)}) * uRimStrength;
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `vinni-rim-${power}`;
}

const C = {
  shell: 0x2f86f6,
  white: 0xf3f8ff,
  navy: 0x0b1f4d,
  glow: 0x7dd3fc,
  eyes: 0x070f26,
};

/**
 * Gives every part its material (by mesh name). Higher tiers get glossy clear-coated plastic and glass; lower tiers get
 * plain standard materials (cheaper on weak GPUs). Materials are created ONCE per model and shared by all its meshes.
 */
export function applyLook(model: VinniModel, tier: QualityTier): { glowMaterials: MeshStandardMaterial[]; cheekMaterial: MeshStandardMaterial | null; rim: RimControl } {
  const fancy = tier === 'high';
  const std = (color: number, rough: number, metal = 0): MeshStandardMaterial => new MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  const phys = (color: number, rough: number, clear: number, clearRough: number, metal = 0) =>
    new MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, clearcoat: clear, clearcoatRoughness: clearRough });
  const glow = (color: number, intensity: number) => new MeshStandardMaterial({ color, emissive: new Color(color), emissiveIntensity: intensity, roughness: 0.3 });

  const shell = fancy ? phys(C.shell, 0.38, 0.75, 0.12, 0.03) : std(C.shell, 0.4);
  const white = fancy ? phys(C.white, 0.3, 0.35, 0.2) : std(C.white, 0.34);
  // lighter tiers have no environment reflections, so the dark plate is a little lighter to stay readable and friendly
  const navy = fancy ? phys(C.navy, 0.2, 0.9, 0.06, 0.1) : std(0x13306e, 0.34, 0);
  const eyes = fancy ? phys(C.eyes, 0.06, 1, 0.02, 0.2) : std(C.eyes, 0.12, 0.2);
  const rimLight = glow(C.glow, 0.95);
  const brows = glow(0x9be3ff, 0.75);
  const lineGlow = glow(0x9be3ff, 0.9);
  const lights = glow(0xffffff, 1.0);
  const mouth = std(0x06122b, 0.5);
  const lids = fancy ? phys(C.shell, 0.4, 0.6, 0.15) : std(C.shell, 0.42);
  const rim: RimControl = { strength: { value: fancy ? 0.55 : 0.45 }, base: fancy ? 0.55 : 0.45 };
  for (const m of [shell, white, lids]) addRim(m, rim, 2.6);
  const cheeks = new MeshStandardMaterial({ color: 0xff8fb8, roughness: 0.9, transparent: true, vertexColors: true, depthWrite: false, emissive: new Color(0xff8fb8), emissiveIntensity: 0.25 });

  const map: Record<string, Material> = {
    [MESH.shell]: shell,
    [MESH.white]: white,
    [MESH.navy]: navy,
    [MESH.glow]: rimLight,
    [MESH.eyes]: eyes,
    [MESH.highlights]: lights,
    [MESH.lids]: lids,
    [MESH.brows]: brows,
    [MESH.mouth]: mouth,
    [MESH.mouthLine]: lineGlow,
    [MESH.cheeks]: cheeks,
  };
  // the generated file's own materials are replaced; an artist's file keeps its materials for names it does not use
  const dropped = new Set<Material>();
  for (const [name, mesh] of Object.entries(model.meshes)) {
    const mat = map[name];
    if (!mat) continue;
    const old = mesh.material;
    for (const m of Array.isArray(old) ? old : [old]) dropped.add(m);
    mesh.material = mat;
  }
  for (const m of dropped) m.dispose();
  // everything whose brightness follows the `glow` channel
  return { glowMaterials: [rimLight, brows, lineGlow], cheekMaterial: cheeks, rim };
}
