/**
 * Release 1.1 · audit B-07: the family circle gives a relative nothing by default, every right is enforced on the
 * server, the dead «help with accessibility settings» right is gone, and a family link never reaches medical data.
 * Runs on the backend selected by VNUCHOK_TEST_BACKEND. Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, register, testName, randomSecret, type TestServer } from './harness.ts';
import { shareDenied, NEW_LINK_RIGHTS } from '../../server/familyPermissions.ts';
import { HEALTH_DIARY_CONSENT_VERSION } from '../../src/utils/healthDiary.ts';

let s: TestServer;
before(async () => {
  s = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await s.stop();
});

async function pair() {
  const primary = await register(s, testName('Тест Основной'), 'family-pass-1');
  const helper = await register(s, testName('Тест Помощник'), 'family-pass-2');
  const inv = await api(s, 'POST', '/api/family/invite', {}, primary.token);
  assert.equal(inv.status, 200, JSON.stringify(inv.body));
  const link = inv.body.link;
  const acc = await api(s, 'POST', '/api/family/accept', { inviteCode: link.inviteCode }, helper.token);
  assert.equal(acc.status, 200, JSON.stringify(acc.body));
  return { primary, helper, linkId: link.id as string, invite: link };
}
const share = (token: string, linkId: string, type: string) =>
  api(s, 'POST', `/api/family/links/${linkId}/share`, { type, title: 'Тестовая памятка', instructionId: 'x', note: 'тест' }, token);
const grant = (token: string, linkId: string, body: Record<string, unknown>) => api(s, 'PATCH', `/api/family/links/${linkId}/permissions`, body, token);

test('B-07 (модульно): права — новая связь ничего не разрешает; старые связи сохраняют прежнее поведение', () => {
  for (const type of ['instruction', 'tip', 'link', 'lesson', 'reminder'] as const) {
    assert.ok(shareDenied(NEW_LINK_RIGHTS, type), `новая связь не разрешает «${type}»`);
  }
  assert.equal(shareDenied({ allowShareInstructions: true }, 'instruction'), null);
  assert.ok(shareDenied({}, 'instruction'), 'у старой связи без флага инструкции были запрещены');
  assert.equal(shareDenied({ allowShareInstructions: true }, 'reminder'), null, 'старая связь: напоминания без флага были разрешены');
  assert.equal(shareDenied({ allowShareInstructions: true }, 'tip'), null, 'старая связь: подсказки без флага были разрешены');
  assert.ok(shareDenied({ allowShareInstructions: true, allowSendTips: false }, 'link'));
  assert.ok(shareDenied({ allowShareInstructions: true, allowSharedReminders: false }, 'reminder'));
  assert.equal(shareDenied(undefined, 'tip'), null);
});

test('B-07: связь создаётся без разрешений; каждое право включается и отзывается на сервере; мёртвого права нет; основной не ограничен', async () => {
  // (the registration limit is 12 per minute and address: this one story uses a single pair of accounts)
  const { primary, helper, linkId, invite } = await pair();
  assert.deepEqual(invite.permissions, { allowShareInstructions: false, allowSharedReminders: false, allowSendTips: false });
  const list = await api(s, 'GET', '/api/family/links', undefined, primary.token);
  const mine = list.body.links.find((l: any) => l.id === invite.id);
  assert.equal(mine.permissions.allowShareInstructions, false);
  assert.ok(!('allowAccessibilitySettings' in mine.permissions), 'мёртвого права «настройки доступности» больше нет');

  // Nothing may be sent by default.
  for (const type of ['instruction', 'reminder', 'tip', 'link', 'lesson']) {
    const r = await share(helper.token, linkId, type);
    assert.equal(r.status, 403, `«${type}» по умолчанию запрещено`);
    assert.equal(r.body.error, 'permission_denied');
  }
  // The old field is accepted silently and enables nothing.
  const legacy = await grant(primary.token, linkId, { allowAccessibilitySettings: true });
  assert.equal(legacy.status, 200);
  assert.ok(!legacy.body.link.permissions.allowAccessibilitySettings);
  assert.equal((await share(helper.token, linkId, 'instruction')).status, 403);

  // Rights are granted one by one.
  assert.equal((await grant(primary.token, linkId, { allowShareInstructions: true })).status, 200);
  assert.equal((await share(helper.token, linkId, 'instruction')).status, 200);
  assert.equal((await share(helper.token, linkId, 'tip')).status, 403, 'другие права по-прежнему выключены');
  assert.equal((await grant(primary.token, linkId, { allowSendTips: true, allowSharedReminders: true })).status, 200);
  for (const type of ['tip', 'link', 'lesson', 'reminder']) assert.equal((await share(helper.token, linkId, type)).status, 200, type);

  // Revoking takes effect at once; values that are not booleans enable nothing.
  assert.equal((await grant(primary.token, linkId, { allowShareInstructions: false, allowSendTips: false, allowSharedReminders: false })).status, 200);
  for (const type of ['instruction', 'tip', 'reminder']) assert.equal((await share(helper.token, linkId, type)).status, 403, `${type} после отзыва`);
  assert.equal((await grant(primary.token, linkId, { allowShareInstructions: 'yes', allowSendTips: 1 })).status, 200);
  assert.equal((await share(helper.token, linkId, 'instruction')).status, 403, 'не-логические значения права не включают');

  // The primary person is not limited in their own circle; after the link is revoked nothing can be sent or changed.
  assert.equal((await share(primary.token, linkId, 'instruction')).status, 200);
  assert.equal((await api(s, 'POST', `/api/family/links/${linkId}/revoke`, {}, primary.token)).status, 200);
  assert.equal((await share(helper.token, linkId, 'tip')).status, 404);
  assert.equal((await grant(primary.token, linkId, { allowSendTips: true })).status, 404);
});

test('B-07: права меняет только основной человек; посторонний и помощник не могут', async () => {
  const { primary, helper, linkId } = await pair();
  const stranger = await register(s, testName('Тест Посторонний'), 'family-pass-3');
  assert.equal((await grant(helper.token, linkId, { allowShareInstructions: true })).status, 403, 'помощник не выдаёт права себе сам');
  assert.equal((await grant(stranger.token, linkId, { allowShareInstructions: true })).status, 403);
  assert.equal((await share(stranger.token, linkId, 'instruction')).status, 403, 'посторонний не пишет в чужой круг');
  assert.equal((await share(helper.token, linkId, 'instruction')).status, 403, 'и помощник по-прежнему ничего не может');
});

test('B-07: семейная связь не даёт доступа к дневнику здоровья и разговорам основного человека', async () => {
  const { primary, helper, linkId } = await pair();
  assert.equal((await grant(primary.token, linkId, { allowShareInstructions: true, allowSendTips: true, allowSharedReminders: true })).status, 200, 'даже все права семьи — не доступ к данным');
  assert.equal((await api(s, 'POST', '/api/health-diary/consent', { version: HEALTH_DIARY_CONSENT_VERSION }, primary.token)).status, 200);
  const marker = `bp-secret-${randomSecret(6)}`;
  const reading = { id: marker, systolic: 150, diastolic: 95, pulse: 80, dateLabel: 'тест', timestamp: Date.now() };
  assert.equal((await api(s, 'PUT', '/api/health-diary', { bloodPressure: [reading], medications: [] }, primary.token)).status, 200);
  await api(s, 'POST', '/api/chat/conversations', { id: 'conv-private-1', title: 'Личный разговор', messages: [{ role: 'user', text: 'секрет-тест', timestamp: 1 }], updatedAt: 1 }, primary.token);

  const theirs = await api(s, 'GET', '/api/health-diary', undefined, helper.token);
  assert.equal(theirs.body.consent, false, 'у помощника своё (пустое) состояние, не основного человека');
  assert.ok(!JSON.stringify(theirs.body).includes(marker));
  const asOther = await api(s, 'GET', `/api/health-diary?userId=${primary.user.id}`, undefined, helper.token);
  assert.ok(!JSON.stringify(asOther.body).includes(marker), 'параметр с чужим идентификатором ничего не открывает');
  const convs = await api(s, 'GET', '/api/chat/conversations', undefined, helper.token);
  assert.ok(!JSON.stringify(convs.body).includes('секрет-тест'));
  // The primary person's own data is intact.
  assert.equal((await api(s, 'GET', '/api/health-diary', undefined, primary.token)).body.data.bloodPressure[0].systolic, 150);
  // The family listing the helper sees carries no medical field at all.
  const links = await api(s, 'GET', '/api/family/links', undefined, helper.token);
  assert.ok(!/bloodPressure|systolic|healthDiary|medications/.test(JSON.stringify(links.body)));
});
