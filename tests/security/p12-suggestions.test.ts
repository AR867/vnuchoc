/**
 * P1.2 · audit finding H1: anonymous submissions must never delete other people's tickets.
 * Reproduces the audit PoC end to end (runs on the backend selected by VNUCHOK_TEST_BACKEND).
 * Synthetic accounts only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, register, testName, randomSecret } from './harness.ts';

async function submitAnonymous(baseUrl: string, i: number, extraHeaders: Record<string, string> = {}) {
  // A different forwarded address per request keeps the per-address rate limit out of the way, so the
  // test exercises the storage quota itself (and keeps working once forwarded headers are no longer trusted).
  const res = await fetch(`${baseUrl}/api/suggestions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${(i % 250) + 1}`, ...extraHeaders },
    body: JSON.stringify({ category: 'wish', title: `Тестовый поток ${i}`, description: 'анонимная тестовая запись' }),
  });
  return res.status;
}

test('H1: поток анонимных обращений не удаляет приватное обращение и ответ администратора', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const author = await register(s, testName('Тест Автор Обращения'), 'ticket-pass-1');
    const created = await api(
      s,
      'POST',
      '/api/suggestions',
      { category: 'bug', title: 'Приватный тестовый тикет', description: 'PRIVATE-MARK описание проблемы', clientToken: 'fbtok_audit_123456' },
      author.token
    );
    assert.equal(created.status, 200);

    // More than the old hard limit (300 newest records kept, everything else deleted).
    const statuses: number[] = [];
    for (let i = 0; i < 310; i++) statuses.push(await submitAnonymous(s.baseUrl, i));
    assert.ok(statuses.includes(429), 'the anonymous flood must hit a quota instead of overwriting stored data');

    const mine = await api(s, 'GET', '/api/feedback-tickets/mine', undefined, author.token);
    assert.ok(
      mine.body.items.some((i: any) => i.title === 'Приватный тестовый тикет'),
      "the author's private ticket must survive the flood"
    );
    // The built-in public examples (with administrator answers) survive as well.
    const pub = await api(s, 'GET', '/api/suggestions');
    assert.ok(pub.body.items.some((i: any) => i.id === 'sug_seed_1' && i.adminNote), 'answered public records must survive');
  } finally {
    await s.stop();
  }
});

test('H1: после исчерпания анонимной квоты вошедший пользователь продолжает отправлять обращения', async () => {
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: { SUGGESTIONS_MAX_ANONYMOUS: '4' } });
  try {
    const results: number[] = [];
    for (let i = 0; i < 8; i++) results.push(await submitAnonymous(s.baseUrl, i));
    assert.equal(results.filter((x) => x === 200).length, 4, 'exactly the configured anonymous quota is accepted');
    assert.equal(results.filter((x) => x === 429).length, 4);

    const r = await fetch(`${s.baseUrl}/api/suggestions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: 'wish', title: 'Ещё одна идея', description: 'анонимная после квоты' }),
    });
    const body = (await r.json()) as any;
    assert.equal(r.status, 429);
    assert.equal(body.error, 'quota_exceeded');
    assert.match(body.message, /войдите/i, 'the person is told what to do');

    const user = await register(s, testName('Тест Вошедший'), 'quota-pass-1');
    const ok = await api(s, 'POST', '/api/suggestions', { category: 'wish', title: 'Идея вошедшего', description: 'вошедший пользователь после квоты' }, user.token);
    assert.equal(ok.status, 200);
  } finally {
    await s.stop();
  }
});

test('H1: квота одного пользователя ограничивает только его самого', async () => {
  const s = await startServer({ sessionSecret: randomSecret(), extraEnv: { SUGGESTIONS_MAX_PER_USER: '3' } });
  try {
    const a = await register(s, testName('Тест Квота А'), 'quota-pass-a');
    const b = await register(s, testName('Тест Квота Б'), 'quota-pass-b');
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await api(s, 'POST', '/api/suggestions', { category: 'wish', title: `Идея ${i}`, description: 'описание идеи' }, a.token)).status);
    }
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
    const other = await api(s, 'POST', '/api/suggestions', { category: 'wish', title: 'Идея Б', description: 'описание идеи Б' }, b.token);
    assert.equal(other.status, 200);
    const mineA = await api(s, 'GET', '/api/feedback-tickets/mine', undefined, a.token);
    assert.equal(mineA.body.items.length, 3, "nothing of the person's own tickets was deleted to make room");
  } finally {
    await s.stop();
  }
});
