/** Small pure helpers shared by the animation engine (no three.js, no React). */
export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const clamp01 = (x: number): number => clamp(x, 0, 1);
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
/** smooth 0→1 between a and b */
export const ease = (a: number, b: number, x: number): number => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** 0 → 1 → 0: soft attack over `inAt`, soft release over `outAt` (fractions of the clip) */
export const bell = (x: number, inAt = 0.2, outAt = 0.8): number => ease(0, inAt, x) * (1 - ease(outAt, 1, x));
export const sin = Math.sin;

/** Small deterministic generator (mulberry32): blinks, glances and posture shifts are random but reproducible in tests. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
