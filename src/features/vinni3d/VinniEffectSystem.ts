/**
 * Vinni's visual effects as pure logic: which effects are alive, the particles they emit, their budgets and their
 * pulses. No three.js here — `VinniEffectRenderer` copies the numbers into GPU buffers — so every rule (budgets per
 * quality tier, «reduce particles», «reduced motion», no flashing) is testable in Node.
 *
 * Soft by design (an application for older people): every pulse is slower than 1.5 per second, nothing flashes,
 * nothing covers the screen, and effects are drawn with plain alpha blending in soft blues.
 */
import type { EffectKind, EffectRequest } from './VinniAnimationTypes.ts';
import { clamp, clamp01, ease, makeRng } from './VinniMath.ts';

export type EffectTier = 'high' | 'medium' | 'low';

export interface EffectSettings {
  /** «turn effects off» */
  enabled: boolean;
  /** «reduce particles»: far fewer */
  reduceParticles: boolean;
  /** «reduce motion»: no moving particles, no pulses; only still soft light */
  reducedMotion: boolean;
  tier: EffectTier;
}

export const DEFAULT_EFFECT_SETTINGS: EffectSettings = { enabled: true, reduceParticles: false, reducedMotion: false, tier: 'high' };

export const TIER_BUDGET: Readonly<Record<EffectTier, { particles: number; rings: number; concurrent: number; shield: boolean }>> = {
  high: { particles: 120, rings: 3, concurrent: 6, shield: true },
  medium: { particles: 60, rings: 2, concurrent: 5, shield: true },
  low: { particles: 20, rings: 1, concurrent: 3, shield: false },
};

/** Particles are never allowed to pulse or twinkle faster than this (Hz): no flashing. */
export const MAX_PULSE_HZ = 1.5;
/** Largest change per second of the soft light, the dome and the glow (alpha units): a gentle fade, never a flash. */
export const MAX_LIGHT_CHANGE_PER_S = 1.0;
const approach = (cur: number, target: number, step: number): number => (target > cur ? Math.min(target, cur + step) : Math.max(target, cur - step));
const REDUCED_PARTICLE_SHARE = 0.35;

/** Shape ids the particle shader draws. */
export const SHAPE = { dot: 0, heart: 1, star: 2, sparkle: 3, square: 4, note: 5, zed: 6 } as const;

export interface RingState {
  x: number;
  y: number;
  z: number;
  /** radius in model units */
  r: number;
  alpha: number;
  color: number;
  plane: 'floor' | 'front';
}

export interface EffectContext {
  /** world position of a named part of the model (hand, head…); a fallback table is used when absent */
  anchor?: (name: string) => { x: number; y: number; z: number } | undefined;
  /** where the pointing effect should aim, −1…1 across the screen */
  aim?: { x: number; y: number };
}

export const PALETTE = {
  brand: 0x2f86f6,
  sky: 0x7dd3fc,
  light: 0xbfe9ff,
  white: 0xffffff,
  cyan: 0x67e8f9,
  pink: 0xffa8cc,
  sun: 0xffe08a,
  mint: 0xa7f3d0,
  amber: 0xffc766,
  navy: 0x1d3f8f,
} as const;

const FALLBACK_ANCHORS: Record<string, { x: number; y: number; z: number }> = {
  Head: { x: 0, y: 1.96, z: 0.1 },
  Chest: { x: 0, y: 1.15, z: 0.4 },
  Hand_R: { x: -0.85, y: 1.7, z: 0.2 },
  Hand_L: { x: 0.85, y: 1.7, z: 0.2 },
  Feet: { x: 0, y: 0.03, z: 0.05 },
};

export const hexToRgb = (hex: number): [number, number, number] => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/** Reads «#rrggbb» (the registry's colours); anything else gives the brand sky blue. Mixed with sky so it stays soft. */
export function softColor(css: string | undefined, mix = 0.5): number {
  if (!css || !/^#[0-9a-fA-F]{6}$/.test(css)) return PALETTE.sky;
  const c = parseInt(css.slice(1), 16);
  const s = PALETTE.sky;
  const ch = (shift: number) => Math.round(((c >> shift) & 255) * (1 - mix) + ((s >> shift) & 255) * mix);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

interface Active {
  id: number;
  req: EffectRequest;
  startedAt: number;
  endsAt: number;
  stoppedAt: number | null;
  acc: number;
  color: number;
}

interface Recipe {
  fadeIn: number;
  fadeOut: number;
  /** seconds; used when the request gives none (0 = until stopped) */
  duration: number;
  /** soft light behind the character, 0..1 */
  aura?: number;
  shield?: number;
  holo?: number;
  /** adds to the glow of the model */
  glow?: number;
  /** emitter and rings */
  tick?: (s: EffectSystem, e: Active, dt: number, env: number, ctx: EffectContext) => void;
}

export interface ParticleBuffers {
  pos: Float32Array;
  col: Float32Array;
  size: Float32Array;
  alpha: Float32Array;
  shape: Float32Array;
  count: number;
}

export interface EffectStats {
  spawned: number;
  dropped: number;
  active: number;
  alive: number;
  evicted: number;
}

interface SpawnSpec {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  life: number;
  size: number;
  color: number;
  shape: number;
  gy?: number;
  drag?: number;
  /** twinkle rate (Hz); clamped to the flashing limit */
  twinkle?: number;
}

export class EffectSystem {
  settings: EffectSettings;
  private rng = makeRng(77);
  private t = 0;
  private nextId = 1;
  private effects: Active[] = [];
  readonly cap: number;
  // particle pool (struct of arrays)
  private P: { x: Float32Array; y: Float32Array; z: Float32Array; vx: Float32Array; vy: Float32Array; vz: Float32Array; age: Float32Array; life: Float32Array; size: Float32Array; col: Float32Array; shape: Float32Array; gy: Float32Array; drag: Float32Array; tw: Float32Array };
  readonly buffers: ParticleBuffers;
  // outputs of the last update
  aura = { alpha: 0, color: PALETTE.sky as number };
  shield = 0;
  holo = { alpha: 0, angle: 0 };
  glowBoost = 0;
  rings: RingState[] = [];
  readonly stats: EffectStats = { spawned: 0, dropped: 0, active: 0, alive: 0, evicted: 0 };

  constructor(settings: Partial<EffectSettings> = {}) {
    this.settings = { ...DEFAULT_EFFECT_SETTINGS, ...settings };
    this.cap = TIER_BUDGET[this.settings.tier].particles;
    const n = this.cap;
    const f = (k = 1) => new Float32Array(n * k);
    this.P = { x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(), age: f(), life: f(), size: f(), col: f(3), shape: f(), gy: f(), drag: f(), tw: f() };
    this.P.age.fill(1);
    this.P.life.fill(1); // age >= life: every slot is free
    this.buffers = { pos: f(3), col: f(3), size: f(), alpha: f(), shape: f(), count: n };
  }

  /** Particle allowance right now (settings can shrink it below the tier's pool). */
  get particleAllowance(): number {
    if (!this.settings.enabled || this.settings.reducedMotion) return 0;
    return Math.max(0, Math.floor(this.cap * (this.settings.reduceParticles ? REDUCED_PARTICLE_SHARE : 1)));
  }
  /** Multiplier for emission rates. */
  get rateScale(): number {
    return this.settings.reduceParticles ? REDUCED_PARTICLE_SHARE : 1;
  }

  configure(s: Partial<EffectSettings>): void {
    const was = this.settings.enabled;
    this.settings = { ...this.settings, ...s, tier: this.settings.tier }; // the tier fixes the pool size at creation
    if (!this.settings.enabled && was) this.clear();
  }

  /** Starts (or restarts) an effect. Returns false when effects are off. */
  request(req: EffectRequest): boolean {
    if (!this.settings.enabled) return false;
    const recipe = RECIPES[req.kind];
    if (!recipe) return false;
    // the same owner asking for the same kind again restarts it instead of stacking
    this.effects = this.effects.filter((e) => !(e.req.kind === req.kind && e.req.owner === req.owner));
    const dur = (req.durationMs ?? recipe.duration * 1000) / 1000;
    this.effects.push({
      id: this.nextId++,
      req: { ...req, strength: clamp01(req.strength) },
      startedAt: this.t,
      endsAt: dur > 0 ? this.t + dur : Number.POSITIVE_INFINITY,
      stoppedAt: null,
      acc: 0,
      color: req.color ? softColor(req.color, 0.5) : PALETTE.sky,
    });
    this.enforceConcurrency();
    return true;
  }

  private enforceConcurrency(): void {
    const max = TIER_BUDGET[this.settings.tier].concurrent;
    while (this.effects.length > max) {
      let worst = 0;
      for (let i = 1; i < this.effects.length; i++) {
        const a = this.effects[i];
        const b = this.effects[worst];
        if (a.req.strength < b.req.strength || (a.req.strength === b.req.strength && a.startedAt < b.startedAt)) worst = i;
      }
      this.effects.splice(worst, 1);
      this.stats.evicted++;
    }
  }

  /** Lets every effect of this owner fade out. */
  stop(owner: string): void {
    for (const e of this.effects) if (e.req.owner === owner && e.stoppedAt === null) e.stoppedAt = this.t;
  }

  clear(): void {
    this.effects = [];
    this.P.age.fill(1);
    this.P.life.fill(1);
    this.rings = [];
    this.aura.alpha = 0;
    this.shield = 0;
    this.holo.alpha = 0;
    this.glowBoost = 0;
  }

  get active(): ReadonlyArray<{ kind: EffectKind; owner?: string; strength: number }> {
    return this.effects.map((e) => ({ kind: e.req.kind, owner: e.req.owner, strength: e.req.strength }));
  }

  /** Emits one particle; false when the pool (or the allowance) is full. */
  spawn(s: SpawnSpec): boolean {
    let alive = 0;
    let slot = -1;
    const P = this.P;
    for (let i = 0; i < this.cap; i++) {
      if (P.age[i] < P.life[i]) alive++;
      else if (slot < 0) slot = i;
    }
    if (slot < 0 || alive >= this.particleAllowance) {
      this.stats.dropped++;
      return false;
    }
    P.x[slot] = s.x;
    P.y[slot] = s.y;
    P.z[slot] = s.z;
    P.vx[slot] = s.vx ?? 0;
    P.vy[slot] = s.vy ?? 0;
    P.vz[slot] = s.vz ?? 0;
    P.age[slot] = 0;
    P.life[slot] = s.life;
    P.size[slot] = s.size;
    const [r, g, b] = hexToRgb(s.color);
    P.col[slot * 3] = r;
    P.col[slot * 3 + 1] = g;
    P.col[slot * 3 + 2] = b;
    P.shape[slot] = s.shape;
    P.gy[slot] = s.gy ?? 0;
    P.drag[slot] = s.drag ?? 0;
    P.tw[slot] = Math.min(MAX_PULSE_HZ, s.twinkle ?? 0);
    this.stats.spawned++;
    return true;
  }

  rand(): number {
    return this.rng();
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.rng();
  }
  addRing(r: RingState): void {
    if (this.rings.length < TIER_BUDGET[this.settings.tier].rings) this.rings.push(r);
  }
  anchor(ctx: EffectContext, name: string) {
    return ctx.anchor?.(name) ?? FALLBACK_ANCHORS[name] ?? FALLBACK_ANCHORS.Chest;
  }
  get clock(): number {
    return this.t;
  }

  /** Advances everything by `dt` seconds and refreshes the output buffers. */
  update(dtRaw: number, ctx: EffectContext = {}): void {
    const dt = clamp(dtRaw, 0, 0.1);
    this.t += dt;
    this.rings = [];
    let aura = 0;
    let auraColor = PALETTE.sky as number;
    let shield = 0;
    let holo = 0;
    let glow = 0;
    const still = this.settings.reducedMotion;
    // effects
    this.effects = this.effects.filter((e) => {
      const stopAt = e.stoppedAt;
      const r = RECIPES[e.req.kind];
      const end = stopAt !== null ? Math.min(e.endsAt, stopAt + r.fadeOut) : e.endsAt;
      return this.t < end + 0.001;
    });
    for (const e of this.effects) {
      const r = RECIPES[e.req.kind];
      const age = this.t - e.startedAt;
      const stopAt = e.stoppedAt ?? Number.POSITIVE_INFINITY;
      const inK = r.fadeIn > 0 ? ease(0, r.fadeIn, age) : 1;
      const outStart = Math.min(e.endsAt - r.fadeOut, stopAt);
      const outK = Number.isFinite(outStart) ? 1 - ease(outStart, outStart + r.fadeOut, this.t) : 1;
      const env = inK * outK;
      const k = env * e.req.strength;
      if (r.aura) {
        aura += r.aura * k;
        auraColor = e.color;
      }
      if (r.shield && TIER_BUDGET[this.settings.tier].shield) shield += r.shield * k;
      if (r.holo) holo += r.holo * k;
      if (r.glow) glow += r.glow * k;
      if (!still && r.tick && this.settings.enabled) r.tick(this, e, dt, env, ctx);
      if (still && r.tick) r.tick(this, e, 0, env, ctx); // only rings/halos that are drawn as a still glow
    }
    // Whatever the recipes ask for, a light output can only move at a limited speed: no flashing, ever.
    const lim = MAX_LIGHT_CHANGE_PER_S * dt;
    this.aura.alpha = approach(this.aura.alpha, Math.min(0.55, aura), lim);
    this.aura.color = auraColor;
    this.shield = approach(this.shield, Math.min(0.6, shield), lim);
    this.holo.alpha = approach(this.holo.alpha, Math.min(0.7, holo), lim);
    this.holo.angle = still ? 0 : this.t * 0.6;
    this.glowBoost = approach(this.glowBoost, Math.min(0.4, glow), lim);
    this.stats.active = this.effects.length;
    this.stepParticles(dt);
  }

  private stepParticles(dt: number): void {
    const P = this.P;
    const B = this.buffers;
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      if (P.age[i] >= P.life[i]) {
        B.alpha[i] = 0;
        continue;
      }
      P.age[i] += dt;
      if (P.age[i] >= P.life[i]) {
        B.alpha[i] = 0;
        continue;
      }
      alive++;
      P.vy[i] += P.gy[i] * dt;
      const d = Math.max(0, 1 - P.drag[i] * dt);
      P.vx[i] *= d;
      P.vy[i] *= d;
      P.vz[i] *= d;
      P.x[i] += P.vx[i] * dt;
      P.y[i] += P.vy[i] * dt;
      P.z[i] += P.vz[i] * dt;
      const u = P.age[i] / P.life[i];
      let a = ease(0, 0.18, u) * (1 - ease(0.62, 1, u));
      if (P.tw[i] > 0) a *= 0.7 + 0.3 * Math.sin(this.t * Math.PI * 2 * P.tw[i] + i * 1.7);
      B.pos[i * 3] = P.x[i];
      B.pos[i * 3 + 1] = P.y[i];
      B.pos[i * 3 + 2] = P.z[i];
      B.col[i * 3] = P.col[i * 3];
      B.col[i * 3 + 1] = P.col[i * 3 + 1];
      B.col[i * 3 + 2] = P.col[i * 3 + 2];
      B.size[i] = P.size[i] * (0.75 + 0.25 * Math.min(1, u * 4));
      B.alpha[i] = a * 0.9;
      B.shape[i] = P.shape[i];
    }
    this.stats.alive = alive;
  }
}

// ------------------------------------------------------------------------------------------------ recipes

const TAU = Math.PI * 2;
/** pulse 0..1 at `hz` (clamped to the flashing limit) */
export const pulse = (t: number, hz: number): number => 0.5 + 0.5 * Math.sin(t * TAU * Math.min(hz, MAX_PULSE_HZ));

/** emit at a rate (per second), scaled by strength and the «reduce particles» setting */
function emit(s: EffectSystem, e: Active, dt: number, perSecond: number, env: number, make: () => SpawnSpec): void {
  e.acc += dt * perSecond * s.rateScale * (0.4 + 0.6 * e.req.strength) * env;
  while (e.acc >= 1) {
    e.acc -= 1;
    s.spawn(make());
  }
}

/** position inside a repeating cycle (0..1); a fixed mid-point in «reduced motion», so rings stay still */
const phase = (s: EffectSystem, e: Active, period: number): number => (s.settings.reducedMotion ? 0.3 : ((s.clock - e.startedAt) % period) / period);

/** alpha of a ring over one cycle: a soft start, a hold, then it fades as it grows */
const ringFade = (k: number, from: number): number => ease(0, 0.15, k) * (1 - ease(from, 1, k));

const around = (s: EffectSystem, cx: number, cy: number, cz: number, rx: number, ry: number) => ({
  x: cx + s.range(-rx, rx),
  y: cy + s.range(-ry, ry),
  z: cz + s.range(-0.2, 0.3),
});

const RECIPES: Record<EffectKind, Recipe> = {
  aura: { fadeIn: 0.7, fadeOut: 0.9, duration: 0, aura: 0.55 },
  ring: {
    fadeIn: 0.2, fadeOut: 0.5, duration: 0, aura: 0.15,
    tick: (s, e, _dt, env) => {
      const k = phase(s, e, 1.4);
      s.addRing({ x: 0, y: 0.03, z: 0.05, r: 0.6 + k * 1.5, alpha: ringFade(k, 0.4) * 0.55 * env * e.req.strength, color: e.color, plane: 'floor' });
    },
  },
  particles: {
    fadeIn: 0.4, fadeOut: 0.8, duration: 0,
    tick: (s, e, dt, env) => emit(s, e, dt, 7, env, () => ({ ...around(s, 0, 1.3, 0, 0.9, 0.9), vy: s.range(0.08, 0.22), life: s.range(2, 3.2), size: s.range(0.05, 0.09), color: PALETTE.light, shape: SHAPE.dot, twinkle: 0.5 })),
  },
  glowPulse: { fadeIn: 0.3, fadeOut: 0.6, duration: 2.4, aura: 0.3, glow: 0.3 },
  sparkles: {
    fadeIn: 0.3, fadeOut: 0.7, duration: 3,
    tick: (s, e, dt, env) => emit(s, e, dt, 9, env, () => ({ ...around(s, 0, 1.5, 0, 0.85, 1.0), vy: s.range(0.05, 0.25), life: s.range(0.9, 1.6), size: s.range(0.09, 0.16), color: s.rand() < 0.5 ? PALETTE.white : PALETTE.sky, shape: s.rand() < 0.5 ? SHAPE.sparkle : SHAPE.star, twinkle: 1.1 })),
  },
  trails: {
    fadeIn: 0.1, fadeOut: 0.4, duration: 1.8,
    tick: (s, e, dt, env, ctx) => {
      const aim = ctx.aim ?? { x: 0.5, y: 0.2 };
      const hand = s.anchor(ctx, aim.x >= 0 ? 'Hand_L' : 'Hand_R');
      emit(s, e, dt, 26, env, () => ({ x: hand.x, y: hand.y, z: hand.z, vx: aim.x * 1.8 + s.range(-0.1, 0.1), vy: aim.y * 1.2 + s.range(-0.1, 0.1), vz: 0.3, life: s.range(0.6, 0.9), size: s.range(0.12, 0.2), color: PALETTE.cyan, shape: SHAPE.dot, drag: 1.2 }));
    },
  },
  burst: {
    fadeIn: 0.05, fadeOut: 0.3, duration: 0.8, aura: 0.25,
    tick: (s, e, _dt, env, ctx) => {
      const c = s.anchor(ctx, 'Chest');
      if (e.acc === 0) {
        e.acc = -1; // the particles fly once
        const n = Math.round(14 * s.rateScale + 4);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          s.spawn({ x: c.x, y: c.y + 0.3, z: c.z, vx: Math.cos(a) * 1.4, vy: Math.sin(a) * 1.4, vz: 0.2, life: 0.8, size: 0.1, color: PALETTE.sky, shape: SHAPE.dot, drag: 2.2 });
        }
      }
      const k = s.settings.reducedMotion ? 0.3 : clamp01((s.clock - e.startedAt) / 0.8);
      s.addRing({ x: c.x, y: c.y + 0.3, z: c.z, r: 0.3 + k * 1.1, alpha: (1 - k) * 0.5 * env * e.req.strength, color: e.color, plane: 'front' });
    },
  },
  holo: {
    fadeIn: 0.6, fadeOut: 0.8, duration: 0, holo: 0.8,
    tick: (s, e, dt, env) => emit(s, e, dt, 3.5, env, () => ({ ...around(s, 0, 1.6, 0.3, 0.8, 0.7), vy: s.range(0.12, 0.3), life: s.range(1.4, 2.2), size: s.range(0.05, 0.08), color: PALETTE.cyan, shape: SHAPE.square, twinkle: 0.8 })),
  },
  bloom: { fadeIn: 0.9, fadeOut: 1.2, duration: 3.6, aura: 0.65, glow: 0.2 },
  appear: {
    fadeIn: 0.25, fadeOut: 0.9, duration: 2.6, aura: 0.9, glow: 0.35,
    tick: (s, e, dt, env, ctx) => {
      const k = phase(s, e, 1.2);
      s.addRing({ x: 0, y: 0.03, z: 0.05, r: 0.3 + k * 1.6, alpha: ringFade(k, 0.3) * 0.5 * env * e.req.strength, color: PALETTE.sky, plane: 'floor' });
      const f = s.anchor(ctx, 'Feet');
      const n = dt * 34 * s.rateScale * env;
      for (let i = 0; i < n; i++) {
        const a = s.rand() * TAU;
        const rad = s.range(0.3, 0.9);
        s.spawn({ x: f.x + Math.cos(a) * rad, y: f.y, z: f.z + Math.sin(a) * rad, vx: -Math.cos(a) * 0.25, vz: -Math.sin(a) * 0.25, vy: s.range(0.6, 1.2), life: s.range(1.1, 1.8), size: s.range(0.08, 0.15), color: s.rand() < 0.5 ? PALETTE.white : PALETTE.sky, shape: s.rand() < 0.4 ? SHAPE.sparkle : SHAPE.dot, twinkle: 1 });
      }
    },
  },
  teleport: {
    fadeIn: 0.15, fadeOut: 0.5, duration: 1.4, aura: 0.5,
    tick: (s, e, _dt, env) => {
      const k = s.settings.reducedMotion ? 0.3 : clamp01((s.clock - e.startedAt) / 1.2);
      s.addRing({ x: 0, y: 0.9, z: 0.05, r: 1.7 * (1 - k) + 0.15, alpha: (1 - k) * 0.5 * env * e.req.strength, color: e.color, plane: 'floor' });
    },
  },
  confetti: {
    fadeIn: 0.1, fadeOut: 0.9, duration: 2.8, aura: 0.2,
    tick: (s, e, dt, env) => {
      const colors = [PALETTE.brand, PALETTE.sky, PALETTE.white, PALETTE.sun, PALETTE.pink, PALETTE.mint];
      emit(s, e, dt, 38, env, () => ({ x: s.range(-1.1, 1.1), y: s.range(2.45, 2.85), z: s.range(-0.2, 0.5), vx: s.range(-0.3, 0.3), vy: s.range(-0.2, 0.1), life: s.range(1.6, 2.4), size: s.range(0.09, 0.16), color: colors[Math.floor(s.rand() * colors.length)], shape: SHAPE.square, gy: -0.7, drag: 0.5, twinkle: 0.6 }));
    },
  },
  achievement: {
    fadeIn: 0.2, fadeOut: 0.8, duration: 2.2, aura: 0.3,
    tick: (s, e, dt, env, ctx) => {
      const c = s.anchor(ctx, 'Chest');
      emit(s, e, dt, 14, env, () => ({ x: c.x + s.range(-0.4, 0.4), y: c.y + 0.2, z: c.z + 0.1, vx: s.range(-0.3, 0.3), vy: s.range(0.5, 1.0), life: s.range(1.2, 1.8), size: s.range(0.14, 0.22), color: s.rand() < 0.5 ? PALETTE.sun : PALETTE.white, shape: SHAPE.star, drag: 0.3, twinkle: 1 }));
    },
  },
  hearts: {
    fadeIn: 0.4, fadeOut: 0.8, duration: 0,
    tick: (s, e, dt, env, ctx) => {
      const c = s.anchor(ctx, 'Chest');
      // hearts rise at the sides of the character, never over the face
      emit(s, e, dt, 2.8, env, () => ({ x: c.x + (s.rand() < 0.5 ? -1 : 1) * s.range(0.75, 1.05), y: c.y + 0.1, z: c.z + 0.2, vx: s.range(-0.08, 0.08), vy: s.range(0.25, 0.45), life: s.range(2, 2.8), size: s.range(0.14, 0.22), color: PALETTE.pink, shape: SHAPE.heart, drag: 0.1 }));
    },
  },
  warning: {
    fadeIn: 0.3, fadeOut: 0.7, duration: 0, aura: 0.2,
    tick: (s, e, _dt, env) => {
      // a slow soft amber pulse (under 1 Hz): a ring that grows and fades, then the next one
      const k = phase(s, e, 1.25);
      s.addRing({ x: 0, y: 1.3, z: 0.05, r: 0.8 + k * 0.9, alpha: ringFade(k, 0.2) * 0.5 * env * e.req.strength, color: PALETTE.amber, plane: 'front' });
    },
  },
  shield: { fadeIn: 0.5, fadeOut: 0.8, duration: 0, shield: 0.7 },
  wave: {
    fadeIn: 0.2, fadeOut: 0.5, duration: 2.2,
    tick: (s, e, dt, env, ctx) => {
      const h = s.anchor(ctx, 'Hand_R');
      emit(s, e, dt, 8, env, () => ({ x: h.x + s.range(-0.1, 0.1), y: h.y + s.range(0, 0.2), z: h.z + 0.1, vx: s.range(-0.5, 0.1), vy: s.range(0.1, 0.4), life: s.range(0.9, 1.3), size: s.range(0.08, 0.14), color: s.rand() < 0.5 ? PALETTE.pink : PALETTE.light, shape: s.rand() < 0.5 ? SHAPE.heart : SHAPE.sparkle, drag: 0.8, twinkle: 0.9 }));
      const k = phase(s, e, 0.9);
      s.addRing({ x: h.x, y: h.y + 0.1, z: h.z + 0.1, r: 0.15 + k * 0.4, alpha: ringFade(k, 0.3) * 0.4 * env * e.req.strength, color: PALETTE.sky, plane: 'front' });
    },
  },
  snow: {
    fadeIn: 0.5, fadeOut: 0.8, duration: 0,
    tick: (s, e, dt, env) => emit(s, e, dt, 9, env, () => ({ x: s.range(-1.3, 1.3), y: 3.2, z: s.range(-0.3, 0.6), vx: s.range(-0.05, 0.05), vy: s.range(-0.3, -0.15), life: s.range(2.6, 3.6), size: s.range(0.06, 0.1), color: PALETTE.white, shape: SHAPE.dot, twinkle: 0.4 })),
  },
  music: {
    fadeIn: 0.3, fadeOut: 0.7, duration: 0,
    tick: (s, e, dt, env, ctx) => {
      const h = s.anchor(ctx, 'Head');
      emit(s, e, dt, 2.2, env, () => ({ x: h.x + s.range(-0.8, 0.8), y: h.y + 0.3, z: h.z, vx: s.range(-0.1, 0.1), vy: s.range(0.3, 0.5), life: s.range(1.8, 2.4), size: s.range(0.16, 0.22), color: PALETTE.brand, shape: SHAPE.note, drag: 0.1 }));
    },
  },
  zzz: {
    fadeIn: 0.6, fadeOut: 0.9, duration: 0,
    tick: (s, e, dt, env, ctx) => {
      const h = s.anchor(ctx, 'Head');
      emit(s, e, dt, 0.7, env, () => ({ x: h.x + 0.5, y: h.y + 0.2, z: h.z + 0.2, vx: s.range(0.05, 0.15), vy: s.range(0.2, 0.3), life: s.range(2.4, 3.2), size: s.range(0.18, 0.26), color: PALETTE.navy, shape: SHAPE.zed, drag: 0.05 }));
    },
  },
};

export const EFFECT_KINDS = Object.keys(RECIPES) as EffectKind[];
