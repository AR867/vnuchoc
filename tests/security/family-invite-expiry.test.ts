/**
 * Release 1.1 Alpha · audit SEC-09: a family invitation that was forgotten stops working after 7 days; asking for a new one
 * replaces it. Runs on the backend chosen by VNUCHOK_TEST_BACKEND. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, api, register, testName, randomSecret, isPostgres, testPool, readJson, type TestServer } from './harness.ts';

let s: TestServer;
before(async () => {
  s = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await s.stop();
});
const DAY = 86_400_000;

async function backdate(linkId: string, days: number) {
  const t = Date.now() - days * DAY;
  if (isPostgres()) {
    await testPool().query(`UPDATE "${s.dataDir}".family_links SET created_at = $2 WHERE id = $1`, [linkId, t]);
    return;
  }
  const f = 'family.json';
  const all = readJson(s.dataDir, f) as any[];
  for (const l of all) if (l.id === linkId) l.createdAt = t;
  fs.writeFileSync(path.join(s.dataDir, f), JSON.stringify(all));
}

async function statusOf(linkId: string): Promise<string | undefined> {
  if (isPostgres()) return (await testPool().query(`SELECT status FROM "${s.dataDir}".family_links WHERE id = $1`, [linkId])).rows[0]?.status;
  return (readJson(s.dataDir, 'family.json') as any[]).find((l) => l.id === linkId)?.status;
}

test('приглашение живёт 7 дней: за 6 дней принимается, за 8 — нет; новое приглашение заменяет просроченное', async () => {
  const primary = await register(s, testName('Тест Приглашающий'), 'invite-pass-1');
  const late = await register(s, testName('Тест Опоздавший'), 'invite-pass-2');
  const ok = await register(s, testName('Тест Вовремя'), 'invite-pass-3');

  const first = await api(s, 'POST', '/api/family/invite', {}, primary.token);
  assert.equal(first.status, 200);
  const again = await api(s, 'POST', '/api/family/invite', {}, primary.token);
  assert.equal(again.body.link.inviteCode, first.body.link.inviteCode, 'пока приглашение действует, выдаётся тот же код');

  await backdate(first.body.link.id, 8);
  const expired = await api(s, 'POST', '/api/family/accept', { inviteCode: first.body.link.inviteCode }, late.token);
  assert.equal(expired.status, 410);
  assert.equal(expired.body.error, 'expired');
  assert.match(expired.body.message, /истёк/);

  // Asking again issues a NEW code and withdraws the old one for good.
  const fresh = await api(s, 'POST', '/api/family/invite', {}, primary.token);
  assert.equal(fresh.status, 200);
  assert.notEqual(fresh.body.link.inviteCode, first.body.link.inviteCode);
  assert.notEqual(fresh.body.link.id, first.body.link.id);
  assert.equal(await statusOf(first.body.link.id), 'revoked', 'просроченное приглашение отозвано, а не копится в хранилище');
  const freshAgain = await api(s, 'POST', '/api/family/invite', {}, primary.token);
  assert.equal(freshAgain.body.link.inviteCode, fresh.body.link.inviteCode, 'повторный запрос возвращает свежий код, а не плодит новые (старый отозван)');
  const oldAgain = await api(s, 'POST', '/api/family/accept', { inviteCode: first.body.link.inviteCode }, late.token);
  assert.ok([404, 410].includes(oldAgain.status), 'старый код не принимается');

  // 6 days old is still fine.
  await backdate(fresh.body.link.id, 6);
  const accepted = await api(s, 'POST', '/api/family/accept', { inviteCode: fresh.body.link.inviteCode }, ok.token);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.link.status, 'active');
});
