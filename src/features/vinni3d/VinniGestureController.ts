/**
 * Scheduling of Vinni's one-shot gestures (a greeting, a wave, a celebration, pointing, a surprised reaction…).
 *
 *  - priority:   a stronger (or equal) gesture interrupts the one playing; a weaker one waits in the queue;
 *  - cooldown:   the same gesture cannot start again too soon after it started (no spam on repeated taps);
 *  - queue:      at most three waiting gestures, each dropped when it has waited longer than its time-to-live;
 *  - cancel:     the playing gesture fades out softly (it never snaps), the queue is cleared;
 *  - blending:   an interrupted gesture does not vanish — it stays as a «leaving» gesture while it fades, so the two
 *                cross-fade and the character never jumps.
 *
 * Pure logic on a time passed in by the caller (milliseconds), so tests do not need timers.
 */
import type { ClipDefinition, ClipId } from './VinniAnimationTypes.ts';
import { CLIPS } from './VinniAnimationRegistry.ts';
import { ease } from './VinniMath.ts';

export interface GestureRequest {
  id: ClipId;
  /** overrides the clip's own priority */
  priority?: number;
  /** overrides the clip's own duration (required length for loop clips played as a gesture) */
  durationMs?: number;
  aim?: { x: number; y: number };
  /** the very first appearance (the greeting rises out of the glow) */
  fresh?: boolean;
  /** false = do not wait in the queue when something stronger is playing */
  queue?: boolean;
  /** ignore the cooldown (the Studio and tests) */
  force?: boolean;
}

export type GestureStatus = 'started' | 'interrupted' | 'queued' | 'rejected';
export interface GestureDecision {
  status: GestureStatus;
  reason: 'ok' | 'cooldown' | 'lower-priority' | 'queue-full' | 'no-queue' | 'reduced-set';
}

export interface Gesture {
  def: ClipDefinition;
  startedAt: number;
  endsAt: number;
  priority: number;
  aim?: { x: number; y: number };
  fresh: boolean;
}

interface Waiting {
  req: GestureRequest;
  priority: number;
  expiresAt: number;
}

export const MAX_QUEUE = 3;
const DEFAULT_LOOP_AS_GESTURE_MS = 3000;
const INTERRUPT_FADE_MS = 280;

export interface GestureStats {
  started: number;
  interrupted: number;
  queued: number;
  dropped: number;
  cancelled: number;
  rejectedCooldown: number;
  rejectedPriority: number;
  completed: number;
}

export class GestureController {
  private active: Gesture | null = null;
  private leaving: Gesture | null = null;
  private queue: Waiting[] = [];
  private lastStart: Partial<Record<ClipId, number>> = {};
  readonly stats: GestureStats = { started: 0, interrupted: 0, queued: 0, dropped: 0, cancelled: 0, rejectedCooldown: 0, rejectedPriority: 0, completed: 0 };

  request(req: GestureRequest, now: number): GestureDecision {
    const def = CLIPS[req.id];
    const priority = req.priority ?? def.priority;
    const last = this.lastStart[req.id];
    if (!req.force && last !== undefined && now - last < def.cooldownMs) {
      this.stats.rejectedCooldown++;
      return { status: 'rejected', reason: 'cooldown' };
    }
    this.retire(now);
    if (this.active && priority < this.active.priority) {
      if (req.queue === false || def.queueTtlMs <= 0) {
        this.stats.rejectedPriority++;
        return { status: 'rejected', reason: req.queue === false ? 'no-queue' : 'lower-priority' };
      }
      return this.enqueue(req, priority, def, now);
    }
    const interrupted = !!this.active;
    if (this.active) this.fadeOutActive(now);
    this.start(req, priority, def, now);
    return { status: interrupted ? 'interrupted' : 'started', reason: 'ok' };
  }

  private enqueue(req: GestureRequest, priority: number, def: ClipDefinition, now: number): GestureDecision {
    this.queue = this.queue.filter((w) => w.req.id !== req.id);
    if (this.queue.length >= MAX_QUEUE) {
      this.stats.rejectedPriority++;
      return { status: 'rejected', reason: 'queue-full' };
    }
    this.queue.push({ req, priority, expiresAt: now + def.queueTtlMs });
    this.stats.queued++;
    return { status: 'queued', reason: 'ok' };
  }

  private start(req: GestureRequest, priority: number, def: ClipDefinition, now: number): void {
    const durationMs = req.durationMs ?? (def.durationMs > 0 ? def.durationMs : DEFAULT_LOOP_AS_GESTURE_MS);
    this.active = { def, startedAt: now, endsAt: now + durationMs, priority, aim: req.aim, fresh: !!req.fresh };
    this.lastStart[req.id] = now;
    this.stats.started++;
  }

  private fadeOutActive(now: number): void {
    const a = this.active;
    if (!a) return;
    a.endsAt = Math.min(a.endsAt, now + Math.max(INTERRUPT_FADE_MS, 1));
    this.stats.interrupted++;
    this.leaving = a;
    this.active = null;
  }

  /** Softly ends the playing gesture and forgets the waiting ones. */
  cancel(now: number): void {
    this.queue = [];
    if (this.active) {
      this.active.endsAt = Math.min(this.active.endsAt, now + Math.max(this.active.def.releaseMs, 120));
      this.stats.cancelled++;
    }
  }

  /** Drops finished and expired entries and starts the best waiting gesture when the stage is free. */
  update(now: number): void {
    this.retire(now);
    if (this.leaving && now >= this.leaving.endsAt) this.leaving = null;
    const before = this.queue.length;
    this.queue = this.queue.filter((w) => now < w.expiresAt);
    this.stats.dropped += before - this.queue.length;
    if (!this.active && this.queue.length) {
      let best = 0;
      for (let i = 1; i < this.queue.length; i++) if (this.queue[i].priority > this.queue[best].priority) best = i;
      const [w] = this.queue.splice(best, 1);
      const def = CLIPS[w.req.id];
      const last = this.lastStart[w.req.id];
      if (w.req.force || last === undefined || now - last >= def.cooldownMs) this.start(w.req, w.priority, def, now);
      else this.stats.dropped++;
    }
  }

  private retire(now: number): void {
    if (this.active && now >= this.active.endsAt) {
      this.active = null;
      this.stats.completed++;
    }
  }

  /** Strength of a gesture at `now`: soft attack when it starts, soft release before it ends. */
  weight(g: Gesture, now: number): number {
    const el = now - g.startedAt;
    const attack = g.def.attackMs > 0 ? ease(0, g.def.attackMs, el) : 1;
    const rel = g.def.releaseMs > 0 ? 1 - ease(g.endsAt - g.def.releaseMs, g.endsAt, now) : now < g.endsAt ? 1 : 0;
    return Math.max(0, Math.min(attack, rel));
  }

  /** Gestures that currently contribute to the frame: the one fading out first, then the playing one. */
  current(now: number): Array<{ gesture: Gesture; weight: number }> {
    const out: Array<{ gesture: Gesture; weight: number }> = [];
    if (this.leaving && now < this.leaving.endsAt) {
      // a gesture that was interrupted fades with its own release, but never slower than the interrupt fade
      const g = this.leaving;
      const w = 1 - ease(g.endsAt - INTERRUPT_FADE_MS, g.endsAt, now);
      if (w > 0) out.push({ gesture: g, weight: w });
    }
    if (this.active && now < this.active.endsAt) out.push({ gesture: this.active, weight: this.weight(this.active, now) });
    return out;
  }

  get playing(): ClipId | null {
    return this.active?.def.id ?? null;
  }
  get playingGesture(): Gesture | null {
    return this.active;
  }
  get waiting(): ClipId[] {
    return this.queue.map((w) => w.req.id);
  }
  get isBusy(): boolean {
    return !!this.active || !!this.leaving;
  }
}
