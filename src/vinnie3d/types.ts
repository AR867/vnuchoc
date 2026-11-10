/**
 * Vinnie 3D — shared types.
 *
 * The animation logic (state machine, pose maths, render planning) is kept free of three.js and of React so
 * it can be unit-tested and reused by a future GLB-based model: a GLB rig only has to apply a `VinniePose`.
 */

/** Everything the mascot can be doing. Exactly ONE of these is shown at a time. */
export type VinnieState =
  | 'idle'
  | 'greeting'
  | 'waving'
  | 'blinking'
  | 'thinking'
  | 'speaking'
  | 'success'
  | 'error'
  | 'help';

export const VINNIE_STATES: readonly VinnieState[] = [
  'idle',
  'greeting',
  'waving',
  'blinking',
  'thinking',
  'speaking',
  'success',
  'error',
  'help',
];

/** States that last until the application changes them (the «mood» of the screen). */
export type VinnieBaseState = 'idle' | 'thinking' | 'speaking';

/** Short reactions that play once and then return to the base state. */
export type VinnieTransientState = Exclude<VinnieState, VinnieBaseState>;

export const isBaseState = (s: VinnieState): s is VinnieBaseState => s === 'idle' || s === 'thinking' || s === 'speaking';

/**
 * One frame of the character, as plain numbers (angles in radians, offsets in model units).
 * Flat on purpose: the renderer smooths every key independently towards its target.
 */
export interface VinniePose {
  /** vertical offset of the whole body */
  bob: number;
  /** breathing: scale of the body on Y around 1 */
  squash: number;
  bodyTilt: number;
  headTilt: number;
  /** positive = looks down */
  headNod: number;
  headYaw: number;
  /** arm lift: 0 = hanging, ~2.6 = raised overhead; negative = across the body (per arm) */
  armLiftL: number;
  armLiftR: number;
  /** extra oscillation added to the arm (waving) */
  armSwingL: number;
  armSwingR: number;
  /** arm swung forward (towards the viewer): 0 = at the side, ~2 = hand in front of the chin */
  armFwdL: number;
  armFwdR: number;
  /** 0 = eyes closed, 1 = open */
  eyeOpen: number;
  /** pupils/eyes look direction, -1..1 */
  lookX: number;
  lookY: number;
  /** 0..1: smiling «^ ^» eyes instead of round ones */
  happy: number;
  /** 0..1 */
  mouthOpen: number;
  /** -1 = frown … 1 = broad smile */
  mouthCurve: number;
  antenna: number;
  /** 0..1 soft cheeks */
  blush: number;
  /** 0..1 brightness of antenna and chest light */
  glow: number;
}

export const POSE_KEYS: ReadonlyArray<keyof VinniePose> = [
  'bob',
  'squash',
  'bodyTilt',
  'headTilt',
  'headNod',
  'headYaw',
  'armLiftL',
  'armLiftR',
  'armSwingL',
  'armSwingR',
  'armFwdL',
  'armFwdR',
  'eyeOpen',
  'lookX',
  'lookY',
  'happy',
  'mouthOpen',
  'mouthCurve',
  'antenna',
  'blush',
  'glow',
];

/** How the mascot will be drawn on this device. */
export interface RenderPlan {
  /** `webgl` = real 3D; `fallback` = the existing flat illustration */
  mode: 'webgl' | 'fallback';
  quality: 'high' | 'low';
  /** frame-rate cap of the render loop */
  fps: number;
  /** upper bound for the device pixel ratio */
  dprMax: number;
  /** false = no continuous animation, expressions are shown as still poses */
  animated: boolean;
  /** why this plan was chosen (for tests and diagnostics) */
  reason: string;
}

/** What the browser tells us. Collected in `capability.ts`, passed in as a plain object so it can be tested. */
export interface EnvSnapshot {
  hasWebGL: boolean;
  /** `prefers-reduced-motion: reduce` */
  reducedMotionOS: boolean;
  hardwareConcurrency?: number;
  /** navigator.deviceMemory (GB), when the browser exposes it */
  deviceMemory?: number;
  /** navigator.connection.saveData */
  saveData?: boolean;
}
