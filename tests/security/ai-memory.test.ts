/**
 * Vinni AI 2.0 · personal data around the assistant, end to end on a real server (JSON or PostgreSQL by
 * VNUCHOK_TEST_BACKEND): authorisation and isolation, memory with consent, what reaches the model, confirmation of
 * actions (signed, single-use, owner-bound), encryption at rest, deletion with the account.
 * The model is a scripted endpoint. Synthetic people and phrases only.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, expectStartupFailure, api, register, testName, randomSecret, readJson, isPostgres, testPool, type TestServer } from './harness.ts';
import { startFakeGemini, type FakeGemini } from '../fixtures/fakeGemini.ts';
import { ConfirmationService, ToolRegistry, buildTools } from '../../server/ai/tools.ts';
import { MEMORY_CONSENT_VERSION } from '../../server/ai/profile.ts';

const DATA_KEY = crypto.randomBytes(32).toString('hex');
const journalDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-aimem-journal-'));
let fake: FakeGemini;
let s: TestServer; // production, AI_DATA_KEY set
let s3: TestServer; // a second one with its own limiters (registration is rate-limited per server)
let plain: TestServer; // production WITHOUT AI_DATA_KEY

const env = () => ({
  GEMINI_API_KEY: 'test-key-not-real',
  GEMINI_API_BASE_URL: fake.baseUrl,
  VNUCHOK_ALLOW_GEMINI_BASE_URL: '1',
  AI_RATE_LIMIT_PER_MINUTE: '1000',
  AI_RETRIES: '0',
  DELETION_LEDGER_KEY: crypto.randomBytes(32).toString('hex'),
  DELETION_LEDGER_TARGET: 'dir',
  DELETION_LEDGER_DIR: journalDir,
  DELETION_LEDGER_ALLOW_SAME_DISK: '1',
});
before(async () => {
  fake = await startFakeGemini();
  s = await startServer({ sessionSecret: randomSecret(), extraEnv: { ...env(), AI_DATA_KEY: DATA_KEY } });
  s3 = await startServer({ sessionSecret: randomSecret(), extraEnv: { ...env(), AI_DATA_KEY: DATA_KEY } });
  plain = await startServer({ sessionSecret: randomSecret(), extraEnv: env() });
});
after(async () => {
  await s?.stop();
  await s3?.stop();
  await plain?.stop();
  await fake?.stop();
});
beforeEach(() => fake.reset());

const PASS = 'Пароль-для-теста-12345';
async function person(srv = s) {
  return register(srv, testName('Тест Память'), PASS);
}
async function sse(srv: TestServer, token: string | undefined, body: Record<string, unknown>) {
  const res = await fetch(`${srv.baseUrl}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const raw = await res.text();
  return raw
    .split('\n\n')
    .map((b) => b.split('\n').find((l) => l.startsWith('data: ')))
    .filter(Boolean)
    .map((l) => JSON.parse(l!.slice(6))) as Array<{ type: string; [k: string]: any }>;
}
const systemOf = (i: number) => fake.requests[i].body.systemInstruction.parts[0].text as string;
async function rawProfiles(srv: TestServer): Promise<Array<{ userId: string; data: any }>> {
  if (isPostgres()) {
    const r = await testPool().query(`SELECT user_id, data FROM "${srv.dataDir}".ai_profiles`);
    return r.rows.map((x: any) => ({ userId: x.user_id, data: x.data }));
  }
  let all: Record<string, any> = {};
  try {
    all = readJson(srv.dataDir, 'ai_profiles.json');
  } catch {
    /* no file yet */
  }
  return Object.entries(all).map(([userId, v]) => ({ userId, data: v.data }));
}
const enableMemory = (srv: TestServer, token: string) => api(srv, 'PUT', '/api/ai/memory/enabled', { enabled: true, consentVersion: MEMORY_CONSENT_VERSION }, token);

test('без входа к личным данным помощника доступа нет — ни на чтение, ни на запись', async () => {
  const probes: Array<[string, string, unknown?]> = [
    ['GET', '/api/ai/profile'], ['PUT', '/api/ai/settings', { webSearch: false }], ['PUT', '/api/ai/memory/enabled', { enabled: true }], ['POST', '/api/ai/memory', { text: 'Любит чай' }],
    ['DELETE', '/api/ai/memory'], ['POST', '/api/ai/favorites', { text: 'x' }], ['DELETE', '/api/ai/notes/n1'], ['GET', '/api/ai/export'], ['DELETE', '/api/ai/profile'], ['POST', '/api/ai/confirm', { token: 'x' }], ['POST', '/api/ai/documents', { text: 'x' }],
  ];
  for (const [m, p, b] of probes) assert.equal((await api(s, m, p, b)).status, 401, `${m} ${p}`);
});

test('память: выключена по умолчанию; включается только с согласием; запись видна, правится и удаляется; модель видит её только пока память включена', async () => {
  const u = await person();
  const p0 = await api(s, 'GET', '/api/ai/profile', undefined, u.token);
  assert.equal(p0.body.memory.enabled, false);
  assert.equal(p0.body.memory.consentVersion, MEMORY_CONSENT_VERSION);
  assert.match(p0.body.memory.consentText, /удалить/);
  assert.equal((await api(s, 'PUT', '/api/ai/memory/enabled', { enabled: true }, u.token)).status, 400, 'без согласия нельзя');
  assert.equal((await api(s, 'POST', '/api/ai/memory', { text: 'Любит чай с мятой' }, u.token)).status, 400, 'пока выключена — не запоминает');

  const on = await enableMemory(s, u.token);
  assert.equal(on.status, 200);
  assert.equal(on.body.consent.version, MEMORY_CONSENT_VERSION);
  const add = await api(s, 'POST', '/api/ai/memory', { text: 'Любит чай с мятой' }, u.token);
  assert.equal(add.status, 200);

  fake.enqueue({ text: 'Хорошо.' });
  await sse(s, u.token, { message: 'Что мне заварить?' });
  assert.match(systemOf(0), /ЛИЧНАЯ ПАМЯТЬ[\s\S]*<user_memory>\n1\. Любит чай с мятой\n<\/user_memory>/);

  // the person can switch it off for one question without deleting it
  fake.reset();
  fake.enqueue({ text: 'Хорошо.' });
  await sse(s, u.token, { message: 'Что мне заварить?', useMemory: false });
  assert.ok(!systemOf(0).includes('Любит чай'));

  // the person corrects it
  assert.equal((await api(s, 'PATCH', `/api/ai/memory/${add.body.id}`, { text: 'Любит зелёный чай' }, u.token)).status, 200);
  assert.equal((await api(s, 'PATCH', `/api/ai/memory/${add.body.id}`, { text: 'мой пароль 12345' }, u.token)).status, 400);
  fake.reset();
  fake.enqueue({ text: 'Хорошо.' });
  await sse(s, u.token, { message: 'Что мне заварить?' });
  assert.match(systemOf(0), /Любит зелёный чай/);
  assert.ok(!systemOf(0).includes('с мятой'));

  // switching memory off stops its use, but the person still sees and can delete the records
  assert.equal((await api(s, 'PUT', '/api/ai/memory/enabled', { enabled: false }, u.token)).status, 200);
  fake.reset();
  fake.enqueue({ text: 'Хорошо.' });
  await sse(s, u.token, { message: 'Что мне заварить?' });
  assert.ok(!systemOf(0).includes('ЛИЧНАЯ ПАМЯТЬ'));
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body.memory.items.length, 1);
  assert.equal((await api(s, 'DELETE', `/api/ai/memory/${add.body.id}`, undefined, u.token)).status, 200);
  assert.equal((await api(s, 'DELETE', `/api/ai/memory/${add.body.id}`, undefined, u.token)).status, 404);
});

test('память: чувствительное не запоминается даже по просьбе; анонимному собеседнику память не подмешивается', async () => {
  const u = await person();
  await enableMemory(s, u.token);
  for (const text of ['мой пароль от банка 12345', 'карта 2200 1234 5678 9010', 'у меня диабет', 'телефон +7 916 123-45-67']) {
    const r = await api(s, 'POST', '/api/ai/memory', { text }, u.token);
    assert.equal(r.status, 400, text);
    assert.match(r.body.message, /не запоминаю/);
  }
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body.memory.items.length, 0);
  await api(s, 'POST', '/api/ai/memory', { text: 'Внука зовут Миша' }, u.token);
  fake.enqueue({ text: 'Привет.' });
  await sse(s, undefined, { message: 'Как зовут моего внука?' });
  assert.ok(!systemOf(0).includes('Миша') && !systemOf(0).includes('ЛИЧНАЯ ПАМЯТЬ'), 'без входа память не используется');
});

test('изоляция: чужую запись нельзя ни прочитать, ни удалить, ни изменить, даже зная её номер; у каждого свой профиль', async () => {
  const a = await person();
  const b = await person();
  await enableMemory(s, a.token);
  await enableMemory(s, b.token);
  const mine = await api(s, 'POST', '/api/ai/memory', { text: 'Секрет человека А — любит сад' }, a.token);
  await api(s, 'POST', '/api/ai/memory', { text: 'Запись человека Б' }, b.token);
  const idA = mine.body.id as string;
  assert.equal((await api(s, 'DELETE', `/api/ai/memory/${idA}`, undefined, b.token)).status, 404);
  assert.equal((await api(s, 'PATCH', `/api/ai/memory/${idA}`, { text: 'Взлом' }, b.token)).status, 400);
  const seenByB = JSON.stringify((await api(s, 'GET', '/api/ai/profile', undefined, b.token)).body);
  assert.ok(!seenByB.includes('Секрет человека А'));
  assert.ok(JSON.stringify((await api(s, 'GET', '/api/ai/profile', undefined, a.token)).body).includes('Секрет человека А'));
  assert.ok(!JSON.stringify((await api(s, 'GET', '/api/ai/export', undefined, b.token)).body).includes('Секрет человека А'));
  fake.enqueue({ text: 'Ок.' });
  await sse(s, b.token, { message: 'Что ты знаешь обо мне?' });
  assert.ok(!systemOf(0).includes('Секрет человека А'), 'модель человека Б не получает память А');
});

test('настройки: сохраняются, проверяются, не ломают прежние; «поиск выключен» доходит до ответа', async () => {
  const u = await person();
  const p0 = (await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body;
  assert.deepEqual(p0.settings, p0.defaults, 'у нового человека — значения по умолчанию');
  assert.equal((await api(s, 'PUT', '/api/ai/settings', { answerMode: 'brief', voiceMode: true }, u.token)).status, 200);
  assert.equal((await api(s, 'PUT', '/api/ai/settings', { answerMode: 'шёпотом' }, u.token)).status, 400);
  assert.equal((await api(s, 'PUT', '/api/ai/settings', { isAdmin: true }, u.token)).status, 400, 'неизвестные поля отвергаются');
  assert.equal((await api(s, 'PUT', '/api/ai/settings', {}, u.token)).status, 400);
  const p1 = (await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body.settings;
  assert.equal(p1.answerMode, 'brief');
  assert.equal(p1.voiceMode, true);
  assert.equal(p1.webSearch, true, 'остальное не тронуто');
  await api(s, 'PUT', '/api/ai/settings', { webSearch: false }, u.token);
  fake.enqueue({ text: 'Не могу проверить.' });
  await sse(s, u.token, { message: 'Какой курс доллара?' });
  assert.match(systemOf(0), /Поиск в интернете сейчас недоступен/);
});

test('действия по подтверждению: ответ модели только готовит карточку; данные меняются после нажатия «Подтвердить»; токен одноразовый, привязан к владельцу и не подделывается', async () => {
  const a = await person();
  const b = await person();
  fake.enqueue({ functionCalls: [{ name: 'save_note', args: { title: 'Рецепт блинов', text: 'Молоко, яйца, мука.' } }] }, { text: 'Я подготовил заметку — подтвердите кнопкой.' });
  const ev = await sse(s, a.token, { message: 'Сохрани рецепт блинов в заметки' });
  const proposal = ev.find((e) => e.type === 'proposal')!.proposal;
  assert.equal(proposal.tool, 'save_note');
  assert.match(proposal.summary, /Рецепт блинов/);
  // before the confirmation nothing is saved, and the model was told so
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, a.token)).body.notes.length, 0);
  const told = fake.requests[1].body.contents.at(-1).parts[0].functionResponse.response;
  assert.equal(told.status, 'needs_confirmation');
  assert.equal(told.executed, false);

  // somebody else cannot confirm it; a forged or altered token does nothing
  const stolen = await api(s, 'POST', '/api/ai/confirm', { token: proposal.token }, b.token);
  assert.equal(stolen.status, 403);
  assert.equal(stolen.body.code, 'not_yours');
  const [payload, sig] = proposal.token.split('.');
  const altered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), a: { title: 'Другое', text: 'Подделка' } })).toString('base64url');
  assert.equal((await api(s, 'POST', '/api/ai/confirm', { token: `${altered}.${sig}` }, a.token)).body.code, 'invalid');
  assert.equal((await api(s, 'POST', '/api/ai/confirm', { token: 'мусор' }, a.token)).body.code, 'invalid');
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, a.token)).body.notes.length, 0, 'ничего не сохранилось');

  // the owner confirms once; a repeat does not duplicate
  const ok = await api(s, 'POST', '/api/ai/confirm', { token: proposal.token }, a.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ok, true);
  assert.match(ok.body.message, /Рецепт блинов/);
  assert.equal((await api(s, 'POST', '/api/ai/confirm', { token: proposal.token }, a.token)).body.code, 'used');
  const notes = (await api(s, 'GET', '/api/ai/profile', undefined, a.token)).body.notes;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, 'Молоко, яйца, мука.');
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, b.token)).body.notes.length, 0);
});

test('запомнить по просьбе: карточка «Запомнить?», при выключенной памяти — отказ с объяснением, чувствительное — отказ, иначе запись появляется', async () => {
  const u = await person();
  const propose = async (text: string) => {
    fake.reset();
    fake.enqueue({ functionCalls: [{ name: 'remember_fact', args: { text } }] }, { text: 'Подтвердите, пожалуйста.' });
    const ev = await sse(s, u.token, { message: `Запомни: ${text}` });
    return ev.find((e) => e.type === 'proposal')!.proposal;
  };
  const off = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('Внука зовут Миша')).token }, u.token);
  assert.equal(off.body.ok, false);
  assert.match(off.body.message, /Личная память выключена/);
  await enableMemory(s, u.token);
  const bad = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('мой пин-код 4455')).token }, u.token);
  assert.equal(bad.body.ok, false);
  assert.match(bad.body.message, /не запоминаю/);
  const good = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('Внука зовут Миша')).token }, u.token);
  assert.equal(good.body.ok, true);
  assert.deepEqual((await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body.memory.items.map((i: any) => i.text), ['Внука зовут Миша']);
});

test('напоминания только после включения «напоминания от Винни»; настройки меняются только из списка допустимых', async () => {
  const u = await person();
  const at = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const propose = async (name: string, args: Record<string, unknown>) => {
    fake.reset();
    fake.enqueue({ functionCalls: [{ name, args }] }, { text: 'Подтвердите.' });
    return (await sse(s, u.token, { message: 'сделай' })).find((e) => e.type === 'proposal')!.proposal;
  };
  const refused = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('create_reminder', { title: 'Позвонить внуку', at })).token }, u.token);
  assert.equal(refused.body.ok, false);
  assert.match(refused.body.message, /Напоминания выключены/);
  await api(s, 'PUT', '/api/ai/settings', { proactive: true }, u.token);
  const done = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('create_reminder', { title: 'Позвонить внуку', at })).token }, u.token);
  assert.equal(done.body.ok, true);
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body.reminders.length, 1);
  const past = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('create_reminder', { title: 'Давно', at: '2020-01-01T10:00:00Z' })).token }, u.token);
  assert.equal(past.body.ok, false);
  // settings: only the allowlist; the memory switch is never reachable from the assistant
  const okSetting = await api(s, 'POST', '/api/ai/confirm', { token: (await propose('change_setting', { key: 'answerMode', value: 'simple' })).token }, u.token);
  assert.equal(okSetting.body.ok, true);
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, u.token)).body.settings.answerMode, 'simple');
  fake.reset();
  fake.enqueue({ functionCalls: [{ name: 'change_setting', args: { key: 'memory', value: 'true' } }, { name: 'change_setting', args: { key: 'answerMode', value: 'шёпотом' } }] }, { text: 'Нельзя.' });
  const ev = await sse(s, u.token, { message: 'включи память' });
  assert.equal(ev.filter((e) => e.type === 'proposal').length, 1, 'ключ вне списка отвергнут, неверное значение — только карточка, которая не применится');
});

test('для гостя инструменты, что-то меняющие, не предлагаются и не выполняются', async () => {
  fake.enqueue({ functionCalls: [{ name: 'save_note', args: { title: 'а', text: 'б' } }] }, { text: 'Нужно войти.' });
  const ev = await sse(s, undefined, { message: 'Сохрани заметку' });
  assert.equal(ev.filter((e) => e.type === 'proposal').length, 0);
  assert.equal(fake.requests[1].body.contents.at(-1).parts[0].functionResponse.response.code, 'login_required', 'даже если модель вызовет, гостю это недоступно');
});

test('подтверждения: подпись, срок и одноразовость проверяются отдельно от сервера', async () => {
  const svc = new ConfirmationService('секрет-для-проверки-подтверждений');
  const t0 = 1_000_000;
  const { token } = svc.issue('usr_1', 'save_note', { title: 'а', text: 'б' }, t0);
  assert.equal((svc.redeem(token, 'usr_1', t0 + 1000) as any).ok, true);
  assert.equal((svc.redeem(token, 'usr_1', t0 + 2000) as any).reason, 'used');
  const second = svc.issue('usr_1', 'save_note', {}, t0).token;
  assert.equal((svc.redeem(second, 'usr_1', t0 + ConfirmationService.TTL_MS + 1) as any).reason, 'expired');
  const third = svc.issue('usr_1', 'save_note', {}, t0).token;
  assert.equal((svc.redeem(third, 'usr_2', t0 + 1) as any).reason, 'not_yours');
  assert.equal((new ConfirmationService('другой-секрет-совсем-другой').redeem(third, 'usr_1', t0 + 1) as any).reason, 'invalid', 'токен другого сервера не принимается');
  assert.equal((svc.redeem(undefined, 'usr_1', t0) as any).reason, 'invalid');
  assert.equal((svc.redeem('a.b.c.d', 'usr_1', t0) as any).reason, 'invalid');
  assert.equal((svc.redeem('x'.repeat(9000) + '.y', 'usr_1', t0) as any).reason, 'invalid');
});

test('инструмент записи не выполняется при вызове: его apply вызывается только через подтверждение', async () => {
  let applied = 0;
  const writer = { addNote: async () => void applied++, addTodoList: async () => {}, addReminder: async () => ({ ok: true }), addFavorite: async () => {}, addMemory: async () => ({ ok: true }), setSetting: async () => {} };
  const reg = new ToolRegistry(buildTools({ findInstructions: () => [], getInstruction: () => null, findPhones: () => [], profile: writer }, { webSearch: false }), new ConfirmationService('секрет-для-проверки-подтверждений'));
  const ctx = { userId: 'usr_1', turnId: 't', now: 1, readableUrls: new Set<string>() };
  const out = await reg.execute('save_note', { title: 'а', text: 'б' }, ctx, 0);
  assert.equal(out.status, 'needs_confirmation');
  assert.equal(applied, 0);
  assert.equal((await reg.execute('save_note', { title: 'а', text: 'б' }, { ...ctx, userId: null }, 0)).status, 'error');
  assert.equal(((await reg.execute('save_note', { title: 'а', text: 'б', лишнее: 1 }, ctx, 0)) as any).code, 'invalid_arguments');
  assert.equal(((await reg.execute('open_section', { section: 'phones' }, ctx, 6)) as any).code, 'too_many_calls');
  const proposal = (out as any).proposal;
  assert.equal((await reg.applyConfirmed(proposal.token, 'usr_1', 2)).ok, true);
  assert.equal(applied, 1);
});

test('шифрование: в хранилище нет открытого текста, а владельцу всё доступно', async () => {
  const e = await person(s);
  await enableMemory(s, e.token);
  const secret = `Любимый-сорт-чая-${crypto.randomBytes(4).toString('hex')}`;
  assert.equal((await api(s, 'POST', '/api/ai/memory', { text: secret }, e.token)).status, 200);
  assert.equal((await api(s, 'GET', '/api/ai/profile', undefined, e.token)).body.capabilities.encrypted, true);
  const stored = JSON.stringify(await rawProfiles(s));
  assert.ok(!stored.includes(secret), 'открытого текста нет');
  assert.match(stored, /aes-256-gcm/);
  assert.ok(JSON.stringify((await api(s, 'GET', '/api/ai/profile', undefined, e.token)).body).includes(secret));
});

test('production без AI_DATA_KEY: личная память и хранение документов честно выключены, остальное работает', async () => {
  const u = await person(plain);
  const prof = (await api(plain, 'GET', '/api/ai/profile', undefined, u.token)).body;
  assert.equal(prof.capabilities.personalDataAllowed, false);
  assert.equal(prof.capabilities.encrypted, false);
  const on = await api(plain, 'PUT', '/api/ai/memory/enabled', { enabled: true, consentVersion: MEMORY_CONSENT_VERSION }, u.token);
  assert.equal(on.status, 400);
  assert.match(on.body.message, /AI_DATA_KEY/);
  assert.equal((await api(plain, 'POST', '/api/ai/documents', { name: 'x', text: 'y' }, u.token)).status, 400);
  assert.equal((await api(plain, 'PUT', '/api/ai/settings', { answerMode: 'brief' }, u.token)).status, 200, 'настройки и избранное работают и без ключа');
  assert.equal((await api(plain, 'POST', '/api/ai/favorites', { text: 'ответ' }, u.token)).status, 200);
});

test('неверный AI_DATA_KEY: сервер не запускается и объясняет почему', async () => {
  const out = await expectStartupFailure({ sessionSecret: randomSecret(), env: { AI_DATA_KEY: 'слишком-короткий' } });
  assert.match(out, /AI_DATA_KEY/);
});

test('удаление аккаунта убирает все данные помощника: память, заметки, избранное, документы; повторно они не появляются', async () => {
  const u = await person(s3);
  await enableMemory(s3, u.token);
  const marker = `Метка-${crypto.randomBytes(5).toString('hex')}`;
  await api(s3, 'POST', '/api/ai/memory', { text: `Любит ${marker}` }, u.token);
  await api(s3, 'POST', '/api/ai/favorites', { text: `Ответ ${marker}`, question: 'Вопрос' }, u.token);
  assert.equal((await api(s3, 'POST', '/api/ai/documents', { name: 'Квитанция', text: `Сумма ${marker}` }, u.token)).status, 200);
  assert.ok(JSON.stringify((await api(s3, 'GET', '/api/ai/export', undefined, u.token)).body).includes(marker), 'данные действительно были сохранены');
  assert.ok((await rawProfiles(s3)).some((r) => r.userId === u.user.id), 'и лежат в хранилище (в зашифрованном виде)');


  const del = await api(s3, 'DELETE', '/api/auth/account', { password: PASS }, u.token);
  assert.equal(del.status, 200);
  assert.ok(!(await rawProfiles(s3)).some((r) => r.userId === u.user.id), 'в хранилище данных помощника этого человека нет');
  assert.equal((await api(s3, 'GET', '/api/ai/profile', undefined, u.token)).status, 401);
  assert.ok(!(await api(s3, 'GET', '/api/ai/export', undefined, u.token)).body?.data);
});

test('«удалить все мои данные помощника» и выгрузка: выгрузка содержит только своё, удаление очищает профиль, аккаунт остаётся', async () => {
  const u = await person(s3);
  await enableMemory(s3, u.token);
  await api(s3, 'POST', '/api/ai/memory', { text: 'Любит садоводство' }, u.token);
  await api(s3, 'POST', '/api/ai/favorites', { text: 'Полезный ответ' }, u.token);
  const exp = await api(s3, 'GET', '/api/ai/export', undefined, u.token);
  assert.equal(exp.status, 200);
  assert.equal(exp.body.data.memory.items.length, 1);
  assert.equal(exp.body.data.favorites.length, 1);
  assert.equal((await api(s3, 'DELETE', '/api/ai/profile', undefined, u.token)).status, 200);
  const after_ = (await api(s3, 'GET', '/api/ai/profile', undefined, u.token)).body;
  assert.equal(after_.memory.enabled, false);
  assert.equal(after_.memory.items.length, 0);
  assert.equal(after_.favorites.length, 0);
  assert.equal((await api(s3, 'GET', '/api/auth/me', undefined, u.token)).status, 200, 'аккаунт на месте');
});

test('избранное, заметки, дела и прогресс уроков: человек управляет ими сам; прогресс не засчитывается без его отметки', async () => {
  const u = await person(s3);
  const fav = await api(s3, 'POST', '/api/ai/favorites', { text: 'Как включить Wi-Fi: Настройки → Wi-Fi', question: 'Wi-Fi' }, u.token);
  assert.equal(fav.status, 200);
  assert.equal((await api(s3, 'DELETE', `/api/ai/favorites/${fav.body.id}`, undefined, u.token)).status, 200);
  assert.equal((await api(s3, 'DELETE', `/api/ai/favorites/${fav.body.id}`, undefined, u.token)).status, 404);
  assert.equal((await api(s3, 'POST', '/api/ai/favorites', { text: '' }, u.token)).status, 400);

  assert.deepEqual((await api(s3, 'GET', '/api/ai/profile', undefined, u.token)).body.lessons, {}, 'уроки не начаты — прогресса нет');
  const step = await api(s3, 'PUT', '/api/ai/lessons/wifi', { step: 0, totalSteps: 3 }, u.token);
  assert.deepEqual(step.body.progress.doneSteps, [0]);
  assert.equal(step.body.progress.finishedAt, undefined);
  await api(s3, 'PUT', '/api/ai/lessons/wifi', { step: 1, totalSteps: 3 }, u.token);
  const fin = await api(s3, 'PUT', '/api/ai/lessons/wifi', { step: 2, totalSteps: 3 }, u.token);
  assert.ok(fin.body.progress.finishedAt);
  const undo = await api(s3, 'PUT', '/api/ai/lessons/wifi', { step: 2, totalSteps: 3, done: false }, u.token);
  assert.equal(undo.body.progress.finishedAt, undefined, 'снял отметку — урок снова не завершён');
  assert.equal((await api(s3, 'PUT', '/api/ai/lessons/wifi', { step: -1, totalSteps: 3 }, u.token)).status, 400);
  assert.equal((await api(s3, 'DELETE', '/api/ai/lessons/wifi', undefined, u.token)).status, 200);
  assert.deepEqual((await api(s3, 'GET', '/api/ai/profile', undefined, u.token)).body.lessons, {});
});
