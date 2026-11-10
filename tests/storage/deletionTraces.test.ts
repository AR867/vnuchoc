/**
 * Release 1.1 Alpha · audit H3: after an account is deleted NOTHING of it is left in storage — not its id, not its name.
 * The whole storage is read as text (every JSON file / every PostgreSQL table, whatever the program writes there), so a
 * new table or file that keeps a copy cannot slip through. Synthetic data only.
 *
 * Deliberately kept (and said so in the privacy text): the one-way hash of the id (the tombstone), and encrypted backups
 * until they are rotated out (restoring them re-applies the deletion).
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
import { deleteAccount } from '../../server/deletion/lifecycle.ts';
import { LocalDirectoryDestination } from '../../server/backup/destinations.ts';
import { DeletionJournal } from '../../server/deletion/journal.ts';
import { createBackup, loadSnapshotForRestore } from '../../server/backup/runner.ts';
import type { Store, StoredUser } from '../../server/storage/types.ts';

const URL_ = process.env.TEST_DATABASE_URL;
const pgSkip = !URL_ && 'нужен TEST_DATABASE_URL';
const pool = URL_ ? new pg.Pool({ connectionString: URL_, max: 3 }) : null;
const schemas: string[] = [];
after(async () => {
  if (!pool) return;
  for (const s of schemas) await pool.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`).catch(() => {});
  await pool.end();
});

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const sha = (v: string) => crypto.createHash('sha256').update(v, 'utf8').digest('hex');
const T = Date.UTC(2026, 10, 1);

const person = (tag: string): StoredUser => ({
  id: `usr_${1790000000000 + Math.floor(Math.random() * 1e6)}_${crypto.randomBytes(4).toString('hex')}`,
  username: `Тест Следы ${tag} ${crypto.randomBytes(3).toString('hex')}`,
  passwordHash: 'ab'.repeat(64),
  salt: 'cd'.repeat(16),
  createdAt: T,
  favorites: ['instr-1'],
  twoFactorEnabled: true,
  twoFactorSecret: `S${crypto.randomBytes(8).toString('hex').toUpperCase()}`,
  twoFactorBackupCodes: [`c${crypto.randomBytes(4).toString('hex')}`],
} as StoredUser);

const tokens = { session: '', challenge: '', diary: '' };

/** Gives the person a footprint in EVERY feature that stores data. */
async function fillEverything(store: Store, victim: StoredUser, friend: StoredUser) {
  assert.equal(await store.createUser(victim), 'ok');
  assert.equal(await store.createUser(friend), 'ok');
  await store.upsertConversation({ id: `conv-${victim.id}`, userId: victim.id, title: 'Личный разговор', messages: [{ role: 'user', text: `Меня зовут ${victim.username}`, timestamp: 1 }], updatedAt: T });
  await store.createVideoRoom({ id: `room-${victim.id}`, roomCode: 'FAM-VIDEO-424242', title: 'Созвон', hostUsername: victim.username, hostUserId: victim.id, jitsiRoomName: `VnuchokFamilyCare_${crypto.randomBytes(8).toString('hex')}`, jitsiUrl: 'https://meet.jit.si/x', createdAt: T });
  // victim as the PRIMARY person of one link and as the HELPER of another; both carry names and shared items
  await store.createFamilyLink({
    id: `fam-a-${victim.id}`, inviteCode: 'FAM-AAAAAAAAAAAA', primaryUserId: victim.id, primaryUsername: victim.username, helperUserId: friend.id, helperUsername: friend.username, status: 'active',
    permissions: { allowShareInstructions: true }, sharedInstructions: [{ id: 'i1', instructionId: 'x', title: 'Памятка', sharedBy: victim.username, sharedAt: T }], createdAt: T, updatedAt: T,
  } as any);
  await store.createFamilyLink({
    id: `fam-b-${victim.id}`, inviteCode: 'FAM-BBBBBBBBBBBB', primaryUserId: friend.id, primaryUsername: friend.username, helperUserId: victim.id, helperUsername: victim.username, status: 'active',
    permissions: { allowShareInstructions: true }, sharedInstructions: [{ id: 'i2', instructionId: 'y', title: 'Совет', sharedBy: victim.username, sharedAt: T }], createdAt: T, updatedAt: T,
  } as any);
  await store.ensureSuggestionsSeeded([]);
  await store.createSuggestion(
    { id: `sug_${T}_trace`, category: 'bug', title: 'Тестовое обращение', description: `Пишет ${victim.username}`, authorName: victim.username, userId: victim.id, screenshotDataUrl: 'data:image/png;base64,данные-снимка-экрана-жертвы', isPrivateTicket: true, status: 'new', createdAt: T },
    { maxTotal: 100, maxPerUser: 10, maxAnonymous: 10 }
  );
  await store.createSuggestion(
    { id: `sug_${T}_public`, category: 'idea', title: 'Публичная идея', description: 'Добавить крупные кнопки', authorName: victim.username, userId: victim.id, screenshotDataUrl: 'data:image/png;base64,данные-снимка-экрана-жертвы', isPrivateTicket: false, status: 'new', createdAt: T },
    { maxTotal: 100, maxPerUser: 10, maxAnonymous: 10 }
  );
  tokens.session = `tok-${crypto.randomBytes(6).toString('hex')}`;
  tokens.challenge = `chal-${crypto.randomBytes(6).toString('hex')}`;
  await store.createSession(tokens.session, { userId: victim.id, expiresAt: Date.now() + 1e6 });
  await store.createChallenge(tokens.challenge, { userId: victim.id, remember: false, expiresAt: Date.now() + 1e6, failures: 0 });
  await store.grantHealthDiaryConsent(victim.id, { at: T, version: 'health-diary-v1' });
  tokens.diary = `bp-marker-${crypto.randomBytes(8).toString('hex')}`;
  await store.putHealthDiaryWithConsent(victim.id, { data: { bloodPressure: [{ id: tokens.diary, systolic: 150, diastolic: 95, pulse: 80, timestamp: T }], medications: [] }, updatedAt: T + 1 });
}

function makeJournal() {
  return new DeletionJournal(new LocalDirectoryDestination(tmp('vnuchok-trace-journal-'), {}), crypto.randomBytes(32));
}

/** Everything the storage holds, as lower-cased text. */
async function dumpJson(dir: string): Promise<string> {
  const parts: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else parts.push(`${e.name}\n${fs.readFileSync(full, 'utf-8')}`);
    }
  };
  walk(dir);
  return parts.join('\n').toLowerCase();
}
async function dumpPg(schema: string): Promise<string> {
  const tables = (await pool!.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE'`, [schema])).rows.map((r) => r.table_name as string);
  const parts: string[] = [];
  for (const t of tables) {
    const rows = await pool!.query(`SELECT row_to_json(x)::text AS j FROM "${schema}"."${t}" x`);
    parts.push(`${t}\n${rows.rows.map((r) => r.j).join('\n')}`);
  }
  assert.ok(tables.length >= 10, `просмотрено таблиц: ${tables.length}`);
  return parts.join('\n').toLowerCase();
}

const cases: Array<{ name: string; skip: string | false; make: () => Promise<{ store: Store; dump: () => Promise<string> }> }> = [
  { name: 'json', skip: false, make: async () => { const dir = tmp('vnuchok-trace-'); return { store: new JsonStore(dir), dump: () => dumpJson(dir) }; } },
  { name: 'postgres', skip: pgSkip as string | false, make: async () => { const s = `vnuchok_x_${crypto.randomBytes(5).toString('hex')}`; schemas.push(s); await migrate(pool!, s); return { store: new PostgresStore(pool!, s, false), dump: () => dumpPg(s) }; } },
];

for (const { name, skip, make } of cases) {
  test(`H3 [${name}]: после удаления аккаунта во всём хранилище нет ни идентификатора, ни имени (кроме необратимого хеша)`, { skip }, async () => {
    const { store, dump } = await make();
    const victim = person('жертва');
    const friend = person('друг');
    await fillEverything(store, victim, friend);
    const before = await dump();
    assert.ok(before.includes(victim.id.toLowerCase()) && before.includes(victim.username.toLowerCase()) && before.includes(tokens.diary), 'precondition: данные записаны');

    assert.equal(await deleteAccount(store, makeJournal(), victim.id), 'deleted');

    const after_ = await dump();
    const leaks: string[] = [];
    if (after_.includes(victim.id.toLowerCase())) leaks.push('идентификатор аккаунта');
    if (after_.includes(victim.username.toLowerCase())) leaks.push('имя аккаунта');
    if (after_.includes(tokens.diary)) leaks.push('запись дневника');
    if (after_.includes(String((victim as any).twoFactorSecret).toLowerCase()) || after_.includes((victim as any).twoFactorBackupCodes[0])) leaks.push('секрет или коды 2FA');
    if (after_.includes('данные-снимка-экрана-жертвы')) leaks.push('скриншот обращения');
    assert.deepEqual(leaks, [], `после удаления остались следы: ${leaks.join(', ')}`);
    assert.ok(after_.includes(sha(victim.id)), 'необратимый хеш («надгробие») остаётся — он нужен, чтобы аккаунт не вернулся');

    // Sign-in state is gone too (a pending 2FA step is held in memory, which a file scan cannot see).
    assert.equal(await store.getSession(tokens.session), null, 'сессия удалена');
    assert.equal(await store.getChallenge(tokens.challenge), null, 'ожидающий шаг 2FA удалён');

    // The PRIVATE ticket is gone with the account; the PUBLIC suggestion stays, with no link, no name and no screenshot.
    const all = await store.listSuggestions();
    assert.equal(all.filter((x) => x.id === `sug_${T}_trace`).length, 0, 'личное обращение удалено вместе с аккаунтом');
    const pub = all.filter((x) => x.id === `sug_${T}_public`);
    assert.equal(pub.length, 1, 'публичное предложение сохранено');
    assert.equal(pub[0].userId, undefined);
    assert.equal(pub[0].authorName, 'Удалённый пользователь');
    assert.equal(pub[0].screenshotDataUrl, undefined);

    // The other person is untouched, and their family link with the victim is gone.
    assert.ok(await store.getUserById(friend.id));
    assert.equal((await store.listFamilyLinksForUser(friend.id)).length, 0);
  });
}

for (const { name, skip, make } of cases) {
  test(`H3 [${name}]: восстановление старой копии применяет то же правило к обращениям — личные удалены, публичные без имени и снимка`, { skip }, async () => {
    const { store } = await make();
    const victim = person('жертва');
    const friend = person('друг');
    await fillEverything(store, victim, friend);
    const dest = new LocalDirectoryDestination(tmp('vnuchok-trace-backups-'), {});
    const key = crypto.randomBytes(32);
    const old = await createBackup(store, dest, key, { retention: 3, now: T });
    const journal = makeJournal();
    await deleteAccount(store, journal, victim.id, T + 1000);

    const prepared = await loadSnapshotForRestore(dest, key, old.name, { journal });
    const snap = prepared.snapshot;
    assert.equal(snap.users.some((u) => u.id === victim.id), false);
    assert.equal(snap.suggestions.filter((x) => x.id === `sug_${T}_trace`).length, 0, 'личное обращение не вернулось');
    const pub = snap.suggestions.find((x) => x.id === `sug_${T}_public`)!;
    assert.ok(pub, 'публичное предложение вернулось');
    assert.equal(pub.userId, undefined);
    assert.equal(pub.authorName, 'Удалённый пользователь');
    assert.equal(pub.screenshotDataUrl, undefined);
    const text = JSON.stringify(snap).toLowerCase();
    assert.ok(!text.includes(victim.id.toLowerCase()), 'в восстановленных данных нет идентификатора удалённого аккаунта');
    assert.ok(!text.includes(victim.username.toLowerCase()), 'и нет его имени');
  });
}
