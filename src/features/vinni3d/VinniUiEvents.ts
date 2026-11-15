/**
 * Events the application sends to Vinni to react to what the person is doing (point at a button, welcome a newcomer,
 * congratulate, login success / error, support, warning, orientation help…). Plain data, no three.js and no engine
 * import: screens only need the tiny bus (src/vinnie3d/bus.ts) and this type, the heavy 3D code stays lazy-loaded.
 */
import type { ClipId } from './VinniAnimationTypes.ts';

export type VinniUiEvent =
  /** Look and point at something on the screen. `x`,`y`: −1…1 relative to the mascot (y up), or an element's centre. */
  | { type: 'point'; x: number; y: number }
  /** A new person arrives */
  | { type: 'welcome' }
  | { type: 'congratulate'; big?: boolean }
  | { type: 'login-success' }
  | { type: 'login-error' }
  /** a kind word: something is hard */
  | { type: 'support' }
  /** a risk: `danger` = a scam / a real threat, otherwise a caution */
  | { type: 'warning'; danger?: boolean }
  /** «where am I / what do I do here» help */
  | { type: 'orient' }
  /** microphone is listening / speech is playing; `level` is a REAL audio level 0..1 when there is one */
  | { type: 'listening'; on: boolean }
  | { type: 'speaking'; on: boolean }
  | { type: 'audio-level'; level: number | undefined }
  /** show an emotion of the registry */
  | { type: 'emotion'; code: number; holdMs?: number }
  | { type: 'mode'; mode: ClipId };

export type VinniUiListener = (event: VinniUiEvent) => void;

/** Where a target element is, as the −1…1 aim Vinni needs: relative to the middle of Vinni's own box. */
export function aimFromRects(
  vinni: { left: number; top: number; width: number; height: number },
  target: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  const vx = vinni.left + vinni.width / 2;
  const vy = vinni.top + vinni.height / 2;
  const tx = target.left + target.width / 2;
  const ty = target.top + target.height / 2;
  // the whole screen width is the reach: a target at the far edge is «1»
  const reachX = Math.max(vinni.width, 320);
  const reachY = Math.max(vinni.height, 320);
  return { x: Math.max(-1, Math.min(1, (tx - vx) / reachX)), y: Math.max(-1, Math.min(1, (vy - ty) / reachY)) };
}
