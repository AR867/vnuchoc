/**
 * Health endpoints (release 1.1, P0 №7). Three different questions, three different answers:
 *
 *   /livez    «is the process alive?»        always 200 while the server answers. For container restarts: it must
 *                                            NOT depend on the database, or a database outage would restart-loop healthy servers.
 *   /readyz   «should traffic come here?»    200 only when the storage answers. For load balancers / Cloud Run / k8s.
 *   /api/health, /healthz  (kept for older checks)  the same verdict as /readyz plus the old `storageWritable` flag.
 *
 * All of them are PUBLIC, so they say nothing about the installation: no versions, no memory, no budget counters, no
 * domain, no storage kind, no state of the deletion journal (that is in the admin dashboard and in the log).
 */
export interface PublicHealth {
  status: 'ok' | 'degraded';
  service: 'vnuchok-web';
  timestamp: number;
  storageWritable: boolean;
}

export function livezBody(now: number): { status: 'alive'; timestamp: number } {
  return { status: 'alive', timestamp: now };
}

export function readyzResult(storageOk: boolean, now: number): { code: 200 | 503; body: { status: 'ready' | 'not_ready'; timestamp: number } } {
  return storageOk ? { code: 200, body: { status: 'ready', timestamp: now } } : { code: 503, body: { status: 'not_ready', timestamp: now } };
}

export function publicHealthResult(storageOk: boolean, now: number): { code: 200 | 503; body: PublicHealth } {
  return {
    code: storageOk ? 200 : 503,
    body: { status: storageOk ? 'ok' : 'degraded', service: 'vnuchok-web', timestamp: now, storageWritable: storageOk },
  };
}
