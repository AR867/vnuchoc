/**
 * Builds Vinni's 3D model: a skinned, rigged GLB with facial blend shapes.
 *
 *   node --experimental-strip-types scripts/build-vinni-glb.ts            # writes public/models/vinni.glb + vinni-lite.glb
 *   node --experimental-strip-types scripts/build-vinni-glb.ts --check    # builds in memory, prints statistics, writes nothing, fails if public/models/*.glb differ
 *
 * HONEST DESCRIPTION of what this file is. There is no Blender, no artist and no licensed asset in this project, so the
 * model is AUTHORED BY CODE: smooth surfaces (ellipsoids, capsules, tori, a hand-made mouth ribbon) welded to a real
 * skeleton with proper skin weights (smooth blending at the elbows, knees, neck, waist), a 4-bone-per-vertex limit, finger
 * bones, eyelid bones, eye bones, brows, an antenna chain and blend shapes for the mouth and the cheeks. It is a complete,
 * working rig — NOT a hand-sculpted artistic character. The engine talks to it only through the names in
 * src/features/vinni3d/rigContract.ts, so an artist's GLB that keeps those names replaces it without code changes
 * (docs/vinni3d/ASSET_REQUIREMENTS.md). Everything here is deterministic: the same script always writes the same bytes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { BONE_TREE, MESH, MORPHS, FINGERS, MODEL_BUDGET } from '../src/features/vinni3d/rigContract.ts';

// The exporter reads binary buffers through FileReader, which Node does not have.
(globalThis as any).FileReader = class {
  result: any = null;
  onloadend: ((e: unknown) => void) | null = null;
  onload: ((e: unknown) => void) | null = null;
  readAsArrayBuffer(b: Blob) {
    void b.arrayBuffer().then((r) => {
      this.result = r;
      this.onloadend?.({});
      this.onload?.({});
    });
  }
  readAsDataURL(b: Blob) {
    void b.arrayBuffer().then((r) => {
      this.result = `data:${b.type || 'application/octet-stream'};base64,${Buffer.from(r).toString('base64')}`;
      this.onloadend?.({});
      this.onload?.({});
    });
  }
};

type V3 = [number, number, number];
type Weighted = Array<[string, number]>;
type Lod = { name: string; head: [number, number]; torso: [number, number]; radial: number; cap: number; fingers: boolean; eye: [number, number]; tube: number };

const LODS: Record<'high' | 'lite', Lod> = {
  high: { name: 'vinni.glb', head: [64, 44], torso: [52, 34], radial: 18, cap: 8, fingers: true, eye: [30, 20], tube: 36 },
  lite: { name: 'vinni-lite.glb', head: [30, 20], torso: [26, 18], radial: 10, cap: 3, fingers: false, eye: [14, 9], tube: 18 },
};

// ------------------------------------------------------------------------------------------------ the skeleton, in world space (rest pose)

/** Character's LEFT is +X (it faces +Z, towards the viewer). */
const HEAD_PIVOT: V3 = [0, 1.5, 0];
const J: Record<string, V3> = {
  Hips: [0, 0.66, 0], Spine: [0, 0.9, 0], Chest: [0, 1.14, 0], Neck: [0, 1.44, 0], Head: HEAD_PIVOT,
  Antenna1: [0, 2.42, 0], Antenna2: [0, 2.56, 0],
};
const EYE_X = 0.19;
const hp = (x: number, y: number, z: number): V3 => [HEAD_PIVOT[0] + x, HEAD_PIVOT[1] + y, HEAD_PIVOT[2] + z];
for (const s of ['L', 'R'] as const) {
  const m = s === 'L' ? 1 : -1;
  J[`Eye_${s}`] = hp(m * EYE_X, 0.5, 0.46);
  J[`LidUp_${s}`] = J[`Eye_${s}`];
  J[`LidLow_${s}`] = J[`Eye_${s}`];
  J[`Brow_${s}`] = hp(m * EYE_X, 0.69, 0.5);
  J[`Shoulder_${s}`] = [m * 0.46, 1.2, 0];
  J[`UpperArm_${s}`] = [m * 0.46, 1.2, 0];
  J[`LowerArm_${s}`] = [m * 0.55, 0.95, 0.03];
  J[`Hand_${s}`] = [m * 0.6, 0.72, 0.07];
  J[`UpperLeg_${s}`] = [m * 0.2, 0.62, 0];
  J[`LowerLeg_${s}`] = [m * 0.2, 0.37, 0.01];
  J[`Foot_${s}`] = [m * 0.2, 0.13, 0];
}
/** Finger chains: root, middle joint and tip (world, left hand; the right hand is mirrored). */
const FINGER_PLAN: Record<(typeof FINGERS)[number], { root: V3; dir: V3; l1: number; l2: number; r: number }> = {
  Thumb: { root: [0.6, 0.65, 0.16], dir: [0.1, -0.5, 0.85], l1: 0.06, l2: 0.055, r: 0.03 },
  Index: { root: [0.62, 0.56, 0.145], dir: [-0.05, -1, 0.05], l1: 0.075, l2: 0.065, r: 0.026 },
  Middle: { root: [0.62, 0.55, 0.095], dir: [-0.05, -1, 0], l1: 0.082, l2: 0.07, r: 0.026 },
  Ring: { root: [0.62, 0.56, 0.045], dir: [-0.05, -1, -0.05], l1: 0.07, l2: 0.06, r: 0.025 },
};
const norm3 = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
function fingerJoints(f: (typeof FINGERS)[number], side: 'L' | 'R'): { a: V3; b: V3; c: V3 } {
  const p = FINGER_PLAN[f];
  const m = side === 'L' ? 1 : -1;
  const d = norm3(p.dir);
  const a: V3 = [m * p.root[0], p.root[1], p.root[2]];
  const dd: V3 = [m * d[0], d[1], d[2]];
  const b: V3 = [a[0] + dd[0] * p.l1, a[1] + dd[1] * p.l1, a[2] + dd[2] * p.l1];
  const c: V3 = [b[0] + dd[0] * p.l2, b[1] + dd[1] * p.l2, b[2] + dd[2] * p.l2];
  return { a, b, c };
}
for (const s of ['L', 'R'] as const) {
  for (const f of FINGERS) {
    const { a, b } = fingerJoints(f, s);
    J[`${f}1_${s}`] = a;
    J[`${f}2_${s}`] = b;
  }
}

// ------------------------------------------------------------------------------------------------ small maths

const sstep = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Weights of a point along a chain of bones (shoulder → elbow → wrist, hip → knee → ankle …). Each bone owns the stretch
 * from its joint to the next one; `blend` is the half-width of the smooth hand-over at every joint, so an elbow bends like
 * rubber instead of folding like paper. The last bone owns everything beyond the last joint.
 */
function chainWeights(bones: string[], blend: number, p: V3): Weighted {
  const pts = bones.map((b) => J[b]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(...sub(pts[i], pts[i - 1])));
  // project onto the polyline (the last segment is extended)
  let s = 0;
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const ab = sub(pts[i + 1], a);
    const len2 = dot(ab, ab) || 1;
    const t0 = dot(sub(p, a), ab) / len2;
    const t = i === pts.length - 2 ? Math.max(0, t0) : Math.min(1, Math.max(0, t0));
    const q = lerp3(a, pts[i + 1], t);
    const d = Math.hypot(...sub(p, q));
    if (d < best) {
      best = d;
      s = cum[i] + t * Math.sqrt(len2);
    }
  }
  const w: Weighted = [];
  let carry = 1;
  for (let i = 0; i < bones.length; i++) {
    const tNext = i === bones.length - 1 ? 0 : sstep(cum[i + 1] - blend, cum[i + 1] + blend, s);
    w.push([bones[i], carry * (1 - tNext)]);
    carry *= tNext;
  }
  return w.filter(([, x]) => x > 1e-4);
}
const only = (bone: string): Weighted => [[bone, 1]];
const mid = (a: string, b: string, k = 0.5): Weighted => [[a, 1 - k], [b, k]];

function torsoWeights(p: V3): Weighted {
  const y = p[1];
  const wc = sstep(0.98, 1.24, y);
  const wh = 1 - sstep(0.66, 0.98, y);
  const ws = Math.max(0, 1 - wc - wh);
  return ([['Hips', wh], ['Spine', ws], ['Chest', wc]] as Weighted).filter(([, x]) => x > 1e-4);
}

// ------------------------------------------------------------------------------------------------ geometry helpers

interface Part {
  geo: THREE.BufferGeometry;
  weights: (p: V3) => Weighted;
}
type Group = 'shell' | 'white' | 'navy' | 'glow' | 'eyes' | 'highlights' | 'lids' | 'brows';

function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index === null) {
    // everything that gets merged must be indexed
    const n = g.attributes.position.count;
    g.setIndex(Array.from({ length: n }, (_, i) => i));
  }
  g.deleteAttribute('uv');
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  return g;
}
function ellipsoid(c: V3, r: V3, ws: number, hs: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, ws, hs);
  g.scale(r[0], r[1], r[2]);
  g.translate(c[0], c[1], c[2]);
  return clean(g);
}
/** A capsule from a to b (radius r), rounded at both ends. */
function capsule(a: V3, b: V3, r: number, radial: number, cap: number): THREE.BufferGeometry {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(0.0001, len - 2 * r), cap, radial);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  g.applyQuaternion(q);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return clean(g);
}
let CURRENT: Lod = LODS.high;
function torus(c: V3, R: number, r: number, rotY = 0, rotX = 0, seg = 48): THREE.BufferGeometry {
  // rings are the cheapest thing to thin out: the lite model gets half the segments and a thinner cross-section
  const g = new THREE.TorusGeometry(R, r, CURRENT.cap >= 8 ? 8 : 5, Math.max(12, Math.round((seg * CURRENT.tube) / 36)));
  g.rotateX(rotX);
  g.rotateY(rotY);
  g.translate(c[0], c[1], c[2]);
  return clean(g);
}

/** The glossy dark plate on the front of the head; the eyes, the mouth, the brows and the cheeks sit on its surface. */
const PLATE = { cx: 0, cy: 0.44, cz: 0.22, rx: 0.46, ry: 0.35, rz: 0.34 };
const plateZ = (x: number, y: number) => {
  const q = 1 - ((x - PLATE.cx) / PLATE.rx) ** 2 - ((y - PLATE.cy) / PLATE.ry) ** 2;
  return PLATE.cz + PLATE.rz * Math.sqrt(Math.max(q, 1e-4));
};

// ------------------------------------------------------------------------------------------------ the parts

function buildParts(lod: Lod) {
  CURRENT = lod;
  const parts: Record<Group, Part[]> = { shell: [], white: [], navy: [], glow: [], eyes: [], highlights: [], lids: [], brows: [] };
  const add = (g: Group, geo: THREE.BufferGeometry, weights: (p: V3) => Weighted) => parts[g].push({ geo, weights });
  const { radial, cap } = lod;

  // torso, belly plate, chest light
  add('shell', ellipsoid([0, 1.0, 0], [0.5, 0.52, 0.44], lod.torso[0], lod.torso[1]), torsoWeights);
  add('white', ellipsoid([0, 0.94, 0.3], [0.32, 0.36, 0.16], lod.torso[0] - 8, lod.torso[1] - 6), torsoWeights);
  // the glowing heart-button sits in the middle of the white belly (it used to sit at the plate's edge and looked like a handle)
  add('navy', ellipsoid([0, 0.97, 0.452], [0.105, 0.105, 0.02], lod.eye[0], 10), () => only('Chest'));
  add('glow', ellipsoid([0, 0.97, 0.468], [0.05, 0.05, 0.012], lod.eye[0], 8), () => only('Chest'));
  add('glow', torus([0, 0.97, 0.466], 0.082, 0.011, 0, 0, 40), () => only('Chest'));

  // neck, head shell, ears, antenna
  add('navy', capsule([0, 1.4, 0], [0, 1.58, 0], 0.115, radial, cap), (p) => chainWeights(['Chest', 'Neck', 'Head'], 0.035, p));
  add('shell', ellipsoid(hp(0, 0.46, 0), [0.6, 0.5, 0.53], lod.head[0], lod.head[1]), (p) => chainWeights(['Neck', 'Head'], 0.09, p));
  for (const m of [1, -1]) {
    add('shell', ellipsoid(hp(m * 0.595, 0.44, 0), [0.075, 0.15, 0.15], lod.eye[0], lod.eye[1]), () => only('Head'));
    add('glow', torus(hp(m * 0.668, 0.44, 0), 0.098, 0.014, (m * Math.PI) / 2, 0, 36), () => only('Head'));
  }
  add('navy', capsule([0, 2.4, 0], [0, 2.56, 0], 0.016, 8, 2), (p) => chainWeights(['Head', 'Antenna1', 'Antenna2'], 0.04, p));
  add('glow', ellipsoid([0, 2.62, 0], [0.058, 0.058, 0.058], lod.eye[0], lod.eye[1]), () => only('Antenna2'));

  // the face plate and its glowing rim
  add('navy', ellipsoid(hp(PLATE.cx, PLATE.cy, PLATE.cz), [PLATE.rx, PLATE.ry, PLATE.rz], lod.head[0], lod.head[1]), () => only('Head'));
  {
    const N = lod.tube;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const x = PLATE.rx * 0.965 * Math.cos(a);
      const y = PLATE.cy + PLATE.ry * 0.965 * Math.sin(a);
      pts.push(new THREE.Vector3(...hp(x, y, plateZ(x, y) + 0.002)));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
    add('glow', clean(new THREE.TubeGeometry(curve, N * 2, 0.0105, 8, true)), () => only('Head'));
  }

  // arms: sleeves with smooth elbows, shoulder balls, elbow joints, wrist cuffs, white mittens with fingers
  for (const s of ['L', 'R'] as const) {
    const m = s === 'L' ? 1 : -1;
    const arm = [`UpperArm_${s}`, `LowerArm_${s}`, `Hand_${s}`];
    add('shell', capsule(J[`UpperArm_${s}`], J[`LowerArm_${s}`], 0.088, radial, cap), (p) => chainWeights(arm, 0.075, p));
    add('shell', capsule(J[`LowerArm_${s}`], J[`Hand_${s}`], 0.078, radial, cap), (p) => chainWeights(arm, 0.075, p));
    add('shell', ellipsoid(J[`Shoulder_${s}`], [0.115, 0.115, 0.115], lod.eye[0], lod.eye[1]), () => mid(`Shoulder_${s}`, `UpperArm_${s}`, 0.5));
    add('navy', ellipsoid(J[`LowerArm_${s}`], [0.082, 0.082, 0.082], lod.eye[0], lod.eye[1]), () => mid(`UpperArm_${s}`, `LowerArm_${s}`));
    add('white', torus(J[`Hand_${s}`], 0.078, 0.02, Math.PI / 2 * 0, Math.PI / 2 + m * 0.12, 28), (p) => chainWeights(arm, 0.04, p));
    add('glow', torus(lerp3(J[`LowerArm_${s}`], J[`Hand_${s}`], 0.55), 0.083, 0.008, 0, Math.PI / 2 + m * 0.1, 28), (p) => chainWeights(arm, 0.04, p));
    const palm: V3 = [m * 0.62, 0.625, 0.09];
    add('white', ellipsoid(palm, [0.088, 0.1, 0.095], lod.eye[0], lod.eye[1]), (p) => chainWeights(arm, 0.035, p));
    if (lod.fingers) {
      for (const f of FINGERS) {
        const { a, b, c } = fingerJoints(f, s);
        const r = FINGER_PLAN[f].r;
        add('white', capsule(a, b, r, 8, 3), (p) => chainWeights([`Hand_${s}`, `${f}1_${s}`, `${f}2_${s}`], 0.012, p));
        add('white', capsule(b, c, r * 0.94, 8, 3), (p) => chainWeights([`Hand_${s}`, `${f}1_${s}`, `${f}2_${s}`], 0.012, p));
      }
    } else {
      // lite model: a mitten (fingers exist in the skeleton but have no geometry)
      add('white', ellipsoid([m * 0.62, 0.56, 0.1], [0.07, 0.08, 0.1], 20, 12), () => only(`Hand_${s}`));
    }
  }

  // legs: short sleeves with a smooth knee, knee joint, shoes with white soles and a glowing stripe
  for (const s of ['L', 'R'] as const) {
    const m = s === 'L' ? 1 : -1;
    const leg = [`UpperLeg_${s}`, `LowerLeg_${s}`, `Foot_${s}`];
    add('shell', capsule(J[`UpperLeg_${s}`], J[`LowerLeg_${s}`], 0.105, radial, cap), (p) => chainWeights(leg, 0.07, p));
    add('shell', capsule(J[`LowerLeg_${s}`], [m * 0.2, 0.17, 0], 0.092, radial, cap), (p) => chainWeights(leg, 0.07, p));
    add('navy', ellipsoid(J[`LowerLeg_${s}`], [0.098, 0.098, 0.098], lod.eye[0], lod.eye[1]), () => mid(`UpperLeg_${s}`, `LowerLeg_${s}`));
    add('shell', ellipsoid([m * 0.2, 0.085, 0.075], [0.125, 0.085, 0.2], lod.torso[0] - 20, lod.torso[1] - 14), () => only(`Foot_${s}`));
    add('white', ellipsoid([m * 0.2, 0.026, 0.08], [0.128, 0.03, 0.205], lod.torso[0] - 20, 10), () => only(`Foot_${s}`));
    add('glow', torus([m * 0.2, 0.14, 0], 0.092, 0.008, 0, Math.PI / 2, 28), (p) => chainWeights(leg, 0.04, p));
  }

  // eyes: glossy dark eyeball, glowing iris, pupil, two catchlights; lids as bone-driven shells
  for (const s of ['L', 'R'] as const) {
    const m = s === 'L' ? 1 : -1;
    const c = J[`Eye_${s}`];
    const R = 0.118;
    const tr = (g: THREE.BufferGeometry) => {
      g.translate(c[0], c[1], c[2]);
      return clean(g);
    };
    add('eyes', ellipsoid(c, [R, R, R], lod.eye[0], lod.eye[1]), () => only(`Eye_${s}`));
    {
      const g = new THREE.SphereGeometry(R * 1.004, lod.eye[0], 10, 0, Math.PI * 2, 0, 0.62);
      g.rotateX(Math.PI / 2);
      add('glow', tr(g), () => only(`Eye_${s}`));
    }
    {
      const g = new THREE.SphereGeometry(R * 1.009, lod.eye[0], 8, 0, Math.PI * 2, 0, 0.3);
      g.rotateX(Math.PI / 2);
      add('navy', tr(g), () => only(`Eye_${s}`));
    }
    add('highlights', ellipsoid([c[0] - m * 0.035, c[1] + 0.045, c[2] + 0.106], [0.027, 0.027, 0.014], 16, 10), () => only(`Eye_${s}`));
    add('highlights', ellipsoid([c[0] + m * 0.04, c[1] - 0.04, c[2] + 0.108], [0.013, 0.013, 0.01], 12, 8), () => only(`Eye_${s}`));
    // upper lid: the top cap, parked behind the eye (open); the bone turns it forward over the eye
    {
      const g = new THREE.SphereGeometry(R * 1.1, lod.eye[0], Math.round(lod.eye[1] * 0.6), 0, Math.PI * 2, 0, (100 * Math.PI) / 180);
      g.rotateX((-100 * Math.PI) / 180);
      add('lids', tr(g), () => only(`LidUp_${s}`));
    }
    {
      const g = new THREE.SphereGeometry(R * 1.1, lod.eye[0], Math.round(lod.eye[1] * 0.5), 0, Math.PI * 2, Math.PI - (80 * Math.PI) / 180, (80 * Math.PI) / 180);
      g.rotateX((100 * Math.PI) / 180);
      add('lids', tr(g), () => only(`LidLow_${s}`));
    }
    // brow: a short glowing bar
    {
      const g = new THREE.CapsuleGeometry(0.011, 0.115, 3, 8);
      g.rotateZ(Math.PI / 2);
      const b = J[`Brow_${s}`];
      g.translate(b[0], b[1], b[2]);
      add('brows', clean(g), () => only(`Brow_${s}`));
    }
  }
  return parts;
}

// ------------------------------------------------------------------------------------------------ the mouth and the cheeks (blend shapes)

interface Shape { width: number; k: number; skew: number; thick: number; open: number; up: number; bulge: number }
const BASE_SHAPE: Shape = { width: 1, k: 0.6, skew: 0, thick: 0.016, open: 0, up: 0, bulge: 0.8 };
const SHAPES: Record<(typeof MORPHS)[typeof MESH.mouth][number], Partial<Shape>> = {
  smile: { width: 1.12, k: 1.15, thick: 0.02, open: 0.1 },
  frown: { width: 0.92, k: -1.0, thick: 0.014 },
  openA: { width: 0.8, k: 0.25, thick: 0.02, open: 1.0, up: 0.5 },
  openO: { width: 0.5, k: 0, thick: 0.02, open: 0.85, up: 0.8, bulge: 0.55 },
  wideE: { width: 1.25, k: 0.3, thick: 0.02, open: 0.4 },
  pucker: { width: 0.38, k: 0, thick: 0.02, open: 0.3, bulge: 0.5 },
  smirkL: { width: 1.0, k: 0.7, skew: 1.0 },
  smirkR: { width: 1.0, k: 0.7, skew: -1.0 },
  laugh: { width: 1.22, k: 1.2, thick: 0.03, open: 1.0, up: 0.3 },
  press: { width: 0.9, k: 0, thick: 0.012 },
  surprise: { width: 0.52, k: 0, thick: 0.02, open: 1.3, up: 1.2, bulge: 0.5 },
};
const MOUTH_Y = 0.265;
function mouthPoint(S: Shape, u: number, f: number): V3 {
  const w = 1 - u * u;
  const x = 0.165 * S.width * u;
  const yc = MOUTH_Y + S.k * 0.05 * u * u + S.skew * 0.03 * u;
  const half = (S.thick / 2) * (0.4 + 0.6 * Math.sqrt(Math.max(0, w)));
  const upper = yc + half + S.up * 0.03 * w;
  const lower = yc - half - S.open * 0.115 * Math.pow(Math.max(0, w), S.bulge);
  const y = upper + (lower - upper) * f;
  return hp(x, y, plateZ(x, y) + 0.007);
}
function mouthEdgePoint(S: Shape, u: number, edge: 'upper' | 'lower', t: number): V3 {
  // a thin strip centred on the upper or the lower edge of the mouth
  const f = edge === 'upper' ? 0 : 1;
  const p = mouthPoint(S, u, f);
  return [p[0], p[1] + t, p[2] + (edge === 'lower' ? 0.001 : 0)];
}
function buildMouth(kind: 'fill' | 'line', C: number): THREE.BufferGeometry {
  const make = (S: Shape): number[] => {
    const out: number[] = [];
    if (kind === 'fill') {
      for (let r = 0; r <= 4; r++) for (let c = 0; c <= C; c++) out.push(...mouthPoint(S, (c / C) * 2 - 1, r / 4));
    } else {
      for (const edge of ['upper', 'lower'] as const) for (const t of [0.0115, -0.0115]) for (let c = 0; c <= C; c++) out.push(...mouthEdgePoint(S, (c / C) * 2 - 1, edge, t));
    }
    return out;
  };
  const rows = kind === 'fill' ? 5 : 4;
  const base = make(BASE_SHAPE);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
  const idx: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    if (kind === 'line' && r % 2 === 1) continue; // the two strips are separate
    for (let c = 0; c < C; c++) {
      const a = r * (C + 1) + c;
      const b = a + 1;
      const d = a + (C + 1);
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  g.setIndex(idx);
  const nrm = new Float32Array(base.length);
  for (let i = 0; i < base.length; i += 3) {
    // facing the viewer, tilted with the plate
    const v = new THREE.Vector3(base[i] - HEAD_PIVOT[0] - PLATE.cx, (base[i + 1] - HEAD_PIVOT[1] - PLATE.cy) * 1.4, (base[i + 2] - HEAD_PIVOT[2] - PLATE.cz) * 0.9).normalize();
    nrm.set([v.x, v.y, v.z], i);
  }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const targets: THREE.Float32BufferAttribute[] = [];
  for (const name of MORPHS[MESH.mouth]) {
    const pos = make({ ...BASE_SHAPE, ...SHAPES[name] });
    targets.push(new THREE.Float32BufferAttribute(pos.map((v, i) => v - base[i]), 3));
  }
  g.morphAttributes.position = targets;
  g.morphTargetsRelative = true;
  return g;
}

function buildCheeks(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rings = 5;
  const seg = 26;
  const R = 0.082;
  const centers: V3[] = [[0.31, 0.33, 0], [-0.31, 0.33, 0]];
  const puffs: number[][] = [[], []];
  const base: number[] = [];
  centers.forEach((c0, side) => {
    const start = pos.length / 3;
    for (let r = 0; r <= rings; r++) {
      for (let s = 0; s < seg; s++) {
        const rr = (r / rings) * R;
        const a = (s / seg) * Math.PI * 2;
        const x = c0[0] + rr * Math.cos(a);
        const y = c0[1] + rr * 0.85 * Math.sin(a);
        const z = plateZ(x, y) + 0.005;
        pos.push(...hp(x, y, z));
        col.push(1, 0.55, 0.72, 0.9 * (1 - r / rings) ** 1.3);
        base.push(...hp(x, y, z));
        // puff: a little bigger and pushed out
        const px = c0[0] + (x - c0[0]) * 1.28;
        const py = c0[1] + (y - c0[1]) * 1.28;
        puffs[side].push(...hp(px, py, plateZ(px, py) + 0.012));
      }
    }
    for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
      const a = start + r * seg + s;
      const b = start + r * seg + ((s + 1) % seg);
      const d = a + seg;
      const e = b + seg;
      idx.push(a, d, b, b, d, e);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const n = new Float32Array(pos.length);
  for (let i = 0; i < n.length; i += 3) n.set([0, 0.1, 1], i);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setIndex(idx);
  const half = pos.length / 2;
  const mk = (side: number) => {
    const t = new Array(pos.length).fill(0);
    for (let i = 0; i < half; i++) t[side * half + i] = puffs[side][i] - base[side * half + i];
    return new THREE.Float32BufferAttribute(t, 3);
  };
  g.morphAttributes.position = [mk(0), mk(1)];
  g.morphTargetsRelative = true;
  return g;
}

// ------------------------------------------------------------------------------------------------ assembling

const COLORS: Record<Group | 'mouth' | 'mouthLine' | 'cheeks', { color: number; rough: number; metal?: number; emissive?: number; ei?: number; clearcoat?: number }> = {
  shell: { color: 0x2f86f6, rough: 0.32, metal: 0.04, clearcoat: 0.6 },
  white: { color: 0xf3f8ff, rough: 0.34 },
  navy: { color: 0x0b1f4d, rough: 0.16, metal: 0.1, clearcoat: 0.9 },
  glow: { color: 0x7dd3fc, rough: 0.3, emissive: 0x7dd3fc, ei: 0.9 },
  eyes: { color: 0x0a1a3d, rough: 0.05, metal: 0.2, clearcoat: 1 },
  highlights: { color: 0xffffff, rough: 0.2, emissive: 0xffffff, ei: 1 },
  lids: { color: 0x2f86f6, rough: 0.3 },
  brows: { color: 0x9be3ff, rough: 0.4, emissive: 0x7dd3fc, ei: 0.7 },
  mouth: { color: 0x07142f, rough: 0.5 },
  mouthLine: { color: 0x9be3ff, rough: 0.4, emissive: 0x7dd3fc, ei: 0.85 },
  cheeks: { color: 0xff8fb8, rough: 0.9 },
};
const MESH_OF: Record<Group, string> = { shell: MESH.shell, white: MESH.white, navy: MESH.navy, glow: MESH.glow, eyes: MESH.eyes, highlights: MESH.highlights, lids: MESH.lids, brows: MESH.brows };

function material(name: string, key: keyof typeof COLORS): THREE.MeshStandardMaterial {
  const c = COLORS[key];
  const m = new THREE.MeshStandardMaterial({ name, color: c.color, roughness: c.rough, metalness: c.metal ?? 0 });
  if (c.emissive) {
    m.emissive = new THREE.Color(c.emissive);
    m.emissiveIntensity = c.ei ?? 1;
  }
  if (key === 'cheeks') {
    m.transparent = true;
    m.vertexColors = true;
    m.depthWrite = false;
  }
  return m;
}

function skinGeometry(g: THREE.BufferGeometry, fn: (p: V3) => Weighted, idxOf: Map<string, number>) {
  const pos = g.attributes.position;
  const n = pos.count;
  const si = new Uint8Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let w = fn([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    w = w.sort((a, b) => b[1] - a[1]).slice(0, MODEL_BUDGET.maxInfluences);
    const sum = w.reduce((a, [, x]) => a + x, 0) || 1;
    for (let k = 0; k < w.length; k++) {
      si[i * 4 + k] = idxOf.get(w[k][0])!;
      sw[i * 4 + k] = w[k][1] / sum;
    }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
}

export function buildVinni(kind: 'high' | 'lite') {
  const lod = LODS[kind];
  const bones: THREE.Bone[] = [];
  const byName = new Map<string, THREE.Bone>();
  const idxOf = new Map<string, number>();
  for (const [name, parent] of BONE_TREE) {
    const b = new THREE.Bone();
    b.name = name;
    const w = J[name];
    if (!w) throw new Error(`no rest position for bone ${name}`);
    if (parent) {
      const pw = J[parent];
      b.position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      byName.get(parent)!.add(b);
    } else b.position.set(w[0], w[1], w[2]);
    byName.set(name, b);
    idxOf.set(name, bones.length);
    bones.push(b);
  }
  const root = new THREE.Group();
  root.name = 'VinniRoot';
  root.add(byName.get('Hips')!);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  const parts = buildParts(lod);
  const addMesh = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, morphNames?: readonly string[]) => {
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.name = name;
    mesh.frustumCulled = false;
    if (morphNames) {
      mesh.morphTargetDictionary = Object.fromEntries(morphNames.map((n, i) => [n, i]));
      mesh.morphTargetInfluences = morphNames.map(() => 0);
    }
    root.add(mesh);
    mesh.bind(skeleton);
    return mesh;
  };
  for (const g of Object.keys(parts) as Group[]) {
    const list = parts[g];
    for (const p of list) skinGeometry(p.geo, p.weights, idxOf);
    const merged = mergeGeometries(list.map((p) => p.geo), false);
    if (!merged) throw new Error(`could not merge ${g}`);
    addMesh(MESH_OF[g], merged, material(`${MESH_OF[g]}_mat`, g));
  }
  // mouth, mouth line, cheeks: rigid to the head, with blend shapes
  const rigid = (g: THREE.BufferGeometry) => skinGeometry(g, () => only('Head'), idxOf);
  const C = kind === 'high' ? 32 : 18;
  for (const [name, kindKey, key] of [[MESH.mouth, 'fill', 'mouth'], [MESH.mouthLine, 'line', 'mouthLine']] as const) {
    const g = buildMouth(kindKey, C);
    rigid(g);
    addMesh(name, g, material(`${name}_mat`, key), MORPHS[name]);
  }
  {
    const g = buildCheeks();
    rigid(g);
    addMesh(MESH.cheeks, g, material(`${MESH.cheeks}_mat`, 'cheeks'), MORPHS[MESH.cheeks]);
  }
  root.updateMatrixWorld(true);
  return { root, skeleton, lod };
}

function stats(root: THREE.Object3D) {
  let tris = 0;
  let verts = 0;
  let meshes = 0;
  const box = new THREE.Box3();
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const g = (o as THREE.Mesh).geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
      verts += g.attributes.position.count;
      meshes++;
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
  });
  return { tris: Math.round(tris), verts, meshes, size: box.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)) };
}

async function exportGlb(root: THREE.Object3D): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    new GLTFExporter().parse(root, (r) => resolve(r as ArrayBuffer), reject, { binary: true, onlyVisible: false });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const check = process.argv.includes('--check');
  const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'models');
  for (const kind of ['high', 'lite'] as const) {
    const { root, lod } = buildVinni(kind);
    const bin = Buffer.from(await exportGlb(root));
    const s = stats(root);
    console.log(`${lod.name}: ${s.tris} triangles, ${s.verts} vertices, ${s.meshes} meshes, ${(bin.length / 1024).toFixed(0)} KB, size ${s.size.join(' × ')}`);
    if (s.tris > MODEL_BUDGET[kind].maxTriangles || bin.length > MODEL_BUDGET[kind].maxBytes) throw new Error(`${lod.name} is over its budget`);
    const target = path.join(outDir, lod.name);
    if (!check) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(target, bin);
    } else if (!fs.existsSync(target) || !Buffer.from(fs.readFileSync(target)).equals(bin)) {
      // the committed GLB must be exactly what the generator produces (it is deterministic)
      throw new Error(`${lod.name} is out of date: run "node --experimental-strip-types scripts/build-vinni-glb.ts"`);
    }
  }
}
