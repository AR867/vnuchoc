/**
 * Vinni 3D · interactivity (pure logic): hover, tap, tickles, long press (pat), limited drag that springs back,
 * interaction switched off, and every event the application can send (point, welcome, congratulate, login success /
 * error, support, warning, orientation, microphone, speech) — plus the shared bus.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VinniAnimationController } from '../../src/features/vinni3d/VinniAnimationController.ts';
import { EMOTION, InteractionController, LONG_PRESS_MS, TAP_WINDOW_MS, TICKLE_TAPS } from '../../src/features/vinni3d/VinniInteractionController.ts';
import { aimFromRects, type VinniUiEvent } from '../../src/features/vinni3d/VinniUiEvents.ts';
import { vinnieBus } from '../../src/vinnie3d/bus.ts';

const STEP = 1 / 60;
const mk = (interactive = true) => {
  const engine = new VinniAnimationController({ seed: 1 });
  const ic = new InteractionController(engine, { interactive });
  return { engine, ic };
};
const run = (e: VinniAnimationController, s: number) => {
  for (let i = 0; i < Math.round(s / STEP); i++) e.update(STEP);
};

test('tap: a touch reaction (registry emotion «touch») and a small surprised hop', () => {
  const { engine, ic } = mk();
  ic.press(1000);
  assert.equal(ic.release(1080), 'tap');
  const d = engine.debug();
  assert.equal(d.emotion, EMOTION.touch);
  assert.equal(d.gesture, 'reacting');
  run(engine, 0.4);
  assert.ok(engine.frame.lidsWide > 0.3, 'wide eyes');
});

test('several quick taps tickle Vinni: laughter; slow taps do not', () => {
  const { engine, ic } = mk();
  for (let i = 0; i < TICKLE_TAPS; i++) ic.tap(i * 300);
  assert.equal(engine.debug().emotion, EMOTION.laughter);
  assert.equal(engine.debug().gesture, 'laughing');
  assert.equal(ic.stats.tickles, 1);
  const slow = mk();
  for (let i = 0; i < TICKLE_TAPS + 2; i++) slow.ic.tap(i * (TAP_WINDOW_MS + 100));
  assert.equal(slow.ic.stats.tickles, 0);
});

test('long press is a pat: the «petting» emotion, not a tap', () => {
  const { engine, ic } = mk();
  ic.press(0);
  assert.equal(ic.release(LONG_PRESS_MS + 50), 'long-press');
  assert.equal(engine.debug().emotion, EMOTION.petting);
  assert.equal(ic.stats.taps, 0);
});

test('drag turns Vinni a little, is limited, and always springs back', () => {
  const { engine, ic } = mk();
  ic.press(0);
  for (let i = 0; i < 60; i++) {
    ic.dragBy(40, 2);
    ic.update(STEP);
  }
  assert.equal(ic.isDragging, true);
  assert.ok(ic.turn > 0.5 && ic.turn <= 0.9 + 1e-9, `turn ${ic.turn}`);
  for (let i = 0; i < 60; i++) {
    ic.dragBy(-400, 0);
    ic.update(STEP);
  }
  assert.ok(ic.turn >= -0.9 - 1e-9 && ic.turn < -0.5);
  assert.equal(ic.release(5000), 'drag');
  assert.equal(engine.debug().emotion, null, 'a drag is not a tap');
  for (let i = 0; i < 180; i++) ic.update(STEP);
  assert.ok(Math.abs(ic.turn) < 0.01, 'springs back');
  // a little movement during a tap is still a tap
  ic.press(6000);
  ic.dragBy(3, 3);
  assert.equal(ic.release(6050), 'tap');
});

test('the eyes follow the pointer while it is over Vinni and let go when it leaves', () => {
  const { engine, ic } = mk();
  ic.pointerMove(0.8, 0.4);
  run(engine, 1.2);
  assert.ok(engine.frame.lookX > 0.4 && engine.frame.lookY > 0.1);
  ic.pointerLeave();
  run(engine, 2);
  assert.ok(Math.abs(engine.frame.lookX) < 0.5);
  assert.equal(engine.facial.hasTarget, false);
});

test('hovering shows a little interest, but not again and again', () => {
  const { engine, ic } = mk();
  ic.pointerEnter(0);
  assert.equal(engine.debug().emotion, EMOTION.interest);
  ic.pointerEnter(1000);
  ic.pointerEnter(3000);
  assert.equal(ic.stats.hovers, 1);
  ic.pointerEnter(7000);
  assert.equal(ic.stats.hovers, 2);
});

test('with interaction switched off the person\'s pointer is ignored — and the application\'s events still work', () => {
  const { engine, ic } = mk(false);
  ic.pointerEnter(0);
  ic.pointerMove(1, 1);
  ic.press(0);
  assert.equal(ic.release(50), 'ignored');
  ic.tap(100);
  ic.dragBy(100, 0);
  assert.equal(engine.debug().emotion, null);
  assert.equal(engine.debug().gesture, null);
  assert.equal(engine.facial.hasTarget, false);
  assert.equal(ic.turn, 0);
  ic.ui({ type: 'welcome' });
  assert.equal(engine.debug().gesture, 'greeting');
  // switching it off while dragging resets everything
  const b = mk();
  b.ic.press(0);
  b.ic.dragBy(100, 0);
  b.ic.setInteractive(false);
  assert.equal(b.ic.isDragging, false);
});

test('leaving the box while pressed cancels the press (no stuck drag)', () => {
  const { ic } = mk();
  ic.press(0);
  ic.dragBy(50, 0);
  ic.pointerLeave();
  assert.equal(ic.isDragging, false);
  assert.equal(ic.release(100), 'ignored');
});

// ------------------------------------------------------------------------------------------------ the application's events

const send = (ev: VinniUiEvent) => {
  const { engine, ic } = mk();
  ic.ui(ev);
  return { engine, ic, d: engine.debug() };
};

test('point: Vinni looks and points where he is told (the correct arm)', () => {
  const r = send({ type: 'point', x: 0.8, y: 0.2 });
  assert.equal(r.d.gesture, 'pointing');
  assert.deepEqual(r.engine.aimPoint, { x: 0.8, y: 0.2 });
  run(r.engine, 1.4);
  assert.ok(r.engine.frame.pointL > 0.9 && r.engine.frame.lookX > 0.4);
  const l = send({ type: 'point', x: -0.8, y: 0.2 });
  run(l.engine, 1.4);
  assert.ok(l.engine.frame.pointR > 0.9);
});

test('welcome, congratulate, login success: greeting / celebration / wave with the right registry emotion', () => {
  let r = send({ type: 'welcome' });
  assert.equal(r.d.gesture, 'greeting');
  assert.equal(r.d.emotion, EMOTION.friendliness);
  r = send({ type: 'congratulate' });
  assert.equal(r.d.gesture, 'celebrating');
  assert.equal(r.d.emotion, EMOTION.success);
  r = send({ type: 'congratulate', big: true });
  assert.equal(r.d.emotion, EMOTION.achievement);
  r = send({ type: 'login-success' });
  assert.equal(r.d.gesture, 'waving');
  assert.equal(r.d.emotion, EMOTION.userReturn);
});

test('login error and support are gentle: a kind face, never a frown or an angry look', () => {
  for (const ev of [{ type: 'login-error' }, { type: 'support' }] as VinniUiEvent[]) {
    const r = send(ev);
    assert.equal(r.d.gesture, ev.type === 'login-error' ? 'comforting' : 'helping');
    run(r.engine, 1.5);
    assert.ok(r.engine.frame.mouthCurve > 0.5, `${ev.type}: smiling kindly`);
    assert.ok(r.engine.frame.lidAngry < 0.1, `${ev.type}: not angry`);
  }
  assert.equal(send({ type: 'login-error' }).d.emotion, EMOTION.error);
  assert.equal(send({ type: 'support' }).d.emotion, EMOTION.support);
});

test('warning: serious and calm, strongest priority; a danger uses the danger emotion', () => {
  const r = send({ type: 'warning' });
  assert.equal(r.d.gesture, 'warning');
  assert.equal(r.d.emotion, EMOTION.warning);
  assert.equal(send({ type: 'warning', danger: true }).d.emotion, EMOTION.danger);
  // a warning is not interrupted by a celebration
  const { engine, ic } = mk();
  ic.ui({ type: 'warning' });
  ic.ui({ type: 'congratulate' });
  assert.equal(engine.debug().gesture, 'warning');
  assert.ok(engine.debug().gestureQueue.includes('celebrating'));
  assert.equal(engine.debug().emotion, EMOTION.warning, 'the warning emotion is not replaced by a congratulation either');
});

test('orientation help, microphone, speech, audio level, direct emotion and mode', () => {
  assert.equal(send({ type: 'orient' }).d.emotion, EMOTION.helpRequest);
  const { engine, ic } = mk();
  ic.ui({ type: 'listening', on: true });
  assert.equal(engine.currentMode, 'listening');
  ic.ui({ type: 'audio-level', level: 0.7 });
  assert.equal(engine.debug().audioLevel, 0.7);
  ic.ui({ type: 'listening', on: false });
  assert.equal(engine.currentMode, 'idle');
  assert.equal(engine.debug().audioLevel, null);
  ic.ui({ type: 'speaking', on: true });
  assert.equal(engine.currentMode, 'speaking');
  ic.ui({ type: 'speaking', on: false });
  assert.equal(engine.currentMode, 'idle');
  ic.ui({ type: 'emotion', code: 22, holdMs: 3000 });
  assert.equal(engine.debug().emotion, 22);
  ic.ui({ type: 'mode', mode: 'thinking' });
  assert.equal(engine.currentMode, 'thinking');
});

test('aimFromRects: a target to the right and above gives positive x and y, everything is clamped', () => {
  const v = { left: 100, top: 400, width: 200, height: 300 };
  const right = aimFromRects(v, { left: 500, top: 300, width: 100, height: 40 });
  assert.ok(right.x > 0.5 && right.y > 0.1 && right.x <= 1 && right.y <= 1);
  const left = aimFromRects(v, { left: -900, top: 2000, width: 10, height: 10 });
  assert.equal(left.x, -1);
  assert.equal(left.y, -1);
  const same = aimFromRects(v, v);
  assert.deepEqual(same, { x: 0, y: 0 });
});

test('the bus delivers interface events to mounted mascots only, and unsubscribing works', () => {
  const got: string[] = [];
  vinnieBus.emitUi({ type: 'welcome' }); // nobody listens: dropped silently
  const off = vinnieBus.subscribeUi((e) => got.push(e.type));
  assert.equal(vinnieBus.uiListenerCount(), 1);
  vinnieBus.emitUi({ type: 'congratulate' });
  off();
  vinnieBus.emitUi({ type: 'support' });
  assert.deepEqual(got, ['congratulate']);
  assert.equal(vinnieBus.uiListenerCount(), 0);
  // the old reaction channel still works as before
  const reacted: string[] = [];
  const off2 = vinnieBus.subscribe((r) => reacted.push(r));
  vinnieBus.emit('success');
  off2();
  assert.deepEqual(reacted, ['success']);
});
