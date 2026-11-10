/**
 * Release 1.1 Alpha · audit SEC-15: Content-Security-Policy and protection from framing. Unit checks of the policy, checks of
 * what the real server sends, and (in tests/e2e/csp.e2e.test.ts) what a real browser does with it.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildCsp, inlineScriptHashes } from '../../server/securityHeaders.ts';
import { startServer, randomSecret, type TestServer } from './harness.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

test('CSP (модульно): inline-скрипт допускается только по хешу; JSON-блоки и скрипты с src не учитываются; пустые — тоже', () => {
  const html = `<html><head>
    <script type="application/ld+json">{"@context":"https://schema.org"}</script>
    <script>console.log(1)</script>
    <script src="/a.js"></script>
    <script type="module" crossorigin src="/b.js"></script>
    <script>   </script>
  </head></html>`;
  const hashes = inlineScriptHashes(html);
  assert.equal(hashes.length, 1);
  assert.match(hashes[0], /^'sha256-[A-Za-z0-9+/]{43}='$/);
  // The hash really is of that exact text.
  assert.equal(hashes[0], `'sha256-${crypto.createHash('sha256').update('console.log(1)', 'utf8').digest('base64')}'`);
  assert.notEqual(inlineScriptHashes(html.replace('console.log(1)', 'console.log(2)'))[0], hashes[0], 'любое изменение скрипта меняет хеш');
});

test('CSP (модульно): политика запрещает чужие скрипты, фреймы, плагины и подмену base; разрешает только шрифты Google', () => {
  const csp = buildCsp({ scriptHashes: ["'sha256-abc'"] });
  const directive = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) || '';
  assert.equal(directive('script-src'), "script-src 'self' 'sha256-abc'");
  assert.ok(!/unsafe-inline|unsafe-eval|https?:|\*/.test(directive('script-src')), 'в script-src нет unsafe-* и внешних адресов');
  assert.equal(directive('frame-ancestors'), "frame-ancestors 'none'");
  assert.equal(directive('frame-src'), "frame-src 'none'");
  assert.equal(directive('object-src'), "object-src 'none'");
  assert.equal(directive('base-uri'), "base-uri 'self'");
  assert.equal(directive('form-action'), "form-action 'self'");
  assert.equal(directive('connect-src'), "connect-src 'self'", 'запросы только на свой сервер');
  assert.match(directive('style-src'), /https:\/\/fonts\.googleapis\.com/);
  assert.match(directive('font-src'), /https:\/\/fonts\.gstatic\.com/);
  const external = [...csp.matchAll(/https?:\/\/[a-z0-9.-]+/g)].map((m) => m[0]);
  assert.deepEqual([...new Set(external)].sort(), ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
});

let s: TestServer;
before(async () => {
  s = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await s.stop();
});

test('CSP: сервер в production отдаёт политику с хешем настоящего inline-скрипта и защиту от встраивания на странице и в API', async () => {
  const built = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf-8');
  const [hash] = inlineScriptHashes(built);
  assert.ok(hash, 'в собранной странице есть inline-скрипт (иначе проверка бессмысленна)');
  for (const url of ['/', '/api/health', '/privacy', '/livez']) {
    const r = await fetch(`${s.baseUrl}${url}`);
    const csp = r.headers.get('content-security-policy') || '';
    assert.ok(csp.includes(`script-src 'self' ${hash}`), `${url}: политика содержит хеш скрипта`);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', `${url}: X-Frame-Options`);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }
});

test('CSP: аварийное отключение VNUCHOK_DISABLE_CSP=1 возможно только явно', async () => {
  const off = await startServer({ sessionSecret: randomSecret(), extraEnv: { VNUCHOK_DISABLE_CSP: '1' } });
  try {
    const r = await fetch(`${off.baseUrl}/`);
    assert.equal(r.headers.get('content-security-policy'), null);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', 'защита от встраивания остаётся');
  } finally {
    await off.stop();
  }
});
