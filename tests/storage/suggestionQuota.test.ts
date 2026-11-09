/**
 * P1.2 · audit H1 at the storage level: quotas refuse new tickets, nothing is ever evicted,
 * and parallel submissions cannot overshoot a quota. JSON always; PostgreSQL with TEST_DATABASE_URL.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { JsonStore } from '../../server/storage/jsonStore.ts';
import { PostgresStore } from '../../server/storage/postgresStore.ts';
import { migrate } from '../../server/storage/migrator.ts';
import type { Store, StoredSuggestion, SuggestionLimits } from '../../server/storage/types.ts';

const URL_ = process.env.TEST_DATABASE_URL;
const pool = URL_ ? new pg.Pool({ connectionString: URL_, max: 6 }) : null;
const schemas: string[] = [];
after(async () => {
  if (!pool) return;
  for (const s of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch(() => {});
  await pool.end();
});

async function makeUser(store: Store, n: number) {
  const id = `usr_${1790000000000 + n}_${crypto.randomBytes(4).toString('hex')}`;
  await store.createUser({ id, username: `Тест Квота ${n}`, passwordHash: 'ab'.repeat(64), salt: 'cd'.repeat(16), createdAt: 1, favorites: [] });
  return id;
}

const ticket = (n: number, userId?: string): StoredSuggestion => ({
  id: `sug_${Date.now()}_${n}_${crypto.randomBytes(2).toString('hex')}`,
  category: userId ? 'bug' : 'wish',
  title: `Тестовое обращение ${n}`,
  description: 'синтетическое описание',
  authorName: userId ? 'Автор' : 'Гость',
  userId,
  isPrivateTicket: Boolean(userId),
  status: 'new',
  createdAt: Date.now() + n,
});

type Factory = () => Promise<Store>;
const backends: Array<[string, Factory, string | false]> = [
  ['JSON', async () => new JsonStore(fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-quota-'))), false],
  [
    'PostgreSQL',
    async () => {
      const schema = `vnuchok_q_${crypto.randomBytes(5).toString('hex')}`;
      schemas.push(schema);
      await migrate(pool!, schema);
      return new PostgresStore(pool!, schema, false);
    },
    !URL_ && 'нужен TEST_DATABASE_URL',
  ],
];

for (const [name, make, skip] of backends) {
  test(`H1 [${name}]: анонимная квота отказывает новым записям и ничего не удаляет`, { skip }, async () => {
    const store = await make();
    const owner = await makeUser(store, 1);
    const limits: SuggestionLimits = { maxTotal: 1000, maxPerUser: 50, maxAnonymous: 5 };
    // The three built-in public examples exist from the first write and must NOT use up the anonymous quota.
    await store.ensureSuggestionsSeeded(
      [1, 2, 3].map((n) => ({ ...ticket(900 + n), id: `sug_seed_${n}`, status: 'implemented', adminNote: 'Пример' }))
    );
    const private1 = ticket(0, owner);
    assert.equal((await store.createSuggestion(private1, limits)).status, 'ok');
    // An administrator answer on a public record also has to survive.
    const answered = ticket(1);
    assert.equal((await store.createSuggestion(answered, limits)).status, 'ok');
    await store.updateSuggestion(answered.id, (s) => {
      s.adminNote = 'Ответ администратора';
    });

    const results = [];
    for (let i = 2; i < 40; i++) results.push(await store.createSuggestion(ticket(i), limits));
    const accepted = results.filter((r) => r.status === 'ok').length;
    assert.equal(accepted, 4, 'anonymous quota (5) minus the one anonymous record already stored');
    assert.ok(results.some((r) => r.status === 'quota_exceeded' && r.scope === 'anonymous'));

    const all = await store.listSuggestions();
    assert.ok(all.some((s) => s.id === private1.id), 'private ticket still stored');
    assert.equal(all.find((s) => s.id === answered.id)?.adminNote, 'Ответ администратора');
    assert.equal(all.length, 3 + 2 + accepted, 'seeds + two initial records + accepted: nothing was evicted');
    assert.equal(all.filter((s) => s.id.startsWith('sug_seed_')).length, 3, 'built-in examples are still there');
  });

  test(`H1 [${name}]: квоты вошедшего пользователя и общий потолок независимы`, { skip }, async () => {
    const store = await make();
    const a = await makeUser(store, 1);
    const b = await makeUser(store, 2);
    const limits: SuggestionLimits = { maxTotal: 7, maxPerUser: 3, maxAnonymous: 2 };
    const r = [];
    for (let i = 0; i < 5; i++) r.push((await store.createSuggestion(ticket(i, a), limits)).status);
    assert.deepEqual(r, ['ok', 'ok', 'ok', 'quota_exceeded', 'quota_exceeded']);
    // Anonymous quota is full, the other person can still write.
    await store.createSuggestion(ticket(10), limits);
    await store.createSuggestion(ticket(11), limits);
    const anon = await store.createSuggestion(ticket(12), limits);
    assert.deepEqual(anon, { status: 'quota_exceeded', scope: 'anonymous' });
    assert.equal((await store.createSuggestion(ticket(13, b), limits)).status, 'ok');
    assert.equal((await store.createSuggestion(ticket(14, b), limits)).status, 'ok'); // total = 7
    const total = await store.createSuggestion(ticket(15, b), limits);
    assert.deepEqual(total, { status: 'quota_exceeded', scope: 'total' });
    assert.equal((await store.listSuggestions()).length, 7);
  });
}

test('H1 [PostgreSQL]: параллельные отправки не превышают квоту', { skip: !URL_ && 'нужен TEST_DATABASE_URL' }, async () => {
  const schema = `vnuchok_q_${crypto.randomBytes(5).toString('hex')}`;
  schemas.push(schema);
  await migrate(pool!, schema);
  const store = new PostgresStore(pool!, schema, false);
  const limits: SuggestionLimits = { maxTotal: 1000, maxPerUser: 50, maxAnonymous: 10 };
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => store.createSuggestion(ticket(i), limits)));
  assert.equal(results.filter((r) => r.status === 'ok').length, 10);
  assert.equal((await store.listSuggestions()).length, 10);
});
