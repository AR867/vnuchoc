/**
 * Vinnie state machine (pure, no timers of its own: the caller passes `now`).
 *
 * Rule: at any moment there is exactly one effective state. A short reaction (greeting, success, error…)
 * temporarily covers the base state (idle / thinking / speaking) and then gives way to it. A weaker reaction
 * can never interrupt a stronger one, and a blink never interrupts anything but a calm idle.
 */
import type { VinnieBaseState, VinnieState, VinnieTransientState } from './types.ts';

/** How long each reaction lasts, ms. */
export const TRANSIENT_DURATION_MS: Record<VinnieTransientState, number> = {
  greeting: 2800,
  waving: 2400,
  blinking: 280,
  success: 2200,
  error: 2800,
  help: 3400,
};

/** Higher wins. Equal priority replaces (and restarts) the running reaction. */
export const TRANSIENT_PRIORITY: Record<VinnieTransientState, number> = {
  blinking: 1,
  waving: 2,
  greeting: 3,
  help: 3,
  success: 4,
  error: 5,
};

export interface Machine {
  base: VinnieBaseState;
  transient: { state: VinnieTransientState; startedAt: number; until: number } | null;
  /** when the effective state last changed (ms), used for envelope animation */
  since: number;
}

export function createMachine(now = 0): Machine {
  return { base: 'idle', transient: null, since: now };
}

/** Drops a finished reaction. Always call before reading. */
export function tick(m: Machine, now: number): Machine {
  if (m.transient && now >= m.transient.until) {
    return { ...m, transient: null, since: m.transient.until };
  }
  return m;
}

export function effectiveState(m: Machine): VinnieState {
  return m.transient ? m.transient.state : m.base;
}

/** Changes the long-lived mood. A running reaction keeps playing and the new base shows after it. */
export function setBase(m: Machine, base: VinnieBaseState, now: number): Machine {
  const cur = tick(m, now);
  if (cur.base === base) return cur;
  // Changing the mood while nothing else is playing is visible at once.
  return { ...cur, base, since: cur.transient ? cur.since : now };
}

/** Starts a short reaction unless a stronger one is running. Returns the same object when ignored. */
export function trigger(m: Machine, state: VinnieTransientState, now: number): Machine {
  const cur = tick(m, now);
  if (state === 'blinking') {
    // Blinks are only for a calm, idle face; during any other state they would fight the expression.
    if (cur.transient || cur.base !== 'idle') return cur;
  } else if (cur.transient && TRANSIENT_PRIORITY[state] < TRANSIENT_PRIORITY[cur.transient.state]) {
    return cur;
  }
  return {
    ...cur,
    transient: { state, startedAt: now, until: now + TRANSIENT_DURATION_MS[state] },
    since: now,
  };
}

/** Seconds since the effective state started (0 when nothing is running). */
export function elapsedSeconds(m: Machine, now: number): number {
  const start = m.transient ? m.transient.startedAt : m.since;
  return Math.max(0, (now - start) / 1000);
}

/**
 * Delay until the next idle blink, ms. `rand` in [0,1) is injected so tests are deterministic.
 * Humans blink every ~2–10 s; we stay in the calm end of that range.
 */
export function nextBlinkDelayMs(rand: number): number {
  return 2800 + Math.floor(Math.min(0.9999, Math.max(0, rand)) * 4200);
}
