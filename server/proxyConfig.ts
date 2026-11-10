/**
 * How many reverse proxies stand in front of the server (release 1.1, audit H6).
 *
 * `X-Forwarded-For` may only be believed when the proxy that wrote it is ours. With `trust proxy` on while the server is
 * reachable directly, anyone can send a fresh forged address with every request and walk around every per-address limit.
 * With it off while a proxy IS in front, everybody looks like the proxy and shares one limit. So it is a deployment fact the
 * operator states: TRUST_PROXY_HOPS = 0 (direct exposure), 1 (one proxy: Caddy, Cloud Run, nginx — the default and the
 * behaviour of earlier versions), 2 (CDN + proxy) …
 */
export function parseTrustProxyHops(raw: string | undefined): number {
  const v = String(raw ?? '').trim();
  if (v === '') return 1;
  if (!/^\d$/.test(v)) throw new Error('TRUST_PROXY_HOPS должен быть целым числом от 0 до 9 (0 — прямой доступ без прокси).');
  return parseInt(v, 10);
}
