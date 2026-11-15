/**
 * Everything Vinni's face does:
 *  - EYE_RECIPES / MOUTH_RECIPES: how each eye variant and each mouth variant of the emotion registry looks on the rig
 *    (eyelids, brows, gaze, squint, cheeks / mouth blend shapes);
 *  - FacialController: the living part — random blinks (sometimes two in a row), small glances, and following a target
 *    (pointer, a button) with the eyes.
 *
 * Pure numbers, deterministic when given a seeded random generator (the tests rely on it).
 */
import type { VinniEyeVariant, VinniMouthVariant } from '../../utils/vinniEmotions100.ts';
import type { VinniFrame } from './VinniAnimationTypes.ts';
import { clamp, makeRng } from './VinniMath.ts';

type P = Partial<VinniFrame>;

/** Eyelids, brows, gaze and cheeks of each eye variant of the registry. */
export const EYE_RECIPES: Readonly<Record<VinniEyeVariant, P>> = {
  calm_round: { eyeOpen: 1, browL: 0.05, browR: 0.05 },
  happy_arc: { happy: 0.9, squint: 0.2, browL: 0.25, browR: 0.25, cheekL: 0.5, cheekR: 0.5, blush: 0.7 },
  star_sparkle: { lidsWide: 0.5, happy: 0.25, browL: 0.6, browR: 0.6, glow: 1, blush: 0.6 },
  soft_smile: { happy: 0.5, squint: 0.1, browL: 0.1, browR: 0.1, blush: 0.5, cheekL: 0.2, cheekR: 0.2 },
  curious_tilt: { browL: 0.65, browR: -0.1, lookX: 0.3, lookY: 0.2, lidsWide: 0.2, headTilt: 0.16 },
  wide_open: { lidsWide: 1, browL: 0.8, browR: 0.8 },
  focused_narrow: { squint: 0.6, lidAngry: 0.15, browL: -0.3, browR: -0.3, browTilt: -0.3 },
  thoughtful_up: { lookX: -0.5, lookY: 0.5, eyeOpen: 0.9, browL: 0.45, browR: 0.05, browTilt: 0.1 },
  gentle_care: { lidSad: 0.25, browL: 0.2, browR: 0.2, browTilt: 0.45, happy: 0.3, blush: 0.6 },
  sleepy_half: { sleepy: 0.8, eyeOpen: 0.55, browL: -0.1, browR: -0.1 },
  closed_rest: { blinkL: 1, blinkR: 1, happy: 0.4, browL: -0.05, browR: -0.05, blush: 0.5 },
  attentive_scan: { lidsWide: 0.4, browL: 0.3, browR: 0.3, lookY: 0.05 },
  caring_heart: { happy: 0.6, browTilt: 0.3, browL: 0.2, browR: 0.2, blush: 0.9, cheekL: 0.6, cheekR: 0.6 },
  proud_shine: { lidsWide: 0.2, browL: 0.4, browR: 0.4, happy: 0.3, lookY: 0.15, glow: 0.95 },
  patient_warm: { happy: 0.35, lidSad: 0.1, browTilt: 0.25, browL: 0.15, browR: 0.15, blush: 0.55 },
};

/** The mouth shapes of each mouth variant (blend-shape weights the rig driver understands). */
export const MOUTH_RECIPES: Readonly<Record<VinniMouthVariant, P>> = {
  gentle_smile: { mouthCurve: 0.85 },
  wide_grin: { mouthCurve: 1, mouthWide: 0.5, mouthOpen: 0.25 },
  laugh_open: { mouthLaugh: 1, mouthCurve: 1 },
  curious_o: { mouthRound: 0.55, mouthCurve: 0.3 },
  surprised_o: { mouthRound: 1, mouthCurve: 0.2 },
  thoughtful_line: { mouthPress: 0.8, mouthCurve: 0.05, mouthSkew: 0.3 },
  calm_line: { mouthPress: 0.6, mouthCurve: 0.25 },
  yawn_oval: { mouthOpen: 1, mouthRound: 0.5, mouthCurve: 0.1 },
  speaking_wave: { mouthOpen: 0.35, mouthCurve: 0.7 },
  warm_grin: { mouthCurve: 1, mouthWide: 0.25, mouthOpen: 0.1 },
  apologetic_curve: { mouthCurve: 0.2, mouthSkew: -0.35, mouthPress: 0.3 },
  encouraging_smile: { mouthCurve: 0.95, mouthSkew: 0.2, mouthOpen: 0.08 },
};

export const faceFor = (eye: VinniEyeVariant, mouth: VinniMouthVariant): P => ({ ...EYE_RECIPES[eye], ...MOUTH_RECIPES[mouth] });

export interface FacialOptions {
  /** 0 = «reduce motion»: no blinking, no glances */
  motion: number;
  /** eyes are closed anyway (sleeping): do not blink */
  eyesClosed?: boolean;
}

export class FacialController {
  private rng: () => number;
  private nextBlinkAt: number;
  private blinkStart = -10;
  private blinkLen = 0.2;
  private pendingDouble = false;
  private nextGlanceAt: number;
  private glance = { x: 0, y: 0 };
  private target: { x: number; y: number } | null = null;
  /** counters for tests and the Studio */
  blinks = 0;
  glances = 0;

  constructor(seed = 1, startAt = 0) {
    this.rng = makeRng(seed);
    this.nextBlinkAt = startAt + 1.2 + this.rng() * 2.5;
    this.nextGlanceAt = startAt + 0.8 + this.rng() * 1.5;
  }

  /** Where the eyes should look (−1 … 1), or null to look around by themselves. */
  setTarget(t: { x: number; y: number } | null): void {
    this.target = t ? { x: clamp(t.x, -1, 1), y: clamp(t.y, -1, 1) } : null;
  }

  /** A blink right now (used for «blink on greeting», the Studio, tests). */
  blinkNow(now: number): void {
    this.blinkStart = now;
    this.blinkLen = 0.2;
    this.blinks++;
  }

  /** Advances the schedule; `now` is on the continuous clock in seconds. */
  update(now: number, o: FacialOptions): void {
    if (o.motion <= 0) return;
    if (!o.eyesClosed && now >= this.nextBlinkAt) {
      this.blinkNow(now);
      if (!this.pendingDouble && this.rng() < 0.18) {
        this.pendingDouble = true;
        this.nextBlinkAt = now + 0.32;
      } else {
        this.pendingDouble = false;
        this.nextBlinkAt = now + 2.2 + this.rng() * 3.6;
      }
    }
    if (now >= this.nextGlanceAt) {
      this.glances++;
      const big = this.rng() < 0.3;
      this.glance = { x: (this.rng() * 2 - 1) * (big ? 0.4 : 0.14), y: (this.rng() * 2 - 1) * (big ? 0.2 : 0.07) };
      this.nextGlanceAt = now + 0.9 + this.rng() * 2.6;
    }
  }

  /** 0..1 eyelid closure to ADD on top of the expression (a triangle: quick close, slightly slower open). */
  blink(now: number, o: FacialOptions): number {
    if (o.motion <= 0 || o.eyesClosed) return 0;
    const x = (now - this.blinkStart) / this.blinkLen;
    if (x <= 0 || x >= 1) return 0;
    return x < 0.4 ? x / 0.4 : 1 - (x - 0.4) / 0.6;
  }

  /** Gaze to add to the expression's own gaze: following the target, plus small glances. */
  gaze(o: FacialOptions): { x: number; y: number } {
    const g = o.motion > 0 ? this.glance : { x: 0, y: 0 };
    if (this.target) return { x: this.target.x * 0.85 + g.x * 0.25, y: this.target.y * 0.6 + g.y * 0.25 };
    return g;
  }

  get hasTarget(): boolean {
    return this.target !== null;
  }
}
