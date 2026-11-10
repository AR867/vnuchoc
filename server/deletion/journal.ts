/**
 * Deletion journal: the application-side, write-ahead part of audit H3.
 *
 * Rule (decision D-08, "fail closed"): an account is deleted / a consent is withdrawn ONLY after the event has
 * been written to the journal and read back. If the journal cannot be written, the operation is refused with a
 * clear error and NOTHING is deleted — so no restore of an older backup can ever resurrect it, because the
 * journal always knows first.
 *
 * The journal lives outside the database, in its own location, and is encrypted with its OWN key
 * (DELETION_LEDGER_KEY) — losing or leaking the backup key does not touch it, and the other way round.
 *
 * Environment:
 *   DELETION_LEDGER_KEY              32 random bytes, 64 hex chars (openssl rand -hex 32). MUST differ from BACKUP_ENCRYPTION_KEY.
 *   DELETION_LEDGER_KEY_PREVIOUS     key rotation: older keys (comma separated), used ONLY to read objects written earlier
 *   DELETION_LEDGER_TARGET           dir | s3
 *   DELETION_LEDGER_DIR              for dir: an existing directory on a SEPARATE disk/volume (not the data dir, not BACKUP_DIR)
 *   DELETION_LEDGER_S3_ENDPOINT, _REGION, _BUCKET, _ACCESS_KEY_ID, _SECRET_ACCESS_KEY, _PREFIX (default vnuchok-deletion-ledger/)
 *   DELETION_LEDGER_MIRROR_DIR       optional second copy of the journal on ANOTHER disk, kept up to date by the server itself
 *                                    (after every deletion / withdrawal and every reconcile); proven by reading it back
 *   VNUCHOK_ALLOW_NO_DELETION_LEDGER=1   production only: start WITHOUT the journal (loud warning; deleted accounts
 *                                        then depend on the backup-time mirror only). An explicit, temporary choice.
 *   DELETION_RECONCILE_MAX           how many pending deletions one reconcile run may complete (default 20)
 *   DELETION_RECONCILE_MINUTES       period of the background reconcile (default 15, 0 = only at start)
 */
import crypto from 'crypto';
import path from 'path';
import { BackupError, parseBackupKey } from '../backup/format.ts';
import { LocalDirectoryDestination, S3Destination, type BackupDestination } from '../backup/destinations.ts';
import { readLedger, recordLedgerEvent, type LedgerCache, type LedgerEvent, type LedgerState } from '../backup/ledger.ts';

// NOTE: no TypeScript parameter properties anywhere — the server runs with node's strip-only TypeScript mode.
export class JournalUnavailableError extends Error {
  readonly code = 'journal_unavailable';
  readonly cause: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.cause = cause;
  }
}

/** 16 hex characters of a salted hash of the key: identifies a key without revealing it. */
export const ledgerKeyFingerprint = (key: Buffer) => crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vnuchok-deletion-ledger-key:'), key])).digest('hex').slice(0, 16);

export class DeletionJournal {
  private readonly cache: LedgerCache = new Map();
  readonly dest: BackupDestination;
  private readonly key: Buffer;
  private readonly previous: Buffer[];
  constructor(dest: BackupDestination, key: Buffer, previousKeys: Buffer[] = []) {
    this.dest = dest;
    this.key = key;
    this.previous = previousKeys;
  }

  /** Non-secret fingerprints (not the keys) to check that the right keys are configured: current first, then older. */
  keyFingerprints(): { current: string; previous: string[] } {
    return { current: ledgerKeyFingerprint(this.key), previous: this.previous.map(ledgerKeyFingerprint) };
  }

  /** Every key that can read the journal: the current one, then the older ones. */
  readKeys(): Buffer[] {
    return [this.key, ...this.previous];
  }

  currentKey(): Buffer {
    return this.key;
  }

  describe() {
    return this.dest.describe();
  }

  /** True when the journal records that this account (sha256 of its id) was deleted. Throws when the journal cannot be read. */
  async isDeleted(idHash: string): Promise<boolean> {
    return (await this.read()).deleted.has(idHash);
  }

  /** Writes the event and proves it can be read back. Throws JournalUnavailableError — the caller must stop. */
  async record(event: LedgerEvent): Promise<void> {
    try {
      await recordLedgerEvent(this.dest, this.key, event, event.at);
    } catch (err) {
      throw new JournalUnavailableError('Журнал удалений недоступен: событие не записано.', err);
    }
  }

  /** Everything recorded so far. Throws BackupError on a damaged / foreign object. */
  read(): Promise<LedgerState> {
    return readLedger(this.dest, this.readKeys(), this.cache);
  }

  /**
   * Startup check: the location is reachable, every object decrypts with the key, and a new object can be
   * written, read back and removed. (Removing may be forbidden on immutable storage — that is fine and ignored.)
   */
  async selfTest(): Promise<{ objects: number }> {
    const state = await this.read();
    const name = `vnuchok-ledger-probe-${crypto.randomBytes(4).toString('hex')}.tmp`;
    const payload = crypto.randomBytes(16);
    await this.dest.put(name, payload);
    try {
      const back = await this.dest.get(name);
      if (!back.equals(payload)) throw new BackupError('journal_probe', 'Журнал удалений: проверочная запись не совпала.');
    } finally {
      await this.dest.remove(name).catch(() => {});
    }
    return { objects: state.objects };
  }
}

export type JournalSetup =
  | { mode: 'enabled'; journal: DeletionJournal }
  | { mode: 'disabled'; reason: 'not_configured' | 'explicitly_allowed' };

const PREFIX = 'DELETION_LEDGER_';

/**
 * Reads the configuration. Returns `disabled` only when NOTHING is configured; a half-configured journal is an error,
 * never a silent downgrade. Whether `disabled` is acceptable is decided by the caller (production policy).
 */
export function loadDeletionJournal(
  env: NodeJS.ProcessEnv = process.env,
  opts: { protectedDirs?: string[] } = {}
): JournalSetup {
  const configured = Object.keys(env).some((k) => k.startsWith(PREFIX) && !k.startsWith('DELETION_RECONCILE') && k !== 'DELETION_LEDGER_MIRROR_DIR' && String(env[k] || '').trim() !== '');
  if (!configured) {
    return { mode: 'disabled', reason: env.VNUCHOK_ALLOW_NO_DELETION_LEDGER === '1' ? 'explicitly_allowed' : 'not_configured' };
  }
  const key = parseLedgerKey(env.DELETION_LEDGER_KEY);
  const previous = String(env.DELETION_LEDGER_KEY_PREVIOUS || '')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((raw, i) => {
      try {
        return parseBackupKey(raw);
      } catch {
        throw new BackupError('bad_key', `DELETION_LEDGER_KEY_PREVIOUS: ключ №${i + 1} некорректен (нужно 32 байта: 64 hex-символа или base64).`);
      }
    });
  if (previous.some((k) => k.equals(key))) {
    throw new BackupError('ledger_key_duplicate', 'DELETION_LEDGER_KEY_PREVIOUS содержит текущий ключ: старыми должны быть только прежние ключи.');
  }
  if (env.BACKUP_ENCRYPTION_KEY) {
    let backupKey: Buffer | null = null;
    try {
      backupKey = parseBackupKey(env.BACKUP_ENCRYPTION_KEY);
    } catch {
      /* the backup config reports its own problem */
    }
    if (backupKey && [key, ...previous].some((k) => k.equals(backupKey!))) {
      throw new BackupError('ledger_key_shared', 'Ключ журнала удалений (текущий или прежний) совпадает с BACKUP_ENCRYPTION_KEY. Журнал удалений должен иметь независимый ключ.');
    }
  }
  const target = (env.DELETION_LEDGER_TARGET || '').trim();
  let dest: BackupDestination;
  if (target === 'dir') {
    if (!env.DELETION_LEDGER_DIR) throw new BackupError('no_target', 'DELETION_LEDGER_DIR не задан.');
    const protectedDirs = [...(opts.protectedDirs || [])];
    if (env.VNUCHOK_DATA_DIR) protectedDirs.push(path.resolve(env.VNUCHOK_DATA_DIR));
    if (env.BACKUP_DIR) protectedDirs.push(path.resolve(env.BACKUP_DIR));
    dest = new LocalDirectoryDestination(env.DELETION_LEDGER_DIR, {
      protectedDirs,
      // Same switch as for backups: a journal on the data disk is lost together with the data (tests only).
      allowSameDisk: env.BACKUP_ALLOW_SAME_DISK === '1' || env.DELETION_LEDGER_ALLOW_SAME_DISK === '1',
    });
  } else if (target === 's3') {
    const prefix = env.DELETION_LEDGER_S3_PREFIX || 'vnuchok-deletion-ledger/';
    const sameBucket =
      env.BACKUP_TARGET === 's3' &&
      (env.BACKUP_S3_ENDPOINT || '') === (env.DELETION_LEDGER_S3_ENDPOINT || '') &&
      (env.BACKUP_S3_BUCKET || '') === (env.DELETION_LEDGER_S3_BUCKET || '');
    if (sameBucket) {
      const a = prefix.replace(/^\/+/, '');
      const b = (env.BACKUP_S3_PREFIX || 'vnuchok-backups/').replace(/^\/+/, '');
      if (a.startsWith(b) || b.startsWith(a)) {
        throw new BackupError('ledger_prefix_overlap', 'Префикс журнала удалений не должен совпадать с префиксом резервных копий.');
      }
    }
    dest = new S3Destination({
      endpoint: env.DELETION_LEDGER_S3_ENDPOINT || '',
      region: env.DELETION_LEDGER_S3_REGION || '',
      bucket: env.DELETION_LEDGER_S3_BUCKET || '',
      accessKeyId: env.DELETION_LEDGER_S3_ACCESS_KEY_ID || '',
      secretAccessKey: env.DELETION_LEDGER_S3_SECRET_ACCESS_KEY || '',
      prefix,
    });
  } else {
    throw new BackupError('no_target', 'DELETION_LEDGER_TARGET не задан (dir | s3).');
  }
  return { mode: 'enabled', journal: new DeletionJournal(dest, key, previous) };
}

function parseLedgerKey(raw: string | undefined): Buffer {
  try {
    return parseBackupKey(raw);
  } catch (err) {
    if (err instanceof BackupError && err.code === 'no_key') {
      throw new BackupError('no_key', 'DELETION_LEDGER_KEY не задан — журнал удалений без отдельного ключа не запускается (openssl rand -hex 32).');
    }
    throw new BackupError('bad_key', 'DELETION_LEDGER_KEY некорректен: нужно 32 байта (64 hex-символа или base64).');
  }
}
