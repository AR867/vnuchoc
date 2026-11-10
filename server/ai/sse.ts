import type { Response } from 'express';
import type { TurnEvent } from './orchestrator.ts';

/** Server-sent events for the chat stream. Proxies must not buffer or cache it. */
export function openSse(res: Response): { send(ev: TurnEvent | { type: string; [k: string]: unknown }): void; close(): void } {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const beat = setInterval(() => {
    if (!res.writableEnded) res.write(': ping\n\n');
  }, 15_000);
  return {
    send(ev) {
      if (res.writableEnded || res.destroyed) return;
      res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`);
    },
    close() {
      clearInterval(beat);
      if (!res.writableEnded) res.end();
    },
  };
}
