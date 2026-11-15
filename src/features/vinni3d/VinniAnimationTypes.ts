/**
 * Shared types of Vinni's animation engine. No three.js and no React in here: everything the engine decides is plain
 * numbers, so it can be tested in Node and driven by any renderer.
 *
 * A `VinniFrame` is ONE instant of the character. It extends the existing, well-tested `VinniePose` (21 channels used by
 * the first 3D version) with the channels a full rig needs: spine, legs, shoulders, elbows, fingers, eyelids, brows,
 * mouth shapes and cheeks. Angles are radians, offsets are model units, 0..1 channels are weights.
 */
import type { VinniePose } from '../../vinnie3d/types.ts';
import { REST_POSE } from '../../vinnie3d/pose.ts';

export interface VinniFrame extends VinniePose {
  // ---- body
  /** lean forward (+) / back (−) */
  spineBend: number;
  /** turn of the upper body, + = towards the viewer's right */
  spineTwist: number;
  /** turn of the whole body */
  bodyYaw: number;
  /** sideways shift of the hips */
  hipSway: number;
  /** 0..1: knees bent, body lowered */
  crouch: number;
  shoulderL: number;
  shoulderR: number;
  // ---- legs (hip flexion, + = leg forward; knee bend 0..2)
  legL: number;
  legR: number;
  kneeL: number;
  kneeR: number;
  // ---- arms and hands
  /** forearm bend, 0 = straight … 2.4 = hand at the shoulder */
  elbowL: number;
  elbowR: number;
  wristL: number;
  wristR: number;
  /** 0 open hand … 1 fist */
  fingerL: number;
  fingerR: number;
  /** 0..1 index finger extended, the others curled */
  pointL: number;
  pointR: number;
  // ---- eyes and brows (eyeOpen, lookX/Y, happy come from VinniePose)
  /** extra eyelid closure, 0..1, per eye (a wink uses one side) */
  blinkL: number;
  blinkR: number;
  squint: number;
  /** eyes opened wider than normal */
  lidsWide: number;
  /** sad / angry eyelid tilt */
  lidSad: number;
  lidAngry: number;
  /** heavy eyelids */
  sleepy: number;
  /** −1 lowered … 1 raised */
  browL: number;
  browR: number;
  /** −1 inner end down (angry) … 1 inner end up (sad / worried) */
  browTilt: number;
  // ---- mouth shapes on top of mouthOpen (open "A") and mouthCurve (smile / frown)
  mouthRound: number;
  mouthWide: number;
  mouthPucker: number;
  /** −1 … 1: one corner higher */
  mouthSkew: number;
  mouthLaugh: number;
  mouthPress: number;
  // ---- cheeks
  cheekL: number;
  cheekR: number;
  /** 0 = just a glow, 1 = fully there: scales the character up out of the light (used by the appearance sequence) */
  presence: number;
}

export const REST_FRAME: Readonly<VinniFrame> = Object.freeze({
  ...REST_POSE,
  spineBend: 0, spineTwist: 0, bodyYaw: 0, hipSway: 0, crouch: 0, shoulderL: 0, shoulderR: 0,
  legL: 0, legR: 0, kneeL: 0, kneeR: 0,
  elbowL: 0.1, elbowR: 0.1, wristL: 0, wristR: 0, fingerL: 0.25, fingerR: 0.25, pointL: 0, pointR: 0,
  blinkL: 0, blinkR: 0, squint: 0, lidsWide: 0, lidSad: 0, lidAngry: 0, sleepy: 0,
  browL: 0, browR: 0, browTilt: 0,
  mouthRound: 0, mouthWide: 0, mouthPucker: 0, mouthSkew: 0, mouthLaugh: 0, mouthPress: 0,
  cheekL: 0, cheekR: 0, presence: 1,
});

export const FRAME_KEYS = Object.keys(REST_FRAME) as Array<keyof VinniFrame>;

export const createFrame = (): VinniFrame => ({ ...REST_FRAME });

/** Allowed range of every channel; a clip can never push the character outside what the rig can do. */
export const FRAME_LIMITS: Partial<Record<keyof VinniFrame, readonly [number, number]>> = {
  bob: [-0.4, 0.5], squash: [0.85, 1.15], bodyTilt: [-0.5, 0.5], headTilt: [-0.6, 0.6], headNod: [-0.6, 0.7], headYaw: [-0.9, 0.9],
  armLiftL: [-1.2, 3.2], armLiftR: [-1.2, 3.2], armSwingL: [-1, 1], armSwingR: [-1, 1], armFwdL: [-0.6, 2.4], armFwdR: [-0.6, 2.4],
  eyeOpen: [0, 1], lookX: [-1, 1], lookY: [-1, 1], happy: [0, 1], mouthOpen: [0, 1], mouthCurve: [-1, 1], antenna: [-1, 1], blush: [0, 1], glow: [0, 1.2],
  spineBend: [-0.5, 0.7], spineTwist: [-0.7, 0.7], bodyYaw: [-1.2, 1.2], hipSway: [-0.15, 0.15], crouch: [0, 1], shoulderL: [-0.5, 1], shoulderR: [-0.5, 1],
  legL: [-0.8, 1.2], legR: [-0.8, 1.2], kneeL: [0, 2], kneeR: [0, 2],
  elbowL: [0, 2.5], elbowR: [0, 2.5], wristL: [-0.8, 0.8], wristR: [-0.8, 0.8], fingerL: [0, 1], fingerR: [0, 1], pointL: [0, 1], pointR: [0, 1],
  blinkL: [0, 1], blinkR: [0, 1], squint: [0, 1], lidsWide: [0, 1], lidSad: [0, 1], lidAngry: [0, 1], sleepy: [0, 1],
  browL: [-1, 1], browR: [-1, 1], browTilt: [-1, 1],
  mouthRound: [0, 1], mouthWide: [0, 1], mouthPucker: [0, 1], mouthSkew: [-1, 1], mouthLaugh: [0, 1], mouthPress: [0, 1],
  cheekL: [0, 1], cheekR: [0, 1], presence: [0, 1],
};

export function clampFrame(f: VinniFrame): VinniFrame {
  for (const k of FRAME_KEYS) {
    const lim = FRAME_LIMITS[k];
    let v = f[k];
    if (!Number.isFinite(v)) v = REST_FRAME[k];
    f[k] = lim ? Math.min(lim[1], Math.max(lim[0], v)) : v;
  }
  return f;
}

/** Per-channel smoothing speed (1/s): faces are quick, bodies are lazy. */
const RATES: Partial<Record<keyof VinniFrame, number>> = {
  eyeOpen: 22, blinkL: 34, blinkR: 34, squint: 14, lidsWide: 14, lidSad: 10, lidAngry: 10, sleepy: 6,
  mouthOpen: 18, mouthCurve: 11, mouthRound: 16, mouthWide: 14, mouthPucker: 14, mouthSkew: 12, mouthLaugh: 14, mouthPress: 14,
  happy: 10, lookX: 9, lookY: 9, browL: 14, browR: 14, browTilt: 11, cheekL: 10, cheekR: 10,
  armLiftL: 7, armLiftR: 7, armSwingL: 12, armSwingR: 12, armFwdL: 7, armFwdR: 7, elbowL: 9, elbowR: 9, wristL: 10, wristR: 10,
  fingerL: 12, fingerR: 12, pointL: 12, pointR: 12,
  bob: 10, squash: 10, antenna: 8, glow: 6, blush: 5, crouch: 7, legL: 8, legR: 8, kneeL: 8, kneeR: 8, presence: 4.5,
};
const DEFAULT_RATE = 8;

/** Moves `current` towards `target` in place; independent of the frame rate. */
export function dampFrame(current: VinniFrame, target: VinniFrame, dt: number): VinniFrame {
  for (const k of FRAME_KEYS) {
    const rate = RATES[k] ?? DEFAULT_RATE;
    current[k] += (target[k] - current[k]) * (1 - Math.exp(-rate * dt));
  }
  return current;
}

export function snapFrame(current: VinniFrame, target: VinniFrame): VinniFrame {
  for (const k of FRAME_KEYS) current[k] = target[k];
  return current;
}

// ------------------------------------------------------------------------------------------------ clips and layers

/** The sixteen modes of the brief. */
export type ClipId =
  | 'idle' | 'greeting' | 'speaking' | 'listening' | 'thinking' | 'explaining' | 'celebrating' | 'helping'
  | 'warning' | 'comforting' | 'sleeping' | 'reacting' | 'waving' | 'pointing' | 'dancing' | 'laughing';

export const CLIP_IDS: readonly ClipId[] = [
  'idle', 'greeting', 'speaking', 'listening', 'thinking', 'explaining', 'celebrating', 'helping',
  'warning', 'comforting', 'sleeping', 'reacting', 'waving', 'pointing', 'dancing', 'laughing',
];

/** Context a clip receives every frame. */
export interface ClipContext {
  /** seconds on the continuous clock */
  t: number;
  /** seconds since this clip started */
  elapsed: number;
  /** 0 → 1 → 0 over a one-shot clip (soft attack, soft release); 1 for looping clips */
  env: number;
  /** 1 normally, 0 in «reduce motion» (decorative movement removed, meaningful posture kept) */
  motion: number;
  /** user scale of the movement, 0.4..1.4 */
  intensity: number;
  /** where to point (−1 … 1 across the screen, y up), for the pointing clip */
  aim?: { x: number; y: number };
  /** real audio level 0..1: speech loudness while speaking, microphone loudness while listening; undefined = no audio */
  level?: number;
  /** true when the clip was started as the very first appearance (rises out of the glow) */
  fresh?: boolean;
}

export type ClipFn = (c: ClipContext) => Partial<VinniFrame>;

export interface ClipDefinition {
  id: ClipId;
  /** looping clips run until replaced; one-shot clips last `durationMs` and then give way */
  kind: 'loop' | 'oneshot';
  durationMs: number;
  /** a stronger clip interrupts a weaker one; equal priority restarts */
  priority: number;
  /** the same clip cannot be started again sooner than this */
  cooldownMs: number;
  /** may wait in the queue behind a stronger clip for at most this long, then it is dropped */
  queueTtlMs: number;
  /** how long the clip takes to fade in / out when it starts or ends (one-shots only) */
  attackMs: number;
  releaseMs: number;
  /** effects requested when the clip starts */
  effects?: EffectRequest[];
  fn: ClipFn;
}

/** What the facial layer is asked to show (from an emotion of the registry, or set by hand in the Studio). */
export interface Expression {
  /** weights over the face channels; anything missing stays neutral */
  face: Partial<VinniFrame>;
  /** posture bias over the body channels */
  body: Partial<VinniFrame>;
}

/** Effects a clip or an emotion asks for; the effect controller decides how to draw them. */
export type EffectKind =
  | 'aura' | 'ring' | 'particles' | 'glowPulse' | 'sparkles' | 'trails' | 'burst' | 'holo' | 'bloom' | 'appear'
  | 'confetti' | 'achievement' | 'hearts' | 'warning' | 'shield' | 'teleport' | 'wave' | 'snow' | 'music' | 'zzz';

export interface EffectRequest {
  kind: EffectKind;
  /** who asked (a clip, an emotion, the interaction layer); the owner can stop its effects as a group */
  owner?: string;
  /** 0..1 */
  strength: number;
  /** css colour for tinted effects */
  color?: string;
  /** ms; 0 = until cancelled */
  durationMs?: number;
}

/** What the animation controller hands to the effect controller each frame. */
export type EffectCommand =
  | { op: 'start'; request: EffectRequest }
  | { op: 'stop'; owner: string };
