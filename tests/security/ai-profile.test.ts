/**
 * Vinni AI 2.0 · the person's own data around the assistant (server/ai/profile.ts): consent, memory rules, sensitive-data
 * refusal, encryption bound to the owner, concurrency, idempotency, retention. Pure service tests on an in-memory store
 * with compare-and-set semantics; storage-level tests (JSON / PostgreSQL, backups, deletion) are in ai-storage.test.ts.
 * Synthetic phrases only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ProfileService, ProfileError, MEMORY_CONSENT_VERSION, PROFILE_LIMITS, sensitiveReason, parseDataKey, type AiProfileStore, type StoredAiProfile } from '../../server/ai/profile.ts';

class MemStore implements AiProfileStore {
  rows = new Map<string, StoredAiProfile>();
  async getAiProfile(id: string) {
    const r = this.rows.get(id);
    return r ? structuredClone(r) : null;
  }
  async putAiProfile(id: string, rec: StoredAiProfile, expected: number | null) {
    const cur = this.rows.get(id);
    if ((cur?.updatedAt ?? null) !== expected) return 'conflict' as const;
    // updatedAt must change on every write for compare-and-set to mean anything
    const next = Math.max(rec.updatedAt, (cur?.updatedAt ?? 0) + 1);
    this.rows.set(id, structuredClone({ data: rec.data, updatedAt: next }));
    return 'ok' as const;
  }
  async deleteAiProfile(id: string) {
    this.rows.delete(id);
  }
}
const KEY = crypto.randomBytes(32);
const svc = (store = new MemStore(), o: Partial<ConstructorParameters<typeof ProfileService>[0]> = {}) => new ProfileService({ store, key: null, requireKeyForPersonalData: false, ...o });

test('память выключена по умолчанию: пока человек её не включил, ничего не запоминается и модели ничего не отдаётся', async () => {
  const s = svc();
  const r = await s.addMemory('u1', 'mem_1', { text: 'Любит чай с мятой', category: 'preference' });
  assert.equal(r.ok, false);
  assert.match(r.reason!, /выключена/);
  assert.deepEqual(await s.activeMemoryTexts('u1'), []);
});

test('включение памяти требует согласия с текущей версией текста; согласие записывается (время, версия); выключение прекращает использование, но записи остаются видимыми', async () => {
  let t = 1_000;
  const s = svc(new MemStore(), { now: () => t });
  assert.equal((await s.setMemoryEnabled('u1', true)).ok, false, 'без согласия нельзя');
  assert.equal((await s.setMemoryEnabled('u1', true, 'старая-версия')).ok, false);
  t = 5_000;
  assert.equal((await s.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION)).ok, true);
  assert.deepEqual((await s.get('u1')).memory.consent, { at: 5_000, version: MEMORY_CONSENT_VERSION });
  assert.equal((await s.addMemory('u1', 'mem_1', { text: 'Любит чай с мятой', category: 'preference' })).ok, true);
  assert.deepEqual(await s.activeMemoryTexts('u1'), ['Любит чай с мятой']);
  await s.setMemoryEnabled('u1', false);
  assert.deepEqual(await s.activeMemoryTexts('u1'), [], 'выключена — модели не отдаётся');
  assert.equal((await s.get('u1')).memory.items.length, 1, 'но человек видит свои записи и может их удалить');
  assert.equal((await s.addMemory('u1', 'mem_2', { text: 'Ещё факт о себе', category: 'other' })).ok, false, 'и новое не запоминается');
});

test('чувствительное не запоминается: пароли, коды, номера карт, паспорт, СНИЛС, телефон, почта, здоровье', async () => {
  const s = svc();
  await s.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION);
  const refused = [
    'Мой пароль от почты qwerty123', 'пин-код 4567', 'код из СМС 482913', 'Карта 2200 1234 5678 9010', 'номер карты 2200123456789010', 'паспорт 4510 123456', 'серия и номер 4510 123456', 'СНИЛС 123-456-789 01', 'мой телефон +7 (916) 123-45-67', 'звоните 8 916 123 45 67',
    'почта anna@example.org', 'у меня диабет', 'принимаю таблетки от давления', 'диагноз гипертония', 'перенесла инфаркт', 'аллергия на мёд', 'политические взгляды такие-то', 'ИНН 7707083893',
  ];
  for (const text of refused) {
    const r = await s.addMemory('u1', `mem_${Math.random()}`, { text, category: 'other' });
    assert.equal(r.ok, false, text);
    assert.match(r.reason!, /не запоминаю/, text);
  }
  const allowed = ['Любит чай с мятой', 'Внука зовут Миша, он живёт в другом городе', 'Пользуется телефоном Samsung', 'Предпочитает короткие ответы крупным шрифтом', 'Увлекается садом и рассадой'];
  for (const text of allowed) assert.equal((await s.addMemory('u1', `mem_${Math.random()}`, { text, category: 'other' })).ok, true, text);
  assert.equal(sensitiveReason('Любит гулять в парке'), null);
});

test('записи можно исправить, удалить по одной и очистить все; пределы длины и количества соблюдаются', async () => {
  const s = svc();
  await s.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION);
  await s.addMemory('u1', 'mem_a', { text: 'Любит чай', category: 'other' });
  await s.addMemory('u1', 'mem_b', { text: 'Любит сад', category: 'other' });
  assert.equal((await s.editMemory('u1', 'mem_a', 'Любит зелёный чай')).ok, true);
  assert.equal((await s.editMemory('u1', 'mem_a', 'мой пароль 123')).ok, false, 'исправление тоже проверяется');
  assert.equal((await s.editMemory('u1', 'нет-такой', 'Любит чай')).ok, false);
  assert.deepEqual((await s.get('u1')).memory.items.map((i) => i.text), ['Любит зелёный чай', 'Любит сад']);
  assert.equal(await s.deleteMemory('u1', 'mem_a'), true);
  assert.equal(await s.deleteMemory('u1', 'mem_a'), false);
  assert.equal(await s.clearMemory('u1'), 1);
  assert.equal((await s.addMemory('u1', 'm1', { text: 'а'.repeat(301), category: 'other' })).ok, false);
  for (let i = 0; i < 100; i++) assert.equal((await s.addMemory('u1', `m${i}`, { text: `Факт номер ${i} о садоводстве`, category: 'other' })).ok, true);
  assert.equal((await s.addMemory('u1', 'm_over', { text: 'Сто первый факт', category: 'other' })).ok, false);
});

test('подтверждение, применённое дважды (повтор запроса, второй экземпляр сервера), не создаёт дубликатов', async () => {
  const s = svc();
  await s.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION);
  await s.addMemory('u1', 'mem_x', { text: 'Любит чай', category: 'other' });
  await s.addMemory('u1', 'mem_x', { text: 'Любит чай', category: 'other' });
  await s.addNote('u1', 'note_x', { title: 'Рецепт', text: 'Взять…' });
  await s.addNote('u1', 'note_x', { title: 'Рецепт', text: 'Взять…' });
  await s.addFavorite('u1', 'fav_x', { text: 'Ответ' });
  await s.addFavorite('u1', 'fav_x', { text: 'Ответ' });
  await s.addTodoList('u1', 'todo_x', { title: 'Дела', items: ['а', 'б'] });
  await s.addTodoList('u1', 'todo_x', { title: 'Дела', items: ['а', 'б'] });
  const p = await s.get('u1');
  assert.equal(p.memory.items.length, 1);
  assert.equal(p.notes.length, 1);
  assert.equal(p.favorites.length, 1);
  assert.equal(p.todos.length, 1);
});

test('одновременные изменения не теряются: одним сервером и двумя серверами на общем хранилище', async () => {
  const store = new MemStore();
  const a = svc(store);
  const b = svc(store);
  await Promise.all(Array.from({ length: 24 }, (_, i) => (i % 2 ? a : b).addNote('u1', `note_${i}`, { title: `Заметка ${i}`, text: 'текст' })));
  assert.equal((await a.get('u1')).notes.length, 24);
});

test('напоминания создаются только если человек включил «напоминания от Винни»', async () => {
  const s = svc();
  const at = Date.now() + 3_600_000;
  assert.equal((await s.addReminder('u1', 'rem_1', { title: 'Позвонить внуку', at, repeat: 'none' })).ok, false);
  await s.setSetting('u1', 'proactive', true);
  assert.equal((await s.addReminder('u1', 'rem_1', { title: 'Позвонить внуку', at, repeat: 'none' })).ok, true);
  assert.equal((await s.addReminder('u1', 'rem_1', { title: 'Позвонить внуку', at, repeat: 'none' })).ok, true);
  assert.equal((await s.get('u1')).reminders.length, 1);
});

test('шифрование: в хранилище нет открытого текста; запись нельзя перенести в чужой аккаунт; чужой ключ и потерянный ключ дают понятную ошибку, а не пустоту', async () => {
  const store = new MemStore();
  const s = svc(store, { key: KEY });
  await s.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION);
  await s.addMemory('u1', 'mem_1', { text: 'Любит редкий сорт чая Дахунпао', category: 'other' });
  await s.addNote('u1', 'note_1', { title: 'Секретный рецепт', text: 'Огуречный тоник' });
  const raw = JSON.stringify([...store.rows.values()]);
  assert.ok(!/Дахунпао|Огуречный|Секретный/.test(raw), 'открытого текста в хранилище нет');
  assert.match(raw, /aes-256-gcm/);
  // the same record copied under another account id does not decrypt (bound to the owner)
  store.rows.set('u2', structuredClone(store.rows.get('u1')!));
  await assert.rejects(() => s.get('u2'), (e: any) => e instanceof ProfileError && e.code === 'decrypt_failed');
  // wrong key / no key
  await assert.rejects(() => svc(store, { key: crypto.randomBytes(32) }).get('u1'), (e: any) => e.code === 'decrypt_failed');
  await assert.rejects(() => svc(store, { key: null }).get('u1'), (e: any) => e.code === 'key_missing');
  // the right key still works
  assert.equal((await svc(store, { key: KEY }).get('u1')).notes[0].title, 'Секретный рецепт');
});

test('ключ AI_DATA_KEY: принимается hex и base64 на 32 байта, мусор отвергается понятным сообщением', () => {
  assert.equal(parseDataKey(KEY.toString('hex'))!.length, 32);
  assert.equal(parseDataKey(KEY.toString('base64'))!.length, 32);
  assert.equal(parseDataKey(undefined), null);
  assert.throws(() => parseDataKey('короткий'), /AI_DATA_KEY/);
  assert.throws(() => parseDataKey('ab'.repeat(20)), /AI_DATA_KEY/);
});

test('production без ключа: память и хранение документов отказываются работать (чувствительное не лежит открытым текстом)', async () => {
  const strict = svc(new MemStore(), { requireKeyForPersonalData: true });
  assert.equal(strict.personalDataAllowed(), false);
  const r = await strict.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION);
  assert.equal(r.ok, false);
  assert.match(r.reason!, /AI_DATA_KEY/);
  assert.equal((await strict.saveDocument('u1', { name: 'Письмо', text: 'текст', kind: 'document' })).ok, false);
  const withKey = svc(new MemStore(), { requireKeyForPersonalData: true, key: KEY });
  assert.equal(withKey.personalDataAllowed(), true);
  assert.equal((await withKey.setMemoryEnabled('u1', true, MEMORY_CONSENT_VERSION)).ok, true);
});

test('сохранённые документы: только по настройке, не больше десяти, срок хранения ограничен и истёкшие исчезают сами', async () => {
  let now = Date.UTC(2026, 10, 10);
  const s = svc(new MemStore(), { now: () => now, documentRetentionDays: 7 });
  const first = await s.saveDocument('u1', { name: 'Квитанция', text: 'Сумма к оплате 1 234 ₽', kind: 'document' });
  assert.equal(first.ok, true);
  assert.equal((await s.get('u1')).documents.length, 1);
  now += 6 * 86_400_000;
  assert.equal((await s.get('u1')).documents.length, 1);
  now += 2 * 86_400_000;
  assert.equal((await s.get('u1')).documents.length, 0, 'через неделю документ удалён');
  for (let i = 0; i < PROFILE_LIMITS.documents; i++) assert.equal((await s.saveDocument('u1', { name: `Д${i}`, text: 'т', kind: 'document' })).ok, true);
  assert.equal((await s.saveDocument('u1', { name: 'лишний', text: 'т', kind: 'document' })).ok, false);
  await s.setSetting('u2', 'documents', false);
  assert.equal((await s.saveDocument('u2', { name: 'x', text: 'y', kind: 'document' })).ok, false);
});

test('данные разных людей не смешиваются; удаление очищает только своё', async () => {
  const store = new MemStore();
  const s = svc(store);
  await s.addNote('u1', 'note_1', { title: 'Моё', text: 'тайное' });
  await s.addNote('u2', 'note_2', { title: 'Чужое', text: 'другое' });
  assert.deepEqual((await s.get('u1')).notes.map((n) => n.title), ['Моё']);
  assert.deepEqual((await s.get('u2')).notes.map((n) => n.title), ['Чужое']);
  await s.deleteAll('u1');
  assert.equal((await s.get('u1')).notes.length, 0);
  assert.equal((await s.get('u2')).notes.length, 1);
});

test('общий предел размера: слишком большой профиль не сохраняется молча, а даёт понятную ошибку', async () => {
  const s = svc();
  await assert.rejects(
    async () => {
      for (let i = 0; i < 40; i++) await s.addNote('u1', `n${i}`, { title: `Т${i}`, text: 'ы'.repeat(60_000) });
    },
    (e: any) => e instanceof ProfileError && e.code === 'too_large',
  );
});
