/**
 * Release 1.1 Alpha · audit H3: there is no way around the deletion journal through another door.
 * Static guards over the source: every deletion, consent withdrawal, account creation and bulk import goes through the
 * reviewed paths. If someone adds a new route or script that touches these, this test fails and forces a decision.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join('/');
function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files(full, out);
    else if (/\.ts$/.test(e.name)) out.push(full);
  }
  return out;
}
const serverSide = [path.join(ROOT, 'server.ts'), ...files(path.join(ROOT, 'server')), ...files(path.join(ROOT, 'scripts'))];
const text = new Map(serverSide.map((f) => [rel(f), fs.readFileSync(f, 'utf-8')]));

/** Where each store operation may be called from (besides the store implementations themselves). */
const ALLOWED: Record<string, string[]> = {
  deleteUserCascade: ['server/deletion/lifecycle.ts'],
  purgeDeletedLeftovers: ['server/deletion/lifecycle.ts'],
  revokeHealthDiaryConsent: ['server/deletion/lifecycle.ts'],
  deleteHealthDiary: ['server/deletion/lifecycle.ts'],
  // Bulk import: restore / test-restore go through loadSnapshotForRestore (journal applied), migration through the journal hashes.
  importSnapshot: ['server/backup/runner.ts'],
};

test('H3: удаление, отзыв согласия и массовая запись вызываются только из проверенных мест', () => {
  const offenders: string[] = [];
  for (const [file, src] of text) {
    if (file.startsWith('server/storage/')) continue; // the implementations themselves
    for (const [fn, where] of Object.entries(ALLOWED)) {
      if (new RegExp(`\\.${fn}\\(`).test(src) && !where.includes(file)) offenders.push(`${file}: .${fn}(`);
    }
  }
  assert.deepEqual(offenders, [], 'эти вызовы обходят журнал удалений');
});

test('H3: восстановление копий в CLI применяет журнал (loadSnapshotForRestore), а не пишет снимок напрямую', () => {
  const cli = text.get('scripts/backup.ts')!;
  assert.match(cli, /loadSnapshotForRestore\(/);
  assert.match(cli, /--no-deletion-journal/, 'обход журнала только явным флагом');
  assert.ok(!/importSnapshot\(/.test(cli), 'CLI не вызывает importSnapshot напрямую');
  const mig = text.get('scripts/migrate-json-to-postgres.ts')!;
  assert.match(mig, /journalDeletedHashes/, 'миграция учитывает журнал');
  assert.match(mig, /--no-deletion-journal/);
});

test('H3: аккаунт создаётся только при регистрации и при восстановлении по токену — и второе сверяется с журналом', () => {
  const server = text.get('server.ts')!;
  const calls = [...server.matchAll(/store\.createUser\(/g)].length;
  assert.equal(calls, 2, 'новое место, создающее аккаунты, нужно проверить на обход журнала');
  const start = server.indexOf('async function tryRestoreFromSealedToken');
  const end = server.indexOf('store.createUser(restored)', start);
  const body = server.slice(start, end);
  assert.match(body, /isTombstoned\(/, 'проверка «надгробия» в базе');
  assert.match(body, /deletionRuntime\?\.isAccountDeleted\(/, 'проверка журнала');
  assert.match(body, /catch \{[\s\S]*return null;/, 'журнал не читается — отказ');
  const register = server.slice(server.indexOf("app.post('/api/auth/register'"), server.indexOf('store.createUser(newUser)'));
  assert.match(register, /crypto\.randomBytes|`usr_\$\{/, 'при регистрации идентификатор всегда новый, а не присланный клиентом');
});

test('H3: набор HTTP-маршрутов удаления известен; новый маршрут удаления требует осознанного решения', () => {
  const server = text.get('server.ts')!;
  const routes = [...server.matchAll(/app\.delete\('([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(routes, ['/api/auth/account', '/api/chat/conversations', '/api/chat/conversations/:id', '/api/health-diary', '/api/suggestions/:id']);
  // Only the first and the fourth are about accounts / consent: both confirm the person, then write to the journal first.
  const routeBody = (start: string) => {
    const i = server.indexOf(start);
    const j = server.indexOf('\napp.', i + 10);
    return server.slice(i, j === -1 ? undefined : j);
  };
  const acc = routeBody("app.delete('/api/auth/account'");
  assert.match(acc, /deleteAccount\(store, deletionRuntime\?\.journal/);
  assert.ok(acc.indexOf('verifyPasswordHash(confirmPassword') !== -1 && acc.indexOf('verifyPasswordHash(confirmPassword') < acc.indexOf('deleteAccount('), 'пароль проверяется ДО записи в журнал и удаления');
  assert.ok(acc.indexOf("checkSecondFactor(") !== -1 && acc.indexOf("checkSecondFactor(") < acc.indexOf('deleteAccount('), 'код 2FA проверяется до удаления');
  const diary = routeBody("app.delete('/api/health-diary'");
  assert.match(diary, /revokeHealthConsent\(store, deletionRuntime\?\.journal/);
});

test('H3: согласие на дневник нельзя изменить через профиль или другой маршрут — только через проверенные операции хранилища', () => {
  const server = text.get('server.ts')!;
  // The consent field is read in a few places, but no route assigns or removes it directly.
  const writes = [...server.matchAll(/healthDiaryConsent\s*=[^=]|delete\s+[\w.]*healthDiaryConsent|healthDiaryConsent:\s*(?!undefined)/g)];
  assert.deepEqual(writes.map((m) => m[0]), [], 'прямая запись согласия в маршрутах');
  assert.ok(!/updateUser\([^)]*healthDiaryConsent/.test(server));
});

test('H3: нет администраторского маршрута, удаляющего аккаунты или данные людей', () => {
  const server = text.get('server.ts')!;
  const adminRoutes = [...server.matchAll(/app\.(get|post|put|patch|delete)\('(\/api\/admin[^']*)'/g)].map((m) => `${m[1]} ${m[2]}`);
  const dangerous = adminRoutes.filter((r) => /^(delete|put|patch) /.test(r) || /delete|remove|purge|wipe/i.test(r));
  assert.deepEqual(dangerous, [], `опасные административные маршруты: ${dangerous.join(', ')}`);
});
