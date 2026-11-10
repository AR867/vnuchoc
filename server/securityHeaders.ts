/**
 * Content-Security-Policy and clickjacking protection (audit SEC-15).
 *
 * Scripts may only come from this site's own files plus the single inline cleanup script of index.html (allowed by its hash,
 * computed from the built file — never `unsafe-inline`), so injected script text does not run. Styles allow inline
 * attributes (React `style={{}}`), which cannot run code. Nothing may frame this site, and it may not frame others.
 * External: only Google Fonts (CSS and font files) — until the fonts are self-hosted (listed as an open task).
 */
import crypto from 'crypto';

/** Hashes ('sha256-…') of the inline, executable <script> blocks of an HTML page (JSON data blocks do not execute). */
export function inlineScriptHashes(html: string): string[] {
  const out: string[] = [];
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    const attrs = m[1] || '';
    const body = m[2];
    if (/\bsrc\s*=/i.test(attrs)) continue;
    if (/\btype\s*=\s*["']?application\/(ld\+)?json/i.test(attrs)) continue;
    if (!body.trim()) continue;
    out.push(`'sha256-${crypto.createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return out;
}

export function buildCsp(opts: { scriptHashes?: string[]; extraConnect?: string[] } = {}): string {
  const scriptSrc = ["'self'", ...(opts.scriptHashes ?? [])].join(' ');
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: data:",
    `connect-src 'self'${opts.extraConnect?.length ? ` ${opts.extraConnect.join(' ')}` : ''}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
