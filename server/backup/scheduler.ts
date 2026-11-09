/**
 * Optional in-process backup schedule (BACKUP_INTERVAL_HOURS).
 *
 * Intended for a single VPS. With several instances (Cloud Run) a PostgreSQL advisory lock makes
 * sure only one instance runs a given backup. On Cloud Run, where idle instances get little CPU,
 * prefer an external scheduler (Cloud Scheduler → Cloud Run job «npm run backup»).
 */
import type { Store } from '../storage/types.ts';
import { PostgresStore } from '../storage/postgresStore.ts';
import { loadBackupConfig } from './config.ts';
import { createBackup } from './runner.ts';
import { shouldRunScheduledBackup } from './retention.ts';

export interface BackupRunStatus {
  ok: boolean;
  at: number | null;
  name?: string;
  error?: string;
}

export function startBackupScheduler(opts: {
  getStore: () => Store;
  onResult: (s: BackupRunStatus) => void;
  env?: NodeJS.ProcessEnv;
}): () => void {
  const env = opts.env ?? process.env;
  const hours = parseFloat(env.BACKUP_INTERVAL_HOURS || '0');
  if (!Number.isFinite(hours) || hours <= 0) return () => {};

  const run = async () => {
    const store = opts.getStore();
    let lockClient: any = null;
    try {
      const cfg = loadBackupConfig(env);
      if (store instanceof PostgresStore) {
        lockClient = await store.pool.connect();
        const r = await lockClient.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok', [`vnuchok-backup:${store.schema}`]);
        if (!r.rows[0].ok) return; // another instance is backing up right now
      }
      // Every new instance starts its own timer: do not pile up copies when a recent one already exists.
      if (!shouldRunScheduledBackup(await cfg.destination.list(), Date.now(), hours * 3600_000)) return;
      const result = await createBackup(store, cfg.destination, cfg.key, {
        retention: cfg.retention,
        suspectRetention: cfg.suspectRetention,
        acceptDrop: cfg.acceptDrop,
      });
      if (result.suspect) {
        // The copy exists, but the data collapsed compared with the last good copy: raise the alarm.
        console.error(
          `[backup] ТРЕВОГА: данные резко сократились (${result.suspectReason}). Копия ${result.name} помечена как подозрительная; ` +
            'хорошие копии сохранены. Проверьте хранилище данных. Если это осознанное удаление — BACKUP_ACCEPT_DROP=1.'
        );
        opts.onResult({ ok: false, at: Date.now(), name: result.name, error: 'suspect_data_drop' });
        return;
      }
      console.info(`[backup] Создана и проверена копия ${result.name} (${result.size} байт) → ${cfg.destination.describe()}`);
      opts.onResult({ ok: true, at: Date.now(), name: result.name });
    } catch (err: any) {
      console.error(`[backup] Ошибка резервного копирования: ${err?.message || err}`);
      opts.onResult({ ok: false, at: Date.now(), error: err?.code || 'error' });
    } finally {
      if (lockClient) {
        await lockClient.query('SELECT pg_advisory_unlock_all()').catch(() => {});
        lockClient.release();
      }
    }
  };

  const first = setTimeout(run, 60_000);
  first.unref();
  const timer = setInterval(run, hours * 3600_000);
  timer.unref();
  console.info(`[backup] Автоматическое резервное копирование каждые ${hours} ч.`);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
