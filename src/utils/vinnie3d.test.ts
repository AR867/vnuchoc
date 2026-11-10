/**
 * Vinnie 3D · logic tests (no browser, no three.js): state machine, pose maths, render planning.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMachine,
  effectiveState,
  elapsedSeconds,
  nextBlinkDelayMs,
  setBase,
  tick,
  trigger,
  TRANSIENT_DURATION_MS,
  TRANSIENT_PRIORITY,
} from '../vinnie3d/stateMachine.ts';
import { createPose, dampPose, envelope, REST_POSE, snapPose, targetPose } from '../vinnie3d/pose.ts';
import { planRendering } from '../vinnie3d/capability.ts';
import { POSE_KEYS, VINNIE_STATES, type VinnieTransientState } from '../vinnie3d/types.ts';

const TRANSIENTS = Object.keys(TRANSIENT_DURATION_MS) as VinnieTransientState[];

// ---------------------------------------------------------------- state machine

test('машина: по умолчанию покой; реакция покрывает базовое состояние и сама заканчивается', () => {
  let m = createMachine(0);
  assert.equal(effectiveState(m), 'idle');
  m = trigger(m, 'success', 1000);
  assert.equal(effectiveState(m), 'success');
  m = tick(m, 1000 + TRANSIENT_DURATION_MS.success - 1);
  assert.equal(effectiveState(m), 'success');
  m = tick(m, 1000 + TRANSIENT_DURATION_MS.success);
  assert.equal(effectiveState(m), 'idle');
});

test('машина: базовое состояние «думает/говорит» держится, пока его не сменят', () => {
  let m = createMachine(0);
  m = setBase(m, 'thinking', 10);
  assert.equal(effectiveState(tick(m, 600000)), 'thinking');
  m = setBase(m, 'speaking', 700000);
  assert.equal(effectiveState(m), 'speaking');
  m = setBase(m, 'idle', 800000);
  assert.equal(effectiveState(m), 'idle');
});

test('машина: слабая реакция не прерывает сильную, сильная прерывает слабую', () => {
  let m = createMachine(0);
  m = trigger(m, 'error', 0);
  const same = trigger(m, 'success', 100);
  assert.equal(same, m, 'success (4) слабее error (5): объект не меняется');
  assert.equal(effectiveState(same), 'error');

  let g = trigger(createMachine(0), 'greeting', 0);
  g = trigger(g, 'error', 200);
  assert.equal(effectiveState(g), 'error');
});

test('машина: равный приоритет перезапускает таймер реакции', () => {
  let m = trigger(createMachine(0), 'waving', 0);
  const firstEnd = m.transient!.until;
  m = trigger(m, 'waving', 1000);
  assert.ok(m.transient!.until > firstEnd);
  assert.equal(effectiveState(m), 'waving');
});

test('машина: моргание только на спокойном лице — не при «думает», «говорит» и не поверх реакции', () => {
  const idle = createMachine(0);
  assert.equal(effectiveState(trigger(idle, 'blinking', 5)), 'blinking');

  const thinking = setBase(createMachine(0), 'thinking', 0);
  assert.equal(trigger(thinking, 'blinking', 5), thinking);
  const speaking = setBase(createMachine(0), 'speaking', 0);
  assert.equal(trigger(speaking, 'blinking', 5), speaking);

  const happy = trigger(createMachine(0), 'success', 0);
  assert.equal(trigger(happy, 'blinking', 5), happy);
});

test('машина: смена базового состояния во время реакции показывается после неё', () => {
  let m = trigger(createMachine(0), 'greeting', 0);
  m = setBase(m, 'thinking', 500);
  assert.equal(effectiveState(m), 'greeting', 'приветствие доигрывается');
  assert.equal(effectiveState(tick(m, TRANSIENT_DURATION_MS.greeting)), 'thinking');
});

test('машина (случайные последовательности): всегда ровно одно допустимое состояние и слабое не прерывает сильное', () => {
  // small deterministic PRNG (mulberry32)
  let seed = 123456789;
  const rand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let m = createMachine(0);
  let now = 0;
  for (let i = 0; i < 5000; i++) {
    now += Math.floor(rand() * 900);
    const before = tick(m, now);
    const r = rand();
    if (r < 0.6) {
      const kind = TRANSIENTS[Math.floor(rand() * TRANSIENTS.length)];
      const after = trigger(m, kind, now);
      if (before.transient && kind !== 'blinking' && TRANSIENT_PRIORITY[kind] < TRANSIENT_PRIORITY[before.transient.state]) {
        assert.equal(effectiveState(after), before.transient.state, `${kind} не должен прерывать ${before.transient.state}`);
      }
      m = after;
    } else if (r < 0.9) {
      m = setBase(m, (['idle', 'thinking', 'speaking'] as const)[Math.floor(rand() * 3)], now);
    } else {
      m = tick(m, now);
    }
    assert.ok(VINNIE_STATES.includes(effectiveState(m)));
  }
});

test('машина: elapsedSeconds считает от начала текущего состояния; интервал морганий в разумных пределах', () => {
  const m = trigger(createMachine(0), 'help', 4000);
  assert.equal(elapsedSeconds(m, 5500), 1.5);
  assert.equal(nextBlinkDelayMs(0), 2800);
  assert.ok(nextBlinkDelayMs(0.9999999) < 7000);
  assert.ok(nextBlinkDelayMs(-5) >= 2800 && nextBlinkDelayMs(7) < 7000);
});

// ---------------------------------------------------------------- pose

const RANGES: Record<string, [number, number]> = {
  bob: [-0.2, 0.4],
  squash: [0.95, 1.05],
  eyeOpen: [0, 1],
  happy: [0, 1],
  mouthOpen: [0, 1],
  mouthCurve: [-1, 1],
  blush: [0, 1],
  glow: [0, 1],
  lookX: [-1, 1],
  lookY: [-1, 1],
  armLiftL: [-1, 2.7],
  armLiftR: [-1, 2.7],
  armFwdL: [0, 2.4],
  armFwdR: [0, 2.4],
};

test('поза: для всех состояний и моментов времени значения конечны и в допустимых пределах', () => {
  for (const state of VINNIE_STATES) {
    for (const reduced of [false, true]) {
      for (let t = 0; t < 20; t += 0.37) {
        for (const elapsed of [0, 0.05, 0.14, 0.5, 1, 2, 3.4]) {
          const p = targetPose(state, t, elapsed, reduced);
          for (const k of POSE_KEYS) {
            assert.ok(Number.isFinite(p[k]), `${state}.${k} не число`);
            const r = RANGES[k];
            if (r) assert.ok(p[k] >= r[0] - 1e-9 && p[k] <= r[1] + 1e-9, `${state}.${k}=${p[k]} вне [${r}]`);
          }
        }
      }
    }
  }
});

test('поза: в режиме «меньше движения» поза не зависит от времени — никаких колебаний', () => {
  for (const state of VINNIE_STATES) {
    const ref = targetPose(state, 0, 0.3, true);
    for (const t of [0.7, 3.1, 11.9]) {
      for (const elapsed of [0.3, 0.9, 2.2]) {
        const p = targetPose(state, t, elapsed, true);
        // `===` on purpose: 0 and -0 are the same pose (deepEqual would tell them apart).
        for (const k of POSE_KEYS) assert.ok(p[k] === ref[k], `${state}.${k} меняется со временем в reduced-режиме: ${ref[k]} → ${p[k]}`);
      }
    }
  }
});

test('поза: в обычном режиме покой «дышит», а в reduced — нет', () => {
  const a = targetPose('idle', 0, 0, false);
  const b = targetPose('idle', 0.9, 0, false);
  assert.notEqual(a.bob, b.bob);
  assert.equal(targetPose('idle', 0, 0, true).bob, 0);
});

test('поза: смысл состояний сохраняется и без движения', () => {
  const at = (s: Parameters<typeof targetPose>[0], reduced: boolean, elapsed = 0.8) => targetPose(s, 1.1, elapsed, reduced);
  for (const reduced of [false, true]) {
    assert.ok(at('error', reduced, 1.2).mouthCurve < 0, 'ошибка: грустный рот');
    assert.ok(at('error', reduced, 1.2).headNod > 0.05, 'ошибка: взгляд вниз');
    assert.ok(at('success', reduced, 1.0).happy > 0.9, 'успех: радостные глаза');
    assert.ok(at('success', reduced, 1.0).armLiftL > 2 && at('success', reduced, 1.0).armLiftR > 2, 'успех: руки вверх');
    assert.ok(at('thinking', reduced).lookY > 0.3 && at('thinking', reduced).lookX < -0.3, 'думает: смотрит вверх-в сторону');
    assert.ok(at('thinking', reduced).armFwdR > 1.5, 'думает: рука у подбородка (вперёд)');
    assert.ok(at('greeting', reduced, 1.2).armLiftR > 2 && at('greeting', reduced, 1.2).armLiftL < 0.3, 'приветствие: поднята одна рука');
    assert.ok(at('speaking', reduced).mouthOpen > 0.2, 'говорит: рот открыт');
    assert.ok(at('help', reduced, 1.5).armLiftR > 1, 'подсказка: рука показывает');
  }
});

test('поза: моргание закрывает глаза в середине и открывает в конце', () => {
  assert.equal(targetPose('blinking', 0, 0, false).eyeOpen, 1);
  assert.ok(targetPose('blinking', 0, 0.14, false).eyeOpen < 0.05);
  assert.equal(targetPose('blinking', 0, 0.28, false).eyeOpen, 1);
  assert.equal(targetPose('blinking', 0, 0.14, true).eyeOpen, 1, 'reduced: глаза не мигают');
});

test('поза: конверт плавно растёт и спадает, на краях ноль', () => {
  assert.equal(envelope(0), 0);
  assert.equal(envelope(1), 0);
  assert.ok(envelope(0.5) > 0.99);
  assert.ok(envelope(0.1) > 0 && envelope(0.1) < envelope(0.2));
});

test('поза: сглаживание сходится к цели и не зависит от частоты кадров', () => {
  const target = targetPose('success', 0, 1, true);
  const a = createPose();
  for (let i = 0; i < 120; i++) dampPose(a, target, 1 / 60);
  for (const k of POSE_KEYS) assert.ok(Math.abs(a[k] - target[k]) < 5e-3, `${k} не сошёлся`);

  const one = createPose();
  const many = createPose();
  dampPose(one, target, 0.5);
  for (let i = 0; i < 30; i++) dampPose(many, target, 0.5 / 30);
  for (const k of POSE_KEYS) assert.ok(Math.abs(one[k] - many[k]) < 1e-9, `${k} зависит от шага кадра`);
});

test('поза: snapPose мгновенно копирует цель; REST_POSE неизменяем', () => {
  const p = createPose();
  const target = targetPose('error', 0, 1, true);
  snapPose(p, target);
  assert.deepEqual(p, target);
  assert.throws(() => {
    'use strict';
    (REST_POSE as { bob: number }).bob = 5;
  });
});

// ---------------------------------------------------------------- render plan

const env = (o: Partial<Parameters<typeof planRendering>[0]> = {}) => ({
  hasWebGL: true,
  reducedMotionOS: false,
  hardwareConcurrency: 8,
  deviceMemory: 8,
  saveData: false,
  ...o,
});

test('план: нет WebGL → плоская иллюстрация', () => {
  const p = planRendering(env({ hasWebGL: false }), { reduceMotionSetting: false });
  assert.equal(p.mode, 'fallback');
  assert.equal(p.reason, 'webgl-unavailable');
});

test('план: экономия трафика и очень мало памяти → без 3D', () => {
  assert.equal(planRendering(env({ saveData: true }), { reduceMotionSetting: false }).mode, 'fallback');
  const weak = planRendering(env({ deviceMemory: 1 }), { reduceMotionSetting: false });
  assert.equal(weak.mode, 'fallback');
  assert.equal(weak.reason, 'very-low-memory');
});

test('план: слабое устройство получает облегчённый рендер, мощное — полный', () => {
  const low = planRendering(env({ hardwareConcurrency: 4 }), { reduceMotionSetting: false });
  assert.deepEqual([low.mode, low.quality, low.fps, low.dprMax], ['webgl', 'low', 30, 1]);
  const lowMem = planRendering(env({ deviceMemory: 2 }), { reduceMotionSetting: false });
  assert.equal(lowMem.quality, 'low');
  const high = planRendering(env(), { reduceMotionSetting: false });
  assert.deepEqual([high.mode, high.quality, high.fps, high.dprMax], ['webgl', 'high', 45, 2]);
  const unknown = planRendering({ hasWebGL: true, reducedMotionOS: false }, { reduceMotionSetting: false });
  assert.equal(unknown.quality, 'high', 'нет данных об устройстве → не наказываем');
});

test('план: «меньше анимации» из системы или из настроек отключает постоянное движение', () => {
  assert.equal(planRendering(env(), { reduceMotionSetting: false }).animated, true);
  assert.equal(planRendering(env({ reducedMotionOS: true }), { reduceMotionSetting: false }).animated, false);
  assert.equal(planRendering(env(), { reduceMotionSetting: true }).animated, false);
});
