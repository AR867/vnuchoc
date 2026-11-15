/**
 * Connects the canonical registry of 100 emotions (src/utils/vinniEmotions100.ts) to the 3D character.
 *
 * For every registry entry `expressionFor(emotion)` composes ONE complete look from the fields the registry already has:
 *   eyeVariant + mouthVariant  → eyelids, brows, gaze, cheeks, mouth shape       (VinniFacialController recipes)
 *   baseState                  → posture of torso, arms, hands, legs, head        (BASE_RECIPES below)
 *   motionPattern              → the way the body moves while the emotion lasts   (MOTION_PATTERNS below)
 *   headTiltDeg / bodyFloatPx / arm angles → the entry's own small offsets, so neighbours with equal categories differ
 *   group, priority, particleSymbol, aura colours → glow level, effects
 *
 * `EmotionController` decides WHEN an emotion may be shown: priority, cooldown, a short queue, holding time, and a soft
 * cross-fade from the previous one. Pure logic on a clock passed in by the caller.
 */
import {
  resolveVinniEmotionForContext,
  VINNI_EMOTION_BY_CODE,
  VINNI_EMOTION_REGISTRY,
  type EmotionControllerContext,
  type VinniEmotionDefinition,
  type VinniEmotionGroup,
  type VinniMotionPattern,
} from '../../utils/vinniEmotions100.ts';
import type { VinniAnimationState } from '../../utils/vinniAnimationEngine.ts';
import type { ClipId, EffectKind, EffectRequest, VinniFrame } from './VinniAnimationTypes.ts';
import { faceFor } from './VinniFacialController.ts';
import { clamp, ease, sin } from './VinniMath.ts';

type P = Partial<VinniFrame>;
const rad = (deg: number) => (deg * Math.PI) / 180;

// ------------------------------------------------------------------------------------------------ posture per base state

/** Posture of the twenty base states of the registry (face channels are left to the eye/mouth recipes). */
export const BASE_RECIPES: Readonly<Record<VinniAnimationState, P>> = {
  idle: {},
  happy: { armLiftL: 0.25, armLiftR: 0.25, bob: 0.02 },
  excited: { armLiftL: 1.1, armLiftR: 1.1, elbowL: 0.6, elbowR: 0.6, bob: 0.05, glow: 1 },
  heart: { armFwdL: 0.9, armFwdR: 0.9, armLiftL: 0.35, armLiftR: 0.35, elbowL: 2.0, elbowR: 2.0, fingerL: 0.25, fingerR: 0.25, headTilt: 0.1 },
  greeting: { armLiftR: 0.5, armFwdR: 0.3, spineBend: 0.05 },
  wave: { spineBend: 0.03 },
  curious: { spineBend: 0.1, headTilt: 0.15, headYaw: 0.12 },
  surprised: { armLiftL: 0.65, armLiftR: 0.65, spineBend: -0.15, squash: 1.03, headNod: -0.1, bob: 0.06 },
  thinking: { armLiftR: 0.45, armFwdR: 1.25, elbowR: 2.15, fingerR: 0.65, wristR: 0.1, headYaw: -0.2, headNod: -0.05, bodyTilt: 0.03, spineBend: 0.05 },
  scan: { spineBend: 0.08, headNod: 0.04 },
  encouraging: { armLiftR: 1.3, armFwdR: 0.55, elbowR: 1.6, fingerR: 1, spineBend: 0.06 },
  sit: { crouch: 0.5, legL: 0.5, legR: 0.5, armLiftL: 0.15, armLiftR: 0.15 },
  listening: { headTilt: 0.12, spineBend: 0.09, armLiftR: 0.8, armFwdR: 1.0, elbowR: 2.2, fingerR: 0.1, antenna: 0.5 },
  celebration: { armLiftL: 2.4, armLiftR: 2.4, elbowL: 0.4, elbowR: 0.4, fingerL: 0, fingerR: 0, spineBend: -0.06 },
  dance: { armLiftL: 1.4, armLiftR: 0.9, hipSway: 0.05, bodyTilt: 0.08 },
  play: { armLiftL: 1.0, armLiftR: 0.4, bodyTilt: 0.1, headTilt: -0.12, legL: 0.25, kneeL: 0.3 },
  sleeping: { crouch: 0.3, headNod: 0.35, spineBend: 0.12, antenna: -0.4, glow: 0.3 },
  stand: { squash: 1.02, spineBend: -0.05, armLiftL: 0.12, armLiftR: 0.12, bob: 0.02 },
  jump: { bob: 0.2, kneeL: 0.5, kneeR: 0.5, armLiftL: 2.2, armLiftR: 2.2 },
  hologram_interaction: { armLiftR: 0.9, armFwdR: 1.2, elbowR: 0.25, pointR: 1, fingerR: 1, headYaw: -0.15 },
  // not used by the registry's 100 emotions, but part of the state list the old engine knows
  blink: {},
  look_around: { spineBend: 0.03 },
  speaking: { armFwdL: 0.3, armFwdR: 0.3, elbowL: 0.55, elbowR: 0.55, armLiftL: 0.22, armLiftR: 0.22 },
};

/** Gesture that is played ONCE when the emotion starts (on top of the sustained posture). */
export const BASE_GESTURE: Partial<Record<VinniAnimationState, ClipId>> = {
  wave: 'waving',
  greeting: 'waving',
  celebration: 'celebrating',
  dance: 'dancing',
};

// ------------------------------------------------------------------------------------------------ how the body moves

/** Deltas added every frame while an emotion lasts. `a` = movement amount (0 in reduced motion). */
export const MOTION_PATTERNS: Readonly<Record<VinniMotionPattern, (t: number, a: number) => P>> = {
  float_calm: (t, a) => ({ bob: sin(t * 1.1) * 0.05 * a, headTilt: sin(t * 0.5) * 0.03 * a }),
  joy_bounce: (t, a) => ({ bob: Math.abs(sin(t * 5)) * 0.09 * a, squash: -Math.abs(sin(t * 5)) * 0.02 * a, antenna: sin(t * 7) * 0.2 * a }),
  gentle_nod: (t, a) => ({ headNod: sin(t * 2.2) * 0.12 * a, spineBend: sin(t * 2.2 - 0.4) * 0.03 * a }),
  curious_tilt: (t, a) => ({ headTilt: sin(t * 0.9) * 0.1 * a, headYaw: sin(t * 0.6) * 0.12 * a, lookX: sin(t * 0.8) * 0.2 * a }),
  warm_sway: (t, a) => ({ bodyTilt: sin(t * 1.4) * 0.08 * a, hipSway: sin(t * 1.4) * 0.03 * a, headTilt: -sin(t * 1.4) * 0.05 * a }),
  stretch_up: (t, a) => ({ armLiftL: 0.35 * (0.5 + 0.5 * sin(t * 0.9)) * a + 0.2, armLiftR: 0.35 * (0.5 + 0.5 * sin(t * 0.9)) * a + 0.2, spineBend: -0.12, squash: 0.02 + 0.02 * sin(t * 0.9) * a, headNod: -0.1 }),
  deep_breathe: (t, a) => ({ squash: sin(t * 0.9) * 0.04 * a, spineBend: sin(t * 0.9) * 0.025 * a, shoulderL: Math.max(0, sin(t * 0.9)) * 0.1 * a, shoulderR: Math.max(0, sin(t * 0.9)) * 0.1 * a }),
  attentive_lean: (t, a) => ({ spineBend: 0.12 + sin(t * 1.1) * 0.015 * a, headNod: 0.05, lookY: 0.08 }),
  celebrate_hop: (t, a) => ({ bob: Math.abs(sin(t * 6)) * 0.14 * a, kneeL: Math.abs(sin(t * 6)) * 0.3 * a, kneeR: Math.abs(sin(t * 6)) * 0.3 * a, armSwingL: sin(t * 8) * 0.2 * a, armSwingR: sin(t * 8 + Math.PI) * 0.2 * a }),
  wave_greeting: (t, a) => ({ armLiftR: 1.9 + 0.15 * a, elbowR: 1.0, armSwingR: sin(t * 9) * 0.35 * a, wristR: sin(t * 9) * 0.25 * a, headTilt: 0.06 }),
};

/** Extra motion that belongs to a base state (searching eyes, hopping in the air…). */
const BASE_MOTION: Partial<Record<VinniAnimationState, (t: number, a: number) => P>> = {
  scan: (t, a) => ({ lookX: sin(t * 1.6) * 0.7 * a, headYaw: sin(t * 1.6) * 0.25 * a }),
  look_around: (t, a) => ({ lookX: sin(t * 0.9) * 0.6 * a, headYaw: sin(t * 0.9) * 0.3 * a }),
  jump: (t, a) => ({ bob: Math.abs(sin(t * 4)) * 0.12 * a }),
  play: (t, a) => ({ armSwingL: sin(t * 4) * 0.25 * a, headTilt: sin(t * 2) * 0.05 * a }),
  dance: (t, a) => ({ hipSway: sin(t * 3) * 0.06 * a, armSwingL: sin(t * 3) * 0.3 * a, armSwingR: -sin(t * 3) * 0.3 * a }),
};

// ------------------------------------------------------------------------------------------------ effects

/** What the registry's particle symbol means for the effect controller. */
export const SYMBOL_EFFECT: Readonly<Record<string, EffectKind>> = {
  '✨': 'sparkles', '🌟': 'sparkles', '🌠': 'sparkles', '💡': 'holo', '🎖️': 'achievement', '🏅': 'achievement', '🏆': 'achievement', '👏': 'achievement', '✅': 'achievement',
  '💙': 'hearts', '💖': 'hearts', '💞': 'hearts', '🤍': 'hearts', '🤗': 'hearts', '👨‍👩‍👧': 'hearts', '🏡': 'hearts', '🌸': 'bloom',
  '😊': 'sparkles', '😉': 'sparkles', '🤝': 'wave', '🕊️': 'wave', '🙏': 'wave', '👋': 'wave', '🌿': 'aura', '🍃': 'aura',
  '🔍': 'holo', '📘': 'holo', '🤔': 'holo', '❓': 'holo', '💭': 'holo', '🎓': 'holo', '🎬': 'holo', '🎙️': 'holo', '🤖': 'holo', '📷': 'holo', '🧭': 'holo', '📌': 'holo', '🔧': 'holo', '💎': 'holo',
  '🎯': 'ring', '⏳': 'ring', '⏰': 'ring', '📞': 'ring', '💬': 'ring', '👂': 'ring', '👆': 'ring',
  '😮': 'burst', '🚀': 'trails', '💪': 'trails',
  '🛡️': 'shield', '🔒': 'shield', '🛟': 'shield',
  '⚠️': 'warning', '🚨': 'warning', '🛑': 'warning',
  '💤': 'zzz', '🌙': 'zzz', '🌌': 'zzz',
  '🌅': 'bloom', '☀️': 'bloom', '🌞': 'bloom', '🌆': 'bloom',
  '🎉': 'confetti', '🎊': 'confetti', '🎈': 'confetti', '🎂': 'confetti', '🎁': 'confetti', '🎄': 'snow', '🎶': 'music',
  '☕': 'aura', '🍵': 'aura', '🛋️': 'aura', '☁️': 'aura', '🌊': 'aura', '💧': 'aura', '🔋': 'glowPulse',
};

const GROUP_EFFECT: Readonly<Record<VinniEmotionGroup, EffectKind>> = {
  joy_warmth: 'sparkles',
  cognitive_focus: 'holo',
  empathy_care: 'hearts',
  motivation_play: 'confetti',
  rest_energy: 'aura',
  caution_calm: 'shield',
  patience_progress: 'ring',
  interactive_learning: 'ring',
  family_daily: 'hearts',
  support_adaptive: 'aura',
};

/** glow and cheek colour per group (the registry gives groups, the look follows the mood of the group) */
const GROUP_LOOK: Readonly<Record<VinniEmotionGroup, P>> = {
  joy_warmth: { glow: 0.85, blush: 0.7 },
  cognitive_focus: { glow: 0.7, blush: 0.35 },
  empathy_care: { glow: 0.6, blush: 0.8 },
  motivation_play: { glow: 0.95, blush: 0.75 },
  rest_energy: { glow: 0.35, blush: 0.5 },
  caution_calm: { glow: 0.9, blush: 0.15 },
  patience_progress: { glow: 0.6, blush: 0.45 },
  interactive_learning: { glow: 0.8, blush: 0.5 },
  family_daily: { glow: 0.75, blush: 0.8 },
  support_adaptive: { glow: 0.65, blush: 0.6 },
};

// ------------------------------------------------------------------------------------------------ one emotion → one look

export interface EmotionLook {
  code: number;
  /** face channels (eyes, brows, mouth, cheeks) */
  face: P;
  /** posture channels (torso, arms, hands, legs, head, glow) */
  body: P;
  /** sustained motion added every frame */
  motion: (t: number, amount: number) => P;
  /** gesture played once at the start */
  gesture: ClipId | null;
  effects: EffectRequest[];
  holdMs: number;
}

const HOLD_MS: Partial<Record<VinniEmotionGroup, number>> = { caution_calm: 7000, rest_energy: 9000 };
const DEFAULT_HOLD_MS = 5200;

const cache = new Map<number, EmotionLook>();

export function expressionFor(e: VinniEmotionDefinition): EmotionLook {
  const hit = cache.get(e.code);
  if (hit) return hit;
  const body: P = { ...BASE_RECIPES[e.baseState] };
  // the registry's own small offsets, so entries with the same categories still differ
  body.headTilt = (body.headTilt ?? 0) + rad(e.headTiltDeg) * 0.7;
  body.bob = (body.bob ?? 0) - e.bodyFloatPx * 0.006;
  body.armLiftL = (body.armLiftL ?? 0) + rad(e.leftArmAngleDeg) * 0.6;
  body.armLiftR = (body.armLiftR ?? 0) + rad(e.rightArmAngleDeg) * 0.6;
  const group = GROUP_LOOK[e.group];
  const face: P = { ...faceFor(e.eyeVariant, e.mouthVariant) };
  face.blush = face.blush ?? group.blush;
  body.glow = body.glow ?? face.glow ?? group.glow;
  delete face.glow;
  // a head tilt requested by the eye recipe adds to the posture's
  if (face.headTilt !== undefined) {
    body.headTilt = (body.headTilt ?? 0) + face.headTilt;
    delete face.headTilt;
  }
  const pattern = MOTION_PATTERNS[e.motionPattern];
  const extra = BASE_MOTION[e.baseState];
  const symbolKind = SYMBOL_EFFECT[e.particleSymbol] ?? GROUP_EFFECT[e.group];
  const hold = HOLD_MS[e.group] ?? DEFAULT_HOLD_MS;
  const strength = e.priority >= 5 ? 0.7 : e.priority === 4 ? 0.5 : e.priority === 3 ? 0.45 : 0.4;
  const effects: EffectRequest[] = [
    { kind: symbolKind, owner: 'emotion', strength, color: e.auraColor, durationMs: hold },
    { kind: 'aura', owner: 'emotion', strength: 0.18 + e.priority * 0.03, color: e.chestGlowColor, durationMs: hold },
  ];
  const look: EmotionLook = {
    code: e.code,
    face,
    body,
    motion: (t, a) => {
      const m = pattern(t, a);
      if (!extra) return m;
      const x = extra(t, a);
      for (const k of Object.keys(x) as Array<keyof VinniFrame>) m[k] = (m[k] ?? 0) + (x[k] ?? 0);
      return m;
    },
    gesture: BASE_GESTURE[e.baseState] ?? null,
    effects,
    holdMs: hold,
  };
  cache.set(e.code, look);
  return look;
}

/** One flat description of the settled look at a fixed moment (used by the Studio and by the distinctness tests). */
export function settledChannels(look: EmotionLook, t = 1.3): P {
  const out: P = { ...look.body, ...look.face };
  const m = look.motion(t, 1);
  for (const k of Object.keys(m) as Array<keyof VinniFrame>) out[k] = ((out[k] as number | undefined) ?? 0) + (m[k] ?? 0);
  return out;
}

// ------------------------------------------------------------------------------------------------ when an emotion may be shown

export type EmotionStatus = 'started' | 'interrupted' | 'queued' | 'rejected' | 'refreshed';
export interface EmotionDecision {
  status: EmotionStatus;
  reason: 'ok' | 'cooldown' | 'lower-priority' | 'unknown-code' | 'queue-full';
  code: number;
}

export interface EmotionRequestOptions {
  /** how long it lasts (ms); default depends on the group */
  holdMs?: number;
  /** stays until `clear()` */
  sticky?: boolean;
  /** ignore the cooldown */
  force?: boolean;
  /** false = do not wait in the queue behind a stronger emotion */
  queue?: boolean;
  /**
   * priority for THIS request instead of the registry's (1…5). The application uses 4 for reactions to what the person
   * just did, so they are not stuck behind a small touch reaction, and 5 for warnings, which nothing interrupts.
   */
  priority?: number;
}

interface Active {
  priority: number;
  def: VinniEmotionDefinition;
  look: EmotionLook;
  startedAt: number;
  endsAt: number;
  sticky: boolean;
}
interface Waiting {
  priority: number;
  def: VinniEmotionDefinition;
  opts: EmotionRequestOptions;
  expiresAt: number;
}

export const EMOTION_QUEUE_MAX = 3;
export const EMOTION_QUEUE_TTL_MS = 4000;
const ATTACK_MS = 500;
const RELEASE_MS = 700;
const CROSSFADE_MS = 450;

export class EmotionController {
  private active: Active | null = null;
  private previous: Active | null = null;
  private queue: Waiting[] = [];
  private lastStart: Record<number, number> = {};
  readonly stats = { started: 0, interrupted: 0, queued: 0, dropped: 0, rejectedCooldown: 0, rejectedPriority: 0, completed: 0, cleared: 0 };

  request(code: number, now: number, opts: EmotionRequestOptions = {}): EmotionDecision {
    const def = VINNI_EMOTION_BY_CODE[code];
    if (!def) return { status: 'rejected', reason: 'unknown-code', code };
    this.update(now);
    const last = this.lastStart[code];
    if (!opts.force && last !== undefined && now - last < def.cooldownMs) {
      // the same emotion asked for again while it is still showing only extends it
      if (this.active?.def.code === code) {
        this.active.endsAt = Math.max(this.active.endsAt, now + (opts.holdMs ?? this.active.look.holdMs));
        return { status: 'refreshed', reason: 'ok', code };
      }
      this.stats.rejectedCooldown++;
      return { status: 'rejected', reason: 'cooldown', code };
    }
    const priority = opts.priority ?? def.priority;
    if (this.active && priority < this.active.priority) {
      if (opts.queue === false) {
        this.stats.rejectedPriority++;
        return { status: 'rejected', reason: 'lower-priority', code };
      }
      this.queue = this.queue.filter((w) => w.def.code !== code);
      if (this.queue.length >= EMOTION_QUEUE_MAX) {
        this.stats.rejectedPriority++;
        return { status: 'rejected', reason: 'queue-full', code };
      }
      this.queue.push({ priority, def, opts, expiresAt: now + EMOTION_QUEUE_TTL_MS });
      this.stats.queued++;
      return { status: 'queued', reason: 'ok', code };
    }
    const interrupted = !!this.active;
    this.begin(def, opts, now, priority);
    return { status: interrupted ? 'interrupted' : 'started', reason: 'ok', code };
  }

  /** Asks for the emotion that the registry's own event rules choose for this situation. */
  requestForContext(ctx: EmotionControllerContext, now: number, opts: EmotionRequestOptions = {}): EmotionDecision {
    const lastActive = this.active?.def.code ?? ctx.lastEmotionCode;
    const def = resolveVinniEmotionForContext({ ...ctx, now: ctx.now ?? now, lastEmotionCode: ctx.lastEmotionCode ?? lastActive, lastTriggeredAt: ctx.lastTriggeredAt ?? (lastActive ? this.lastStart[lastActive] : undefined) });
    return this.request(def.code, now, opts);
  }

  private begin(def: VinniEmotionDefinition, opts: EmotionRequestOptions, now: number, priority = opts.priority ?? def.priority): void {
    if (this.active) {
      this.previous = this.active;
      this.stats.interrupted++;
    }
    const look = expressionFor(def);
    const hold = opts.holdMs ?? look.holdMs;
    this.active = { priority, def, look, startedAt: now, endsAt: opts.sticky ? Number.POSITIVE_INFINITY : now + hold, sticky: !!opts.sticky };
    this.lastStart[def.code] = now;
    this.stats.started++;
  }

  /** Ends the emotion softly and forgets the waiting ones. */
  clear(now: number): void {
    this.queue = [];
    if (this.active) {
      this.active.endsAt = Math.min(this.active.endsAt, now + RELEASE_MS);
      this.active.sticky = false;
      this.stats.cleared++;
    }
  }

  update(now: number): void {
    if (this.previous && now - (this.active?.startedAt ?? 0) > CROSSFADE_MS) this.previous = null;
    if (this.active && now >= this.active.endsAt) {
      this.active = null;
      this.previous = null;
      this.stats.completed++;
    }
    const before = this.queue.length;
    this.queue = this.queue.filter((w) => now < w.expiresAt);
    this.stats.dropped += before - this.queue.length;
    if (!this.active && this.queue.length) {
      let best = 0;
      for (let i = 1; i < this.queue.length; i++) if (this.queue[i].priority > this.queue[best].priority) best = i;
      const [w] = this.queue.splice(best, 1);
      const last = this.lastStart[w.def.code];
      if (w.opts.force || last === undefined || now - last >= w.def.cooldownMs) this.begin(w.def, w.opts, now, w.priority);
      else this.stats.dropped++;
    }
  }

  /** Layers to blend, oldest first, each with its strength at `now`. Empty when no emotion is showing. */
  layers(now: number): Array<{ look: EmotionLook; weight: number; startedAt: number }> {
    const out: Array<{ look: EmotionLook; weight: number; startedAt: number }> = [];
    const a = this.active;
    if (!a) return out;
    const attack = ease(0, ATTACK_MS, now - a.startedAt);
    const release = Number.isFinite(a.endsAt) ? 1 - ease(a.endsAt - RELEASE_MS, a.endsAt, now) : 1;
    if (this.previous && now - a.startedAt < CROSSFADE_MS) {
      const fade = 1 - ease(0, CROSSFADE_MS, now - a.startedAt);
      out.push({ look: this.previous.look, weight: fade, startedAt: this.previous.startedAt });
      out.push({ look: a.look, weight: clamp(Math.min(1, ease(0, CROSSFADE_MS, now - a.startedAt)) * release, 0, 1), startedAt: a.startedAt });
    } else out.push({ look: a.look, weight: attack * release, startedAt: a.startedAt });
    return out;
  }

  get current(): VinniEmotionDefinition | null {
    return this.active?.def ?? null;
  }
  get waiting(): number[] {
    return this.queue.map((w) => w.def.code);
  }
  lastStartedAt(code: number): number | undefined {
    return this.lastStart[code];
  }
}

export const ALL_EMOTION_CODES: readonly number[] = VINNI_EMOTION_REGISTRY.map((e) => e.code);
