/**
 * Vinni's animation engine: ONE place that turns «what is going on» into the frame the rig driver draws.
 *
 * Layers, from the bottom:
 *   1. mode      — a looping clip (idle, speaking, listening, thinking, explaining, helping, warning, comforting,
 *                  sleeping, dancing); switching cross-fades the old clip into the new one;
 *   2. emotion   — one of the 100 registry emotions: face, posture, sustained movement (VinniEmotionController);
 *   3. gestures  — one-shot clips (greeting, waving, pointing, reacting, celebrating, laughing) with priority,
 *                  cooldown, queue and soft cancel (VinniGestureController); an interrupted gesture cross-fades out;
 *   4. micro     — blinking, glances, weight shifts, antenna twitches (VinniFacialController, VinniFidget);
 *   5. look      — eyes (and a little the head) following a target.
 * The result is the TARGET frame; the visible frame moves towards it with per-channel damping, so nothing ever jumps,
 * whatever is started, interrupted or cancelled and whatever the frame rate.
 *
 * No three.js, no React, no timers: time advances only through `update(dt)`, so the whole engine is testable in Node
 * and deterministic for a given seed.
 */
import type { ClipContext, ClipId, EffectCommand, EffectRequest, VinniFrame } from './VinniAnimationTypes.ts';
import { clampFrame, createFrame, dampFrame, REST_FRAME, snapFrame } from './VinniAnimationTypes.ts';
import { CLIPS } from './VinniAnimationRegistry.ts';
import { EmotionController, type EmotionDecision, type EmotionRequestOptions } from './VinniEmotionController.ts';
import { FacialController } from './VinniFacialController.ts';
import { Fidget } from './VinniFidget.ts';
import { GestureController, type GestureDecision, type GestureRequest } from './VinniGestureController.ts';
import { clamp, ease } from './VinniMath.ts';
import type { EmotionControllerContext } from '../../utils/vinniEmotions100.ts';

type P = Partial<VinniFrame>;

export interface AnimationOptions {
  seed?: number;
  reducedMotion?: boolean;
  /** movement amount, 0.4 … 1.4 */
  intensity?: number;
  /** playback speed, 0.5 … 1.6 */
  speed?: number;
  /** brightness scale of the glow, 0 … 1.5 */
  glow?: number;
}

export interface AnimationDebug {
  mode: ClipId;
  gesture: ClipId | null;
  gestureQueue: ClipId[];
  emotion: number | null;
  emotionQueue: number[];
  clock: number;
  nowMs: number;
  reduced: boolean;
  blinks: number;
  glances: number;
  shifts: number;
  pendingEffects: number;
  audioLevel: number | null;
}

const MODE_FADE_MS = 420;

function apply(t: VinniFrame, p: P, w: number): void {
  if (w <= 0) return;
  for (const k in p) {
    const key = k as keyof VinniFrame;
    const v = p[key];
    if (v === undefined) continue;
    t[key] += (v - t[key]) * w;
  }
}
function addTo(t: VinniFrame, p: P, w: number): void {
  if (w <= 0) return;
  for (const k in p) {
    const key = k as keyof VinniFrame;
    const v = p[key];
    if (v !== undefined) t[key] += v * w;
  }
}

export class VinniAnimationController {
  /** the visible frame (what the rig driver draws) */
  readonly frame: VinniFrame = createFrame();
  readonly gestures = new GestureController();
  readonly emotions = new EmotionController();
  readonly facial: FacialController;
  readonly fidget: Fidget;

  private target: VinniFrame = createFrame();
  private mode: ClipId = 'idle';
  private prevMode: ClipId | null = null;
  private modeSince = 0;
  private clock = 0;
  private nowMs = 0;
  private reduced: boolean;
  private intensity: number;
  private speed: number;
  private glowScale: number;
  private level: number | undefined;
  private aim: { x: number; y: number } | undefined;
  private lookHead = 0;
  private effects: EffectCommand[] = [];

  constructor(o: AnimationOptions = {}) {
    const seed = o.seed ?? 1;
    this.facial = new FacialController(seed, 0);
    this.fidget = new Fidget(seed + 101, 0);
    this.reduced = !!o.reducedMotion;
    this.intensity = clamp(o.intensity ?? 1, 0.4, 1.4);
    this.speed = clamp(o.speed ?? 1, 0.5, 1.6);
    this.glowScale = clamp(o.glow ?? 1, 0, 1.5);
    this.enterMode('idle', true);
  }

  // ------------------------------------------------------------------ commands

  /** Switches the looping mode. A one-shot clip given here is played as a gesture instead. */
  setMode(id: ClipId): void {
    if (CLIPS[id].kind === 'oneshot') {
      this.playGesture({ id });
      return;
    }
    if (id === this.mode) return;
    this.enterMode(id, false);
  }

  private enterMode(id: ClipId, initial: boolean): void {
    if (!initial) {
      this.effects.push({ op: 'stop', owner: this.mode });
      this.prevMode = this.mode;
    }
    this.mode = id;
    this.modeSince = this.nowMs;
    for (const e of CLIPS[id].effects ?? []) this.effects.push({ op: 'start', request: { ...e } });
  }

  get currentMode(): ClipId {
    return this.mode;
  }

  playGesture(req: GestureRequest): GestureDecision {
    const def = CLIPS[req.id];
    const base = req.durationMs ?? (def.durationMs > 0 ? def.durationMs : 3000);
    const d = this.gestures.request({ ...req, durationMs: base / this.speed }, this.nowMs);
    if (d.status === 'started' || d.status === 'interrupted') this.emitGestureEffects(req.id, !!req.fresh);
    return d;
  }

  /** `fresh`: the very first appearance. A plain greeting later on does not rise out of the glow again. */
  private emitGestureEffects(id: ClipId, fresh = false): void {
    this.effects.push({ op: 'stop', owner: id });
    for (const e of CLIPS[id].effects ?? []) {
      if (id === 'greeting' && e.kind === 'appear' && !fresh) continue;
      this.effects.push({ op: 'start', request: { ...e } });
    }
  }

  cancelGesture(): void {
    this.gestures.cancel(this.nowMs);
  }

  /** The very first appearance: rises out of a glow, turns, smiles, blinks, raises a hand and waves. */
  appear(): GestureDecision {
    this.frame.presence = 0;
    return this.playGesture({ id: 'greeting', fresh: true, force: true });
  }

  /** Shows an emotion of the registry (priority, cooldown and queue apply). */
  setEmotion(code: number, opts: EmotionRequestOptions = {}): EmotionDecision {
    const d = this.emotions.request(code, this.nowMs, opts);
    this.afterEmotionDecision(d);
    return d;
  }

  /** Lets the registry's own rules choose the emotion for an application event. */
  setEmotionForContext(ctx: EmotionControllerContext, opts: EmotionRequestOptions = {}): EmotionDecision {
    const d = this.emotions.requestForContext(ctx, this.nowMs, opts);
    this.afterEmotionDecision(d);
    return d;
  }

  private afterEmotionDecision(d: EmotionDecision): void {
    if (d.status !== 'started' && d.status !== 'interrupted') return;
    const look = this.emotions.layers(this.nowMs).at(-1)?.look;
    this.effects.push({ op: 'stop', owner: 'emotion' });
    if (!look) return;
    for (const e of look.effects) this.effects.push({ op: 'start', request: { ...e } });
    if (look.gesture) this.gestures.request({ id: look.gesture, queue: false, durationMs: look.gesture === 'dancing' ? 4000 / this.speed : undefined }, this.nowMs) && this.emitGestureEffects(look.gesture);
  }

  clearEmotion(): void {
    this.emotions.clear(this.nowMs);
    this.effects.push({ op: 'stop', owner: 'emotion' });
  }

  /** Where the eyes (and a little the head) look, −1 … 1 across the screen, y up; null = look around by themselves. */
  setLookTarget(t: { x: number; y: number } | null): void {
    this.facial.setTarget(t);
  }
  /** Where to point (for the pointing gesture). */
  setAim(a: { x: number; y: number } | undefined): void {
    this.aim = a;
  }
  /** Real audio level 0..1 (speech loudness / microphone loudness); undefined when there is no audio. */
  setAudioLevel(level: number | undefined): void {
    this.level = level === undefined ? undefined : clamp(level, 0, 1);
  }
  blinkNow(): void {
    this.facial.blinkNow(this.clock);
  }

  setReducedMotion(v: boolean): void {
    this.reduced = v;
  }
  setIntensity(v: number): void {
    this.intensity = clamp(v, 0.4, 1.4);
  }
  setSpeed(v: number): void {
    this.speed = clamp(v, 0.5, 1.6);
  }
  setGlow(v: number): void {
    this.glowScale = clamp(v, 0, 1.5);
  }
  /** Where Vinni was told to point (for the effect that draws a light trail towards it). */
  get aimPoint(): { x: number; y: number } | undefined {
    return this.aim;
  }
  get isReduced(): boolean {
    return this.reduced;
  }

  /** Effect commands issued since the last call (the effect controller consumes them). */
  drainEffects(): EffectCommand[] {
    const out = this.effects;
    this.effects = [];
    return out;
  }

  // ------------------------------------------------------------------ the frame

  /** Advances time by `dt` seconds and returns the visible frame. */
  update(dtRaw: number): VinniFrame {
    const dt = clamp(dtRaw, 0, 0.1);
    this.nowMs += dt * 1000;
    this.clock += dt * this.speed;
    this.gestures.update(this.nowMs);
    this.emotions.update(this.nowMs);
    this.compose();
    dampFrame(this.frame, this.target, dt * (this.reduced ? 2.5 : 1));
    return this.frame;
  }

  private ctx(elapsed: number, env: number, extra: Partial<ClipContext> = {}): ClipContext {
    return { t: this.clock, elapsed, env, motion: this.reduced ? 0 : 1, intensity: this.intensity, level: this.level, aim: this.aim, ...extra };
  }

  private compose(): void {
    const T = this.target;
    snapFrame(T, REST_FRAME);
    const motion = this.reduced ? 0 : 1;

    // 1. mode, cross-fading from the previous one
    const modeElapsed = (this.nowMs - this.modeSince) / 1000;
    const fade = ease(0, MODE_FADE_MS, this.nowMs - this.modeSince);
    if (this.prevMode && fade < 1) {
      apply(T, CLIPS[this.prevMode].fn(this.ctx(modeElapsed + 1, 1)), 1 - fade);
      apply(T, CLIPS[this.mode].fn(this.ctx(modeElapsed, 1)), fade);
    } else {
      this.prevMode = null;
      apply(T, CLIPS[this.mode].fn(this.ctx(modeElapsed, 1)), 1);
    }

    // 2. emotion layers (the speaking clip owns the mouth opening)
    for (const layer of this.emotions.layers(this.nowMs)) {
      const expr: P = { ...layer.look.body, ...layer.look.face };
      if (this.mode === 'speaking') {
        delete expr.mouthOpen;
        delete expr.mouthRound;
        delete expr.mouthLaugh;
      }
      apply(T, expr, layer.weight);
      const t = this.clock + layer.look.code * 0.37;
      addTo(T, layer.look.motion(t, motion * this.intensity), layer.weight);
    }

    // 3. gestures
    for (const { gesture, weight } of this.gestures.current(this.nowMs)) {
      const elapsed = ((this.nowMs - gesture.startedAt) / 1000) * this.speed;
      apply(T, gesture.def.fn(this.ctx(elapsed, weight, { aim: gesture.aim ?? this.aim, fresh: gesture.fresh })), weight);
    }

    // 4. micro life (never in reduced motion; no blinking with closed eyes)
    const closed = this.mode === 'sleeping' || T.eyeOpen < 0.1 || T.blinkL > 0.9;
    const fo = { motion, eyesClosed: closed };
    this.facial.update(this.clock, fo);
    const b = this.facial.blink(this.clock, fo);
    T.blinkL = Math.min(1, T.blinkL + b);
    T.blinkR = Math.min(1, T.blinkR + b);
    const g = this.facial.gaze(fo);
    T.lookX += g.x;
    T.lookY += g.y;
    if (this.mode !== 'sleeping') addTo(T, this.fidget.update(this.clock, motion), 1);

    // 5. head follows the eyes a little when there is a target
    if (this.facial.hasTarget && motion > 0) {
      T.headYaw += g.x * 0.18;
      T.headNod += -g.y * 0.1;
    }

    T.glow *= this.glowScale;
    clampFrame(T);
  }

  // ------------------------------------------------------------------ inspection (Studio and tests)

  /** The frame the engine is moving towards right now. */
  get targetFrame(): Readonly<VinniFrame> {
    return this.target;
  }
  get time(): { clock: number; nowMs: number } {
    return { clock: this.clock, nowMs: this.nowMs };
  }

  debug(): AnimationDebug {
    return {
      mode: this.mode,
      gesture: this.gestures.playing,
      gestureQueue: this.gestures.waiting,
      emotion: this.emotions.current?.code ?? null,
      emotionQueue: this.emotions.waiting,
      clock: this.clock,
      nowMs: this.nowMs,
      reduced: this.reduced,
      blinks: this.facial.blinks,
      glances: this.facial.glances,
      shifts: this.fidget.shifts,
      pendingEffects: this.effects.length,
      audioLevel: this.level ?? null,
    };
  }

  /** Puts the visible frame exactly on the target (first frame, still poses in tests). */
  settle(): VinniFrame {
    this.compose();
    return snapFrame(this.frame, this.target);
  }
}

export type { EffectRequest };
