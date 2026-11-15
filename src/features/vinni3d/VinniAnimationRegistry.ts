/**
 * The sixteen animation modes of Vinni 3D. Each clip is a pure function: «at this moment, which channels of the frame
 * does this mode ask for, and how strongly». A clip returns only the channels it cares about; everything else keeps
 * the value of the layers below it. Nothing here touches three.js — the rig driver turns frames into bone rotations.
 *
 * `ctx.motion` is 0 in «reduce motion» mode: oscillations disappear (they are multiplied by it) while the posture that
 * carries the meaning (raised arm of a greeting, hand to the chin while thinking) stays as a still pose.
 */
import type { ClipContext, ClipDefinition, ClipId, EffectRequest, VinniFrame } from './VinniAnimationTypes.ts';
import { clamp, clamp01, ease, lerp, sin } from './VinniMath.ts';

type P = Partial<VinniFrame>;
const amp = (c: ClipContext) => c.motion * c.intensity;

// ------------------------------------------------------------------------------------------------ loops

/** Living idle: slow breathing, sway, head and antenna drifting on unrelated periods, so it never visibly repeats. */
const idle = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  return {
    bob: sin(t * 1.3) * 0.03 * a,
    squash: 1 + sin(t * 1.3) * 0.013 * a,
    headTilt: (sin(t * 0.55) * 0.035 + sin(t * 0.23 + 1) * 0.025) * a,
    headYaw: (sin(t * 0.31) * 0.07 + sin(t * 0.13 + 2) * 0.05) * a,
    headNod: sin(t * 0.41 + 0.5) * 0.03 * a,
    bodyTilt: sin(t * 0.37) * 0.02 * a,
    hipSway: sin(t * 0.43) * 0.012 * a,
    spineBend: sin(t * 1.3 - 0.5) * 0.018 * a,
    antenna: (sin(t * 1.7) * 0.1 + sin(t * 0.71) * 0.08) * a,
    armSwingL: sin(t * 1.3 + 1) * 0.04 * a,
    armSwingR: sin(t * 1.3 + 2) * 0.04 * a,
    shoulderL: sin(t * 1.3) * 0.03 * a,
    shoulderR: sin(t * 1.3 + 0.4) * 0.03 * a,
  };
};

/** Talking body language. The mouth follows a REAL audio level when there is one; without audio it only rests slightly open. */
const speaking = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  const lv = c.level;
  return {
    mouthOpen: lv === undefined ? 0.13 : 0.05 + 0.8 * clamp01(lv),
    mouthCurve: 0.72,
    headNod: sin(t * 2.3) * 0.05 * a,
    headTilt: sin(t * 1.1) * 0.05 * a,
    headYaw: sin(t * 0.7) * 0.08 * a,
    armFwdL: 0.3 + sin(t * 1.7) * 0.2 * a,
    armFwdR: 0.3 + sin(t * 1.7 + 2.4) * 0.2 * a,
    elbowL: 0.55 + sin(t * 1.7 + 0.5) * 0.3 * a,
    elbowR: 0.55 + sin(t * 1.7 + 2.9) * 0.3 * a,
    armLiftL: 0.22,
    armLiftR: 0.22,
    fingerL: 0.08,
    fingerR: 0.08,
    browL: 0.12 + sin(t * 2.3) * 0.12 * a,
    browR: 0.12 + sin(t * 2.3 + 0.7) * 0.12 * a,
    bob: sin(t * 2.3) * 0.015 * a,
    glow: 0.72 + (lv ?? 0) * 0.3,
  };
};

/** Attentive: leaning in, head tilted, antenna up; a real microphone level lifts the antenna and the glow. */
const listening = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  const lv = clamp01(c.level ?? 0);
  return {
    headTilt: 0.12 + sin(t * 0.9) * 0.02 * a,
    headNod: -0.02,
    spineBend: 0.09,
    lookY: 0.12,
    lidsWide: 0.25,
    browL: 0.3,
    browR: 0.3,
    antenna: 0.5 + lv * 0.4 + sin(t * 3) * 0.05 * a,
    glow: 0.62 + lv * 0.38,
    mouthCurve: 0.7,
    armLiftR: 0.8,
    armFwdR: 1.0,
    elbowR: 2.2,
    fingerR: 0.1,
    cheekL: 0.1,
    cheekR: 0.1,
  };
};

/** Thinking: hand to the chin, eyes up and aside, antenna pulsing slowly. */
const thinking = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  return {
    headTilt: 0.1 + sin(t * 0.8) * 0.02 * a,
    headYaw: -0.2,
    headNod: -0.06,
    lookX: -0.5 + sin(t * 0.6) * 0.12 * a,
    lookY: 0.5,
    eyeOpen: 0.9,
    mouthCurve: 0.15,
    mouthPress: 0.4,
    mouthSkew: 0.3,
    browL: 0.5,
    browR: -0.1,
    browTilt: 0.15,
    armLiftR: 0.45,
    armFwdR: 1.25,
    elbowR: 2.15,
    fingerR: 0.65,
    wristR: 0.1,
    bodyTilt: 0.03,
    spineBend: 0.05,
    antenna: sin(t * 4) * 0.25 * a,
    glow: 0.6 + 0.3 * sin(t * 2.2) * a,
  };
};

/** Explaining: open palms, alternating arms, nods that emphasise. */
const explaining = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  const ph = t * 1.5;
  return {
    armFwdL: 0.55 + sin(ph) * 0.3 * a,
    armFwdR: 0.55 + sin(ph + Math.PI) * 0.3 * a,
    elbowL: 1.0 + sin(ph + 0.5) * 0.3 * a,
    elbowR: 1.0 + sin(ph + Math.PI + 0.5) * 0.3 * a,
    armLiftL: 0.35,
    armLiftR: 0.35,
    wristL: sin(ph) * 0.25 * a,
    wristR: sin(ph + Math.PI) * 0.25 * a,
    fingerL: 0.05,
    fingerR: 0.05,
    headNod: sin(t * 1.5) * 0.06 * a,
    headYaw: sin(t * 0.6) * 0.1 * a,
    browL: 0.25 + sin(ph * 2) * 0.15 * a,
    browR: 0.25 + sin(ph * 2 + 1) * 0.15 * a,
    mouthCurve: 0.8,
    mouthOpen: 0.1,
    glow: 0.75,
    spineBend: 0.05,
  };
};

/** Helping: an open hand held out, leaning in with a warm smile. */
const helping = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  return {
    armFwdR: 1.15 + sin(t * 1.2) * 0.04 * a,
    armLiftR: 0.35,
    elbowR: 0.35,
    wristR: 0.3,
    fingerR: 0,
    armFwdL: 0.3,
    armLiftL: 0.25,
    elbowL: 0.7,
    spineBend: 0.12,
    headTilt: 0.1,
    browL: 0.3,
    browR: 0.3,
    happy: 0.3,
    mouthCurve: 1,
    mouthOpen: 0.12,
    blush: 0.6,
    glow: 0.9,
    antenna: 0.3 + sin(t * 2) * 0.1 * a,
  };
};

/** Warning: calm and serious, both palms forward («stop, look»); the glow pulses at most about once a second. */
const warning = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  return {
    armFwdL: 1.45,
    armFwdR: 1.45,
    armLiftL: 0.15,
    armLiftR: 0.15,
    elbowL: 0.4,
    elbowR: 0.4,
    fingerL: 0,
    fingerR: 0,
    spineBend: -0.04,
    headNod: 0.06,
    lidsWide: 0.2,
    lidAngry: 0.2,
    browTilt: -0.3,
    browL: -0.05,
    browR: -0.05,
    mouthCurve: 0.05,
    mouthPress: 0.7,
    glow: 0.9 + sin(t * Math.PI * 1.6) * 0.2 * a,
    antenna: 0.6,
    blush: 0.1,
  };
};

/** Comforting: a hand on the heart, a gentle tilt of the head, slow swaying. */
const comforting = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  return {
    armFwdR: 0.7,
    armLiftR: 0.15,
    elbowR: 1.7,
    fingerR: 0.2,
    headTilt: 0.16 + sin(t * 0.7) * 0.02 * a,
    lidSad: 0.3,
    browTilt: 0.5,
    browL: 0.2,
    browR: 0.2,
    mouthCurve: 0.75,
    happy: 0.3,
    blush: 0.75,
    bodyTilt: sin(t * 0.9) * 0.04 * a,
    glow: 0.55,
    squash: 1 + sin(t * 0.9) * 0.01 * a,
  };
};

/** Sleeping: curled low, head down, eyes closed, slow deep breathing, antenna drooping. */
const sleeping = (c: ClipContext): P => {
  const a = amp(c);
  const t = c.t;
  const breath = sin(t * 0.7);
  return {
    crouch: 0.35,
    headNod: 0.5,
    spineBend: 0.15,
    sleepy: 1,
    eyeOpen: 0.02,
    mouthCurve: 0.4,
    mouthOpen: 0.04 + Math.max(0, breath) * 0.06 * a,
    squash: 1 + breath * 0.035 * a,
    armLiftL: 0.15,
    armLiftR: 0.15,
    antenna: -0.5,
    glow: 0.25,
    blush: 0.5,
    bob: -0.02,
  };
};

/** Dancing: a bouncing step, hips and shoulders swaying, arms alternating overhead. */
const dancing = (c: ClipContext): P => {
  const a = amp(c);
  const b = c.t * 3.2;
  const sw = sin(b);
  return {
    bob: Math.abs(sw) * 0.1 * a + 0.02,
    hipSway: sw * 0.07 * a,
    bodyTilt: sw * 0.12 * a,
    headTilt: -sw * 0.15 * a,
    headYaw: sin(b * 0.5) * 0.3 * a,
    spineTwist: sw * 0.2 * a,
    armLiftL: 1.3 + sw * 0.8 * (a || 0.3),
    armLiftR: 1.3 - sw * 0.8 * (a || 0.3),
    elbowL: 1.0 + Math.max(0, -sw) * 0.5,
    elbowR: 1.0 + Math.max(0, sw) * 0.5,
    legL: sw * 0.35 * a,
    legR: -sw * 0.35 * a,
    kneeL: Math.max(0, sw) * 0.5 * a,
    kneeR: Math.max(0, -sw) * 0.5 * a,
    happy: 0.7,
    mouthCurve: 1,
    mouthWide: 0.5,
    mouthOpen: 0.3,
    glow: 0.95,
    antenna: sin(b * 2) * 0.4 * a,
    blush: 0.8,
  };
};

// ------------------------------------------------------------------------------------------------ one-shots

/**
 * The greeting sequence. When `fresh` (the very first appearance) the character rises out of a soft glow, turns towards
 * the person, smiles, blinks, raises a hand and waves; when it is just a greeting later on, it starts already standing.
 */
const greeting = (c: ClipContext): P => {
  const e = c.elapsed;
  const m = c.motion;
  const fresh = !!c.fresh;
  const rise = fresh ? ease(0.0, 1.0, e) : 1;
  const turn = fresh ? 1 - ease(0.3, 1.3, e) : 0;
  const smile = ease(fresh ? 1.0 : 0.1, fresh ? 1.6 : 0.5, e);
  const t0 = fresh ? 1.3 : 0.3; // start of the blink
  const blink = e > t0 && e < t0 + 0.3 ? 1 - Math.abs((e - t0) / 0.15 - 1) : 0;
  const t1 = fresh ? 1.7 : 0.4; // hand goes up
  const raise = ease(t1, t1 + 0.5, e) * (1 - ease(t1 + 2.1, t1 + 2.7, e));
  const waveS = ease(t1 + 0.5, t1 + 0.8, e) * (1 - ease(t1 + 1.9, t1 + 2.3, e));
  return {
    presence: rise,
    crouch: fresh ? (1 - rise) * 0.45 * (m ? 1 : 0) : 0,
    squash: lerp(0.93, 1, rise),
    bodyYaw: turn * 0.7,
    headYaw: turn * 0.45,
    blinkL: blink,
    blinkR: blink,
    happy: smile * 0.55,
    mouthCurve: lerp(0.5, 1, smile),
    mouthOpen: 0.2 * smile,
    mouthWide: 0.3 * smile,
    armLiftR: 2.5 * raise,
    elbowR: lerp(0.1, 1.2, raise),
    wristR: sin(e * 10) * 0.25 * waveS * m,
    armSwingR: sin(e * 10) * 0.38 * waveS * m,
    fingerR: lerp(0.25, 0, raise),
    headTilt: 0.1 * smile,
    blush: lerp(0.35, 0.8, smile),
    glow: lerp(1.1, 0.95, ease(0, 2, e)),
    antenna: sin(e * 3) * 0.2 * m,
    bob: 0.04 * smile * m,
  };
};

/** Waving a hand at someone. */
const waving = (c: ClipContext): P => {
  const e = c.elapsed;
  const m = c.motion;
  return {
    armLiftR: 2.5,
    elbowR: 1.2,
    wristR: sin(e * 10) * 0.3 * m,
    armSwingR: sin(e * 10) * 0.4 * m * c.intensity,
    fingerR: 0,
    headTilt: 0.08,
    happy: 0.25,
    mouthCurve: 1,
    mouthWide: 0.3,
    glow: 0.8,
    antenna: sin(e * 3) * 0.2 * m,
  };
};

/** Pointing at something on the screen: the arm on that side lifts, the index finger extends, head and eyes follow. */
const pointing = (c: ClipContext): P => {
  const aim = c.aim ?? { x: 0.5, y: 0.2 };
  const ax = clamp(aim.x, -1, 1);
  const ay = clamp(aim.y, -1, 1);
  const left = ax >= 0; // the character's left arm is on the viewer's right
  const abs = Math.abs(ax);
  const lift = 0.5 + abs * 0.9 + Math.max(0, ay) * 0.5;
  const fwd = 0.75 - abs * 0.3;
  const side = left ? 'L' : 'R';
  const arm: P = {
    [`armLift${side}`]: lift,
    [`armFwd${side}`]: fwd,
    [`elbow${side}`]: 0.15,
    [`point${side}`]: 1,
    [`finger${side}`]: 1,
    [`wrist${side}`]: 0,
  } as P;
  return {
    ...arm,
    bodyYaw: ax * 0.25,
    headYaw: ax * 0.45,
    lookX: ax * 0.9,
    lookY: ay * 0.5,
    spineBend: 0.06,
    mouthCurve: 0.9,
    browL: 0.2,
    browR: 0.2,
    glow: 0.8,
  };
};

/** A quick surprised start: a little hop back, wide eyes, raised brows, an «o» mouth. */
const reacting = (c: ClipContext): P => {
  const e = c.elapsed;
  const a = amp(c);
  const pop = Math.exp(-e * 3.2);
  return {
    bob: 0.11 * pop * a,
    lidsWide: 0.9,
    browL: 0.9,
    browR: 0.9,
    mouthRound: 0.7,
    mouthCurve: 0.3,
    armLiftL: 0.7,
    armLiftR: 0.7,
    headNod: -0.12,
    spineBend: -0.1,
    glow: 1,
    squash: 1 + 0.03 * pop * a,
    antenna: 0.6,
  };
};

/** Celebrating: both arms up, hops, a broad open smile, full glow. */
const celebrating = (c: ClipContext): P => {
  const e = c.elapsed;
  const a = amp(c);
  const decay = 1 - ease(0.1, 0.9, e / 3.2);
  return {
    armLiftL: 2.4 + sin(e * 10) * 0.2 * a,
    armLiftR: 2.4 + sin(e * 10 + Math.PI) * 0.2 * a,
    elbowL: 0.4,
    elbowR: 0.4,
    fingerL: 0,
    fingerR: 0,
    bob: Math.abs(sin(e * 6.5)) * 0.14 * decay * a + 0.04,
    kneeL: Math.abs(sin(e * 6.5)) * 0.4 * decay * a,
    kneeR: Math.abs(sin(e * 6.5)) * 0.4 * decay * a,
    happy: 1,
    mouthCurve: 1,
    mouthOpen: 0.45,
    mouthWide: 0.5,
    blush: 1,
    glow: 1,
    spineBend: -0.08,
    antenna: sin(e * 8) * 0.3 * a,
  };
};

/** Laughing: shaking shoulders, head back, eyes squeezed into arcs, cheeks up. */
const laughing = (c: ClipContext): P => {
  const e = c.elapsed;
  const a = amp(c);
  return {
    mouthLaugh: 1,
    mouthCurve: 1,
    happy: 1,
    squint: 0.4,
    blush: 1,
    cheekL: 1,
    cheekR: 1,
    bob: sin(e * 16) * 0.025 * a,
    squash: 1 + sin(e * 16) * 0.015 * a,
    headNod: -0.15 + sin(e * 8) * 0.03 * a,
    headTilt: 0.1,
    spineBend: -0.12,
    shoulderL: 0.15 + sin(e * 16) * 0.1 * a,
    shoulderR: 0.15 + sin(e * 16) * 0.1 * a,
    armLiftL: 0.5,
    armLiftR: 0.5,
    elbowL: 0.9,
    elbowR: 0.9,
    glow: 0.9,
  };
};

// ------------------------------------------------------------------------------------------------ the table

const fx = (owner: string, kind: EffectRequest['kind'], strength: number, extra: Partial<EffectRequest> = {}): EffectRequest => ({ kind, owner, strength, ...extra });

export const CLIPS: Readonly<Record<ClipId, ClipDefinition>> = {
  idle: { id: 'idle', kind: 'loop', durationMs: 0, priority: 0, cooldownMs: 0, queueTtlMs: 0, attackMs: 0, releaseMs: 0, fn: idle },
  speaking: { id: 'speaking', kind: 'loop', durationMs: 0, priority: 1, cooldownMs: 0, queueTtlMs: 0, attackMs: 300, releaseMs: 400, fn: speaking },
  listening: { id: 'listening', kind: 'loop', durationMs: 0, priority: 1, cooldownMs: 0, queueTtlMs: 0, attackMs: 350, releaseMs: 400, effects: [fx('listening', 'ring', 0.35)], fn: listening },
  thinking: { id: 'thinking', kind: 'loop', durationMs: 0, priority: 1, cooldownMs: 0, queueTtlMs: 0, attackMs: 400, releaseMs: 400, effects: [fx('thinking', 'holo', 0.35)], fn: thinking },
  explaining: { id: 'explaining', kind: 'loop', durationMs: 0, priority: 1, cooldownMs: 0, queueTtlMs: 0, attackMs: 350, releaseMs: 400, fn: explaining },
  helping: { id: 'helping', kind: 'loop', durationMs: 0, priority: 2, cooldownMs: 0, queueTtlMs: 0, attackMs: 400, releaseMs: 400, effects: [fx('helping', 'aura', 0.45)], fn: helping },
  warning: { id: 'warning', kind: 'loop', durationMs: 0, priority: 5, cooldownMs: 0, queueTtlMs: 0, attackMs: 250, releaseMs: 500, effects: [fx('warning', 'warning', 0.5), fx('warning', 'shield', 0.4)], fn: warning },
  comforting: { id: 'comforting', kind: 'loop', durationMs: 0, priority: 2, cooldownMs: 0, queueTtlMs: 0, attackMs: 500, releaseMs: 500, effects: [fx('comforting', 'hearts', 0.35)], fn: comforting },
  sleeping: { id: 'sleeping', kind: 'loop', durationMs: 0, priority: 1, cooldownMs: 0, queueTtlMs: 0, attackMs: 900, releaseMs: 700, effects: [fx('sleeping', 'zzz', 0.4)], fn: sleeping },
  dancing: { id: 'dancing', kind: 'loop', durationMs: 6000, priority: 2, cooldownMs: 2000, queueTtlMs: 2500, attackMs: 400, releaseMs: 500, effects: [fx('dancing', 'music', 0.5), fx('dancing', 'sparkles', 0.4)], fn: dancing },

  greeting: { id: 'greeting', kind: 'oneshot', durationMs: 4300, priority: 4, cooldownMs: 4000, queueTtlMs: 3000, attackMs: 0, releaseMs: 500, effects: [fx('greeting', 'appear', 1), fx('greeting', 'wave', 0.6, { durationMs: 2600 })], fn: greeting },
  waving: { id: 'waving', kind: 'oneshot', durationMs: 2800, priority: 2, cooldownMs: 1500, queueTtlMs: 2000, attackMs: 250, releaseMs: 450, effects: [fx('waving', 'wave', 0.5, { durationMs: 2200 })], fn: waving },
  pointing: { id: 'pointing', kind: 'oneshot', durationMs: 2800, priority: 3, cooldownMs: 800, queueTtlMs: 1500, attackMs: 300, releaseMs: 450, effects: [fx('pointing', 'trails', 0.5, { durationMs: 1800 })], fn: pointing },
  reacting: { id: 'reacting', kind: 'oneshot', durationMs: 1500, priority: 3, cooldownMs: 600, queueTtlMs: 800, attackMs: 80, releaseMs: 400, effects: [fx('reacting', 'burst', 0.5, { durationMs: 700 })], fn: reacting },
  celebrating: { id: 'celebrating', kind: 'oneshot', durationMs: 3200, priority: 3, cooldownMs: 2500, queueTtlMs: 2000, attackMs: 200, releaseMs: 600, effects: [fx('celebrating', 'confetti', 0.8, { durationMs: 2800 }), fx('celebrating', 'achievement', 0.6, { durationMs: 2200 })], fn: celebrating },
  laughing: { id: 'laughing', kind: 'oneshot', durationMs: 2400, priority: 2, cooldownMs: 2000, queueTtlMs: 1500, attackMs: 200, releaseMs: 500, effects: [fx('laughing', 'sparkles', 0.4, { durationMs: 2000 })], fn: laughing },
};

export const clipDef = (id: ClipId): ClipDefinition => CLIPS[id];
