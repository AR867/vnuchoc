/**
 * P1.2.1 · старые копии дневника (записаны до P1.2, без серверного согласия).
 * Отдельный файл = отдельный сервер: у регистрации лимит 12/мин на IP, лимиты не ослаблены.
 * Runs on the backend selected by VNUCHOK_TEST_BACKEND. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, api, register, testName, randomSecret, isPostgres, testPool, readJson, type TestServer } from './harness.ts';
import { HEALTH_DIARY_CONSENT_VERSION } from '../../src/utils/healthDiary.ts';

let s: TestServer;
before(async () => {
  s = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await s.stop();
});

const reading = (id: string, sys = 130) => ({ id, systolic: sys, diastolic: 85, pulse: 70, dateLabel: 'тест', timestamp: Date.now() });
const grant = (token: string) => api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, token);

async function storedDiaryRows(userId: string): Promise<number> {
  if (isPostgres()) {
    const r = await testPool().query(`SELECT count(*)::int AS n FROM "${s.dataDir}".health_diaries WHERE user_id = $1`, [userId]);
    return r.rows[0].n;
  }
  const f = path.join(s.dataDir, 'health_diaries.json');
  return fs.existsSync(f) && readJson(s.dataDir, 'health_diaries.json')[userId] ? 1 : 0;
}

/** Imitates a copy stored by a version before P1.2 (no consent record on the server). */
async function plantLegacyCopy(userId: string, bp: unknown[]): Promise<void> {
  const data = { bloodPressure: bp, medications: [] };
  const updatedAt = Date.now() - 60_000;
  if (isPostgres()) {
    await testPool().query(
      `INSERT INTO "${s.dataDir}".health_diaries (user_id, data, updated_at) VALUES ($1, $2, $3)`,
      [userId, JSON.stringify(data), updatedAt]
    );
  } else {
    const f = path.join(s.dataDir, 'health_diaries.json');
    const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : {};
    cur[userId] = { data, updatedAt };
    fs.writeFileSync(f, JSON.stringify(cur));
  }
}

test('P1.2.1: новое согласие не «оживляет» старую копию — она не выдаётся ни на этом, ни на другом устройстве', async () => {
  const name = testName('Тест Легаси Согласие');
  const u = await register(s, name, 'legacy-pass-1');
  const other = await register(s, testName('Тест Посторонний'), 'legacy-pass-2');
  await plantLegacyCopy(u.user.id, [reading('bp-legacy-A', 187)]);

  const before = await api(s, 'GET', '/api/health-diary', undefined, u.token);
  assert.equal(before.body.consent, false);
  assert.equal(before.body.legacyCopy, true, 'клиент должен знать, что старая копия существует (чтобы предложить удалить)');
  assert.equal(JSON.stringify(before.body).includes('187'), false);

  assert.equal((await grant(u.token)).status, 200);
  const device2 = (await api(s, 'POST', '/api/auth/login', { username: name, password: 'legacy-pass-1' })).body.token as string;
  for (const token of [u.token, device2]) {
    const g = await api(s, 'GET', '/api/health-diary', undefined, token);
    assert.equal(g.body.consent, true);
    assert.equal(g.body.stored, false, 'копия, записанная до согласия, не считается сохранённой под ним');
    assert.equal(g.body.data, null);
    assert.equal(g.body.legacyCopy, true);
    assert.equal(JSON.stringify(g.body).includes('187'), false, 'старые показания не должны вернуться клиенту');
  }
  // Другой человек, давший согласие, не получает чужую старую копию.
  await grant(other.token);
  const g2 = await api(s, 'GET', '/api/health-diary', undefined, other.token);
  assert.equal(g2.body.legacyCopy, false);
  assert.equal(JSON.stringify(g2.body).includes('187'), false);
});

test('P1.2.1: первая запись после нового согласия целиком заменяет старую копию', async () => {
  const u = await register(s, testName('Тест Легаси Замена'), 'legacy-pass-3');
  await plantLegacyCopy(u.user.id, [reading('bp-legacy-B', 191)]);
  await grant(u.token);
  assert.equal((await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp-fresh', 121)], medications: [] }, u.token)).status, 200);
  const g = await api(s, 'GET', '/api/health-diary', undefined, u.token);
  assert.equal(g.body.stored, true);
  assert.equal(g.body.legacyCopy, false);
  assert.deepEqual(g.body.data.bloodPressure.map((r: any) => r.id), ['bp-fresh']);
  assert.equal(JSON.stringify(g.body).includes('191'), false);
});

test('P1.2.1: старую копию можно удалить без согласия; удаление аккаунта тоже её удаляет', async () => {
  const a = await register(s, testName('Тест Легаси Удаление'), 'legacy-pass-4');
  await plantLegacyCopy(a.user.id, [reading('bp-legacy-C', 177)]);
  assert.equal(await storedDiaryRows(a.user.id), 1);
  assert.equal((await api(s, 'DELETE', '/api/health-diary', undefined, a.token)).status, 200);
  assert.equal(await storedDiaryRows(a.user.id), 0);
  assert.equal((await api(s, 'GET', '/api/health-diary', undefined, a.token)).body.legacyCopy, false);

  const b = await register(s, testName('Тест Легаси Аккаунт'), 'legacy-pass-5');
  await plantLegacyCopy(b.user.id, [reading('bp-legacy-D', 166)]);
  assert.equal((await api(s, 'DELETE', '/api/auth/account', { password: 'legacy-pass-5' }, b.token)).status, 200);
  assert.equal(await storedDiaryRows(b.user.id), 0);
});

test('P1.2.1: запрос для подсчёта старых копий (scripts/sql/legacy-diary-audit.sql) считает именно их и только счётчики', { skip: !isPostgres() }, async () => {
  const sql = fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'scripts', 'sql', 'legacy-diary-audit.sql'), 'utf-8').replaceAll('{{schema}}', `"${s.dataDir}"`);
  const count = async () => (await testPool().query(sql)).rows[0];
  const before = await count();

  const noConsent = await register(s, testName('Тест Счет Без'), 'legacy-pass-6');
  await plantLegacyCopy(noConsent.user.id, [reading('bp-count-1', 181)]);
  const later = await register(s, testName('Тест Счет Позже'), 'legacy-pass-7');
  await plantLegacyCopy(later.user.id, [reading('bp-count-2', 182)]);
  await grant(later.token);
  const fresh = await register(s, testName('Тест Счет Новая'), 'legacy-pass-8');
  await grant(fresh.token);
  await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp-count-3', 183)], medications: [] }, fresh.token);

  const after_ = await count();
  assert.equal(Number(after_.legacy_copies) - Number(before.legacy_copies), 2, 'новая копия под согласием не считается старой');
  assert.equal(Number(after_.without_any_consent) - Number(before.without_any_consent), 1);
  assert.equal(Number(after_.written_before_consent) - Number(before.written_before_consent), 1);
  assert.deepEqual(Object.keys(after_).sort(), ['legacy_copies', 'newest_ms', 'oldest_ms', 'without_any_consent', 'written_before_consent'], 'в результате только счётчики и даты');
});
