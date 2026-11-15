/**
 * A tiny app-wide channel for Vinnie's reactions: any part of the app can say «that worked» or «that failed»
 * without knowing where (or whether) a Vinnie is on screen. Mounted mascots subscribe with `listenToBus`.
 * Events sent while no mascot is mounted are simply dropped — a reaction is never queued for later.
 */
import type { VinnieTransientState } from './types.ts';
import type { VinniUiEvent, VinniUiListener } from '../features/vinni3d/VinniUiEvents.ts';

type Listener = (reaction: VinnieTransientState) => void;
const listeners = new Set<Listener>();
const uiListeners = new Set<VinniUiListener>();

export const vinnieBus = {
  emit(reaction: VinnieTransientState): void {
    for (const fn of [...listeners]) fn(reaction);
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  /**
   * A richer message from the interface: point at a button, welcome a newcomer, congratulate, login success / error,
   * support, warning, orientation help. Like `emit`, dropped when no mascot is on screen.
   */
  emitUi(event: VinniUiEvent): void {
    for (const fn of [...uiListeners]) fn(event);
  },
  subscribeUi(fn: VinniUiListener): () => void {
    uiListeners.add(fn);
    return () => {
      uiListeners.delete(fn);
    };
  },
  /** for tests */
  listenerCount(): number {
    return listeners.size;
  },
  uiListenerCount(): number {
    return uiListeners.size;
  },
};
