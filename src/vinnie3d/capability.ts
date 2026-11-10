/**
 * Decides how Vinnie is drawn on this device. `planRendering` is a pure function of an environment snapshot,
 * so every branch can be tested without a browser.
 */
import type { EnvSnapshot, RenderPlan } from './types.ts';

export function planRendering(env: EnvSnapshot, opts: { reduceMotionSetting: boolean }): RenderPlan {
  const animated = !(env.reducedMotionOS || opts.reduceMotionSetting);

  if (!env.hasWebGL) {
    return { mode: 'fallback', quality: 'low', fps: 0, dprMax: 1, animated, reason: 'webgl-unavailable' };
  }
  // The app must stay comfortable on weak phones: where 3D would be a burden, show the flat illustration.
  if (env.saveData) {
    return { mode: 'fallback', quality: 'low', fps: 0, dprMax: 1, animated, reason: 'save-data' };
  }
  if (env.deviceMemory !== undefined && env.deviceMemory <= 1) {
    return { mode: 'fallback', quality: 'low', fps: 0, dprMax: 1, animated, reason: 'very-low-memory' };
  }

  const low =
    (env.hardwareConcurrency !== undefined && env.hardwareConcurrency <= 4) ||
    (env.deviceMemory !== undefined && env.deviceMemory <= 2);

  return {
    mode: 'webgl',
    quality: low ? 'low' : 'high',
    fps: low ? 30 : 45,
    dprMax: low ? 1 : 2,
    animated,
    reason: low ? 'webgl-low-tier' : 'webgl-high-tier',
  };
}

let webglCache: boolean | null = null;

/** True when a WebGL context can really be created (cached for the page's life). */
export function detectWebGL(force = false): boolean {
  if (!force && webglCache !== null) return webglCache;
  let ok = false;
  try {
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
      ok = Boolean(gl);
      // Give the probe context back at once: browsers allow only a handful of live contexts.
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    ok = false;
  }
  webglCache = ok;
  return ok;
}

/** Reads the real browser. Kept separate from `planRendering` so that one stays pure. */
export function readEnvironment(): EnvSnapshot {
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  let reducedMotionOS = false;
  try {
    reducedMotionOS = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    reducedMotionOS = false;
  }
  return {
    hasWebGL: detectWebGL(),
    reducedMotionOS,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    saveData: nav.connection?.saveData === true,
  };
}
