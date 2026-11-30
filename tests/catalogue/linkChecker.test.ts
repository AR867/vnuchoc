/**
 * Release 1.1 · audit B-06/B-13: the logic of scripts/check-links.ts, against a local server (no internet needed).
 * The real check of the real links needs internet and is run by a person (release blocker B-13).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { checkUrl, checkAll, collectLinks, structureProblem } from '../../scripts/check-links.ts';

let server: http.Server;
let base = '';
before(async () => {
  server = http.createServer((req, res) => {
    const u = req.url || '';
    if (u === '/ok') return void res.end('ok');
    if (u === '/moved') {
      res.statusCode = 301;
      res.setHeader('Location', `http://localhost:${(server.address() as AddressInfo).port}/ok`);
      return void res.end();
    }
    if (u === '/missing') { res.statusCode = 404; return void res.end('no'); }
    if (u === '/broken') { res.statusCode = 500; return void res.end('boom'); }
    if (u === '/bots') { res.statusCode = 403; return void res.end('no bots'); }
    if (u === '/slow') return; // never answers
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((r) => server.close(() => r()));
});

test('B-06: проверка ссылок различает рабочую, переехавшую, битую, недоступную автоматам и «молчащую»', async () => {
  assert.equal((await checkUrl(`${base}/ok`)).verdict, 'ok');
  const moved = await checkUrl(`${base}/moved`);
  assert.equal(moved.verdict, 'moved');
  assert.match(moved.reason || '', /localhost/);
  assert.equal((await checkUrl(`${base}/missing`)).verdict, 'broken');
  assert.equal((await checkUrl(`${base}/broken`)).verdict, 'broken');
  const bots = await checkUrl(`${base}/bots`);
  assert.equal(bots.verdict, 'uncertain', 'отказ автоматам — не «битая ссылка», а повод проверить глазами');
  const slow = await checkUrl(`${base}/slow`, undefined, 150);
  assert.equal(slow.verdict, 'broken');
  assert.match(slow.reason || '', /нет ответа/);
  const refused = await checkUrl('http://127.0.0.1:1/', undefined, 1000);
  assert.equal(refused.verdict, 'broken');
});

test('B-13: страница ограничения с HTTP 200 требует ручной проверки', async () => {
  for (const destination of ['https://www.gosuslugi.ru/vpn-block?u=1', 'https://block.wink.ru/index.html']) {
    const result = await checkUrl('https://site.ru/service', async () => ({ status: 200, url: destination }));
    assert.equal(result.verdict, 'uncertain');
    assert.equal(result.finalUrl, destination);
  }
});

test('B-06: пакетная проверка сохраняет порядок и ограничивает параллельность', async () => {
  let active = 0;
  let peak = 0;
  const fake = async (url: string) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 15));
    active--;
    return { status: url.endsWith('/bad') ? 500 : 200, url };
  };
  const links = Array.from({ length: 20 }, (_, i) => ({ url: `https://site${i}.test-host.ru/${i === 7 ? 'bad' : 'ok'}`, usedBy: ['x'] }));
  const out = await checkAll(links, { concurrency: 3, fetchImpl: fake as any });
  assert.deepEqual(out.map((r) => r.url), links.map((l) => l.url));
  assert.equal(out.filter((r) => r.verdict === 'broken').length, 1);
  assert.ok(peak <= 3, `параллельно не больше 3 (было ${peak})`);
});

test('B-06: список ссылок каталога собирается из всех трёх источников и без дублей; структура корректна', () => {
  const links = collectLinks();
  assert.ok(links.length > 100);
  assert.equal(new Set(links.map((l) => l.url)).size, links.length);
  const kinds = new Set(links.flatMap((l) => l.usedBy.map((u) => u.split(':')[0])));
  assert.deepEqual([...kinds].sort(), ['instruction', 'lesson', 'service']);
  assert.deepEqual(links.filter((l) => structureProblem(l.url)).map((l) => l.url), []);
  assert.equal(structureProblem('http://site.ru'), 'не https');
  assert.equal(structureProblem('https://example.com/x'), 'заглушка или IP-адрес');
  assert.equal(structureProblem('https://10.0.0.1/'), 'заглушка или IP-адрес');
  assert.equal(structureProblem('not a url'), 'не адрес');
});
