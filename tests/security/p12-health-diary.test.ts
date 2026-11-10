/**
 * P1.2 · audit H7 (+ C3, M1 on the server side): consent for the account copy of the health diary
 * is recorded and checked ON THE SERVER, revocation is atomic and cannot be undone by another
 * device, the copy is private to its owner, and demo records are never stored.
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
const med = (id: string) => ({ id, name: 'Тестовое лекарство', dosage: '1 таблетка', time: '09:00', scheduleNote: '', takenDates: [], createdAt: 1 });
const grant = (token: string) => api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, token);

async function storedDiaryRows(userId: string): Promise<number> {
  if (isPostgres()) {
    const r = await testPool().query(`SELECT count(*)::int AS n FROM "${s.dataDir}".health_diaries WHERE user_id = $1`, [userId]);
    return r.rows[0].n;
  }
  const f = path.join(s.dataDir, 'health_diaries.json');
  return fs.existsSync(f) && readJson(s.dataDir, 'health_diaries.json')[userId] ? 1 : 0;
}

test('H7: сервер не принимает «согласие», присланное клиентом, — нужна запись о согласии на сервере', async () => {
  const u = await register(s, testName('Тест Согласие'), 'consent-pass-1');
  // The old client sent `consent: true` in the body of every PUT. That must no longer be enough.
  const r = await api(s, 'PUT', '/api/health-diary', { consent: true, bloodPressure: [reading('bp1')], medications: [] }, u.token);
  assert.equal(r.status, 403);
  assert.equal(r.body.error, 'consent_required');
  assert.equal(await storedDiaryRows(u.user.id), 0, 'nothing was stored');
  const g = await api(s, 'GET', '/api/health-diary', undefined, u.token);
  assert.equal(g.body.consent, false);
  assert.equal(g.body.stored, false);
});

test('H7: согласие фиксируется (время, версия текста), после него запись и чтение работают', async () => {
  const u = await register(s, testName('Тест Выдал Согласие'), 'consent-pass-2');
  const bad = await api(s, 'POST', '/api/health-diary/consent', { version: 'something-else' }, u.token);
  assert.equal(bad.status, 400, 'consent is bound to a known version of the consent text');
  const before_ = Date.now();
  const ok = await grant(u.token);
  assert.equal(ok.status, 200);
  const put = await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp1', 141)], medications: [med('m1')] }, u.token);
  assert.equal(put.status, 200);
  const g = await api(s, 'GET', '/api/health-diary', undefined, u.token);
  assert.equal(g.body.consent, true);
  assert.equal(g.body.consentVersion, HEALTH_DIARY_CONSENT_VERSION);
  assert.ok(g.body.consentAt >= before_ - 1000);
  assert.equal(g.body.data.bloodPressure[0].systolic, 141);
  // The consent record never appears in the profile the rest of the app receives.
  const me = await api(s, 'GET', '/api/auth/me', undefined, u.token);
  assert.equal(JSON.stringify(me.body).includes('healthDiaryConsent'), false);
});

test('H7: отзыв согласия удаляет копию, и запись с другого устройства его не отменяет', async () => {
  const name = testName('Тест Отзыв');
  const device1 = await register(s, name, 'revoke-pass-1');
  await grant(device1.token);
  await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp1')], medications: [] }, device1.token);
  // Second device signs in and revokes.
  const login2 = await api(s, 'POST', '/api/auth/login', { username: name, password: 'revoke-pass-1' });
  const device2 = login2.body.token as string;
  const del = await api(s, 'DELETE', '/api/health-diary', undefined, device2);
  assert.equal(del.status, 200);
  assert.equal((await api(s, 'GET', '/api/health-diary', undefined, device2)).body.stored, false);
  assert.equal(await storedDiaryRows(device1.user.id), 0);
  // Device 1 still thinks the copy is on and sends its next change — the audit PoC.
  const late = await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp1'), reading('bp2')], medications: [] }, device1.token);
  assert.equal(late.status, 403);
  assert.equal(late.body.error, 'consent_required');
  assert.equal(await storedDiaryRows(device1.user.id), 0, 'the copy was not re-created after the withdrawal');
  assert.equal((await api(s, 'GET', '/api/health-diary', undefined, device1.token)).body.consent, false);
  // Consent can be given again deliberately.
  assert.equal((await grant(device1.token)).status, 200);
  assert.equal((await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp3')], medications: [] }, device1.token)).status, 200);
});

test('H7: отзыв согласия атомарен — параллельные записи не оставляют данных без согласия', async () => {
  // Sized to stay below the per-account limits (60 writes/min, 20 consents/hour): the race itself is
  // what is under test, so no request may be answered with 429 instead of reaching the store.
  for (let person = 0; person < 2; person++) {
    const u = await register(s, testName(`Тест Гонка ${person}`), 'race-diary-pass');
    for (let round = 0; round < 8; round++) {
      assert.equal((await grant(u.token)).status, 200);
      const writes = Array.from({ length: 6 }, (_, i) =>
        api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading(`bp${round}-${i}`)], medications: [] }, u.token)
      );
      const revoke = api(s, 'DELETE', '/api/health-diary', undefined, u.token);
      const results = await Promise.all([...writes, revoke]);
      assert.ok(results.every((r) => [200, 403].includes(r.status)), `unexpected statuses: ${results.map((r) => r.status)}`);
      const g = await api(s, 'GET', '/api/health-diary', undefined, u.token);
      assert.equal(g.body.consent, false, `person ${person} round ${round}: the consent must be gone`);
      assert.equal(await storedDiaryRows(u.user.id), 0, `person ${person} round ${round}: a copy exists although the consent was withdrawn`);
    }
  }
});

test('M1: демонстрационные записи не сохраняются на сервере', async () => {
  const u = await register(s, testName('Тест Демо'), 'demo-pass-1');
  await grant(u.token);
  const put = await api(
    s,
    'PUT',
    '/api/health-diary',
    { bloodPressure: [reading('bp-seed-1', 132), reading('bp-real-1', 118)], medications: [med('med-seed-1'), med('med-real-1')] },
    u.token
  );
  assert.equal(put.status, 200);
  const g = await api(s, 'GET', '/api/health-diary', undefined, u.token);
  assert.deepEqual(g.body.data.bloodPressure.map((e: any) => e.id), ['bp-real-1']);
  assert.deepEqual(g.body.data.medications.map((e: any) => e.id), ['med-real-1']);
});

test('C3: копия видна только владельцу; согласие одного человека не распространяется на другого', async () => {
  const a = await register(s, testName('Тест Дневник Владелец'), 'owner-diary-1');
  const b = await register(s, testName('Тест Дневник Чужой'), 'other-diary-1');
  await grant(a.token);
  await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp-a', 177)], medications: [] }, a.token);
  const asB = await api(s, 'GET', '/api/health-diary', undefined, b.token);
  assert.equal(asB.body.consent, false);
  assert.equal(asB.body.stored, false);
  assert.equal(JSON.stringify(asB.body).includes('177'), false);
  // B has not consented: B's writes are refused although A has.
  const put = await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp-b')], medications: [] }, b.token);
  assert.equal(put.status, 403);
  // Anonymous callers get nothing.
  for (const [m, p] of [['GET', '/api/health-diary'], ['PUT', '/api/health-diary'], ['DELETE', '/api/health-diary'], ['POST', '/api/health-diary/consent']] as const) {
    assert.equal((await api(s, m, p, m === 'POST' ? { version: HEALTH_DIARY_CONSENT_VERSION } : undefined)).status, 401, `${m} ${p}`);
  }
});

test('H7: удаление аккаунта удаляет копию дневника вместе с согласием', async () => {
  const u = await register(s, testName('Тест Удаление Дневника'), 'delete-diary-1');
  await grant(u.token);
  await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading('bp1')], medications: [] }, u.token);
  assert.equal(await storedDiaryRows(u.user.id), 1);
  assert.equal((await api(s, 'DELETE', '/api/auth/account', { password: 'delete-diary-1' }, u.token)).status, 200);
  assert.equal(await storedDiaryRows(u.user.id), 0);
});

test('H7: записи, сохранённые без записи о согласии (до этого исправления), не отдаются', async () => {
  const u = await register(s, testName('Тест Старая Копия'), 'legacy-diary-1');
  const data = JSON.stringify({ bloodPressure: [reading('bp-legacy', 199)], medications: [] });
  if (isPostgres()) {
    await testPool().query(`INSERT INTO "${s.dataDir}".health_diaries (user_id, data, updated_at) VALUES ($1, $2, $3)`, [u.user.id, data, Date.now()]);
  } else {
    // The server keeps the JSON files open only per request, so a direct write is picked up.
    const f = path.join(s.dataDir, 'health_diaries.json');
    const cur = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf-8')) : {};
    cur[u.user.id] = { data: JSON.parse(data), updatedAt: Date.now() };
    fs.writeFileSync(f, JSON.stringify(cur));
  }
  const g = await api(s, 'GET', '/api/health-diary', undefined, u.token);
  assert.equal(g.body.consent, false);
  assert.equal(g.body.stored, false);
  assert.equal(g.body.data, null);
  assert.equal(JSON.stringify(g.body).includes('199'), false);
});
