/**
 * A tiny app-wide channel for Vinnie's reactions: any part of the app can say «that worked» or «that failed»
 * without knowing where (or whether) a Vinnie is on screen. Mounted mascots subscribe with `listenToBus`.
 * Events sent while no mascot is mounted are simply dropped — a reaction is never queued for later.
 */
import type { VinnieTransientState } from './types.ts';

type Listener = (reaction: VinnieTransientState) => void;
const listeners = new Set<Listener>();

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
  /** for tests */
  listenerCount(): number {
    return listeners.size;
  },
};
