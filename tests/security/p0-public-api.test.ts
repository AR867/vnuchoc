/**
 * P0-3 regression tests: conversations, family circle, video rooms and public lists.
 * Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, register, testName, randomSecret, type TestServer } from './harness.ts';

let server: TestServer;
before(async () => {
  server = await startServer({ sessionSecret: randomSecret() });
});
after(async () => {
  await server.stop();
});

test('нельзя читать, перезаписывать или удалять чужие переписки', async () => {
  const a = await register(server, testName('Тест А'), 'convo-pass-1');
  const b = await register(server, testName('Тест Б'), 'convo-pass-2');
  const save = await api(server, 'POST', '/api/chat/conversations', {
    id: 'shared-id-1', title: 'Мой разговор', messages: [{ role: 'user', text: 'секрет А', timestamp: 1 }],
  }, a.token);
  assert.equal(save.status, 200);

  const bList = await api(server, 'GET', '/api/chat/conversations', undefined, b.token);
  assert.equal(bList.body.conversations.length, 0);
  const anonList = await api(server, 'GET', '/api/chat/conversations');
  assert.equal(anonList.body.conversations.length, 0);

  // B writes and deletes using the same id: A's conversation stays untouched.
  await api(server, 'POST', '/api/chat/conversations', {
    id: 'shared-id-1', title: 'Подмена', messages: [{ role: 'user', text: 'подмена', timestamp: 2 }],
  }, b.token);
  await api(server, 'DELETE', '/api/chat/conversations/shared-id-1', undefined, b.token);
  await api(server, 'DELETE', '/api/chat/conversations', undefined, b.token);
  const aList = await api(server, 'GET', '/api/chat/conversations', undefined, a.token);
  assert.equal(aList.body.conversations.length, 1);
  assert.equal(aList.body.conversations[0].messages[0].text, 'секрет А');
});

test('сохранение переписки проверяет формат и размер', async () => {
  const a = await register(server, testName('Тест Формат'), 'format-pass-1');
  const bad = await api(server, 'POST', '/api/chat/conversations', { id: { x: 1 }, messages: [] }, a.token);
  assert.equal(bad.status, 400);
  const big = await api(server, 'POST', '/api/chat/conversations', {
    id: 'big-1',
    title: 'большой',
    messages: Array.from({ length: 50 }, (_, i) => ({ role: 'user', text: 'я'.repeat(8000), timestamp: i, extra: 'x'.repeat(5000) })),
  }, a.token);
  assert.equal(big.status, 413);
  const weird = await api(server, 'POST', '/api/chat/conversations', {
    id: 'weird-1', title: 42, messages: [{ role: 'admin', text: 'x' }, 'строка', { role: 'bot', text: 'ок', timestamp: 1 }],
  }, a.token);
  assert.equal(weird.status, 200);
  assert.equal(weird.body.conversation.messages.length, 1);
});

test('видеокомнаты: без входа список закрыт, посторонние не видят комнаты чужой семьи', async () => {
  const anonList = await api(server, 'GET', '/api/family/video-rooms');
  assert.equal(anonList.status, 401);
  const anonCreate = await api(server, 'POST', '/api/family/video-rooms', { title: 'аноним', hostName: 'Кто угодно' });
  assert.equal(anonCreate.status, 401);

  const host = await register(server, testName('Тест Хост'), 'host-pass-1');
  const relative = await register(server, testName('Тест Родня'), 'relative-pass-1');
  const stranger = await register(server, testName('Тест Чужак'), 'stranger-pass-1');

  const created = await api(server, 'POST', '/api/family/video-rooms', { title: 'Созвон с внуками' }, host.token);
  assert.equal(created.status, 200);
  assert.equal(created.body.room.hostUserId, undefined);
  assert.match(created.body.room.joinUrl, /^https:\/\/meet\.jit\.si\/VnuchokFamilyCare_[0-9a-f]{32}$/);
  assert.equal(created.body.room.hostName, host.user.username);

  const strangerList = await api(server, 'GET', '/api/family/video-rooms', undefined, stranger.token);
  assert.equal(strangerList.status, 200);
  assert.equal(strangerList.body.rooms.length, 0);

  // Relative joins the family through an invite and then sees the room.
  const invite = await api(server, 'POST', '/api/family/invite', undefined, host.token);
  assert.match(invite.body.link.inviteCode, /^FAM-[0-9A-F]{12}$/);
  const accept = await api(server, 'POST', '/api/family/accept', { inviteCode: invite.body.link.inviteCode }, relative.token);
  assert.equal(accept.status, 200);
  const relList = await api(server, 'GET', '/api/family/video-rooms', undefined, relative.token);
  assert.equal(relList.body.rooms.length, 1);
  assert.equal(JSON.stringify(relList.body).includes(host.user.id), false);
});

test('семейные данные недоступны постороннему; решение по материалу принимает только получатель', async () => {
  const primary = await register(server, testName('Тест Бабушка'), 'primary-pass-1');
  const helper = await register(server, testName('Тест Внук'), 'helper-pass-1');
  const outsider = await register(server, testName('Тест Посторонний'), 'outsider-pass-1');

  const invite = await api(server, 'POST', '/api/family/invite', undefined, primary.token);
  const linkId = invite.body.link.id;
  await api(server, 'POST', '/api/family/accept', { inviteCode: invite.body.link.inviteCode }, helper.token);

  const outsiderLinks = await api(server, 'GET', '/api/family/links', undefined, outsider.token);
  assert.equal(outsiderLinks.body.links.length, 0);
  const anonLinks = await api(server, 'GET', '/api/family/links');
  assert.equal(anonLinks.body.links.length, 0);

  for (const [method, p, body] of [
    ['PATCH', `/api/family/links/${linkId}/permissions`, { allowShareInstructions: false }],
    ['POST', `/api/family/links/${linkId}/share`, { type: 'tip', title: 'чужой совет' }],
    ['POST', `/api/family/links/${linkId}/respond`, { itemId: 'x', decision: 'accepted' }],
    ['POST', `/api/family/links/${linkId}/revoke`, {}],
  ] as const) {
    const r = await api(server, method, p, body, outsider.token);
    assert.equal(r.status, 403, `${method} ${p}`);
  }

  // Helper cannot change permissions (only the primary user can).
  const helperPerm = await api(server, 'PATCH', `/api/family/links/${linkId}/permissions`, { allowSendTips: true }, helper.token);
  assert.equal(helperPerm.status, 403);

  // A new link allows the helper nothing (release 1.1, B-07): the helper cannot share until the primary person says so.
  const refused = await api(server, 'POST', `/api/family/links/${linkId}/share`, { type: 'tip', title: 'Совет по Госуслугам' }, helper.token);
  assert.equal(refused.status, 403);
  assert.equal((await api(server, 'PATCH', `/api/family/links/${linkId}/permissions`, { allowSendTips: true }, primary.token)).status, 200);

  // Helper shares a tip; helper cannot accept it on the primary user's behalf.
  const share = await api(server, 'POST', `/api/family/links/${linkId}/share`, { type: 'tip', title: 'Совет по Госуслугам' }, helper.token);
  assert.equal(share.status, 200);
  const itemId = share.body.link.sharedInstructions[0].id;
  const selfAccept = await api(server, 'POST', `/api/family/links/${linkId}/respond`, { itemId, decision: 'accepted' }, helper.token);
  assert.equal(selfAccept.status, 403);
  const primaryAccept = await api(server, 'POST', `/api/family/links/${linkId}/respond`, { itemId, decision: 'accepted' }, primary.token);
  assert.equal(primaryAccept.status, 200);

  // Only http(s) links can be sent.
  const jsLink = await api(server, 'POST', `/api/family/links/${linkId}/share`, { type: 'link', title: 'ссылка', externalUrl: 'javascript:alert(1)' }, helper.token);
  assert.equal(jsLink.status, 400);
});

test('перебор кодов приглашения ограничен', async () => {
  const s = await startServer({ sessionSecret: randomSecret() });
  try {
    const u = await register(s, testName('Тест Перебор'), 'guess-pass-1');
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await api(s, 'POST', '/api/family/accept', { inviteCode: `FAM-${String(i).padStart(6, '0')}` }, u.token)).status);
    }
    assert.ok(statuses.slice(0, 10).every((x) => x === 404));
    assert.ok(statuses.slice(10).every((x) => x === 429));
  } finally {
    await s.stop();
  }
});

test('публичный список предложений не раскрывает id пользователей; профиль ограничен по размеру', async () => {
  const u = await register(server, testName('Тест Идея'), 'idea-pass-1');
  const created = await api(server, 'POST', '/api/suggestions', { category: 'feature', title: 'Публичная идея', description: 'описание идеи' }, u.token);
  assert.equal(created.status, 200);
  const list = await api(server, 'GET', '/api/suggestions');
  assert.ok(list.body.items.length > 0);
  assert.ok(list.body.items.every((i: any) => i.userId === undefined && i.ownerClientToken === undefined));

  const big = await api(server, 'POST', '/api/auth/sync-profile', { settings: { junk: 'x'.repeat(100_000) } }, u.token);
  assert.equal(big.status, 413);
  const ok = await api(server, 'POST', '/api/auth/sync-profile', { settings: { fontSize: 'large' } }, u.token);
  assert.equal(ok.status, 200);
});
