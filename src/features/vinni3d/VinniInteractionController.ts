/**
 * How Vinni answers the person's hand and the application's events. Pure logic (no DOM, no three.js): the component
 * turns pointer events into these calls, and the tests drive them directly.
 *
 *  - pointer over Vinni: the eyes (and a little the head) follow it; entering it draws a small, friendly interest;
 *  - tap / click: a touch reaction; several quick taps make Vinni laugh («tickles»); a long press is a pat (hearts);
 *  - drag: turns Vinni a little left or right — limited (±0.9 rad) and always springing back, so it can never get
 *    stuck in an odd pose or fight the page; the component captures only HORIZONTAL drags, vertical scrolling stays
 *    with the browser;
 *  - application events (`VinniUiEvent`): point at a button, welcome, congratulate, login success / error, support,
 *    warning, orientation help, microphone, speech.
 * When interaction is switched off in the settings, the person's pointer is ignored; the application's events still work.
 */
import type { VinniUiEvent } from './VinniUiEvents.ts';
import type { VinniAnimationController } from './VinniAnimationController.ts';
import { clamp } from './VinniMath.ts';

export interface InteractionOptions {
  /** the person may touch Vinni (setting «interactive Vinni») */
  interactive: boolean;
  /** largest turn from the drag, radians */
  maxYaw?: number;
}

export type PressResult = 'tap' | 'long-press' | 'drag' | 'ignored';

/** Registry emotions used by the reactions (codes of src/utils/vinniEmotions100.ts). */
export const EMOTION = {
  interest: 11,
  smile: 3,
  laughter: 5,
  friendliness: 6,
  touch: 71,
  petting: 72,
  success: 66,
  achievement: 67,
  userReturn: 83,
  error: 65,
  support: 24,
  warning: 55,
  danger: 58,
  helpRequest: 91,
} as const;

/** Effective emotion priorities: what the person just did beats a small touch reaction; only a warning beats that. */
export const PRIORITY = { reaction: 4, warning: 5 } as const;

export const TAP_WINDOW_MS = 2500;
export const LONG_PRESS_MS = 600;
export const TAP_MAX_MOVE_PX = 10;
export const TICKLE_TAPS = 4;
const SPRING_BACK_PER_S = 3.2;
const HOVER_COOLDOWN_MS = 6000;

export class InteractionController {
  private engine: VinniAnimationController;
  private opts: Required<InteractionOptions>;
  private taps: number[] = [];
  private pressAt: number | null = null;
  private moved = 0;
  private dragging = false;
  private yaw = 0;
  private yawTarget = 0;
  private lastHover = -Infinity;
  /** counters for the tests */
  readonly stats = { taps: 0, longPresses: 0, tickles: 0, hovers: 0, drags: 0, ignored: 0, ui: 0 };

  constructor(engine: VinniAnimationController, opts: InteractionOptions) {
    this.engine = engine;
    this.opts = { maxYaw: 0.9, ...opts };
  }

  setInteractive(v: boolean): void {
    this.opts.interactive = v;
    if (!v) {
      this.engine.setLookTarget(null);
      this.pressAt = null;
      this.dragging = false;
      this.yawTarget = 0;
    }
  }
  get interactive(): boolean {
    return this.opts.interactive;
  }

  // ------------------------------------------------------------------ pointer

  /** The pointer is over Vinni's box; `nx`,`ny` are −1…1 across it (y up). */
  pointerMove(nx: number, ny: number): void {
    if (!this.opts.interactive || this.dragging) return;
    this.engine.setLookTarget({ x: nx, y: ny });
  }

  pointerEnter(nowMs: number): void {
    if (!this.opts.interactive) return;
    if (nowMs - this.lastHover < HOVER_COOLDOWN_MS) return;
    this.lastHover = nowMs;
    this.stats.hovers++;
    this.engine.setEmotion(EMOTION.interest, { holdMs: 2200, queue: false });
  }

  pointerLeave(): void {
    this.engine.setLookTarget(null);
    if (this.dragging) this.endDrag();
    this.pressAt = null;
  }

  press(nowMs: number): void {
    if (!this.opts.interactive) {
      this.stats.ignored++;
      return;
    }
    this.pressAt = nowMs;
    this.moved = 0;
  }

  /** Horizontal movement while pressed (px since the last event); turns Vinni once it is clearly a drag. */
  dragBy(dxPx: number, dyPx: number): void {
    if (this.pressAt === null || !this.opts.interactive) return;
    this.moved += Math.abs(dxPx) + Math.abs(dyPx);
    if (this.moved > TAP_MAX_MOVE_PX) this.dragging = true;
    if (this.dragging) {
      this.yawTarget = clamp(this.yawTarget + dxPx * 0.012, -this.opts.maxYaw, this.opts.maxYaw);
      this.engine.setLookTarget(null);
    }
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  private endDrag(): void {
    if (this.dragging) this.stats.drags++;
    this.dragging = false;
    this.yawTarget = 0; // springs back
  }

  /** The finger / button is up. Says what the gesture was and reacts to it. */
  release(nowMs: number): PressResult {
    if (this.pressAt === null) return 'ignored';
    const held = nowMs - this.pressAt;
    const wasDrag = this.dragging;
    this.pressAt = null;
    if (wasDrag) {
      this.endDrag();
      return 'drag';
    }
    if (held >= LONG_PRESS_MS) {
      this.longPress();
      return 'long-press';
    }
    this.tap(nowMs);
    return 'tap';
  }

  /** A tap (also what Enter / Space or a UI button calls). */
  tap(nowMs: number): void {
    if (!this.opts.interactive) {
      this.stats.ignored++;
      return;
    }
    this.stats.taps++;
    this.taps = this.taps.filter((t) => nowMs - t < TAP_WINDOW_MS);
    this.taps.push(nowMs);
    if (this.taps.length >= TICKLE_TAPS) {
      this.stats.tickles++;
      this.taps = [];
      this.engine.setEmotion(EMOTION.laughter, { force: true, holdMs: 3200, priority: PRIORITY.reaction });
      this.engine.playGesture({ id: 'laughing', priority: PRIORITY.reaction });
    } else {
      this.engine.setEmotion(EMOTION.touch, { holdMs: 2600 });
      this.engine.playGesture({ id: 'reacting' });
    }
  }

  private longPress(): void {
    this.stats.longPresses++;
    this.engine.setEmotion(EMOTION.petting, { force: true, holdMs: 4200, priority: PRIORITY.reaction });
  }

  /** Advances the spring that returns Vinni to face front; returns the current turn (radians). */
  update(dt: number): number {
    const k = 1 - Math.exp(-(this.dragging ? 14 : SPRING_BACK_PER_S) * clamp(dt, 0, 0.1));
    this.yaw += (this.yawTarget - this.yaw) * k;
    if (!this.dragging && Math.abs(this.yaw) < 1e-4 && this.yawTarget === 0) this.yaw = 0;
    return this.yaw;
  }
  get turn(): number {
    return this.yaw;
  }

  // ------------------------------------------------------------------ the application's events

  ui(ev: VinniUiEvent): void {
    this.stats.ui++;
    const e = this.engine;
    switch (ev.type) {
      case 'point':
        e.setAim({ x: ev.x, y: ev.y });
        e.playGesture({ id: 'pointing', aim: { x: ev.x, y: ev.y }, priority: PRIORITY.reaction });
        break;
      case 'welcome':
        e.setEmotion(EMOTION.friendliness, { holdMs: 5000, priority: PRIORITY.reaction });
        e.playGesture({ id: 'greeting' });
        break;
      case 'congratulate':
        e.setEmotion(ev.big ? EMOTION.achievement : EMOTION.success, { force: true, holdMs: ev.big ? 6000 : 4500, priority: PRIORITY.reaction });
        e.playGesture({ id: 'celebrating', priority: PRIORITY.reaction });
        break;
      case 'login-success':
        e.setEmotion(EMOTION.userReturn, { holdMs: 4500, priority: PRIORITY.reaction });
        e.playGesture({ id: 'waving', priority: PRIORITY.reaction });
        break;
      case 'login-error':
        // never scolding: a calm, supportive look
        e.setEmotion(EMOTION.error, { holdMs: 5000, priority: PRIORITY.reaction });
        e.playGesture({ id: 'comforting', durationMs: 3500, priority: PRIORITY.reaction });
        break;
      case 'support':
        e.setEmotion(EMOTION.support, { holdMs: 5000, priority: PRIORITY.reaction });
        e.playGesture({ id: 'helping', durationMs: 3500, priority: PRIORITY.reaction });
        break;
      case 'warning':
        e.setEmotion(ev.danger ? EMOTION.danger : EMOTION.warning, { force: true, holdMs: 7000, priority: PRIORITY.warning });
        e.playGesture({ id: 'warning', durationMs: 4500 });
        break;
      case 'orient':
        e.setEmotion(EMOTION.helpRequest, { holdMs: 5000, priority: PRIORITY.reaction });
        e.playGesture({ id: 'helping', durationMs: 3500, priority: PRIORITY.reaction });
        break;
      case 'listening':
        e.setMode(ev.on ? 'listening' : 'idle');
        if (!ev.on) e.setAudioLevel(undefined);
        break;
      case 'speaking':
        e.setMode(ev.on ? 'speaking' : 'idle');
        if (!ev.on) e.setAudioLevel(undefined);
        break;
      case 'audio-level':
        e.setAudioLevel(ev.level);
        break;
      case 'emotion':
        e.setEmotion(ev.code, { holdMs: ev.holdMs });
        break;
      case 'mode':
        e.setMode(ev.mode);
        break;
    }
  }
}
