/**
 * Backup configuration from the environment.
 *
 *   BACKUP_ENCRYPTION_KEY      32 random bytes, 64 hex chars (openssl rand -hex 32). Required.
 *   BACKUP_TARGET              dir | s3
 *   BACKUP_DIR                 for dir: an existing directory on a SEPARATE disk/volume
 *   BACKUP_S3_ENDPOINT         for s3: e.g. https://<project>.supabase.co/storage/v1/s3,
 *                              https://storage.yandexcloud.net, https://storage.googleapis.com
 *   BACKUP_S3_REGION           e.g. eu-central-1 / ru-central1 / auto
 *   BACKUP_S3_BUCKET           private bucket name
 *   BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY
 *   BACKUP_S3_PREFIX           default vnuchok-backups/
 *   BACKUP_RETENTION_COUNT     how many newest GOOD backups to keep (default 30, minimum 1)
 *   BACKUP_SUSPECT_RETENTION_COUNT  how many suspect backups (taken after a collapse of the data) to keep
 *                              separately; they never push good backups out (default 7)
 *   BACKUP_ACCEPT_DROP=1       confirms a deliberate mass deletion: the copy counts as good
 *   BACKUP_INTERVAL_HOURS      in-process schedule (0/empty = off; use an external scheduler on Cloud Run)
 *   BACKUP_ALLOW_SAME_DISK=1   ONLY for tests: allow BACKUP_DIR on the data disk
 */
import path from 'path';
import { BackupError, parseBackupKey } from './format.ts';
import { LocalDirectoryDestination, S3Destination, type BackupDestination } from './destinations.ts';

export interface BackupConfig {
  key: Buffer;
  destination: BackupDestination;
  retention: number;
  suspectRetention: number;
  acceptDrop: boolean;
}

export function loadBackupConfig(env: NodeJS.ProcessEnv = process.env, protectedDirs: string[] = []): BackupConfig {
  const key = parseBackupKey(env.BACKUP_ENCRYPTION_KEY);
  const target = (env.BACKUP_TARGET || '').trim();
  let destination: BackupDestination;
  if (target === 'dir') {
    if (!env.BACKUP_DIR) throw new BackupError('no_target', 'BACKUP_DIR не задан.');
    const dataDirs = [...protectedDirs];
    if (env.VNUCHOK_DATA_DIR) dataDirs.push(path.resolve(env.VNUCHOK_DATA_DIR));
    destination = new LocalDirectoryDestination(env.BACKUP_DIR, {
      protectedDirs: dataDirs,
      allowSameDisk: env.BACKUP_ALLOW_SAME_DISK === '1',
    });
  } else if (target === 's3') {
    destination = new S3Destination({
      endpoint: env.BACKUP_S3_ENDPOINT || '',
      region: env.BACKUP_S3_REGION || '',
      bucket: env.BACKUP_S3_BUCKET || '',
      accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID || '',
      secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY || '',
      prefix: env.BACKUP_S3_PREFIX,
    });
  } else {
    throw new BackupError('no_target', 'BACKUP_TARGET не задан (dir | s3).');
  }
  const retention = Math.max(1, parseInt(env.BACKUP_RETENTION_COUNT || '30', 10) || 30);
  const parsedSuspect = parseInt(env.BACKUP_SUSPECT_RETENTION_COUNT ?? '', 10);
  // At least one suspect copy is always kept as evidence of what happened.
  const suspectRetention = Number.isFinite(parsedSuspect) ? Math.max(1, parsedSuspect) : 7;
  return { key, destination, retention, suspectRetention, acceptDrop: env.BACKUP_ACCEPT_DROP === '1' };
}
