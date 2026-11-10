/**
 * Release 1.1 · audit H3: the operator commands. `restore` refuses to run without the deletion journal unless the
 * operator says so on purpose; with the journal, an old backup restores WITHOUT the account that was deleted later.
 * Synthetic data, JSON storage, throw-away directories.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { JsonStore } from '../../server/storage/jsonStore.ts';
import { LocalDirectoryDestination } from '../../server/backup/destinations.ts';
import { DeletionJournal } from '../../server/deletion/journal.ts';
import { deleteAccount } from '../../server/deletion/lifecycle.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

function cli(script: string, args: string[], env: Record<string, string>) {
  const clean: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(clean)) if (/^(DELETION_|BACKUP_|VNUCHOK_|STORAGE_|DATABASE_)/.test(k)) delete clean[k];
  const r = spawnSync(process.execPath, ['--experimental-strip-types', script, ...args], { cwd: ROOT, env: { ...clean, ...env }, encoding: 'utf-8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test('H3 CLI: restore без журнала запрещён, с журналом не возвращает удалённый аккаунт, status/reconcile работают', () => {
  const dataDir = tmp('vnuchok-cli-data-');
  const backupDir = tmp('vnuchok-cli-backups-');
  const journalDir = tmp('vnuchok-cli-journal-');
  const backupKey = crypto.randomBytes(32).toString('hex');
  const journalKey = crypto.randomBytes(32).toString('hex');
  const baseEnv = {
    STORAGE_BACKEND: 'json',
    VNUCHOK_DATA_DIR_INIT: '1',
    BACKUP_TARGET: 'dir',
    BACKUP_DIR: backupDir,
    BACKUP_ENCRYPTION_KEY: backupKey,
    BACKUP_ALLOW_SAME_DISK: '1',
  };
  const journalEnv = {
    DELETION_LEDGER_KEY: journalKey,
    DELETION_LEDGER_TARGET: 'dir',
    DELETION_LEDGER_DIR: journalDir,
    DELETION_LEDGER_ALLOW_SAME_DISK: '1',
  };
  const gone = { id: `usr_1790000000001_${crypto.randomBytes(4).toString('hex')}`, username: 'Тест CLI Удалённый', passwordHash: 'ab'.repeat(64), salt: 'cd'.repeat(16), createdAt: 1, favorites: [] };
  const stays = { ...gone, id: `usr_1790000000002_${crypto.randomBytes(4).toString('hex')}`, username: 'Тест CLI Остаётся' };

  return (async () => {
    const live = new JsonStore(dataDir);
    await live.createUser(gone as any);
    await live.createUser(stays as any);
    const made = cli('scripts/backup.ts', [], { ...baseEnv, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(made.code, 0, made.out);
    const name = JSON.parse(made.out.slice(made.out.indexOf('{'), made.out.lastIndexOf('}') + 1)).created as string;

    const journal = new DeletionJournal(new LocalDirectoryDestination(journalDir, {}), Buffer.from(journalKey, 'hex'));
    await deleteAccount(live, journal, gone.id);

    const restoreArgs = ['restore', name, '--confirm-restore-into-empty-store'];
    const usersOf = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, 'users.json'), 'utf-8')) as Record<string, unknown>;

    // 1. No journal configured: the restore is refused (nothing is restored).
    const d1 = tmp('vnuchok-cli-r1-');
    const refused = cli('scripts/backup.ts', restoreArgs, { ...baseEnv, VNUCHOK_DATA_DIR: d1 });
    assert.equal(refused.code, 1);
    assert.match(refused.out, /DELETION_LEDGER/);
    assert.match(refused.out, /--no-deletion-journal/);
    assert.equal(fs.existsSync(path.join(d1, 'users.json')), false, 'nothing was restored');

    // 2. Deliberately without the journal: the old copy comes back WITH the deleted account (this is what the flag means).
    const d2 = tmp('vnuchok-cli-r2-');
    const deliberate = cli('scripts/backup.ts', [...restoreArgs, '--no-deletion-journal'], { ...baseEnv, VNUCHOK_DATA_DIR: d2 });
    assert.equal(deliberate.code, 0, deliberate.out);
    assert.ok(usersOf(d2)[gone.id], 'without the journal the deleted account is restored — hence the explicit flag');

    // 3. With the journal: the deleted account is cut out, the other stays, and the report says so.
    const d3 = tmp('vnuchok-cli-r3-');
    const safe = cli('scripts/backup.ts', restoreArgs, { ...baseEnv, ...journalEnv, VNUCHOK_DATA_DIR: d3 });
    assert.equal(safe.code, 0, safe.out);
    assert.equal(usersOf(d3)[gone.id], undefined);
    assert.ok(usersOf(d3)[stays.id]);
    assert.equal(JSON.parse(safe.out).deletionLedger.journal.entries, 1);
    assert.ok(!safe.out.includes(gone.id) && !safe.out.includes(gone.username), 'the report has no personal data');

    // 4. A wrong journal key stops the restore.
    const d4 = tmp('vnuchok-cli-r4-');
    const wrong = cli('scripts/backup.ts', restoreArgs, { ...baseEnv, ...journalEnv, DELETION_LEDGER_KEY: crypto.randomBytes(32).toString('hex'), VNUCHOK_DATA_DIR: d4 });
    assert.equal(wrong.code, 1);
    assert.match(wrong.out, /Журнал удалений повреждён/);

    // 5. Operator commands.
    const status = cli('scripts/deletion-journal.ts', ['status'], { ...baseEnv, ...journalEnv, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(status.code, 0, status.out);
    const parsed = JSON.parse(status.out);
    assert.equal(parsed.deletedAccounts, 1);
    assert.equal(parsed.accountsWaitingForDeletion, 0, 'the live database is already clean');
    const rec = cli('scripts/deletion-journal.ts', ['reconcile'], { ...baseEnv, ...journalEnv, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(rec.code, 0, rec.out);
    const raised = cli('scripts/deletion-journal.ts', ['reconcile', '--max=100'], { ...baseEnv, ...journalEnv, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(raised.code, 1);
    assert.match(raised.out, /--confirm/);
    const noJournal = cli('scripts/deletion-journal.ts', ['status'], { ...baseEnv, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(noJournal.code, 1);

    // 6. Key management and disaster recovery from the command line.
    assert.match(status.out, /"current": "[0-9a-f]{16}"/, 'status shows key fingerprints, never keys');
    assert.ok(!status.out.includes(journalKey));
    const copyDir = tmp('vnuchok-cli-copy-');
    const copied = cli('scripts/deletion-journal.ts', ['copy', `--to-dir=${copyDir}`], { ...baseEnv, ...journalEnv, DELETION_LEDGER_ALLOW_SAME_DISK: '1', VNUCHOK_DATA_DIR: dataDir });
    assert.equal(copied.code, 0, copied.out);
    assert.equal(JSON.parse(copied.out).verified, true);
    assert.equal(fs.readdirSync(copyDir).filter((n) => n.endsWith('.vndl')).length, fs.readdirSync(journalDir).filter((n) => n.endsWith('.vndl')).length);
    assert.equal(cli('scripts/deletion-journal.ts', ['copy'], { ...baseEnv, ...journalEnv, VNUCHOK_DATA_DIR: dataDir }).code, 1, 'copy needs a target');

    const newKey = crypto.randomBytes(32).toString('hex');
    const rotEnv = { ...baseEnv, ...journalEnv, DELETION_LEDGER_KEY: newKey, DELETION_LEDGER_KEY_PREVIOUS: journalKey, VNUCHOK_DATA_DIR: dataDir };
    const wrongKey = cli('scripts/deletion-journal.ts', ['status'], { ...baseEnv, ...journalEnv, DELETION_LEDGER_KEY: newKey, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(wrongKey.code, 1, 'the new key alone cannot read the old journal');
    const withPrev = cli('scripts/deletion-journal.ts', ['status'], rotEnv);
    assert.equal(withPrev.code, 0, withPrev.out);
    assert.equal(cli('scripts/deletion-journal.ts', ['rotate', '--remove-old'], rotEnv).code, 1, 'removal needs --confirm');
    const rotated = cli('scripts/deletion-journal.ts', ['rotate', '--remove-old', '--confirm'], rotEnv);
    assert.equal(rotated.code, 0, rotated.out);
    assert.equal(JSON.parse(rotated.out).verified, true);
    const onlyNew = cli('scripts/deletion-journal.ts', ['status'], { ...baseEnv, ...journalEnv, DELETION_LEDGER_KEY: newKey, VNUCHOK_DATA_DIR: dataDir });
    assert.equal(onlyNew.code, 0, 'after the rotation the new key alone is enough');
    assert.equal(JSON.parse(onlyNew.out).deletedAccounts, 1);
  })();
});
