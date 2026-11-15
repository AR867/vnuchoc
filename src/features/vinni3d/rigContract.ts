/**
 * The contract between Vinni's 3D model file (GLB) and the code that animates it.
 *
 * The engine addresses bones, morph targets and meshes ONLY by the names listed here. A GLB made by an artist replaces
 * the generated one without any code change as long as it keeps these names (see docs/vinni3d/ASSET_REQUIREMENTS.md).
 * Missing optional names are skipped gracefully; missing REQUIRED names reject the file (the app then shows the flat
 * Vinni instead of a broken character).
 *
 * Pure data, no three.js: the generator script, the loader, the animation engine and the tests all import it.
 */

/** [bone, parent] — the parent comes first in the list, so the skeleton can be built in order. */
export const BONE_TREE: ReadonlyArray<readonly [string, string | null]> = [
  ['Hips', null],
  ['Spine', 'Hips'],
  ['Chest', 'Spine'],
  ['Neck', 'Chest'],
  ['Head', 'Neck'],
  ['Eye_L', 'Head'],
  ['Eye_R', 'Head'],
  ['LidUp_L', 'Head'],
  ['LidUp_R', 'Head'],
  ['LidLow_L', 'Head'],
  ['LidLow_R', 'Head'],
  ['Brow_L', 'Head'],
  ['Brow_R', 'Head'],
  ['Antenna1', 'Head'],
  ['Antenna2', 'Antenna1'],
  ...(['L', 'R'] as const).flatMap((s) => [
    [`Shoulder_${s}`, 'Chest'],
    [`UpperArm_${s}`, `Shoulder_${s}`],
    [`LowerArm_${s}`, `UpperArm_${s}`],
    [`Hand_${s}`, `LowerArm_${s}`],
    ...(['Thumb', 'Index', 'Middle', 'Ring'] as const).flatMap((f) => [
      [`${f}1_${s}`, `Hand_${s}`],
      [`${f}2_${s}`, `${f}1_${s}`],
    ]),
    [`UpperLeg_${s}`, 'Hips'],
    [`LowerLeg_${s}`, `UpperLeg_${s}`],
    [`Foot_${s}`, `LowerLeg_${s}`],
  ]),
] as ReadonlyArray<readonly [string, string | null]>;

export const BONE_NAMES: readonly string[] = BONE_TREE.map(([n]) => n);

/** Bones without which the character cannot be driven at all. */
export const REQUIRED_BONES: readonly string[] = [
  'Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Eye_L', 'Eye_R', 'LidUp_L', 'LidUp_R', 'LidLow_L', 'LidLow_R',
  'UpperArm_L', 'UpperArm_R', 'LowerArm_L', 'LowerArm_R', 'Hand_L', 'Hand_R',
  'UpperLeg_L', 'UpperLeg_R', 'LowerLeg_L', 'LowerLeg_R', 'Foot_L', 'Foot_R',
];

export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring'] as const;

/** Names of the meshes the engine looks for (it finds them by name anywhere in the file). */
export const MESH = {
  shell: 'Vinni_Shell',
  white: 'Vinni_White',
  navy: 'Vinni_Navy',
  glow: 'Vinni_Glow',
  eyes: 'Vinni_Eyes',
  highlights: 'Vinni_Highlights',
  lids: 'Vinni_Lids',
  mouth: 'Vinni_Mouth',
  mouthLine: 'Vinni_MouthLine',
  cheeks: 'Vinni_Cheeks',
  brows: 'Vinni_Brows',
} as const;

/**
 * Morph targets (blend shapes), by the mesh that carries them. Weights are 0..1.
 * The mouth and the cheeks are blend shapes; the eyelids and the brows are bones (a rotating lid cannot be done well by
 * linear blending: it would cut through the eye halfway).
 */
export const MORPHS = {
  [MESH.mouth]: ['smile', 'frown', 'openA', 'openO', 'wideE', 'pucker', 'smirkL', 'smirkR', 'laugh', 'press', 'surprise'],
  [MESH.mouthLine]: ['smile', 'frown', 'openA', 'openO', 'wideE', 'pucker', 'smirkL', 'smirkR', 'laugh', 'press', 'surprise'],
  [MESH.cheeks]: ['puffL', 'puffR'],
} as const;

export const MOUTH_MORPHS = MORPHS[MESH.mouth];
export const CHEEK_MORPHS = MORPHS[MESH.cheeks];
export const LID_BONES = ['LidUp_L', 'LidUp_R', 'LidLow_L', 'LidLow_R'] as const;

/** Every morph name a complete face needs. */
export const ALL_MORPH_NAMES: readonly string[] = [...new Set([...MOUTH_MORPHS, ...CHEEK_MORPHS])];

/** What the generator promises and the tests check. */
export const MODEL_BUDGET = {
  high: { maxTriangles: 60_000, maxBytes: 2_500_000 },
  lite: { maxTriangles: 20_000, maxBytes: 900_000 },
  /** a skinned vertex is influenced by at most this many bones (a hardware limit on phones) */
  maxInfluences: 4,
} as const;

export const MODEL_FILES = {
  high: '/models/vinni.glb',
  lite: '/models/vinni-lite.glb',
} as const;
