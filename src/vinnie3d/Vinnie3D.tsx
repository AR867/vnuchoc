/**
 * <Vinnie3D /> — the real 3D mascot.
 *
 *  - three.js is loaded lazily (dynamic import) and only when WebGL is available and the device is not
 *    marked as too weak; otherwise the existing flat illustration (`fallback`) is shown instead.
 *  - exactly one state at a time (see stateMachine.ts); the app sets a long-lived `mood` and can fire short
 *    `reaction`s (or use the `vinnieBus`).
 *  - respects «reduce motion» (the setting and the OS preference): still poses, no render loop.
 *  - pauses when off-screen or when the tab is hidden; frees the GPU on unmount; survives a lost context.
 *  - the canvas is decorative (aria-hidden); the wrapper carries the accessible name.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSettings } from '../context/SettingsContext';
import { VinniMascot } from '../components/VinniMascot';
import { vinnieBus } from './bus.ts';
import { planRendering, readEnvironment } from './capability.ts';
import { createMachine, effectiveState, nextBlinkDelayMs, setBase, tick, trigger } from './stateMachine.ts';
import type { RenderPlan, VinnieBaseState, VinnieState, VinnieTransientState } from './types.ts';
import type { VinnieSceneHandle } from './VinnieScene.ts';

export interface Vinnie3DProps {
  /** long-lived mood of the screen */
  mood?: VinnieBaseState;
  /** play a short reaction; change `nonce` to play the same one again */
  reaction?: { type: VinnieTransientState; nonce: number } | null;
  /** also react to `vinnieBus` events (success / error anywhere in the app) */
  listenToBus?: boolean;
  /** height in px; the width follows (0.9 × height) */
  height?: number;
  /** makes the mascot a button (tap Vinnie → help) */
  onActivate?: () => void;
  activateLabel?: string;
  /** shown while 3D loads and wherever 3D is unavailable. Default: the existing flat Vinnie */
  fallback?: React.ReactNode;
  /** idle blinking (also needs «Vinnie animations» on in settings) */
  ambient?: boolean;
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

const flatSize = (h: number): 'sm' | 'md' | 'lg' | 'hero' => (h < 120 ? 'sm' : h < 200 ? 'md' : h < 300 ? 'lg' : 'hero');

export const Vinnie3D: React.FC<Vinnie3DProps> = ({
  mood = 'idle',
  reaction = null,
  listenToBus = false,
  height = 220,
  onActivate,
  activateLabel = 'Винни: показать подсказку',
  fallback,
  ambient = true,
  className = '',
}) => {
  const { settings } = useSettings();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<VinnieSceneHandle | null>(null);
  const machineRef = useRef(createMachine(typeof performance !== 'undefined' ? performance.now() : 0));
  const expiryTimer = useRef(0);
  /** a reaction asked for while the 3D scene was still loading: played once it is ready */
  const pendingReaction = useRef<VinnieTransientState | null>(null);

  const [plan, setPlan] = useState<RenderPlan>(() => planRendering(readEnvironment(), { reduceMotionSetting: settings.reduceMotion }));
  const [status, setStatus] = useState<Status>(plan.mode === 'webgl' ? 'loading' : 'fallback');
  const [initKey, setInitKey] = useState(0);
  const [effective, setEffective] = useState<VinnieState>('idle');
  const [failReason, setFailReason] = useState('');

  // ---- keep the machine and the scene in step
  const sync = useCallback(() => {
    const now = performance.now();
    machineRef.current = tick(machineRef.current, now);
    const m = machineRef.current;
    const eff = effectiveState(m);
    sceneRef.current?.setTarget(eff, m.transient ? m.transient.startedAt : m.since);
    setEffective((prev) => (prev === eff ? prev : eff));
    window.clearTimeout(expiryTimer.current);
    if (m.transient) expiryTimer.current = window.setTimeout(sync, Math.max(16, m.transient.until - now + 8));
  }, []);

  const react = useCallback(
    (type: VinnieTransientState) => {
      if (!sceneRef.current && type !== 'blinking') pendingReaction.current = type;
      machineRef.current = trigger(machineRef.current, type, performance.now());
      sync();
    },
    [sync]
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

  useEffect(() => (listenToBus ? vinnieBus.subscribe(react) : undefined), [listenToBus, react]);

  useEffect(() => () => window.clearTimeout(expiryTimer.current), []);

  // ---- «reduce motion»: the setting and the operating-system preference
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    try {
      mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    } catch {
      mq = null;
    }
    const update = () => setPlan((p) => ({ ...p, animated: !((mq?.matches ?? false) || settings.reduceMotion) }));
    update();
    mq?.addEventListener?.('change', update);
    return () => mq?.removeEventListener?.('change', update);
  }, [settings.reduceMotion]);

  useEffect(() => {
    sceneRef.current?.setAnimated(plan.animated);
  }, [plan.animated]);

  // ---- the 3D scene itself
  useEffect(() => {
    if (plan.mode !== 'webgl') {
      setStatus('fallback');
      return;
    }
    let cancelled = false;
    let handle: VinnieSceneHandle | null = null;
    let resizeObs: ResizeObserver | null = null;
    let visObs: IntersectionObserver | null = null;
    setStatus('loading');

    const start = async () => {
      try {
        const mod = await import('./VinnieScene.ts');
        const canvas = canvasRef.current;
        if (cancelled || !canvas) return;
        handle = mod.createVinnieScene(canvas, plan, {
          onContextLost: () => {
            if (cancelled) return;
            setFailReason('context-lost');
            setStatus('fallback');
          },
          onContextRestored: () => {
            if (cancelled) return;
            // Rebuild everything on a restored context — the safest way to get a consistent GPU state.
            setFailReason('');
            setInitKey((k) => k + 1);
          },
        });
        sceneRef.current = handle;
        handle.setAnimated(plan.animated);
        const wrap = wrapRef.current;
        if (wrap) {
          const r = wrap.getBoundingClientRect();
          handle.resize(r.width, r.height);
          resizeObs = new ResizeObserver((entries) => {
            const b = entries[0]?.contentRect;
            if (b) handle?.resize(b.width, b.height);
          });
          resizeObs.observe(wrap);
          visObs = new IntersectionObserver((entries) => handle?.setVisible(entries[0]?.isIntersecting ?? true), { threshold: 0.01 });
          visObs.observe(wrap);
        }
        sync();
        setStatus('webgl');
        if (pendingReaction.current) {
          const queued = pendingReaction.current;
          pendingReaction.current = null;
          react(queued);
        }
      } catch (err) {
        if (cancelled) return;
        setFailReason(err instanceof Error ? err.message.slice(0, 80) : 'init-failed');
        setStatus('fallback');
      }
    };
    // After first paint: the mascot must never delay the first screen.
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const timer = idle ? idle(() => void start(), { timeout: 800 }) : window.setTimeout(() => void start(), 50);

    return () => {
      cancelled = true;
      if (idle) (window as unknown as { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback?.(timer);
      else window.clearTimeout(timer);
      resizeObs?.disconnect();
      visObs?.disconnect();
      handle?.dispose();
      if (sceneRef.current === handle) sceneRef.current = null;
    };
    // `animated` is handled by its own effect, not by rebuilding the scene
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.mode, plan.quality, plan.fps, plan.dprMax, initKey, react]);

  // ---- calm life: an occasional blink
  useEffect(() => {
    if (!ambient || !plan.animated || settings.vinniAutoAnimations === false || status !== 'webgl') return;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        react('blinking');
        schedule();
      }, nextBlinkDelayMs(Math.random()));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [ambient, plan.animated, settings.vinniAutoAnimations, status, react]);

  // ---- the eyes follow the pointer, gently (mouse only; never on touch screens)
  useEffect(() => {
    if (status !== 'webgl' || !plan.animated || settings.vinniInteractive === false) return;
    let fine = false;
    try {
      fine = window.matchMedia('(pointer: fine)').matches;
    } catch {
      fine = false;
    }
    if (!fine) return;
    let queued = 0;
    const onMove = (e: PointerEvent) => {
      if (queued) return;
      queued = requestAnimationFrame(() => {
        queued = 0;
        const r = wrapRef.current?.getBoundingClientRect();
        if (!r) return;
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height * 0.35;
        sceneRef.current?.setLook((e.clientX - cx) / (window.innerWidth / 2), -(e.clientY - cy) / (window.innerHeight / 2));
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (queued) cancelAnimationFrame(queued);
    };
  }, [status, plan.animated, settings.vinniInteractive]);

  const interactive = Boolean(onActivate) && settings.vinniInteractive !== false;
  const label = STATE_LABEL[effective];
  const showFallback = status !== 'webgl';
  const width = Math.round(height * 0.9);

  const body = (
    <div
      ref={wrapRef}
      className="relative h-full w-full"
      data-vinnie-render={status}
      data-vinnie-state={effective}
      data-vinnie-quality={plan.quality}
      data-vinnie-animated={plan.animated ? 'yes' : 'no'}
      data-vinnie-reason={failReason || plan.reason}
      role={interactive ? undefined : 'img'}
      aria-label={interactive ? undefined : label}
      aria-hidden={interactive ? true : undefined}
    >
      {showFallback && (
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
          {fallback ?? <VinniMascot size={flatSize(height)} showMiniWorld={false} showStatusCard={false} />}
        </div>
      )}
      {plan.mode === 'webgl' && (
        <canvas
          key={initKey}
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 h-full w-full"
          style={{ opacity: status === 'webgl' ? 1 : 0, transition: 'opacity 240ms ease', pointerEvents: 'none' }}
        />
      )}
    </div>
  );

  const box = `relative shrink-0 select-none ${className}`;
  const style = { height, width } as const;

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

export default Vinnie3D;
