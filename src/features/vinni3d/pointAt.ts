/**
 * «Look and point at that»: asks the Vinni on screen to turn his eyes and head towards an element and point at it with
 * the arm on that side. Works through the shared bus, so the caller needs no reference to the mascot; when no 3D Vinni
 * is mounted it does nothing (the flat Vinni cannot point, and nothing breaks).
 */
import { vinnieBus } from '../../vinnie3d/bus.ts';
import { aimFromRects } from './VinniUiEvents.ts';

/** `from`: the mascot's box (default: the first mascot on the page). Returns the aim that was sent, or null. */
export function pointVinniAt(target: Element | null | undefined, from?: Element | null): { x: number; y: number } | null {
  if (!target || typeof document === 'undefined') return null;
  const mascot = from ?? document.querySelector('[data-vinnie-render]');
  if (!mascot) return null;
  const aim = aimFromRects(mascot.getBoundingClientRect(), target.getBoundingClientRect());
  vinnieBus.emitUi({ type: 'point', x: aim.x, y: aim.y });
  return aim;
}
