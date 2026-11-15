/**
 * Vinni 3D · effects (pure logic): every effect kind of the brief does something visible, budgets per quality tier hold,
 * «turn effects off», «reduce particles» and «reduce motion» are obeyed, nothing flashes, owners can stop their effects,
 * a repeated request restarts instead of stacking, and the numbers stay finite.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EFFECT_KINDS,
  EffectSystem,
  MAX_LIGHT_CHANGE_PER_S,
  MAX_PULSE_HZ,
  PALETTE,
  SHAPE,
  TIER_BUDGET,
  hexToRgb,
  pulse,
  softColor,
} from '../../src/features/vinni3d/VinniEffectSystem.ts';
import { VinniAnimationController } from '../../src/features/vinni3d/VinniAnimationController.ts';
import { CLIPS } from '../../src/features/vinni3d/VinniAnimationRegistry.ts';
import { ALL_EMOTION_CODES, expressionFor } from '../../src/features/vinni3d/VinniEmotionController.ts';
import { VINNI_EMOTION_BY_CODE } from '../../src/utils/vinniEmotions100.ts';
import type { EffectKind } from '../../src/features/vinni3d/VinniAnimationTypes.ts';

const STEP = 1 / 60;
const run = (s: EffectSystem, seconds: number, ctx = {}) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) s.update(STEP, ctx);
};
const visible = (s: EffectSystem) => s.stats.alive > 0 || s.aura.alpha > 0.01 || s.shield > 0.01 || s.holo.alpha > 0.01 || s.rings.length > 0 || s.glowBoost > 0.01;

test('the brief lists eighteen effects (plus snow, music, zzz): every kind exists and DRAWS something', () => {
  const brief: EffectKind[] = ['aura', 'ring', 'particles', 'glowPulse', 'sparkles', 'trails', 'burst', 'holo', 'bloom', 'appear', 'confetti', 'achievement', 'hearts', 'warning', 'shield', 'teleport', 'wave'];
  for (const k of brief) assert.ok(EFFECT_KINDS.includes(k), k);
  for (const k of EFFECT_KINDS) {
    const s = new EffectSystem({ tier: 'high' });
    assert.equal(s.request({ kind: k, owner: 'test', strength: 0.8 }), true);
    let seen = false;
    for (let i = 0; i < 240 && !seen; i++) {
      s.update(STEP, { aim: { x: 0.6, y: 0.2 } });
      seen = visible(s);
    }
    assert.ok(seen, `${k} never showed anything`);
  }
});

test('particle shapes: hearts are emitted by hearts, stars by achievement, notes by music, «z» by zzz, squares by confetti', () => {
  const shapesOf = (k: EffectKind) => {
    const s = new EffectSystem({ tier: 'high' });
    s.request({ kind: k, owner: 't', strength: 1 });
    const got = new Set<number>();
    for (let i = 0; i < 300; i++) {
      s.update(STEP);
      for (let p = 0; p < s.buffers.count; p++) if (s.buffers.alpha[p] > 0.01) got.add(s.buffers.shape[p]);
    }
    return got;
  };
  assert.ok(shapesOf('hearts').has(SHAPE.heart));
  assert.ok(shapesOf('achievement').has(SHAPE.star));
  assert.ok(shapesOf('music').has(SHAPE.note));
  assert.ok(shapesOf('zzz').has(SHAPE.zed));
  assert.ok(shapesOf('confetti').has(SHAPE.square));
  assert.ok(shapesOf('sparkles').has(SHAPE.sparkle));
});

test('the budgets are the ones documented (particles / rings / simultaneous effects / dome)', () => {
  assert.deepEqual(TIER_BUDGET.high, { particles: 120, rings: 3, concurrent: 6, shield: true });
  assert.deepEqual(TIER_BUDGET.medium, { particles: 60, rings: 2, concurrent: 5, shield: true });
  assert.deepEqual(TIER_BUDGET.low, { particles: 20, rings: 1, concurrent: 3, shield: false });
});

test('budgets: no tier ever has more particles, rings or simultaneous effects than allowed; the low tier has no dome', () => {
  for (const tier of ['high', 'medium', 'low'] as const) {
    const b = TIER_BUDGET[tier];
    const s = new EffectSystem({ tier });
    assert.equal(s.cap, b.particles);
    let maxAlive = 0;
    let maxRings = 0;
    let maxActive = 0;
    let maxShield = 0;
    for (let round = 0; round < 3; round++) {
      EFFECT_KINDS.forEach((k, i) => s.request({ kind: k, owner: `o${k}`, strength: 0.4 + (i % 5) * 0.12 }));
      for (let i = 0; i < 180; i++) {
        s.update(STEP, { aim: { x: 0.5, y: 0.1 } });
        maxAlive = Math.max(maxAlive, s.stats.alive);
        maxRings = Math.max(maxRings, s.rings.length);
        maxActive = Math.max(maxActive, s.stats.active);
        maxShield = Math.max(maxShield, s.shield);
      }
    }
    assert.ok(maxAlive <= b.particles, `${tier}: ${maxAlive} particles`);
    assert.ok(maxRings <= b.rings, `${tier}: ${maxRings} rings`);
    assert.ok(maxActive <= b.concurrent, `${tier}: ${maxActive} effects`);
    if (!b.shield) assert.equal(maxShield, 0, 'no dome on the low tier');
    assert.ok(s.stats.evicted > 0 || tier === 'high', `${tier}: the weakest effects were dropped`);
  }
  assert.ok(TIER_BUDGET.high.particles > TIER_BUDGET.medium.particles && TIER_BUDGET.medium.particles > TIER_BUDGET.low.particles);
});

test('particles that do not fit are dropped and counted, never crash or overwrite live ones', () => {
  const s = new EffectSystem({ tier: 'low' });
  let ok = 0;
  for (let i = 0; i < 100; i++) if (s.spawn({ x: 0, y: 1, z: 0, life: 5, size: 0.1, color: PALETTE.sky, shape: SHAPE.dot })) ok++;
  assert.equal(ok, TIER_BUDGET.low.particles);
  assert.equal(s.stats.dropped, 100 - ok);
});

test('«reduce particles» is a hard limit on the pool, not only a lower emission rate', () => {
  const s = new EffectSystem({ tier: 'high', reduceParticles: true });
  let ok = 0;
  for (let i = 0; i < 200; i++) if (s.spawn({ x: 0, y: 1, z: 0, life: 5, size: 0.1, color: PALETTE.sky, shape: SHAPE.dot })) ok++;
  assert.equal(ok, Math.floor(TIER_BUDGET.high.particles * 0.35));
  const still = new EffectSystem({ tier: 'high', reducedMotion: true });
  assert.equal(still.spawn({ x: 0, y: 1, z: 0, life: 5, size: 0.1, color: PALETTE.sky, shape: SHAPE.dot }), false);
});

test('«turn effects off»: nothing is started, nothing is drawn, and switching off clears what was showing', () => {
  const s = new EffectSystem({ tier: 'high', enabled: false });
  assert.equal(s.request({ kind: 'sparkles', owner: 't', strength: 1 }), false);
  run(s, 2);
  assert.equal(visible(s), false);
  const on = new EffectSystem({ tier: 'high' });
  on.request({ kind: 'confetti', owner: 't', strength: 1 });
  on.request({ kind: 'shield', owner: 't', strength: 1 });
  run(on, 1.5);
  assert.ok(visible(on));
  on.configure({ enabled: false });
  on.update(STEP);
  assert.equal(on.stats.alive, 0);
  assert.equal(on.shield, 0);
  assert.equal(on.aura.alpha, 0);
});

test('«reduce particles»: at most about a third of the particles and a lower emission rate', () => {
  const peak = (reduce: boolean) => {
    const s = new EffectSystem({ tier: 'high', reduceParticles: reduce });
    s.request({ kind: 'confetti', owner: 'a', strength: 1 });
    s.request({ kind: 'sparkles', owner: 'b', strength: 1 });
    let m = 0;
    for (let i = 0; i < 200; i++) {
      s.update(STEP);
      m = Math.max(m, s.stats.alive);
    }
    return m;
  };
  const full = peak(false);
  const reduced = peak(true);
  assert.ok(reduced <= Math.floor(TIER_BUDGET.high.particles * 0.35), `${reduced}`);
  assert.ok(reduced < full * 0.6, `${reduced} vs ${full}`);
  assert.ok(reduced > 0, 'still something');
});

test('«reduce motion»: no moving particles at all; rings and halos stay still; the soft light remains', () => {
  const s = new EffectSystem({ tier: 'high', reducedMotion: true });
  for (const k of ['sparkles', 'confetti', 'hearts', 'appear', 'warning', 'ring', 'shield', 'aura', 'burst'] as EffectKind[]) s.request({ kind: k, owner: k, strength: 0.8 });
  let peakAlive = 0;
  for (let i = 0; i < 90; i++) {
    s.update(STEP);
    peakAlive = Math.max(peakAlive, s.stats.alive);
  }
  const r1 = s.rings.map((r) => r.r);
  const a1 = s.aura.alpha;
  for (let i = 0; i < 54; i++) {
    s.update(STEP);
    peakAlive = Math.max(peakAlive, s.stats.alive);
  }
  assert.equal(peakAlive, 0, 'no particle was ever alive');
  assert.equal(s.stats.spawned, 0);
  assert.deepEqual(s.rings.map((r) => r.r), r1, 'rings do not expand');
  assert.ok(Math.abs(s.aura.alpha - a1) < 1e-6, 'light does not pulse');
  assert.ok(s.aura.alpha > 0.1 && s.shield > 0.1, 'but the soft light and the dome are there');
  assert.equal(s.holo.angle, 0, 'holographic rings do not turn');
});

test('nothing flashes: pulses are clamped to 1.5 Hz and every output changes by only a little per frame', () => {
  assert.ok(MAX_PULSE_HZ <= 1.5);
  // a «10 Hz» request cannot exceed the limit: its curve is the 1.5 Hz curve
  for (let t = 0; t < 3; t += 0.013) assert.equal(pulse(t, 10), pulse(t, MAX_PULSE_HZ));
  const s = new EffectSystem({ tier: 'high' });
  for (const k of EFFECT_KINDS) s.request({ kind: k, owner: k, strength: 1 });
  let prev = { aura: 0, shield: 0, holo: 0, glow: 0 };
  let worst = 0;
  let ringStep = 0;
  let prevRings = 0;
  for (let i = 0; i < 600; i++) {
    s.update(STEP, { aim: { x: 0.4, y: 0.2 } });
    const cur = { aura: s.aura.alpha, shield: s.shield, holo: s.holo.alpha, glow: s.glowBoost };
    for (const k of Object.keys(cur) as Array<keyof typeof cur>) worst = Math.max(worst, Math.abs(cur[k] - prev[k]));
    prev = cur;
    const total = s.rings.reduce((a, r) => a + r.alpha, 0);
    ringStep = Math.max(ringStep, Math.abs(total - prevRings));
    prevRings = total;
    // never covers the screen: the soft light and the dome stay translucent
    assert.ok(s.aura.alpha <= 0.55 && s.shield <= 0.6 && s.holo.alpha <= 0.7 && s.glowBoost <= 0.4);
  }
  assert.ok(worst <= MAX_LIGHT_CHANGE_PER_S * STEP + 1e-9, `a light output changed by ${worst} in one frame`);
  assert.ok(ringStep < 0.35, `rings changed by ${ringStep} in one frame`);
});

test('an effect with a duration ends by itself; one without a duration lives until its owner stops it, and fades out', () => {
  const s = new EffectSystem({ tier: 'high' });
  s.request({ kind: 'burst', owner: 'x', strength: 1 }); // 0.8 s
  s.request({ kind: 'hearts', owner: 'mode', strength: 1 }); // endless
  run(s, 3);
  assert.deepEqual(s.active.map((a) => a.kind), ['hearts']);
  s.stop('mode');
  run(s, 0.3);
  assert.equal(s.active.length, 1, 'still fading');
  run(s, 1.2);
  assert.equal(s.active.length, 0);
  run(s, 4);
  assert.equal(s.stats.alive, 0, 'the last particles die out');
  assert.ok(s.aura.alpha < 0.001);
});

test('the same owner asking for the same effect again restarts it instead of stacking copies', () => {
  const s = new EffectSystem({ tier: 'high' });
  for (let i = 0; i < 5; i++) s.request({ kind: 'sparkles', owner: 'emotion', strength: 0.5 });
  assert.equal(s.active.length, 1);
  s.request({ kind: 'sparkles', owner: 'other', strength: 0.5 });
  assert.equal(s.active.length, 2);
});

test('the weakest effect is the one dropped when too many run at once', () => {
  const s = new EffectSystem({ tier: 'low' }); // 3 at once
  s.request({ kind: 'aura', owner: 'a', strength: 0.9 });
  s.request({ kind: 'shield', owner: 'b', strength: 0.2 });
  s.request({ kind: 'hearts', owner: 'c', strength: 0.6 });
  s.request({ kind: 'sparkles', owner: 'd', strength: 0.7 });
  const kinds = s.active.map((a) => a.kind).sort();
  assert.deepEqual(kinds, ['aura', 'hearts', 'sparkles']);
  assert.equal(s.stats.evicted, 1);
});

test('the numbers always stay finite, including after a huge time step', () => {
  const s = new EffectSystem({ tier: 'high' });
  for (const k of EFFECT_KINDS) s.request({ kind: k, owner: k, strength: 1 });
  s.update(60);
  run(s, 5, { aim: { x: 9, y: -9 } });
  const all = [s.buffers.pos, s.buffers.col, s.buffers.size, s.buffers.alpha, s.buffers.shape];
  for (const arr of all) for (const v of arr) assert.ok(Number.isFinite(v));
  for (const r of s.rings) assert.ok(Number.isFinite(r.r) && Number.isFinite(r.alpha) && r.r >= 0 && r.alpha >= 0 && r.alpha <= 1);
  assert.ok(Number.isFinite(s.aura.alpha) && Number.isFinite(s.shield) && Number.isFinite(s.glowBoost));
  assert.ok(s.clock <= 5 + 0.1 + 0.001 + 5, 'time step clamped');
});

test('deterministic: the same requests give the same particles', () => {
  const mk = () => {
    const s = new EffectSystem({ tier: 'high' });
    s.request({ kind: 'confetti', owner: 'x', strength: 0.8 });
    s.request({ kind: 'sparkles', owner: 'y', strength: 0.6 });
    run(s, 2);
    return Array.from(s.buffers.pos.slice(0, 60)).map((v) => v.toFixed(4)).join();
  };
  assert.equal(mk(), mk());
});

test('colours: registry colours are softened towards the brand sky blue; bad input falls back to sky blue', () => {
  assert.equal(softColor(undefined), PALETTE.sky);
  assert.equal(softColor('not a colour'), PALETTE.sky);
  const harsh = softColor('#ff0000', 0.5);
  const [r, g, b] = hexToRgb(harsh);
  assert.ok(r < 1 && g > 0.3 && b > 0.4, `softened ${harsh.toString(16)}`);
  assert.equal(softColor('#7dd3fc', 0.5), 0x7dd3fc);
});

// ------------------------------------------------------------------------------------------------ wiring with the animation engine

test('every effect a clip or an emotion asks for exists in the effect system', () => {
  const known = new Set<string>(EFFECT_KINDS);
  for (const c of Object.values(CLIPS)) for (const e of c.effects ?? []) assert.ok(known.has(e.kind), `${c.id}: ${e.kind}`);
  for (const code of ALL_EMOTION_CODES) for (const e of expressionFor(VINNI_EMOTION_BY_CODE[code]).effects) assert.ok(known.has(e.kind), `emotion ${code}: ${e.kind}`);
});

test('the animation engine drives the effect system: greeting appears, warning mode shows a dome and pulse, leaving stops them', () => {
  const a = new VinniAnimationController({ seed: 1 });
  const s = new EffectSystem({ tier: 'high' });
  const pump = (sec: number) => {
    for (let i = 0; i < Math.round(sec / STEP); i++) {
      a.update(STEP);
      for (const c of a.drainEffects()) {
        if (c.op === 'start') s.request(c.request);
        else s.stop(c.owner);
      }
      s.update(STEP, { aim: a.aimPoint });
    }
  };
  a.appear();
  pump(0.8);
  assert.ok(s.active.some((x) => x.kind === 'appear'));
  assert.ok(s.rings.length > 0 && s.stats.alive > 5, 'magical appearance: ring and sparkles');
  pump(5);
  a.setMode('warning');
  pump(2);
  assert.ok(s.shield > 0.1, 'protective dome');
  assert.ok(s.active.some((x) => x.kind === 'warning'));
  a.setMode('idle');
  pump(2);
  assert.equal(s.active.filter((x) => x.owner === 'warning').length, 0, 'leaving warning stops its effects');
  assert.ok(s.shield < 0.01);
  a.setEmotion(34); // joy for the user: confetti
  pump(1);
  assert.ok(s.active.some((x) => x.kind === 'confetti'));
});
