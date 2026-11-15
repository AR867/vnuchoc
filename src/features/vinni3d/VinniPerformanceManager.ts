/**
 * Decides how heavy Vinni is allowed to be, and watches whether the device keeps up.
 *
 *  - `planVinni(env, settings)`: pure function → how to draw (real 3D tier high / medium / low, or the flat Vinni),
 *    the frame-rate cap, the pixel-ratio cap, the effect settings. It builds on the existing `planRendering`, so
 *    the old fallback reasons (no WebGL, data saver, very little memory) are unchanged.
 *  - `FrameGovernor`: counts how fast frames really come; when a device is clearly too slow it steps ONE tier down
 *    (high → medium → low → flat Vinni) and never goes back up in the same session, so it cannot flip-flop.
 *  - `targetFps`: while nothing is going on (quiet breathing) the loop slows down — no constant high GPU load.
 *
 * No DOM, no three.js: every rule is tested without a browser.
 */
import { planRendering } from '../../vinnie3d/capability.ts';
import type { EnvSnapshot } from '../../vinnie3d/types.ts';
import { DEFAULT_EFFECT_SETTINGS, type EffectSettings, type EffectTier } from './VinniEffectSystem.ts';

export type VinniQualityChoice = 'auto' | 'high' | 'medium' | 'low';

/** The part of the application settings Vinni cares about. */
export interface VinniSettingsInput {
  /** «turn Vinni 3D on» (default on) */
  vinni3d?: boolean;
  /** «use the lightweight Vinni» = the flat illustration */
  vinniLite?: boolean;
  vinniQuality?: VinniQualityChoice;
  vinniEffects?: boolean;
  vinniReduceParticles?: boolean;
  /** Vinni-only «reduce movement» */
  vinniReduceMovement?: boolean;
  /** the application-wide «reduce motion» */
  reduceMotion?: boolean;
  vinniWelcomeAnimation?: boolean;
  vinniInteractive?: boolean;
  vinniIntensity?: 'calm' | 'normal';
  /** «Мне удобно» / simplified mode: calmer, fewer particles */
  seniorMode?: boolean;
}

export interface VinniPlan {
  mode: 'webgl' | 'fallback';
  tier: EffectTier;
  /** the old two-step label that tests and old code know */
  quality: 'high' | 'low';
  /** frame-rate cap while something is happening (0 = no continuous loop) */
  fps: number;
  dprMax: number;
  animated: boolean;
  reason: string;
  effects: EffectSettings;
  /** movement amount for the animation engine */
  intensity: number;
  welcome: boolean;
  interactive: boolean;
}

export const TIER_FPS: Readonly<Record<EffectTier, { active: number; idle: number }>> = {
  high: { active: 45, idle: 30 },
  medium: { active: 30, idle: 24 },
  low: { active: 24, idle: 20 },
};
export const TIER_DPR: Readonly<Record<EffectTier, number>> = { high: 2, medium: 1.5, low: 1 };
export const TIER_ORDER: readonly EffectTier[] = ['high', 'medium', 'low'];

/** The tier a device gets by itself. */
export function autoTier(env: Pick<EnvSnapshot, 'hardwareConcurrency' | 'deviceMemory'>): EffectTier {
  if (env.deviceMemory !== undefined && env.deviceMemory <= 2) return 'low';
  if (env.hardwareConcurrency !== undefined && env.hardwareConcurrency <= 4) return 'medium';
  return 'high';
}

export function planVinni(env: EnvSnapshot, s: VinniSettingsInput): VinniPlan {
  const reduceMotionSetting = !!(s.reduceMotion || s.vinniReduceMovement);
  const base = planRendering(env, { reduceMotionSetting });
  const animated = base.animated;
  const seniorMode = !!s.seniorMode;
  const choice = s.vinniQuality && s.vinniQuality !== 'auto' ? s.vinniQuality : null;
  const tier: EffectTier = choice ?? autoTier(env);
  const effects: EffectSettings = {
    ...DEFAULT_EFFECT_SETTINGS,
    tier,
    enabled: s.vinniEffects !== false,
    reduceParticles: !!s.vinniReduceParticles || seniorMode,
    reducedMotion: !animated,
  };
  const common = {
    tier,
    quality: (tier === 'high' ? 'high' : 'low') as 'high' | 'low',
    animated,
    effects,
    intensity: s.vinniIntensity === 'calm' || seniorMode ? 0.7 : 1,
    welcome: s.vinniWelcomeAnimation !== false && animated,
    interactive: s.vinniInteractive !== false,
  };
  const fallback = (reason: string): VinniPlan => ({ ...common, mode: 'fallback', quality: 'low', fps: 0, dprMax: 1, reason });

  if (s.vinni3d === false) return fallback('disabled-by-user');
  if (s.vinniLite) return fallback('lite-by-user');
  if (base.mode === 'fallback') return fallback(base.reason);
  return {
    ...common,
    mode: 'webgl',
    fps: animated ? TIER_FPS[tier].active : 0,
    dprMax: TIER_DPR[tier],
    reason: choice ? `webgl-${tier}-tier-chosen` : tier === 'high' ? 'webgl-high-tier' : 'webgl-low-tier',
  };
}

/** The frame-rate cap for the moment: quieter when nothing is going on. */
export function targetFps(plan: Pick<VinniPlan, 'tier' | 'fps'>, busy: boolean): number {
  if (plan.fps <= 0) return 0;
  const t = TIER_FPS[plan.tier];
  return Math.min(plan.fps, busy ? t.active : t.idle);
}

// ------------------------------------------------------------------------------------------------ adaptive downgrade

export type GovernorAction = null | { type: 'downgrade'; from: EffectTier; to: EffectTier } | { type: 'fallback'; from: EffectTier };

export interface GovernorOptions {
  /** frames per judgement window */
  windowFrames?: number;
  /** the device is «slow» when frames come at less than 1/slowFactor of the target rate */
  slowFactor?: number;
  /** consecutive slow windows before stepping down */
  strikes?: number;
  /** pause after a step down before judging again (ms) */
  cooldownMs?: number;
}

export class FrameGovernor {
  private _tier: EffectTier;
  private targetMs: number;
  private o: Required<GovernorOptions>;
  private sum = 0;
  private n = 0;
  private slowWindows = 0;
  private quietUntil = 0;
  private gone = false;
  readonly stats = { windows: 0, slowWindows: 0, downgrades: 0, ignored: 0 };

  constructor(tier: EffectTier, targetFps: number, opts: GovernorOptions = {}) {
    this._tier = tier;
    this.targetMs = 1000 / Math.max(1, targetFps);
    this.o = { windowFrames: 90, slowFactor: 1.6, strikes: 2, cooldownMs: 4000, ...opts };
  }

  get tier(): EffectTier {
    return this._tier;
  }
  get gaveUp(): boolean {
    return this.gone;
  }

  /** The frame-rate cap changed (busy ↔ quiet): start counting afresh against the new target. */
  setTargetFps(fps: number): void {
    this.targetMs = 1000 / Math.max(1, fps);
    this.sum = 0;
    this.n = 0;
  }

  /** Call with the time between two DRAWN frames (ms). */
  record(intervalMs: number, nowMs: number): GovernorAction {
    if (this.gone || nowMs < this.quietUntil) return null;
    // a long gap is the tab being hidden or the page scrolled away, not a slow device
    if (!(intervalMs > 0) || intervalMs > 600) {
      this.stats.ignored++;
      this.sum = 0;
      this.n = 0;
      return null;
    }
    this.sum += intervalMs;
    this.n++;
    if (this.n < this.o.windowFrames) return null;
    const avg = this.sum / this.n;
    this.sum = 0;
    this.n = 0;
    this.stats.windows++;
    if (avg <= this.targetMs * this.o.slowFactor) {
      this.slowWindows = 0;
      return null;
    }
    this.stats.slowWindows++;
    if (++this.slowWindows < this.o.strikes) return null;
    this.slowWindows = 0;
    this.quietUntil = nowMs + this.o.cooldownMs;
    const from = this._tier;
    const next = TIER_ORDER[TIER_ORDER.indexOf(from) + 1];
    this.stats.downgrades++;
    if (!next) {
      this.gone = true;
      return { type: 'fallback', from };
    }
    this._tier = next;
    return { type: 'downgrade', from, to: next };
  }
}

/** Counters of what the scene holds on the GPU, for the Studio and for leak tests. */
export interface ResourceSnapshot {
  geometries: number;
  textures: number;
  programs: number;
  drawCalls: number;
  triangles: number;
  particlesAlive: number;
}

/** True when a snapshot looks like a leak compared with the first one (more than `slack` extra objects). */
export function looksLeaky(first: ResourceSnapshot, now: ResourceSnapshot, slack = 6): boolean {
  return now.geometries > first.geometries + slack || now.textures > first.textures + slack || now.programs > first.programs + slack;
}
