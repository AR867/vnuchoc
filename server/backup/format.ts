/**
 * Encrypted backup archive format «VNBK» v1.
 *
 *   "VNBK" | 0x01 | uint32 header length | header JSON | iv(12) | tag(16) | ciphertext
 *
 * - Payload: gzip(JSON { manifest, snapshot }) encrypted with AES-256-GCM.
 * - The header (format, time, key fingerprint) is authenticated as AAD, so it cannot be
 *   altered without detection. It contains no personal data and no counts.
 * - A SHA-256 of the whole file is stored next to it (".sha256") so storage monitoring can
 *   check integrity without the key.
 * - The key is BACKUP_ENCRYPTION_KEY: 32 random bytes as 64 hex characters or base64.
 *   Keep it OUTSIDE the backup storage (secret manager / password manager of the owner).
 */
import crypto from 'crypto';
import zlib from 'zlib';
import type { SnapshotCollection, StoreSnapshot } from '../storage/types.ts';
import { SNAPSHOT_COLLECTIONS, OPTIONAL_SNAPSHOT_COLLECTIONS } from '../storage/types.ts';
import { canonicalJson, normalizeUsername } from '../storage/rowMapping.ts';

const MAGIC = Buffer.from('VNBK', 'ascii');
const FORMAT_VERSION = 1;

export class BackupError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface BackupHeader {
  format: 'vnuchok-backup';
  version: 1;
  createdAt: string;
  keyFingerprint: string;
  cipher: 'aes-256-gcm';
  compression: 'gzip';
}

export interface BackupManifest {
  createdAt: string;
  source: 'json' | 'postgres';
  counts: Record<SnapshotCollection, number>;
  snapshotSha256: string;
}

export function parseBackupKey(raw: string | undefined | null): Buffer {
  const v = String(raw || '').trim();
  if (!v) throw new BackupError('no_key', 'BACKUP_ENCRYPTION_KEY не задан — резервные копии без шифрования не создаются.');
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(v)) key = Buffer.from(v, 'hex');
  else {
    try {
      const b = Buffer.from(v, 'base64');
      if (b.length === 32) key = b;
    } catch {
      key = null;
    }
  }
  if (!key || key.length !== 32) {
    throw new BackupError('bad_key', 'BACKUP_ENCRYPTION_KEY должен содержать 32 случайных байта (64 hex-символа или base64).');
  }
  return key;
}

export function keyFingerprint(key: Buffer): string {
  return crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vnuchok-backup-key:'), key])).digest('hex').slice(0, 16);
}

export const sha256Hex = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex');

export function countSnapshot(s: StoreSnapshot): Record<SnapshotCollection, number> {
  const out = {} as Record<SnapshotCollection, number>;
  for (const c of SNAPSHOT_COLLECTIONS) out[c] = Array.isArray(s[c]) ? (s[c] as unknown[]).length : 0;
  return out;
}

export function encryptBackup(snapshot: StoreSnapshot, key: Buffer): Buffer {
  const manifest: BackupManifest = {
    createdAt: new Date(snapshot.createdAt).toISOString(),
    source: snapshot.source,
    counts: countSnapshot(snapshot),
    snapshotSha256: sha256Hex(canonicalJson(snapshot)),
  };
  const header: BackupHeader = {
    format: 'vnuchok-backup',
    version: 1,
    createdAt: manifest.createdAt,
    keyFingerprint: keyFingerprint(key),
    cipher: 'aes-256-gcm',
    compression: 'gzip',
  };
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8');
  const plain = zlib.gzipSync(Buffer.from(JSON.stringify({ manifest, snapshot }), 'utf8'), { level: 9 });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(headerBuf);
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const len = Buffer.alloc(4);
  len.writeUInt32BE(headerBuf.length);
  return Buffer.concat([MAGIC, Buffer.from([FORMAT_VERSION]), len, headerBuf, iv, tag, ciphertext]);
}

export function readBackupHeader(file: Buffer): { header: BackupHeader; headerBuf: Buffer; bodyOffset: number } {
  if (file.length < 4 + 1 + 4 || !file.subarray(0, 4).equals(MAGIC)) {
    throw new BackupError('not_backup', 'Файл не является резервной копией «Внучок».');
  }
  if (file[4] !== FORMAT_VERSION) throw new BackupError('unsupported_version', `Неподдерживаемая версия формата: ${file[4]}`);
  const hl = file.readUInt32BE(5);
  if (hl > 64 * 1024 || 9 + hl + 28 > file.length) throw new BackupError('truncated', 'Файл резервной копии повреждён или обрезан.');
  const headerBuf = file.subarray(9, 9 + hl);
  let header: BackupHeader;
  try {
    header = JSON.parse(headerBuf.toString('utf8'));
  } catch {
    throw new BackupError('bad_header', 'Заголовок резервной копии повреждён.');
  }
  if (header.format !== 'vnuchok-backup') throw new BackupError('bad_header', 'Неизвестный формат заголовка.');
  return { header, headerBuf, bodyOffset: 9 + hl };
}

export function decryptBackup(file: Buffer, key: Buffer): { header: BackupHeader; manifest: BackupManifest; snapshot: StoreSnapshot } {
  const { header, headerBuf, bodyOffset } = readBackupHeader(file);
  if (header.keyFingerprint !== keyFingerprint(key)) {
    throw new BackupError('wrong_key', 'Копия зашифрована другим ключом (BACKUP_ENCRYPTION_KEY не совпадает).');
  }
  const iv = file.subarray(bodyOffset, bodyOffset + 12);
  const tag = file.subarray(bodyOffset + 12, bodyOffset + 28);
  const ciphertext = file.subarray(bodyOffset + 28);
  let plain: Buffer;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(headerBuf);
    decipher.setAuthTag(tag);
    plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new BackupError('integrity', 'Проверка целостности не пройдена: файл изменён или повреждён.');
  }
  let parsed: { manifest: BackupManifest; snapshot: StoreSnapshot };
  try {
    parsed = JSON.parse(zlib.gunzipSync(plain).toString('utf8'));
  } catch {
    throw new BackupError('integrity', 'Содержимое копии не читается.');
  }
  return { header, manifest: parsed.manifest, snapshot: parsed.snapshot };
}

export interface SnapshotValidation {
  ok: boolean;
  counts: Record<SnapshotCollection, number>;
  problems: string[];
}

/** Structural and referential checks of a snapshot (no personal data in messages). */
export function validateSnapshot(snapshot: StoreSnapshot, manifest?: BackupManifest): SnapshotValidation {
  const problems: string[] = [];
  if (snapshot?.format !== 'vnuchok-snapshot' || snapshot.version !== 1) problems.push('unknown snapshot format');
  for (const c of SNAPSHOT_COLLECTIONS) {
    if (OPTIONAL_SNAPSHOT_COLLECTIONS.includes(c) && (snapshot as any)?.[c] === undefined) continue; // older backups
    if (!Array.isArray((snapshot as any)?.[c])) problems.push(`collection ${c} is missing`);
  }
  const counts = countSnapshot(snapshot);
  if (problems.length) return { ok: false, counts, problems };

  const ids = new Set<string>();
  const names = new Set<string>();
  for (const u of snapshot.users) {
    if (!u || typeof u.id !== 'string' || typeof u.username !== 'string') {
      problems.push('user record without id/username');
      continue;
    }
    if (ids.has(u.id)) problems.push('duplicate user id');
    ids.add(u.id);
    const n = normalizeUsername(u.username);
    if (names.has(n)) problems.push('duplicate username');
    names.add(n);
    if (!/^[0-9a-f]{128}$/.test(String(u.passwordHash))) problems.push('user with malformed password hash');
  }
  const ref = (label: string, id: unknown) => {
    if (typeof id !== 'string' || !ids.has(id)) problems.push(`${label} refers to a missing user`);
  };
  for (const s of snapshot.sessions) ref('session', s.userId);
  for (const c of snapshot.conversations) ref('conversation', c.userId);
  for (const l of snapshot.familyLinks) {
    ref('family link (primary)', l.primaryUserId);
    if (l.helperUserId) ref('family link (helper)', l.helperUserId);
  }
  for (const d of snapshot.healthDiaries) ref('health diary', d.userId);
  for (const a of snapshot.aiProfiles ?? []) ref('assistant data', a.userId);
  for (const r of snapshot.videoRooms) if (r.hostUserId) ref('video room', r.hostUserId);

  if (manifest) {
    for (const c of SNAPSHOT_COLLECTIONS) {
      const declared = manifest.counts?.[c] ?? (OPTIONAL_SNAPSHOT_COLLECTIONS.includes(c) ? 0 : undefined); // an older manifest has no such count
      if (declared !== counts[c]) problems.push(`count mismatch in ${c}`);
    }
    if (manifest.snapshotSha256 !== sha256Hex(canonicalJson(snapshot))) problems.push('snapshot checksum mismatch');
  }
  return { ok: problems.length === 0, counts, problems: [...new Set(problems)] };
}

/**
 * Names carry the time and, for copies taken after a suspicious loss of data, a visible marker:
 *   vnuchok-backup-<UTC time>-<id>.vnbk    — good copy
 *   vnuchok-suspect-<UTC time>-<id>.vnbk   — taken after a collapse of the data (see retention.ts)
 */
export function backupFileName(date = new Date(), opts: { suspect?: boolean; random?: string } = {}): string {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const id = opts.random ?? crypto.randomBytes(3).toString('hex');
  return `${opts.suspect ? 'vnuchok-suspect' : 'vnuchok-backup'}-${stamp}-${id}.vnbk`;
}

const BACKUP_NAME_RE = /^vnuchok-(backup|suspect)-(\d{8}T\d{6}Z)-[0-9a-f]{6}\.vnbk$/;

export const isBackupName = (name: string) => BACKUP_NAME_RE.test(name);
export const isSuspectBackupName = (name: string) => BACKUP_NAME_RE.exec(name)?.[1] === 'suspect';

/** UTC time encoded in a backup name (ms), or null for foreign files. */
export function backupTimestampOf(name: string): number | null {
  const m = BACKUP_NAME_RE.exec(name);
  if (!m) return null;
  const s = m[2];
  return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15));
}
