import net from 'node:net';
import dns from 'node:dns';

/**
 * Where the server may NOT go when it reads a web page for the assistant (SSRF protection).
 * Everything that is not clearly a public internet address is refused: loopback, private, link-local (cloud metadata
 * endpoints live there), carrier-grade NAT, documentation/benchmark/reserved ranges, multicast, and IPv6 forms that
 * embed such addresses. Decimal/octal/hex spellings of an IPv4 address are normalised by the URL parser first.
 */
const BLOCKED = new net.BlockList();
const v4 = (addr: string, prefix: number) => BLOCKED.addSubnet(addr, prefix, 'ipv4');
const v6 = (addr: string, prefix: number) => BLOCKED.addSubnet(addr, prefix, 'ipv6');
v4('0.0.0.0', 8);
v4('10.0.0.0', 8);
v4('100.64.0.0', 10);
v4('127.0.0.0', 8);
v4('169.254.0.0', 16);
v4('172.16.0.0', 12);
v4('192.0.0.0', 24);
v4('192.0.2.0', 24);
v4('192.88.99.0', 24);
v4('192.168.0.0', 16);
v4('198.18.0.0', 15);
v4('198.51.100.0', 24);
v4('203.0.113.0', 24);
v4('224.0.0.0', 4);
v4('240.0.0.0', 4);
v6('::', 128);
v6('::1', 128);
v6('64:ff9b::', 96); // NAT64: embeds an IPv4 address we cannot vouch for
v6('100::', 64);
v6('2001::', 32); // Teredo
v6('2001:db8::', 32);
v6('2002::', 16); // 6to4
v6('fc00::', 7);
v6('fe80::', 10);
v6('fec0::', 10);
v6('ff00::', 8);

export function isPublicIp(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 0) return false;
  return !BLOCKED.check(ip, kind === 4 ? 'ipv4' : 'ipv6');
}

const BAD_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet', '.private', '.localdomain', '.home.arpa'];

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: 'invalid' | 'scheme' | 'credentials' | 'port' | 'host' | 'private_address' | 'too_long' };

/** Syntactic checks that need no network. DNS is checked at connection time (see safeLookup). */
export function checkUrl(raw: string): UrlCheck {
  if (typeof raw !== 'string' || raw.length > 2000) return { ok: false, reason: 'too_long' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'scheme' };
  if (url.username || url.password) return { ok: false, reason: 'credentials' };
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  if (port !== '80' && port !== '443') return { ok: false, reason: 'port' };
  let host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host) return { ok: false, reason: 'host' };
  if (net.isIP(host)) return isPublicIp(host) ? { ok: true, url } : { ok: false, reason: 'private_address' };
  if (!host.includes('.') || BAD_SUFFIXES.some((s) => host.endsWith(s)) || host === 'metadata' || host.endsWith('.arpa')) return { ok: false, reason: 'host' };
  return { ok: true, url };
}

export type Resolver = (host: string) => Promise<string[]>;
export const systemResolver: Resolver = async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address);

export class BlockedAddressError extends Error {
  code = 'private_address';
  constructor() {
    super('blocked address');
  }
}

/**
 * A `lookup` function for http(s).request: resolves the name, REFUSES if any answer is not public, and hands the
 * connection exactly the validated address. The check and the connection use the same answer, so DNS rebinding
 * (a name that resolves to a public address for the check and a private one for the connection) has no window.
 */
export function safeLookup(resolver: Resolver = systemResolver) {
  return (hostname: string, options: any, callback: any) => {
    resolver(hostname).then(
      (addrs) => {
        if (!addrs.length || addrs.some((a) => !isPublicIp(a))) return callback(new BlockedAddressError());
        const pick = addrs.find((a) => net.isIP(a) === 4) ?? addrs[0];
        if (options?.all) return callback(null, addrs.map((a) => ({ address: a, family: net.isIP(a) })));
        callback(null, pick, net.isIP(pick));
      },
      (err) => callback(err),
    );
  };
}
