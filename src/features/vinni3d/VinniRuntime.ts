/**
 * Everything that makes Vinni 3D run in a browser and is not React: the scene, the animation engine, the effects, the
 * interaction controller, the frame loop and the pointer handlers. This module (and with it three.js and the model
 * loader) is loaded lazily, only where a real 3D Vinni is going to be drawn.
 *
 *  - frame loop: capped by the tier (and slower while nothing happens), stopped while Vinni is off-screen or the tab
 *    is hidden, absent in reduced-motion mode (a still pose is drawn only when something changes);
 *  - adaptive quality: when the device cannot keep up, the owner is asked to rebuild one tier lower;
 *  - the old state machine (`VinnieState`) is bridged to the new engine, so existing screens keep working;
 *  - pointer: eyes follow a mouse, tap / long press / quick taps react, a horizontal drag turns Vinni a little and never
 *    blocks vertical scrolling (`touch-action: pan-y`).
 */
import type { VinnieState } from '../../vinnie3d/types.ts';
import { VinniAnimationController } from './VinniAnimationController.ts';
import { VinniEffectRenderer } from './VinniEffectRenderer.ts';
import type { EffectTier } from './VinniEffectSystem.ts';
import { InteractionController } from './VinniInteractionController.ts';
import { FrameGovernor, targetFps, type ResourceSnapshot, type VinniPlan } from './VinniPerformanceManager.ts';
import { VinniScene, type Framing } from './VinniScene.ts';
import type { VinniUiEvent } from './VinniUiEvents.ts';
import type { ClipId } from './VinniAnimationTypes.ts';

export interface RuntimeCallbacks {
  onContextLost: () => void;
  onContextRestored: () => void;
  /** the device cannot keep up: rebuild one tier lower */
  onDowngrade: (to: EffectTier) => void;
  /** even the lowest tier is too slow: show the flat Vinni */
  onGiveUp: () => void;
}

export interface RuntimeInfo {
  tier: EffectTier;
  animated: boolean;
  mode: ClipId;
  gesture: ClipId | null;
  emotion: number | null;
  effects: number;
  /** the kinds of the effects that are alive, e.g. «appear,wave» */
  effectKinds: string[];
  particles: number;
  fps: number;
  loopRunning: boolean;
  /** the drag turn, radians */
  turn: number;
  resources: ResourceSnapshot;
  frames: number;
}

export interface VinniRuntime {
  readonly engine: VinniAnimationController;
  readonly interaction: InteractionController;
  readonly scene: VinniScene;
  readonly fx: VinniEffectRenderer;
  readonly plan: VinniPlan;
  setAnimated(on: boolean): void;
  setVisible(on: boolean): void;
  resize(width: number, height: number): void;
  setFraming(f: Framing): void;
  /** live settings (no rebuild): movement amount, effects, interaction */
  updatePlan(patch: Partial<Pick<VinniPlan, 'intensity' | 'effects' | 'interactive' | 'welcome'>>): void;
  /** bridge from the old state machine */
  applyLegacy(state: VinnieState): void;
  ui(event: VinniUiEvent): void;
  /** draw once now (still mode) or soon */
  poke(): void;
  /** listens to the pointer on this element (and the mouse over the whole window); returns the detach function */
  attachPointer(el: HTMLElement): () => void;
  /** writes data-vinni3d-* attributes on the element a few times a second (diagnostics, tests, the Studio) */
  attachDiagnostics(el: HTMLElement): () => void;
  info(): RuntimeInfo;
  dispose(): void;
}

const APPEARED_KEY = 'vnuchok_vinni3d_appeared';
const hasAppeared = (): boolean => {
  try {
    return localStorage.getItem(APPEARED_KEY) === '1';
  } catch {
    return false;
  }
};
const markAppeared = (): void => {
  try {
    localStorage.setItem(APPEARED_KEY, '1');
  } catch {
    /* private mode: the sequence simply plays again next time */
  }
};

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export async function createVinniRuntime(opts: {
  canvas: HTMLCanvasElement;
  plan: VinniPlan;
  framing?: Framing;
  callbacks: RuntimeCallbacks;
  signal?: AbortSignal;
}): Promise<VinniRuntime> {
  const plan: VinniPlan = { ...opts.plan, effects: { ...opts.plan.effects } };
  const cb = opts.callbacks;
  let disposed = false;
  const scene = await VinniScene.create({
    canvas: opts.canvas,
    tier: plan.tier,
    framing: opts.framing,
    signal: opts.signal,
    onContextLost: () => {
      stop();
      cb.onContextLost();
    },
    onContextRestored: () => cb.onContextRestored(),
  });
  const engine = new VinniAnimationController({ seed: (Math.random() * 1e9) | 0, reducedMotion: !plan.animated, intensity: plan.intensity });
  const interaction = new InteractionController(engine, { interactive: plan.interactive });
  const fx = new VinniEffectRenderer(scene, plan.effects);
  let animated = plan.animated;
  let visible = true;
  let raf = 0;
  let lastDrawn = 0;
  let frames = 0;
  let fpsAvg = 0;
  let stillQueued = 0;
  let governor = new FrameGovernor(plan.tier, targetFps(plan, true));
  let lastTarget = targetFps(plan, true);
  let prevLegacy: VinnieState = 'idle';

  const busy = (): boolean => {
    const d = engine.debug();
    return d.gesture !== null || d.emotion !== null || d.mode !== 'idle' || fx.system.stats.active > 0 || interaction.isDragging || engine.facial.hasTarget || Math.abs(interaction.turn) > 0.01;
  };

  const drawFrame = (dt: number) => {
    engine.update(dt);
    const yaw = interaction.update(dt);
    fx.apply(engine.drainEffects());
    fx.update(dt, engine.aimPoint);
    scene.render(engine.frame, yaw);
  };

  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    const b = busy();
    const target = targetFps(plan, b);
    if (target !== lastTarget) {
      lastTarget = target;
      governor.setTargetFps(target);
    }
    if (target <= 0) return;
    const since = t - lastDrawn;
    if (since < 1000 / target - 2) return;
    lastDrawn = t;
    frames++;
    drawFrame(Math.min(0.1, since / 1000));
    if (since < 600) fpsAvg = fpsAvg === 0 ? 1000 / since : fpsAvg * 0.9 + (1000 / since) * 0.1;
    const act = governor.record(since, t);
    if (act) {
      stop();
      if (act.type === 'downgrade') cb.onDowngrade(act.to);
      else cb.onGiveUp();
    }
  };

  function start() {
    if (disposed || raf || !animated || !visible || (typeof document !== 'undefined' && document.hidden)) return;
    lastDrawn = now();
    raf = requestAnimationFrame(loop);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /** a still pose: let the engine settle (several quick steps), draw once */
  const renderStill = () => {
    stillQueued = 0;
    if (disposed) return;
    for (let i = 0; i < 14; i++) engine.update(0.1);
    fx.apply(engine.drainEffects());
    fx.update(0, engine.aimPoint);
    scene.render(engine.frame, interaction.update(0.1));
  };
  const poke = () => {
    if (disposed) return;
    if (animated) {
      start();
      return;
    }
    if (!stillQueued) stillQueued = requestAnimationFrame(renderStill);
  };

  const onVisibility = () => {
    if (document.hidden) stop();
    else {
      governor.setTargetFps(lastTarget || 30);
      start();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const rt: VinniRuntime = {
    engine,
    interaction,
    scene,
    fx,
    plan,
    setAnimated(on) {
      if (on === animated) return;
      animated = on;
      plan.animated = on;
      engine.setReducedMotion(!on);
      fx.configure({ reducedMotion: !on });
      if (on) start();
      else {
        stop();
        poke();
      }
    },
    setVisible(on) {
      visible = on;
      if (on) start();
      else stop();
    },
    resize(w, h) {
      if (disposed || w < 1 || h < 1) return;
      scene.resize(w, h);
      fx.setViewport();
      poke();
    },
    setFraming(f) {
      scene.setFraming(f);
      poke();
    },
    updatePlan(patch) {
      if (patch.intensity !== undefined) {
        plan.intensity = patch.intensity;
        engine.setIntensity(patch.intensity);
      }
      if (patch.effects) {
        plan.effects = { ...plan.effects, ...patch.effects };
        fx.configure(patch.effects);
      }
      if (patch.interactive !== undefined) {
        plan.interactive = patch.interactive;
        interaction.setInteractive(patch.interactive);
      }
      if (patch.welcome !== undefined) plan.welcome = patch.welcome;
      poke();
    },
    applyLegacy(state) {
      const wasTransient = prevLegacy !== 'idle' && prevLegacy !== 'thinking' && prevLegacy !== 'speaking';
      prevLegacy = state;
      switch (state) {
        case 'idle':
          engine.setMode('idle');
          break;
        case 'thinking':
          engine.setMode('thinking');
          break;
        case 'speaking':
          engine.setMode('speaking');
          break;
        case 'greeting':
          if (plan.welcome && !hasAppeared()) {
            markAppeared();
            engine.appear();
          } else engine.playGesture({ id: 'greeting', force: true });
          engine.setEmotion(7, { holdMs: 4000, force: true });
          break;
        case 'waving':
          engine.playGesture({ id: 'waving', force: true });
          break;
        case 'blinking':
          engine.blinkNow();
          break;
        case 'success':
          interaction.ui({ type: 'congratulate' });
          break;
        case 'error':
          interaction.ui({ type: 'login-error' });
          break;
        case 'help':
          interaction.ui({ type: 'orient' });
          break;
      }
      // without a frame loop nothing ends by itself: a finished reaction must be dismissed here
      if (!animated && wasTransient && (state === 'idle' || state === 'thinking' || state === 'speaking')) {
        engine.cancelGesture();
        engine.clearEmotion();
      }
      poke();
    },
    ui(event) {
      interaction.ui(event);
      poke();
    },
    poke,
    attachPointer(el) {
      el.style.touchAction = 'pan-y';
      let fine = false;
      try {
        fine = window.matchMedia('(pointer: fine)').matches;
      } catch {
        fine = false;
      }
      let queued = 0;
      const onWindowMove = (e: PointerEvent) => {
        if (!fine || !animated || queued) return;
        queued = requestAnimationFrame(() => {
          queued = 0;
          const r = el.getBoundingClientRect();
          interaction.pointerMove((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2), -(e.clientY - (r.top + r.height * 0.35)) / (window.innerHeight / 2));
          start();
        });
      };
      let pid = -1;
      let lastX = 0;
      let lastY = 0;
      let startX = 0;
      let startY = 0;
      let captured = false;
      const onEnter = (e: PointerEvent) => {
        if (e.pointerType === 'mouse') {
          interaction.pointerEnter(now());
          poke();
        }
      };
      const onDown = (e: PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        pid = e.pointerId;
        lastX = startX = e.clientX;
        lastY = startY = e.clientY;
        captured = false;
        interaction.press(now());
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        const totalX = Math.abs(e.clientX - startX);
        const totalY = Math.abs(e.clientY - startY);
        if (!captured && totalX > 10 && totalX > totalY * 1.2) {
          captured = true;
          try {
            el.setPointerCapture(e.pointerId);
          } catch {
            /* the pointer is already gone */
          }
        }
        // a vertical gesture is the browser's scroll: let it have the finger
        if (!captured && totalY > 10 && totalY >= totalX * 1.2) {
          pid = -1;
          interaction.pointerLeave();
          return;
        }
        if (captured) {
          interaction.dragBy(dx, dy);
          poke();
        }
      };
      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        pid = -1;
        interaction.release(now());
        poke();
      };
      const onCancel = (e: PointerEvent) => {
        if (e.pointerId !== pid) return;
        pid = -1;
        interaction.pointerLeave();
        poke();
      };
      window.addEventListener('pointermove', onWindowMove, { passive: true });
      el.addEventListener('pointerenter', onEnter);
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onCancel);
      return () => {
        window.removeEventListener('pointermove', onWindowMove);
        el.removeEventListener('pointerenter', onEnter);
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onCancel);
        if (queued) cancelAnimationFrame(queued);
      };
    },
    attachDiagnostics(el) {
      const write = () => {
        const i = rt.info();
        el.dataset.vinni3dTier = i.tier;
        el.dataset.vinni3dMode = i.mode;
        el.dataset.vinni3dGesture = i.gesture ?? '';
        el.dataset.vinni3dEmotion = i.emotion === null ? '' : String(i.emotion);
        el.dataset.vinni3dEffects = String(i.effects);
        el.dataset.vinni3dEffectKinds = i.effectKinds.join(',');
        el.dataset.vinni3dParticles = String(i.particles);
        el.dataset.vinni3dFps = String(Math.round(i.fps));
        el.dataset.vinni3dLoop = i.loopRunning ? 'on' : 'off';
        el.dataset.vinni3dFrames = String(i.frames);
        el.dataset.vinni3dTurn = i.turn.toFixed(2);
      };
      write();
      const id = window.setInterval(write, 250);
      return () => window.clearInterval(id);
    },
    info() {
      const s = scene.stats();
      return {
        tier: plan.tier,
        animated,
        mode: engine.currentMode,
        gesture: engine.debug().gesture,
        emotion: engine.debug().emotion,
        effects: fx.system.stats.active,
        effectKinds: fx.system.active.map((a) => a.kind),
        particles: fx.system.stats.alive,
        fps: fpsAvg,
        loopRunning: raf !== 0,
        turn: interaction.turn,
        frames,
        resources: { geometries: s.geometries, textures: s.textures, programs: s.programs, drawCalls: s.drawCalls, triangles: s.triangles, particlesAlive: fx.system.stats.alive },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      if (stillQueued) cancelAnimationFrame(stillQueued);
      document.removeEventListener('visibilitychange', onVisibility);
      fx.dispose();
      scene.dispose();
      governor = new FrameGovernor(plan.tier, 30);
    },
  };

  // the first picture, then the loop (or just the still pose)
  engine.settle();
  scene.render(engine.frame, 0);
  start();
  if (!animated) poke();
  return rt;
}
