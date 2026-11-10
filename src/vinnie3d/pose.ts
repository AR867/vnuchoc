/**
 * Pose maths for Vinnie (pure functions, no three.js).
 *
 * `targetPose` says what the character should look like for a state at a given moment;
 * `dampPose` moves the current pose towards it smoothly, so states blend instead of jumping.
 *
 * `reduced = true` removes every decorative movement (floating, swinging, hopping, shaking) and keeps only
 * the expression and posture that carry meaning (an error face, raised arms for joy…). This is what the
 * «reduce motion» accessibility setting switches on.
 */
import { TRANSIENT_DURATION_MS } from './stateMachine.ts';
import { POSE_KEYS, type VinnieState, type VinniePose, type VinnieTransientState } from './types.ts';

export const REST_POSE: Readonly<VinniePose> = Object.freeze({
  bob: 0,
  squash: 1,
  bodyTilt: 0,
  headTilt: 0,
  headNod: 0,
  headYaw: 0,
  armLiftL: 0,
  armLiftR: 0,
  armSwingL: 0,
  armSwingR: 0,
  armFwdL: 0,
  armFwdR: 0,
  eyeOpen: 1,
  lookX: 0,
  lookY: 0,
  happy: 0,
  mouthOpen: 0,
  mouthCurve: 0.85,
  antenna: 0,
  blush: 0.35,
  glow: 0.5,
});

export function createPose(): VinniePose {
  return { ...REST_POSE };
}

const smoothstep = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** 0 → 1 → 0 over a reaction's life: soft attack, soft release. */
export function envelope(x: number): number {
  return smoothstep(0, 0.22, x) * (1 - smoothstep(0.78, 1, x));
}

/**
 * @param t        seconds on a continuous clock (for endless oscillations)
 * @param elapsed  seconds since this state began (for the shape of a reaction)
 * @param reduced  no decorative movement
 */
export function targetPose(state: VinnieState, t: number, elapsed: number, reduced: boolean): VinniePose {
  const m = reduced ? 0 : 1;
  const s = Math.sin;
  const p = createPose();

  const isTransient = state !== 'idle' && state !== 'thinking' && state !== 'speaking';
  const dur = isTransient ? TRANSIENT_DURATION_MS[state as VinnieTransientState] / 1000 : 1;
  const x = isTransient ? Math.min(1, elapsed / dur) : 0;
  // In reduced mode a reaction is a still pose: full strength for as long as it lasts.
  const e = isTransient ? (reduced ? 1 : envelope(x)) : 1;

  // Calm life that every state inherits: slow breathing and a tiny sway.
  p.bob = s(t * 1.3) * 0.035 * m;
  p.squash = 1 + s(t * 1.3) * 0.012 * m;
  p.headTilt = s(t * 0.55) * 0.035 * m;
  p.antenna = s(t * 1.7) * 0.12 * m;
  p.armSwingL = s(t * 1.3 + 1) * 0.04 * m;
  p.armSwingR = s(t * 1.3 + 2) * 0.04 * m;

  switch (state) {
    case 'idle':
      break;

    case 'blinking': {
      const k = Math.min(1, elapsed / 0.28);
      p.eyeOpen = reduced ? 1 : 1 - (1 - Math.abs(2 * k - 1));
      break;
    }

    case 'greeting':
      p.armLiftR = 2.5 * e;
      p.armSwingR = s(elapsed * 9) * 0.35 * e * m;
      p.headTilt = mix(p.headTilt, 0.1, e);
      p.happy = 0.55 * e;
      p.mouthCurve = 1;
      p.mouthOpen = 0.22 * e;
      p.bob += 0.05 * e * m;
      p.blush = mix(REST_POSE.blush, 0.8, e);
      p.glow = mix(REST_POSE.glow, 0.95, e);
      p.antenna = s(t * 3) * 0.2 * m;
      break;

    case 'waving':
      p.armLiftR = 2.5 * e;
      p.armSwingR = s(elapsed * 10) * 0.45 * e * m;
      p.headTilt = mix(p.headTilt, 0.08, e);
      p.happy = 0.2 * e;
      p.mouthCurve = 1;
      p.glow = mix(REST_POSE.glow, 0.8, e);
      break;

    case 'thinking':
      p.headTilt = 0.12 + s(t * 0.8) * 0.02 * m;
      p.headYaw = -0.18;
      p.headNod = -0.05;
      p.lookX = -0.55;
      p.lookY = 0.55;
      p.eyeOpen = 0.88;
      p.mouthCurve = 0.1;
      // hand to the chin: arm across and forward
      p.armLiftR = -0.7;
      p.armFwdR = 2.0;
      p.armSwingR = s(t * 5) * 0.05 * m;
      p.antenna = s(t * 4) * 0.25 * m;
      p.glow = 0.6 + 0.35 * s(t * 3) * m;
      p.bob = s(t * 1.6) * 0.02 * m;
      break;

    case 'speaking': {
      const mouth = 0.15 + 0.55 * Math.abs(s(t * 9) * (0.6 + 0.4 * s(t * 2.3 + 0.8)));
      p.mouthOpen = reduced ? 0.35 : mouth;
      p.mouthCurve = 0.7;
      p.headNod = s(t * 2.3) * 0.03 * m;
      p.headTilt = s(t * 1.1) * 0.04 * m;
      p.armLiftL = 0.2;
      p.armLiftR = 0.2;
      p.armSwingL = s(t * 2.1) * 0.12 * m;
      p.armSwingR = s(t * 2.1 + 1.7) * 0.12 * m;
      p.glow = 0.8;
      break;
    }

    case 'success': {
      const decay = 1 - smoothstep(0.1, 0.9, x);
      p.happy = e;
      p.mouthCurve = 1;
      p.mouthOpen = 0.45 * e;
      p.armLiftL = 2.3 * e;
      p.armLiftR = 2.3 * e;
      p.armSwingL = s(elapsed * 10) * 0.25 * e * m;
      p.armSwingR = s(elapsed * 10 + Math.PI) * 0.25 * e * m;
      p.bob += Math.abs(s(elapsed * 6.5)) * 0.14 * decay * m + 0.04 * e * (reduced ? 1 : 0);
      p.blush = mix(REST_POSE.blush, 1, e);
      p.glow = mix(REST_POSE.glow, 1, e);
      break;
    }

    case 'error': {
      const shake = (1 - smoothstep(0.0, 0.5, x)) * m;
      p.eyeOpen = 0.92;
      p.lookY = -0.35 * e;
      p.mouthCurve = mix(REST_POSE.mouthCurve, -0.55, e);
      p.headNod = 0.14 * e;
      p.headYaw = s(elapsed * 13) * 0.12 * e * shake;
      p.armLiftL = 0.5 * e;
      p.armLiftR = 0.5 * e;
      p.glow = mix(REST_POSE.glow, 0.2, e);
      p.blush = mix(REST_POSE.blush, 0, e);
      p.antenna = mix(p.antenna, -0.25, e);
      break;
    }

    case 'help':
      p.armLiftR = 1.5 * e;
      p.armFwdR = 0.5 * e;
      p.armSwingR = s(elapsed * 5) * 0.1 * e * m;
      p.headTilt = mix(p.headTilt, 0.1, e);
      p.lookY = 0.2 * e;
      p.happy = 0.1 * e;
      p.mouthCurve = 1;
      p.mouthOpen = 0.2 * e;
      p.glow = mix(REST_POSE.glow, 1, e);
      p.bob += 0.04 * e * m;
      break;
  }

  return p;
}

/** Per-key smoothing speed (1/s). Faces are quick, bodies are lazy. */
const RATES: Partial<Record<keyof VinniePose, number>> = {
  eyeOpen: 22,
  mouthOpen: 18,
  mouthCurve: 10,
  happy: 10,
  lookX: 8,
  lookY: 8,
  armLiftL: 7,
  armLiftR: 7,
  armSwingL: 12,
  armSwingR: 12,
  armFwdL: 7,
  armFwdR: 7,
  bob: 10,
  squash: 10,
  antenna: 8,
  glow: 6,
  blush: 5,
};
const DEFAULT_RATE = 8;

/** Moves `current` towards `target` in place (frame-rate independent). */
export function dampPose(current: VinniePose, target: VinniePose, dt: number): VinniePose {
  for (const k of POSE_KEYS) {
    const rate = RATES[k] ?? DEFAULT_RATE;
    current[k] += (target[k] - current[k]) * (1 - Math.exp(-rate * dt));
  }
  return current;
}

/** Copies `target` into `current` at once (used for still poses in reduced-motion mode). */
export function snapPose(current: VinniePose, target: VinniePose): VinniePose {
  for (const k of POSE_KEYS) current[k] = target[k];
  return current;
}
