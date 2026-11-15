/**
 * The small unplanned movements that make an idle character look alive: shifting weight from one leg to the other,
 * tilting the head a little, a quick twitch of the antenna. They never repeat on a schedule: delays and amounts are
 * random (seeded in tests), and each shift eases in and out so there are no jumps.
 */
import type { VinniFrame } from './VinniAnimationTypes.ts';
import { ease, makeRng } from './VinniMath.ts';

type P = Partial<VinniFrame>;

const ZERO: Required<Pick<VinniFrame, 'bodyTilt' | 'hipSway' | 'headTilt' | 'headYaw' | 'legL' | 'legR' | 'shoulderL' | 'shoulderR'>> = {
  bodyTilt: 0, hipSway: 0, headTilt: 0, headYaw: 0, legL: 0, legR: 0, shoulderL: 0, shoulderR: 0,
};
type Posture = typeof ZERO;

export class Fidget {
  private rng: () => number;
  private from: Posture = { ...ZERO };
  private to: Posture = { ...ZERO };
  private shiftStart = -100;
  private shiftLen = 1.2;
  private nextShiftAt: number;
  private twitchStart = -100;
  private nextTwitchAt: number;
  /** counters for tests */
  shifts = 0;
  twitches = 0;

  constructor(seed = 7, startAt = 0) {
    this.rng = makeRng(seed);
    this.nextShiftAt = startAt + 4 + this.rng() * 5;
    this.nextTwitchAt = startAt + 7 + this.rng() * 10;
  }

  private current(now: number): Posture {
    const k = ease(0, 1, (now - this.shiftStart) / this.shiftLen);
    const out = {} as Posture;
    for (const key of Object.keys(ZERO) as Array<keyof Posture>) out[key] = this.from[key] + (this.to[key] - this.from[key]) * k;
    return out;
  }

  /** The offsets to ADD to the frame at `now` (continuous clock, seconds). Nothing at all when `motion` is 0. */
  update(now: number, motion: number): P {
    if (motion <= 0) return {};
    if (now >= this.nextShiftAt) {
      this.from = this.current(now);
      const r = () => (this.rng() * 2 - 1);
      const weightOnLeft = r() > 0;
      this.to = {
        bodyTilt: r() * 0.05,
        hipSway: r() * 0.03,
        headTilt: r() * 0.07,
        headYaw: r() * 0.12,
        legL: weightOnLeft ? 0 : 0.07,
        legR: weightOnLeft ? 0.07 : 0,
        shoulderL: r() * 0.05,
        shoulderR: r() * 0.05,
      };
      this.shiftStart = now;
      this.shiftLen = 1 + this.rng() * 0.8;
      this.nextShiftAt = now + 5 + this.rng() * 9;
      this.shifts++;
    }
    if (now >= this.nextTwitchAt) {
      this.twitchStart = now;
      this.nextTwitchAt = now + 9 + this.rng() * 16;
      this.twitches++;
    }
    const p = this.current(now);
    const tw = (now - this.twitchStart) / 0.5;
    const twitch = tw > 0 && tw < 1 ? Math.sin(tw * Math.PI) : 0;
    return { ...p, antenna: twitch * 0.6, headNod: twitch * 0.04 };
  }
}
