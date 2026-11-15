/**
 * <Vinni3D /> — the 3D mascot of Внучок.
 *
 *  - real 3D (a skinned GLB, an animation engine with 16 modes and the 100 registry emotions, soft effects) — loaded
 *    LAZILY, after the first paint, and only where WebGL works and the person has not asked for the lightweight Vinni;
 *  - everywhere else, and while the model loads, the existing flat Vinni (`VinniFallback`);
 *  - quality follows the device and the settings (high / medium / low), steps down by itself when frames are slow,
 *    stops when off-screen or in a hidden tab, and draws only still poses in «reduce motion»;
 *  - compatible with the first 3D version: the same props (`mood`, `reaction`, `listenToBus`, `onActivate`…) and the same
 *    `data-vinnie-*` attributes; the new props (`mode`, `emotion`, `size`, `framing`, `audioLevel`) are optional;
 *  - the canvas is decorative (aria-hidden); the wrapper carries the accessible name; nothing here takes keyboard focus
 *    except the optional button.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '../../context/SettingsContext';
import { vinnieBus } from '../../vinnie3d/bus.ts';
import { readEnvironment } from '../../vinnie3d/capability.ts';
import { createMachine, effectiveState, setBase, tick, trigger } from '../../vinnie3d/stateMachine.ts';
import type { VinnieBaseState, VinnieState, VinnieTransientState } from '../../vinnie3d/types.ts';
import type { ClipId } from './VinniAnimationTypes.ts';
import type { EffectTier } from './VinniEffectSystem.ts';
import { planVinni, type VinniPlan, type VinniQualityChoice, type VinniSettingsInput } from './VinniPerformanceManager.ts';
import type { VinniRuntime } from './VinniRuntime.ts';
import type { Framing } from './VinniScene.ts';
import { VinniFallback } from './VinniFallback';
import './Vinni3D.css';

export type VinniSize = 'xs' | 'sm' | 'md' | 'lg' | 'hero';
export const SIZE_PX: Readonly<Record<VinniSize, number>> = { xs: 96, sm: 140, md: 220, lg: 300, hero: 360 };

export interface Vinni3DProps {
  /** long-lived mood of the screen (the first version's API) */
  mood?: VinnieBaseState;
  /** one of the sixteen animation modes; when given it replaces `mood` */
  mode?: ClipId;
  /** an emotion of the registry (1…100) to hold while set */
  emotion?: number | null;
  /** play a short reaction; change `nonce` to play the same one again */
  reaction?: { type: VinnieTransientState; nonce: number } | null;
  /** react to `vinnieBus` events (success / error / interface events) */
  listenToBus?: boolean;
  /** height in px (overrides `size`) */
  height?: number;
  size?: VinniSize;
  /** `bust` shows head and chest (small sizes), `full` the whole body */
  framing?: Framing;
  /** a REAL audio level 0..1 (speech loudness / microphone); leave undefined when there is none */
  audioLevel?: number;
  /** makes the mascot a button */
  onActivate?: () => void;
  activateLabel?: string;
  /** shown while 3D loads and wherever 3D is unavailable. Default: the existing flat Vinni */
  fallback?: React.ReactNode;
  /** kept for compatibility; the engine blinks and fidgets by itself */
  ambient?: boolean;
  /** accessible name; default depends on the state */
  label?: string;
  /** for the Studio: the live runtime (null when there is none) */
  onRuntime?: (rt: VinniRuntime | null) => void;
  /** forces a quality tier (the Studio); otherwise the settings and the device decide */
  forceQuality?: VinniQualityChoice;
  className?: string;
}

type Status = 'loading' | 'webgl' | 'fallback';

const STATE_LABEL: Record<VinnieState, string> = {
  idle: 'Винни, ваш помощник',
  greeting: 'Винни приветствует вас',
  waving: 'Винни машет рукой',
  blinking: 'Винни, ваш помощник',
  thinking: 'Винни думает',
  speaking: 'Винни отвечает',
  success: 'Винни радуется',
  error: 'Винни расстроен: что-то пошло не так',
  help: 'Винни готов подсказать',
};

/** The application settings Vinni reads, in the planner's own terms. */
export function settingsToVinniInput(s: Record<string, unknown>): VinniSettingsInput {
  const auto = s.vinniAutoAnimations;
  return {
    vinni3d: s.vinni3d as boolean | undefined,
    vinniLite: s.vinniLite as boolean | undefined,
    vinniQuality: s.vinniQuality as VinniQualityChoice | undefined,
    vinniEffects: s.vinniEffects as boolean | undefined,
    vinniReduceParticles: s.vinniReduceParticles as boolean | undefined,
    vinniReduceMovement: s.vinniReduceMovement as boolean | undefined,
    reduceMotion: s.reduceMotion as boolean | undefined,
    vinniWelcomeAnimation: s.vinniWelcomeAnimation as boolean | undefined,
    vinniInteractive: s.vinniInteractive as boolean | undefined,
    // «automatic animations: off» (the existing setting) means the calmest movement
    vinniIntensity: s.vinniIntensity === 'calm' || auto === false ? 'calm' : 'normal',
    seniorMode: !!(s.comfortableMode || s.simplifiedMode),
  };
}

export const Vinni3D: React.FC<Vinni3DProps> = ({
  mood = 'idle',
  mode,
  emotion = null,
  reaction = null,
  listenToBus = false,
  height,
  size = 'md',
  framing,
  audioLevel,
  onActivate,
  activateLabel = 'Винни: показать подсказку',
  fallback,
  label,
  onRuntime,
  forceQuality,
  className = '',
}) => {
  const { settings } = useSettings();
  const h = height ?? SIZE_PX[size];
  const frame: Framing = framing ?? (h < 150 ? 'bust' : 'full');
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<VinniRuntime | null>(null);
  const machineRef = useRef(createMachine(typeof performance !== 'undefined' ? performance.now() : 0));
  const expiryTimer = useRef(0);
  const effRef = useRef<VinnieState>('idle');
  const pendingReaction = useRef<VinnieTransientState | null>(null);
  const onRuntimeRef = useRef(onRuntime);
  onRuntimeRef.current = onRuntime;

  const [env, setEnv] = useState(() => readEnvironment());
  const [tierOverride, setTierOverride] = useState<EffectTier | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const [status, setStatus] = useState<Status>('loading');
  const [initKey, setInitKey] = useState(0);
  const [effective, setEffective] = useState<VinnieState>('idle');
  const [failReason, setFailReason] = useState('');

  const settingsInput = useMemo(() => settingsToVinniInput(settings as unknown as Record<string, unknown>), [settings]);
  const plan: VinniPlan = useMemo(() => {
    const quality = tierOverride ?? forceQuality ?? settingsInput.vinniQuality;
    const p = planVinni(env, { ...settingsInput, vinniQuality: quality });
    return gaveUp && p.mode === 'webgl' ? { ...p, mode: 'fallback', quality: 'low', fps: 0, reason: 'too-slow' } : p;
  }, [env, settingsInput, tierOverride, forceQuality, gaveUp]);
  const planRef = useRef(plan);
  planRef.current = plan;

  // ---- the operating system's «reduce motion» can change while the page is open
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    } catch {
      mq = null;
    }
    const update = () => setEnv((e) => (e.reducedMotionOS === (mq?.matches ?? false) ? e : { ...e, reducedMotionOS: mq?.matches ?? false }));
    update();
    mq?.addEventListener?.('change', update);
    return () => mq?.removeEventListener?.('change', update);
  }, []);

  // ---- the old state machine drives the legacy props; the runtime follows its effective state
  const sync = useCallback(() => {
    const now = performance.now();
    machineRef.current = tick(machineRef.current, now);
    const m = machineRef.current;
    const eff = effectiveState(m);
    if (effRef.current !== eff) {
      effRef.current = eff;
      runtimeRef.current?.applyLegacy(eff);
      setEffective(eff);
    }
    window.clearTimeout(expiryTimer.current);
    if (m.transient) expiryTimer.current = window.setTimeout(sync, Math.max(16, m.transient.until - now + 8));
  }, []);

  const react = useCallback(
    (type: VinnieTransientState) => {
      if (!runtimeRef.current && type !== 'blinking') pendingReaction.current = type;
      machineRef.current = trigger(machineRef.current, type, performance.now());
      sync();
    },
    [sync],
  );

  useEffect(() => {
    machineRef.current = setBase(machineRef.current, mood, performance.now());
    sync();
  }, [mood, sync]);

  useEffect(() => {
    if (reaction) react(reaction.type);
    // `nonce` is the trigger; the type alone must not re-fire
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reaction?.nonce]);

  useEffect(() => {
    if (!listenToBus) return undefined;
    const offA = vinnieBus.subscribe(react);
    const offB = vinnieBus.subscribeUi((ev) => runtimeRef.current?.ui(ev));
    return () => {
      offA();
      offB();
    };
  }, [listenToBus, react]);

  useEffect(() => () => window.clearTimeout(expiryTimer.current), []);

  // ---- the 3D scene itself (rebuilt only when the tier, the mode of drawing or the framing change)
  useEffect(() => {
    if (plan.mode !== 'webgl') {
      setStatus('fallback');
      return undefined;
    }
    let cancelled = false;
    let runtime: VinniRuntime | null = null;
    let resizeObs: ResizeObserver | null = null;
    let visObs: IntersectionObserver | null = null;
    let detachPointer: (() => void) | null = null;
    let detachDiag: (() => void) | null = null;
    const ctl = new AbortController();
    setStatus('loading');

    const start = async () => {
      try {
        const mod = await import('./VinniRuntime.ts');
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        runtime = await mod.createVinniRuntime({
          canvas,
          plan: planRef.current,
          framing: frame,
          signal: ctl.signal,
          callbacks: {
            onContextLost: () => {
              if (cancelled) return;
              setFailReason('context-lost');
              setStatus('fallback');
            },
            onContextRestored: () => {
              if (cancelled) return;
              // rebuild everything on a restored context: the safest way to a consistent GPU state
              setFailReason('');
              setInitKey((k) => k + 1);
            },
            onDowngrade: (to) => {
              if (cancelled) return;
              setFailReason(`slow:${to}`);
              setTierOverride(to);
            },
            onGiveUp: () => {
              if (cancelled) return;
              setFailReason('too-slow');
              setGaveUp(true);
            },
          },
        });
        if (cancelled) {
          runtime.dispose();
          runtime = null;
          return;
        }
        runtimeRef.current = runtime;
        onRuntimeRef.current?.(runtime);
        const wrap = wrapRef.current;
        if (wrap) {
          const r = wrap.getBoundingClientRect();
          runtime.resize(r.width, r.height);
          resizeObs = new ResizeObserver((entries) => {
            const b = entries[0]?.contentRect;
            if (b) runtime?.resize(b.width, b.height);
          });
          resizeObs.observe(wrap);
          visObs = new IntersectionObserver((entries) => runtime?.setVisible(entries[0]?.isIntersecting ?? true), { threshold: 0.01 });
          visObs.observe(wrap);
          detachPointer = runtime.attachPointer(wrap);
          detachDiag = runtime.attachDiagnostics(wrap);
        }
        runtime.applyLegacy(effectiveState(machineRef.current));
        setStatus('webgl');
        if (pendingReaction.current) {
          const queued = pendingReaction.current;
          pendingReaction.current = null;
          react(queued);
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setFailReason(err instanceof Error ? err.message.slice(0, 80) : 'init-failed');
        setStatus('fallback');
      }
    };
    // After the first paint: the mascot must never delay the first screen.
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const timer = idle ? idle(() => void start(), { timeout: 800 }) : window.setTimeout(() => void start(), 50);

    return () => {
      cancelled = true;
      ctl.abort();
      if (idle) (window as unknown as { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback?.(timer);
      else window.clearTimeout(timer);
      resizeObs?.disconnect();
      visObs?.disconnect();
      detachPointer?.();
      detachDiag?.();
      runtime?.dispose();
      if (runtimeRef.current === runtime) {
        runtimeRef.current = null;
        onRuntimeRef.current?.(null);
      }
    };
    // live settings are applied by the effects below, not by rebuilding the scene
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.mode, plan.tier, frame, initKey, react]);

  // ---- live settings, without rebuilding
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt) return;
    rt.setAnimated(plan.animated);
    rt.updatePlan({ intensity: plan.intensity, effects: plan.effects, interactive: plan.interactive, welcome: plan.welcome });
  }, [plan.animated, plan.intensity, plan.effects, plan.interactive, plan.welcome, status]);

  // ---- new props: an explicit mode, an emotion, a real audio level
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || status !== 'webgl' || mode === undefined) return;
    rt.engine.setMode(mode);
    rt.poke();
  }, [mode, status]);
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || status !== 'webgl') return;
    if (emotion === null) rt.engine.clearEmotion();
    else rt.engine.setEmotion(emotion, { sticky: true, force: true });
    rt.poke();
  }, [emotion, status]);
  useEffect(() => {
    const rt = runtimeRef.current;
    if (!rt || status !== 'webgl') return;
    rt.engine.setAudioLevel(audioLevel);
    rt.poke();
  }, [audioLevel, status]);

  const interactive = Boolean(onActivate) && settings.vinniInteractive !== false;
  const accessible = label ?? STATE_LABEL[effective];
  const showFallback = status !== 'webgl';
  const width = Math.round(h * (frame === 'bust' ? 1 : 0.9));

  const body = (
    <div
      ref={wrapRef}
      className="vinni3d-stage"
      data-vinnie-render={status}
      data-vinnie-state={effective}
      data-vinnie-quality={plan.quality}
      data-vinnie-animated={plan.animated ? 'yes' : 'no'}
      data-vinnie-reason={failReason || plan.reason}
      data-vinni3d-plan={plan.tier}
      role={interactive ? undefined : 'img'}
      aria-label={interactive ? undefined : accessible}
      aria-hidden={interactive ? true : undefined}
    >
      <div className="vinni3d-fallback" data-hidden={showFallback ? 'false' : 'true'}>
        {showFallback && <VinniFallback height={h}>{fallback}</VinniFallback>}
      </div>
      {/* a new canvas for every rebuild of the scene: a canvas whose context was released cannot get a new one */}
      {plan.mode === 'webgl' && <canvas key={`${initKey}:${plan.tier}:${frame}`} ref={canvasRef} aria-hidden="true" className="vinni3d-canvas" data-ready={status === 'webgl' ? 'true' : 'false'} />}
    </div>
  );

  const box = `relative shrink-0 select-none ${className}`;
  const style = { height: h, width } as const;

  if (!interactive) {
    return (
      <div className={box} style={style}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={`${box} rounded-3xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-500 focus-visible:ring-offset-2`}
      style={{ ...style, minWidth: 48, minHeight: 48 }}
      aria-label={activateLabel}
      onClick={() => {
        react('help');
        onActivate?.();
      }}
    >
      {body}
    </button>
  );
};

export default Vinni3D;
