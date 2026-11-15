/**
 * Vinni 3D · the animation engine (pure logic, no browser): the sixteen modes, gesture scheduling (priority, cooldown,
 * queue, cancel), the 100 registry emotions (every one has a complete and different look; priority, cooldown, queue,
 * hold, cross-fade), blinking and glances, reduced motion, real-audio mouth, no jumps, determinism.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VINNI_EMOTION_BY_CODE, VINNI_EMOTION_REGISTRY } from '../../src/utils/vinniEmotions100.ts';
import { CLIP_IDS, FRAME_KEYS, FRAME_LIMITS, REST_FRAME, clampFrame, createFrame, type ClipId, type VinniFrame } from '../../src/features/vinni3d/VinniAnimationTypes.ts';
import { CLIPS } from '../../src/features/vinni3d/VinniAnimationRegistry.ts';
import { VinniAnimationController } from '../../src/features/vinni3d/VinniAnimationController.ts';
import { GestureController, MAX_QUEUE } from '../../src/features/vinni3d/VinniGestureController.ts';
import {
  ALL_EMOTION_CODES,
  BASE_RECIPES,
  EmotionController,
  EMOTION_QUEUE_MAX,
  MOTION_PATTERNS,
  SYMBOL_EFFECT,
  expressionFor,
  settledChannels,
} from '../../src/features/vinni3d/VinniEmotionController.ts';
import { EYE_RECIPES, FacialController, MOUTH_RECIPES } from '../../src/features/vinni3d/VinniFacialController.ts';
import { Fidget } from '../../src/features/vinni3d/VinniFidget.ts';

const STEP = 1 / 60;
const run = (a: VinniAnimationController, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) a.update(STEP);
  return a.frame;
};
const norm = (k: keyof VinniFrame) => {
  const l = FRAME_LIMITS[k] ?? [-3, 3];
  return l[1] - l[0];
};
const allFinite = (f: VinniFrame) => FRAME_KEYS.every((k) => Number.isFinite(f[k]));

// ------------------------------------------------------------------------------------------------ the sixteen modes

test('the registry has exactly the sixteen modes of the brief, each a complete clip', () => {
  assert.deepEqual([...CLIP_IDS].sort(), ['celebrating', 'comforting', 'dancing', 'explaining', 'greeting', 'helping', 'idle', 'laughing', 'listening', 'pointing', 'reacting', 'sleeping', 'speaking', 'thinking', 'warning', 'waving'].sort());
  for (const id of CLIP_IDS) {
    const c = CLIPS[id];
    assert.equal(c.id, id);
    assert.equal(typeof c.fn, 'function');
    assert.ok(c.attackMs >= 0 && c.releaseMs >= 0 && c.cooldownMs >= 0 && c.priority >= 0);
    if (c.kind === 'oneshot') assert.ok(c.durationMs > 0, `${id} has a duration`);
  }
});

test('every clip returns only known channels with finite values, in motion and in reduced motion', () => {
  for (const id of CLIP_IDS) {
    for (const motion of [1, 0]) {
      for (const t of [0, 0.4, 1.3, 2.9, 7.1]) {
        const p = CLIPS[id].fn({ t, elapsed: t, env: 1, motion, intensity: 1, aim: { x: 0.6, y: 0.3 }, level: 0.5, fresh: id === 'greeting' });
        for (const [k, v] of Object.entries(p)) {
          assert.ok((FRAME_KEYS as string[]).includes(k), `${id}: unknown channel ${k}`);
          assert.ok(Number.isFinite(v as number), `${id}.${k} at t=${t}`);
        }
      }
    }
  }
});

test('the modes look different from one another (no two clips produce the same frame)', () => {
  const seen = new Map<string, ClipId>();
  for (const id of CLIP_IDS) {
    const f = createFrame();
    Object.assign(f, CLIPS[id].fn({ t: 1.7, elapsed: 1.7, env: 1, motion: 1, intensity: 1, aim: { x: 0.5, y: 0.2 }, fresh: false }));
    clampFrame(f);
    const key = FRAME_KEYS.map((k) => f[k].toFixed(2)).join(',');
    assert.equal(seen.get(key), undefined, `${id} equals ${seen.get(key)}`);
    seen.set(key, id);
  }
});

test('every mode shows its meaning in the frame (spot checks)', () => {
  const a = new VinniAnimationController({ seed: 2 });
  const at = (m: ClipId, s = 2.2) => {
    const c = new VinniAnimationController({ seed: 2 });
    c.setMode(m);
    run(c, s);
    return c.frame;
  };
  void a;
  assert.ok(at('thinking').elbowR > 1.5 && at('thinking').lookY > 0.3, 'thinking: hand to the chin, eyes up');
  assert.ok(at('listening').antenna > 0.35 && at('listening').headTilt > 0.05, 'listening: antenna up, head tilted');
  assert.ok(at('sleeping').sleepy > 0.8 && at('sleeping').eyeOpen < 0.2 && at('sleeping').crouch > 0.2, 'sleeping: eyes closed, lowered');
  assert.ok(at('warning').mouthPress > 0.4 && at('warning').armFwdL > 1.2, 'warning: serious, palms forward');
  assert.ok(at('comforting').lidSad > 0.2 && at('comforting').blush > 0.5, 'comforting: soft eyes, blush');
  assert.ok(at('helping').armFwdR > 0.9 && at('helping').mouthCurve > 0.9, 'helping: hand held out, smiling');
  assert.ok(at('dancing', 3).armLiftL > 0.9, 'dancing: arms up');
  assert.ok(at('speaking').mouthOpen > 0.05, 'speaking: mouth rests slightly open');
  assert.ok(at('explaining').elbowL > 0.6 && at('explaining').fingerL < 0.3, 'explaining: open palms');
});

// ------------------------------------------------------------------------------------------------ the engine

test('the frame always stays finite and inside the limits, through every mode, gesture and emotion', () => {
  const a = new VinniAnimationController({ seed: 4 });
  a.appear();
  for (const m of ['thinking', 'listening', 'speaking', 'warning', 'sleeping', 'comforting', 'dancing', 'explaining', 'helping', 'idle'] as const) {
    a.setMode(m);
    run(a, 1.2);
    assert.ok(allFinite(a.frame), m);
  }
  for (const g of ['waving', 'pointing', 'reacting', 'celebrating', 'laughing', 'greeting'] as const) {
    a.playGesture({ id: g, force: true });
    run(a, 1.5);
    assert.ok(allFinite(a.frame), g);
  }
  for (const code of ALL_EMOTION_CODES) {
    a.setEmotion(code, { force: true });
    run(a, 0.25);
    assert.ok(allFinite(a.frame), `emotion ${code}`);
    for (const k of FRAME_KEYS) {
      const lim = FRAME_LIMITS[k];
      if (lim) assert.ok(a.frame[k] >= lim[0] - 1e-9 && a.frame[k] <= lim[1] + 1e-9, `${k} out of range in emotion ${code}`);
    }
  }
});

test('no jumps: switching modes, interrupting and cancelling gestures never moves a channel by a large part of its range in one frame', () => {
  const a = new VinniAnimationController({ seed: 3 });
  let prev = { ...a.frame };
  let worst = 0;
  let where = '';
  const step = (label: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const f = a.update(STEP);
      for (const k of FRAME_KEYS) {
        if (k === 'blinkL' || k === 'blinkR') continue; // a blink is quick by nature
        const d = Math.abs(f[k] - prev[k]) / norm(k);
        if (d > worst) {
          worst = d;
          where = `${label}:${k}`;
        }
      }
      prev = { ...f };
    }
  };
  step('idle', 120);
  for (const m of ['thinking', 'speaking', 'warning', 'sleeping', 'dancing', 'idle'] as const) {
    a.setMode(m);
    step(`mode:${m}`, 90);
  }
  a.playGesture({ id: 'waving' });
  step('wave', 40);
  a.playGesture({ id: 'celebrating', force: true }); // interrupts the wave
  step('interrupt', 40);
  a.cancelGesture();
  step('cancel', 60);
  a.setEmotion(12, { force: true });
  step('emo12', 80);
  a.setEmotion(55, { force: true }); // interrupts with a different emotion
  step('emo55', 80);
  a.clearEmotion();
  step('emo-clear', 80);
  assert.ok(worst < 0.2, `largest one-frame step ${worst.toFixed(3)} at ${where}`);
});

test('the idle never repeats: sampled at a fixed spacing the frames keep differing', () => {
  const a = new VinniAnimationController({ seed: 5 });
  const samples: number[] = [];
  for (let s = 0; s < 30; s++) {
    run(a, 1);
    samples.push(a.frame.headYaw + a.frame.headTilt * 3 + a.frame.bob * 7);
  }
  const distinct = new Set(samples.map((x) => x.toFixed(4)));
  assert.ok(distinct.size >= 28, `${distinct.size} distinct samples of 30`);
});

test('deterministic for a seed, different for another seed', () => {
  const mk = (seed: number) => {
    const a = new VinniAnimationController({ seed });
    run(a, 20);
    return FRAME_KEYS.map((k) => a.frame[k].toFixed(5)).join();
  };
  assert.equal(mk(11), mk(11));
  assert.notEqual(mk(11), mk(12));
});

test('a huge time step (tab in the background) is clamped and does not explode the frame', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.update(30);
  assert.ok(allFinite(a.frame));
  assert.ok(a.time.nowMs <= 101);
});

test('mode cross-fade: the new clip arrives gradually, not in one frame', () => {
  const a = new VinniAnimationController({ seed: 1 });
  run(a, 2);
  const before = a.frame.elbowR;
  a.setMode('thinking');
  const f1 = a.update(STEP).elbowR;
  assert.ok(Math.abs(f1 - before) < 0.2, 'first frame barely moves');
  run(a, 1.5);
  assert.ok(a.frame.elbowR > 1.7, 'but it gets there');
});

test('one-shot clips given as a mode are played as gestures', () => {
  const a = new VinniAnimationController();
  a.setMode('waving');
  assert.equal(a.currentMode, 'idle');
  assert.equal(a.debug().gesture, 'waving');
});

test('the greeting appears out of a glow: presence rises from 0, the hand goes up, effects «appear» and «wave» are issued', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.drainEffects();
  assert.equal(a.appear().status, 'started');
  assert.equal(a.frame.presence, 0);
  const kinds = a.drainEffects().filter((c) => c.op === 'start').map((c) => (c.op === 'start' ? c.request.kind : ''));
  assert.ok(kinds.includes('appear') && kinds.includes('wave'));
  run(a, 0.4);
  assert.ok(a.frame.presence > 0 && a.frame.presence < 0.9, 'rising');
  assert.ok(a.frame.crouch > 0.05, 'starts low');
  run(a, 2.4);
  assert.ok(a.frame.presence > 0.98);
  assert.ok(a.frame.armLiftR > 1.5, 'hand raised to wave');
  assert.ok(a.frame.happy > 0.3 && a.frame.mouthCurve > 0.8, 'smiling');
  run(a, 3);
  assert.equal(a.debug().gesture, null);
  assert.ok(a.frame.armLiftR < 0.3, 'hand lowered again');
});

test('a plain greeting later on does NOT rise out of the glow again: no «appear» effect, only the wave', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.drainEffects();
  a.playGesture({ id: 'greeting' });
  const kinds = a.drainEffects().filter((c) => c.op === 'start').map((c) => (c.op === 'start' ? c.request.kind : ''));
  assert.deepEqual(kinds, ['wave']);
  assert.ok(a.frame.presence === 1, 'and does not shrink the character');
});

test('the greeting sequence includes a blink', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.appear();
  let max = 0;
  for (let i = 0; i < 4 * 60; i++) max = Math.max(max, a.update(STEP).blinkL);
  assert.ok(max > 0.5, `blink peak ${max}`);
});

// ------------------------------------------------------------------------------------------------ real audio only

test('the mouth follows a real audio level and does NOT pretend to lip-sync when there is none', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.setMode('speaking');
  run(a, 2);
  const samples: number[] = [];
  for (let i = 0; i < 120; i++) samples.push(a.update(STEP).mouthOpen);
  assert.ok(Math.max(...samples) - Math.min(...samples) < 0.02, 'no audio: no syllable-like movement');
  a.setAudioLevel(0.9);
  run(a, 0.6);
  const loud = a.frame.mouthOpen;
  a.setAudioLevel(0.05);
  run(a, 0.6);
  const quiet = a.frame.mouthOpen;
  assert.ok(loud > quiet + 0.4, `loud ${loud}, quiet ${quiet}`);
});

test('the microphone level lifts the antenna and the glow while listening', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.setMode('listening');
  run(a, 1.5);
  const idleAntenna = a.frame.antenna;
  const idleGlow = a.frame.glow;
  a.setAudioLevel(0.9);
  run(a, 1);
  assert.ok(a.frame.antenna > idleAntenna + 0.2);
  assert.ok(a.frame.glow > idleGlow + 0.1);
});

// ------------------------------------------------------------------------------------------------ reduced motion

test('reduced motion: no blinking, no glances, no sway — still poses that keep their meaning', () => {
  const a = new VinniAnimationController({ seed: 2, reducedMotion: true });
  run(a, 10);
  const f1 = { ...a.frame };
  run(a, 7.3);
  for (const k of FRAME_KEYS) assert.ok(Math.abs(a.frame[k] - f1[k]) < 1e-3, `${k} still moves in reduced motion`);
  assert.equal(a.debug().blinks, 0);
  assert.equal(a.debug().shifts, 0);
  // a waving gesture is a raised hand, held, not swung
  a.playGesture({ id: 'waving', force: true });
  run(a, 1);
  const r1 = a.frame.armLiftR + a.frame.armSwingR;
  run(a, 0.3);
  assert.ok(a.frame.armLiftR > 2, 'hand is up');
  assert.ok(Math.abs(a.frame.armLiftR + a.frame.armSwingR - r1) < 0.02, 'and still');
});

test('switching reduced motion on and off at run time changes behaviour at once', () => {
  const a = new VinniAnimationController({ seed: 2 });
  run(a, 3);
  a.setReducedMotion(true);
  run(a, 3);
  const f = { ...a.frame };
  run(a, 2.1);
  assert.ok(FRAME_KEYS.every((k) => Math.abs(a.frame[k] - f[k]) < 1e-3));
  a.setReducedMotion(false);
  run(a, 2.1);
  assert.ok(FRAME_KEYS.some((k) => Math.abs(a.frame[k] - f[k]) > 1e-3));
});

test('intensity scales the movement, glow scales the brightness', () => {
  const amp = (intensity: number) => {
    const a = new VinniAnimationController({ seed: 2, intensity });
    a.setMode('dancing');
    let lo = 9;
    let hi = -9;
    run(a, 1);
    for (let i = 0; i < 300; i++) {
      const v = a.update(STEP).hipSway;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return hi - lo;
  };
  assert.ok(amp(1.4) > amp(0.4) * 2);
  const g = (glow: number) => {
    const a = new VinniAnimationController({ seed: 2, glow });
    run(a, 2);
    return a.frame.glow;
  };
  assert.ok(g(1.5) > g(0.5) * 2);
  assert.ok(g(0) < 0.01);
});

// ------------------------------------------------------------------------------------------------ gestures

test('gestures: priority, cooldown, queue, expiry, cancel (pure scheduler)', () => {
  const g = new GestureController();
  assert.equal(g.request({ id: 'waving' }, 0).status, 'started');
  assert.equal(g.playing, 'waving');
  // the same gesture again too soon: cooldown
  assert.deepEqual(g.request({ id: 'waving' }, 500), { status: 'rejected', reason: 'cooldown' });
  // a stronger gesture interrupts
  assert.equal(g.request({ id: 'greeting', durationMs: 1200 }, 600).status, 'interrupted');
  assert.equal(g.playing, 'greeting');
  assert.equal(g.current(700).length, 2, 'the interrupted wave is still fading: cross-fade, no jump');
  // a weaker one waits
  assert.equal(g.request({ id: 'laughing' }, 800).status, 'queued');
  assert.deepEqual(g.waiting, ['laughing']);
  // a weaker one with queue:false is refused
  assert.deepEqual(g.request({ id: 'waving', queue: false, force: true }, 900), { status: 'rejected', reason: 'no-queue' });
  // when the greeting ends the queued gesture starts
  g.update(600 + 1200 + 10);
  assert.equal(g.playing, 'laughing');
  assert.deepEqual(g.waiting, []);
  // a gesture that waited longer than its time-to-live is dropped instead of playing late
  const late = new GestureController();
  late.request({ id: 'greeting' }, 0);
  late.request({ id: 'laughing' }, 100);
  late.update(CLIPS.greeting.durationMs + 50);
  assert.equal(late.playing, null);
  assert.equal(late.stats.dropped, 1);
  // the queue never exceeds its limit and entries expire
  const q = new GestureController();
  q.request({ id: 'warning' as ClipId, durationMs: 60_000 }, 0);
  const ids: ClipId[] = ['waving', 'laughing', 'reacting', 'celebrating', 'dancing'];
  const results = ids.map((id) => q.request({ id, priority: 1 }, 10).status);
  assert.ok(results.filter((r) => r === 'queued').length <= MAX_QUEUE);
  assert.ok(q.waiting.length <= MAX_QUEUE);
  q.update(10 + 10_000);
  assert.deepEqual(q.waiting, [], 'waiting gestures that were not served in time are dropped');
  assert.ok(q.stats.dropped >= 1);
  // cancel fades softly and clears the queue
  const c = new GestureController();
  c.request({ id: 'celebrating' }, 0);
  c.request({ id: 'laughing' }, 100);
  c.cancel(1000);
  assert.deepEqual(c.waiting, []);
  const w1 = c.current(1010)[0]?.weight ?? 0;
  assert.ok(w1 > 0 && w1 <= 1);
  c.update(1000 + 800);
  assert.equal(c.playing, null);
  assert.equal(c.stats.cancelled, 1);
});

test('gesture weight rises softly and falls softly', () => {
  const g = new GestureController();
  g.request({ id: 'celebrating' }, 0);
  const gesture = g.playingGesture!;
  const ws = [0, 50, 100, 200, 1000, 2900, 3100, 3199].map((t) => g.weight(gesture, t));
  assert.ok(ws[0] < 0.05 && ws[3] > 0.9 && ws[4] === 1);
  assert.ok(ws[5] < 1 && ws[7] < 0.1);
  for (let i = 1; i < 4; i++) assert.ok(ws[i] >= ws[i - 1]);
});

test('through the engine: a lower-priority gesture waits behind the greeting and then plays', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.playGesture({ id: 'greeting', durationMs: 1000 });
  assert.equal(a.playGesture({ id: 'laughing' }).status, 'queued');
  run(a, 1.2);
  assert.equal(a.debug().gesture, 'laughing');
  run(a, 3);
  assert.equal(a.debug().gesture, null);
});

test('pointing aims the correct arm and turns head and eyes towards the target', () => {
  const at = (x: number, y: number) => {
    const a = new VinniAnimationController({ seed: 1 });
    a.setAim({ x, y });
    a.playGesture({ id: 'pointing' });
    run(a, 1.4);
    return a.frame;
  };
  const right = at(0.8, 0.2);
  const left = at(-0.8, 0.2);
  assert.ok(right.pointL > 0.9 && right.fingerL > 0.9 && right.armLiftL > 0.9 && left.pointL < 0.1);
  assert.ok(left.pointR > 0.9 && left.armLiftR > 0.9 && right.pointR < 0.1);
  assert.ok(right.headYaw > 0.15 && left.headYaw < -0.15);
  assert.ok(right.lookX > 0.4 && left.lookX < -0.4);
});

// ------------------------------------------------------------------------------------------------ 100 emotions

test('the registry still holds the 100 emotions and every one is connected to the 3D character', () => {
  assert.equal(VINNI_EMOTION_REGISTRY.length, 100);
  assert.equal(ALL_EMOTION_CODES.length, 100);
  for (const e of VINNI_EMOTION_REGISTRY) {
    const look = expressionFor(e);
    assert.equal(look.code, e.code);
    assert.ok(Object.keys(look.face).length >= 3, `${e.id}: face`);
    assert.ok(Object.keys(look.body).length >= 4, `${e.id}: body`);
    assert.ok(look.effects.length >= 2 && look.effects.every((x) => x.strength > 0 && x.strength <= 1), `${e.id}: effects`);
    assert.ok(look.holdMs >= 4000);
    const m = look.motion(1.3, 1);
    assert.ok(Object.values(m).every((v) => Number.isFinite(v as number)), `${e.id}: motion`);
    // every channel the look sets is a known channel
    for (const k of [...Object.keys(look.face), ...Object.keys(look.body)]) assert.ok((FRAME_KEYS as string[]).includes(k), `${e.id}: ${k}`);
  }
});

test('every eye variant, mouth variant, motion pattern, base state and particle symbol of the registry is handled', () => {
  const eyes = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.eyeVariant));
  const mouths = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.mouthVariant));
  const motions = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.motionPattern));
  const bases = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.baseState));
  const symbols = new Set(VINNI_EMOTION_REGISTRY.map((e) => e.particleSymbol));
  for (const v of eyes) assert.ok(EYE_RECIPES[v] && Object.keys(EYE_RECIPES[v]).length, `eye ${v}`);
  for (const v of mouths) assert.ok(MOUTH_RECIPES[v] && Object.keys(MOUTH_RECIPES[v]).length, `mouth ${v}`);
  for (const v of motions) assert.equal(typeof MOTION_PATTERNS[v], 'function', `motion ${v}`);
  for (const v of bases) assert.ok(BASE_RECIPES[v], `base ${v}`);
  for (const s of symbols) assert.ok(SYMBOL_EFFECT[s], `symbol ${s} has an effect`);
});

test('the recipes themselves are different from each other (15 eyes, 12 mouths, 10 motions, 23 base states)', () => {
  const distinct = (o: Record<string, unknown>) => new Set(Object.values(o).map((v) => JSON.stringify(v))).size;
  assert.equal(distinct(EYE_RECIPES), Object.keys(EYE_RECIPES).length);
  assert.equal(distinct(MOUTH_RECIPES), Object.keys(MOUTH_RECIPES).length);
  const pats = Object.fromEntries(Object.entries(MOTION_PATTERNS).map(([k, f]) => [k, [f(0.7, 1), f(1.9, 1)]]));
  assert.equal(distinct(pats), Object.keys(MOTION_PATTERNS).length);
  const bases = Object.fromEntries(Object.entries(BASE_RECIPES).filter(([k]) => !['blink', 'look_around', 'speaking'].includes(k)));
  assert.equal(distinct(bases), Object.keys(bases).length);
});

test('all 100 emotions look different: no two share a pose (pairwise distance over all 70+ channels)', () => {
  const vec = (code: number) => {
    const c = settledChannels(expressionFor(VINNI_EMOTION_BY_CODE[code]));
    return FRAME_KEYS.map((k) => (((c[k] as number | undefined) ?? REST_FRAME[k]) - REST_FRAME[k]) / norm(k));
  };
  const V = ALL_EMOTION_CODES.map(vec);
  let min = Infinity;
  let pair = '';
  for (let i = 0; i < V.length; i++)
    for (let j = i + 1; j < V.length; j++) {
      const d = Math.sqrt(V[i].reduce((s, x, k) => s + (x - V[j][k]) ** 2, 0));
      if (d < min) {
        min = d;
        pair = `${ALL_EMOTION_CODES[i]}–${ALL_EMOTION_CODES[j]}`;
      }
    }
  assert.ok(min >= 0.05, `closest pair ${pair}: ${min.toFixed(4)}`);
});

test('the emotions differ in every part the brief lists: eyes, mouth, brows, head, arms, torso, glow, effects', () => {
  const looks = ALL_EMOTION_CODES.map((c) => settledChannels(expressionFor(VINNI_EMOTION_BY_CODE[c])));
  const spread = (k: keyof VinniFrame) => new Set(looks.map((l) => ((l[k] as number | undefined) ?? REST_FRAME[k]).toFixed(2))).size;
  assert.ok(spread('eyeOpen') + spread('lidsWide') + spread('happy') + spread('squint') >= 10, 'eyes');
  assert.ok(spread('mouthCurve') >= 5 && spread('mouthRound') >= 3 && spread('mouthLaugh') >= 2, 'mouth');
  assert.ok(spread('browL') >= 5 && spread('browTilt') >= 4, 'brows');
  assert.ok(spread('headTilt') >= 30 && spread('headYaw') >= 4, 'head');
  assert.ok(spread('armLiftL') >= 30 && spread('armLiftR') >= 30 && spread('elbowR') >= 5, 'arms');
  assert.ok(spread('spineBend') >= 6 && spread('crouch') >= 3, 'torso');
  assert.ok(spread('glow') >= 5, 'glow');
  const kinds = new Set(ALL_EMOTION_CODES.map((c) => expressionFor(VINNI_EMOTION_BY_CODE[c]).effects[0].kind));
  assert.ok(kinds.size >= 12, `${kinds.size} effect kinds`);
  const gestures = new Set(ALL_EMOTION_CODES.map((c) => expressionFor(VINNI_EMOTION_BY_CODE[c]).gesture).filter(Boolean));
  assert.ok(gestures.size >= 3);
});

test('priority: a weaker emotion waits behind a stronger one and plays after it', () => {
  const e = new EmotionController();
  assert.equal(e.request(55, 0, { holdMs: 2000 }).status, 'started'); // warning, priority 5
  assert.deepEqual(e.request(3, 100), { status: 'queued', reason: 'ok', code: 3 });
  assert.deepEqual(e.waiting, [3]);
  assert.deepEqual(e.request(1, 150, { queue: false }), { status: 'rejected', reason: 'lower-priority', code: 1 });
  // a stronger or equal one interrupts
  assert.equal(e.request(58, 200, { holdMs: 2000 }).status, 'interrupted'); // danger, priority 5
  assert.equal(e.current?.code, 58);
  e.update(200 + 2000 + 10);
  assert.equal(e.current?.code, 3, 'the queued emotion shows once the strong one is over');
});

test('an explicit priority wins over the registry\'s: a reaction (4) beats a touch (3) but never a warning (5)', () => {
  const e = new EmotionController();
  assert.equal(e.request(71, 0).status, 'started'); // touch, registry priority 3
  assert.equal(e.request(5, 100, { priority: 4 }).status, 'interrupted');
  assert.equal(e.current?.code, 5);
  assert.equal(e.request(55, 200, { priority: 5 }).status, 'interrupted');
  assert.equal(e.request(66, 300, { priority: 4 }).status, 'queued', 'waits behind the warning');
  const plain = new EmotionController();
  plain.request(71, 0);
  assert.equal(plain.request(5, 100).status, 'queued', 'without it the registry\'s own priority rules');
});

test('cooldown: the same emotion cannot restart too soon, but asking again while it shows just extends it', () => {
  const e = new EmotionController();
  assert.equal(e.request(12, 0).status, 'started');
  const again = e.request(12, 1000);
  assert.equal(again.status, 'refreshed');
  e.update(5300);
  assert.equal(e.current?.code, 12, 'extended');
  e.update(7000);
  assert.equal(e.current, null);
  // after it ended, within the cooldown, the same code is refused
  const e2 = new EmotionController();
  e2.request(55, 0, { holdMs: 1000 }); // cooldown 1500
  e2.update(1200);
  assert.equal(e2.current, null);
  assert.deepEqual(e2.request(55, 1300), { status: 'rejected', reason: 'cooldown', code: 55 });
  assert.equal(e2.request(55, 1600).status, 'started');
  assert.equal(e2.stats.rejectedCooldown, 1);
});

test('emotion queue is bounded and expires; clear fades softly; unknown codes are refused; sticky stays', () => {
  const e = new EmotionController();
  e.request(55, 0);
  const codes = [1, 2, 3, 4, 5, 6];
  codes.forEach((c, i) => e.request(c, 10 + i));
  assert.ok(e.waiting.length <= EMOTION_QUEUE_MAX);
  e.update(10 + 5000);
  assert.ok(e.stats.dropped >= 1);
  assert.deepEqual(e.request(999, 0), { status: 'rejected', reason: 'unknown-code', code: 999 });
  const s = new EmotionController();
  s.request(22, 0, { sticky: true });
  s.update(60_000);
  assert.equal(s.current?.code, 22);
  s.clear(60_000);
  assert.ok((s.layers(60_300)[0]?.weight ?? 0) > 0, 'still fading at 300 ms');
  s.update(60_000 + 800);
  assert.equal(s.current, null);
});

test('cross-fade between emotions: the previous look fades while the new one arrives (never a snap)', () => {
  const e = new EmotionController();
  e.request(1, 0);
  e.request(41, 4000, { force: true }); // interrupts (equal priority)
  const early = e.layers(4050);
  assert.equal(early.length, 2);
  assert.ok(early[0].weight > 0.7 && early[1].weight < 0.3);
  const late = e.layers(4600);
  assert.equal(late.length, 1);
});

test('the registry\'s own event rules drive the controller (scam danger → 58, touch → 71, night → 50)', () => {
  const e = new EmotionController();
  assert.equal(e.requestForContext({ event: 'scam_danger' }, 0).code, 58);
  const e2 = new EmotionController();
  assert.equal(e2.requestForContext({ event: 'user_touch' }, 0).code, 71);
  const e3 = new EmotionController();
  assert.equal(e3.requestForContext({ hourOfDay: 23 }, 0).code, 50);
});

test('through the engine: an emotion changes the face and body, then fades back; its effects are issued and stopped', () => {
  const a = new VinniAnimationController({ seed: 1 });
  run(a, 2);
  a.drainEffects();
  const d = a.setEmotion(13, { holdMs: 3000 }); // amazement: star eyes, «o» mouth
  assert.equal(d.status, 'started');
  run(a, 1.5);
  assert.ok(a.frame.lidsWide > 0.4 && a.frame.mouthRound > 0.7, 'wide eyes and round mouth');
  const cmds = a.drainEffects();
  assert.ok(cmds.some((c) => c.op === 'start' && c.request.owner === 'emotion'));
  assert.ok(cmds.some((c) => c.op === 'stop' && c.owner === 'emotion'));
  run(a, 4);
  assert.equal(a.debug().emotion, null);
  assert.ok(a.frame.lidsWide < 0.1 && a.frame.mouthRound < 0.1, 'back to calm');
});

test('an emotion with a gesture (wave, celebration, dance) plays it once at its start', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.setEmotion(7); // greeting emotion: wave
  assert.equal(a.debug().gesture, 'waving');
  const b = new VinniAnimationController({ seed: 1 });
  b.setEmotion(34); // joy for the user: celebration
  assert.equal(b.debug().gesture, 'celebrating');
});

test('while speaking, an emotion does not take over the mouth opening (the speech owns it)', () => {
  const a = new VinniAnimationController({ seed: 1 });
  a.setMode('speaking');
  a.setAudioLevel(0.1);
  a.setEmotion(42, { force: true }); // yawning: wide open mouth
  run(a, 2);
  assert.ok(a.frame.mouthOpen < 0.3);
});

test('mode changes emit stop/start effect commands for the modes involved', () => {
  const a = new VinniAnimationController();
  a.drainEffects();
  a.setMode('sleeping');
  const c = a.drainEffects();
  assert.deepEqual(c.filter((x) => x.op === 'stop').map((x) => (x.op === 'stop' ? x.owner : '')), ['idle']);
  assert.ok(c.some((x) => x.op === 'start' && x.request.kind === 'zzz'));
  a.setMode('sleeping');
  assert.equal(a.drainEffects().length, 0, 'same mode again does nothing');
});

// ------------------------------------------------------------------------------------------------ blinking and micro life

test('blinks: random but regular enough, sometimes double, never while the eyes are closed, none in reduced motion', () => {
  const f = new FacialController(3, 0);
  const o = { motion: 1 };
  let peaks = 0;
  let inBlink = false;
  let t = 0;
  for (; t < 120; t += 1 / 60) {
    f.update(t, o);
    const b = f.blink(t, o);
    assert.ok(b >= 0 && b <= 1);
    if (b > 0.9 && !inBlink) {
      peaks++;
      inBlink = true;
    }
    if (b < 0.1) inBlink = false;
  }
  assert.ok(peaks >= 20 && peaks <= 55, `${peaks} blinks in 2 minutes`);
  assert.ok(f.glances >= 25, `${f.glances} glances`);
  const closed = new FacialController(3, 0);
  for (let s = 0; s < 20; s += 1 / 60) {
    closed.update(s, { motion: 1, eyesClosed: true });
    assert.equal(closed.blink(s, { motion: 1, eyesClosed: true }), 0);
  }
  // a blink that had already begun is not drawn once the eyes are closed (falling asleep mid-blink)
  const mid = new FacialController(3, 0);
  mid.blinkNow(5);
  assert.ok(mid.blink(5.05, { motion: 1 }) > 0);
  assert.equal(mid.blink(5.05, { motion: 1, eyesClosed: true }), 0);
  const still = new FacialController(3, 0);
  for (let s = 0; s < 20; s += 1 / 60) {
    still.update(s, { motion: 0 });
    assert.equal(still.blink(s, { motion: 0 }), 0);
    assert.deepEqual(still.gaze({ motion: 0 }), { x: 0, y: 0 });
  }
});

test('gaze follows a target and stays inside the limits', () => {
  const f = new FacialController(3, 0);
  f.setTarget({ x: 5, y: -5 });
  const g = f.gaze({ motion: 1 });
  assert.ok(g.x > 0.7 && g.x <= 1.2 && g.y < -0.4);
  f.setTarget(null);
  assert.equal(f.hasTarget, false);
});

test('fidget: posture shifts and antenna twitches happen at random times, ease in and out, and are off in reduced motion', () => {
  const f = new Fidget(9, 0);
  let maxStep = 0;
  let prev = 0;
  for (let t = 0; t < 120; t += 1 / 60) {
    const p = f.update(t, 1);
    const v = (p.bodyTilt ?? 0) + (p.headYaw ?? 0);
    maxStep = Math.max(maxStep, Math.abs(v - prev));
    prev = v;
  }
  assert.ok(f.shifts >= 6 && f.shifts <= 25, `${f.shifts} shifts`);
  assert.ok(f.twitches >= 2, `${f.twitches} twitches`);
  assert.ok(maxStep < 0.01, `smooth, largest step ${maxStep}`);
  assert.deepEqual(new Fidget(9, 0).update(1000, 0), {});
});
