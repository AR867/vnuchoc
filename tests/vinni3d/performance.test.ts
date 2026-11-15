/**
 * Vinni 3D · performance planning (pure): which tier each kind of device gets, the user's quality choice, the
 * fallbacks, settings (3D off, lightweight Vinni, effects, particles, movement, welcome, senior mode), frame-rate caps,
 * the adaptive downgrade and the idle throttle.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameGovernor, TIER_DPR, TIER_FPS, autoTier, looksLeaky, planVinni, targetFps } from '../../src/features/vinni3d/VinniPerformanceManager.ts';
import type { EnvSnapshot } from '../../src/vinnie3d/types.ts';

const env = (o: Partial<EnvSnapshot> = {}): EnvSnapshot => ({ hasWebGL: true, reducedMotionOS: false, hardwareConcurrency: 8, deviceMemory: 8, saveData: false, ...o });

test('devices get the tier they can carry: strong → high, 4 cores → medium, ≤ 2 GB → low', () => {
  assert.equal(planVinni(env(), {}).tier, 'high');
  assert.equal(planVinni(env({ hardwareConcurrency: 4 }), {}).tier, 'medium');
  assert.equal(planVinni(env({ hardwareConcurrency: 2 }), {}).tier, 'medium');
  assert.equal(planVinni(env({ deviceMemory: 2 }), {}).tier, 'low');
  assert.equal(planVinni(env({ deviceMemory: 2, hardwareConcurrency: 2 }), {}).tier, 'low');
  assert.equal(autoTier({}), 'high', 'unknown hardware is treated as capable (the governor corrects it)');
});

test('the old labels keep their meaning: quality is «high» only for the high tier; reasons are unchanged', () => {
  assert.equal(planVinni(env(), {}).quality, 'high');
  assert.equal(planVinni(env({ hardwareConcurrency: 4 }), {}).quality, 'low');
  assert.equal(planVinni(env({ deviceMemory: 2 }), {}).quality, 'low');
  assert.equal(planVinni(env(), {}).reason, 'webgl-high-tier');
  assert.equal(planVinni(env({ hardwareConcurrency: 4 }), {}).reason, 'webgl-low-tier');
  assert.equal(planVinni(env({ hasWebGL: false }), {}).reason, 'webgl-unavailable');
  assert.equal(planVinni(env({ saveData: true }), {}).reason, 'save-data');
  assert.equal(planVinni(env({ deviceMemory: 1 }), {}).reason, 'very-low-memory');
  for (const e of [env({ hasWebGL: false }), env({ saveData: true }), env({ deviceMemory: 1 })]) {
    const p = planVinni(e, {});
    assert.equal(p.mode, 'fallback');
    assert.equal(p.fps, 0);
  }
});

test('frame-rate and pixel-ratio caps follow the tier and stay within the documented values', () => {
  assert.deepEqual(TIER_FPS, { high: { active: 45, idle: 30 }, medium: { active: 30, idle: 24 }, low: { active: 24, idle: 20 } });
  assert.deepEqual(TIER_DPR, { high: 2, medium: 1.5, low: 1 });
  for (const [e, tier] of [[env(), 'high'], [env({ hardwareConcurrency: 4 }), 'medium'], [env({ deviceMemory: 2 }), 'low']] as const) {
    const p = planVinni(e, {});
    assert.equal(p.fps, TIER_FPS[tier].active);
    assert.equal(p.dprMax, TIER_DPR[tier]);
    // the old end-to-end contract: never above 45 frames/s on strong devices and 30 on the rest
    assert.ok(p.fps <= (tier === 'high' ? 45 : 30));
  }
});

test('the person\'s quality choice wins over the device\'s own; «auto» follows the device', () => {
  assert.equal(planVinni(env(), { vinniQuality: 'low' }).tier, 'low');
  assert.equal(planVinni(env({ deviceMemory: 2 }), { vinniQuality: 'high' }).tier, 'high');
  assert.equal(planVinni(env({ hardwareConcurrency: 4 }), { vinniQuality: 'auto' }).tier, 'medium');
  assert.match(planVinni(env(), { vinniQuality: 'medium' }).reason, /chosen/);
  // but a device that cannot do 3D at all stays flat whatever is chosen
  assert.equal(planVinni(env({ hasWebGL: false }), { vinniQuality: 'high' }).mode, 'fallback');
});

test('«turn Vinni 3D off» and «lightweight Vinni» give the flat Vinni', () => {
  const off = planVinni(env(), { vinni3d: false });
  assert.equal(off.mode, 'fallback');
  assert.equal(off.reason, 'disabled-by-user');
  const lite = planVinni(env(), { vinniLite: true });
  assert.equal(lite.mode, 'fallback');
  assert.equal(lite.reason, 'lite-by-user');
  assert.equal(planVinni(env(), { vinni3d: true }).mode, 'webgl');
});

test('reduced motion (system, application, Vinni-only) = no loop, still poses, effects without movement', () => {
  for (const [e, s] of [[env({ reducedMotionOS: true }), {}], [env(), { reduceMotion: true }], [env(), { vinniReduceMovement: true }]] as const) {
    const p = planVinni(e, s);
    assert.equal(p.mode, 'webgl');
    assert.equal(p.animated, false);
    assert.equal(p.fps, 0);
    assert.equal(p.effects.reducedMotion, true);
    assert.equal(p.welcome, false, 'no welcome animation without motion');
  }
  const normal = planVinni(env(), {});
  assert.equal(normal.animated, true);
  assert.equal(normal.effects.reducedMotion, false);
});

test('effects, particles, welcome animation, interaction and intensity settings', () => {
  assert.equal(planVinni(env(), { vinniEffects: false }).effects.enabled, false);
  assert.equal(planVinni(env(), {}).effects.enabled, true);
  assert.equal(planVinni(env(), { vinniReduceParticles: true }).effects.reduceParticles, true);
  assert.equal(planVinni(env(), {}).effects.reduceParticles, false);
  assert.equal(planVinni(env(), { vinniWelcomeAnimation: false }).welcome, false);
  assert.equal(planVinni(env(), {}).welcome, true);
  assert.equal(planVinni(env(), { vinniInteractive: false }).interactive, false);
  assert.equal(planVinni(env(), {}).interactive, true);
  assert.equal(planVinni(env(), { vinniIntensity: 'calm' }).intensity, 0.7);
  assert.equal(planVinni(env(), {}).intensity, 1);
});

test('senior mode: calmer movement and far fewer particles, still a real 3D Vinni', () => {
  const p = planVinni(env(), { seniorMode: true });
  assert.equal(p.mode, 'webgl');
  assert.equal(p.intensity, 0.7);
  assert.equal(p.effects.reduceParticles, true);
});

test('the effect tier always equals the plan tier (so budgets and rendering agree)', () => {
  for (const e of [env(), env({ hardwareConcurrency: 4 }), env({ deviceMemory: 2 })]) for (const q of ['auto', 'high', 'medium', 'low'] as const) assert.equal(planVinni(e, { vinniQuality: q }).effects.tier, planVinni(e, { vinniQuality: q }).tier);
});

test('idle throttle: quiet moments use a lower frame rate, never above the plan, none in still mode', () => {
  const p = planVinni(env(), {});
  assert.equal(targetFps(p, true), 45);
  assert.equal(targetFps(p, false), 30);
  const low = planVinni(env({ deviceMemory: 2 }), {});
  assert.equal(targetFps(low, false), 20);
  assert.ok(targetFps(low, false) < targetFps(low, true));
  assert.equal(targetFps(planVinni(env(), { reduceMotion: true }), true), 0);
});

// ------------------------------------------------------------------------------------------------ the governor

const feed = (g: FrameGovernor, intervalMs: number, frames: number, from = 0) => {
  let t = from;
  const actions = [];
  for (let i = 0; i < frames; i++) {
    t += intervalMs;
    const a = g.record(intervalMs, t);
    if (a) actions.push(a);
  }
  return { actions, end: t };
};

test('governor: a device that keeps the pace is left alone', () => {
  const g = new FrameGovernor('high', 45);
  assert.deepEqual(feed(g, 22, 900).actions, []);
  assert.equal(g.tier, 'high');
});

test('governor: a clearly slow device steps down one tier at a time, with a pause between steps', () => {
  const g = new FrameGovernor('high', 45);
  const a = feed(g, 70, 300); // 14 fps against a 45 fps target
  assert.deepEqual(a.actions[0], { type: 'downgrade', from: 'high', to: 'medium' });
  assert.equal(g.tier, 'medium');
  // during the cool-down nothing more happens, however slow
  assert.equal(a.actions.length, 1);
  const b = feed(g, 70, 200, a.end + 5000);
  assert.deepEqual(b.actions[0], { type: 'downgrade', from: 'medium', to: 'low' });
});

test('governor: when even the lowest tier is too slow it asks for the flat Vinni, once', () => {
  const g = new FrameGovernor('low', 24);
  const a = feed(g, 120, 400);
  assert.deepEqual(a.actions, [{ type: 'fallback', from: 'low' }]);
  assert.equal(g.gaveUp, true);
  assert.deepEqual(feed(g, 120, 400, a.end + 9000).actions, []);
});

test('governor: it never steps back up (no flip-flopping), and one slow window alone is not enough', () => {
  const g = new FrameGovernor('high', 45);
  const a = feed(g, 70, 90); // one slow window only
  assert.deepEqual(a.actions, []);
  assert.deepEqual(feed(g, 20, 900, a.end).actions, []);
  assert.equal(g.tier, 'high');
  const slow = new FrameGovernor('high', 45);
  feed(slow, 70, 300);
  const t = slow.tier;
  feed(slow, 10, 2000, 100_000);
  assert.equal(slow.tier, t, 'fast frames afterwards do not raise the tier again');
});

test('governor: long gaps (hidden tab, scrolled away) are not counted as slowness; changing the target restarts the count', () => {
  const g = new FrameGovernor('high', 45);
  let t = 0;
  const actions = [];
  for (let i = 0; i < 600; i++) {
    t += i % 10 === 0 ? 5000 : 22; // every tenth frame comes after a pause
    const a = g.record(i % 10 === 0 ? 5000 : 22, t);
    if (a) actions.push(a);
  }
  assert.deepEqual(actions, []);
  assert.ok(g.stats.ignored >= 50);
  // quiet moments run at 30 fps: judged against that target, 33 ms frames are fine
  const q = new FrameGovernor('high', 45);
  q.setTargetFps(30);
  assert.deepEqual(feed(q, 34, 600).actions, []);
});

test('leak check: more than a few extra GPU objects compared with the first snapshot is a leak', () => {
  const first = { geometries: 12, textures: 7, programs: 5, drawCalls: 14, triangles: 55000, particlesAlive: 0 };
  assert.equal(looksLeaky(first, { ...first, geometries: 14 }), false);
  assert.equal(looksLeaky(first, { ...first, geometries: 40 }), true);
  assert.equal(looksLeaky(first, { ...first, textures: 30 }), true);
});
