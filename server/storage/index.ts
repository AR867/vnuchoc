/**
 * Storage selection.
 *
 *   STORAGE_BACKEND=json      (default) data/*.json in VNUCHOK_DATA_DIR — the original format
 *   STORAGE_BACKEND=postgres  PostgreSQL / Supabase via DATABASE_URL
 *
 * The backend is never switched implicitly: if DATABASE_URL is set but STORAGE_BACKEND is not
 * "postgres", the server keeps using JSON and says so in the log.
 */
import path from 'path';
import { JsonStore } from './jsonStore.ts';
import { PostgresStore } from './postgresStore.ts';
import { createPool, maskDatabaseUrl, resolveSchemaName } from './pgConfig.ts';
import { getSchemaStatus, migrate } from './migrator.ts';
import { resolveAndValidateDataDir } from './dataDir.ts';
import type { Store } from './types.ts';

export type { Store } from './types.ts';
export * from './types.ts';

export class StorageStartupError extends Error {}

export interface StoreStartupInfo {
  store: Store;
  description: string;
  warnings: string[];
  /** JSON backend only: the validated data directory. */
  dataDir?: string;
}

export async function openStoreFromEnv(opts: {
  env?: NodeJS.ProcessEnv;
  appDir: string;
  log?: (m: string) => void;
}): Promise<StoreStartupInfo> {
  const env = opts.env ?? process.env;
  const log = opts.log ?? ((m: string) => console.info(m));
  const backend = (env.STORAGE_BACKEND || 'json').trim().toLowerCase();
  const isProduction = env.NODE_ENV === 'production';

  if (backend === 'json') {
    const dd = resolveAndValidateDataDir({ env, defaultDir: path.join(opts.appDir, 'data'), isProduction });
    const warnings = [...dd.warnings];
    if ((env.DATABASE_URL || '').trim()) {
      warnings.push('DATABASE_URL задан, но STORAGE_BACKEND не равен "postgres" — используются JSON-файлы.');
    }
    if (dd.initialisedNow) log(`[storage] Каталог данных инициализирован: ${dd.dir}`);
    if (dd.adopted) log(`[storage] Существующий каталог данных принят, добавлен маркер: ${dd.dir}`);
    return { store: new JsonStore(dd.dir), description: `json (${dd.dir})`, warnings, dataDir: dd.dir };
  }

  if (backend !== 'postgres') {
    throw new StorageStartupError(`STORAGE_BACKEND: неизвестное значение «${backend}» (json | postgres).`);
  }

  const schema = resolveSchemaName(env);
  const pool = createPool(env);
  const masked = maskDatabaseUrl(env.DATABASE_URL || '');
  try {
    await pool.query('SELECT 1');
  } catch (err: any) {
    await pool.end().catch(() => {});
    throw new StorageStartupError(
      `Не удалось подключиться к PostgreSQL (${masked}): ${err?.code || err?.message || 'ошибка'}. Сервер не запускается.`
    );
  }
  let status = await getSchemaStatus(pool, schema);
  if (status.checksumMismatch.length || status.unknownApplied.length) {
    await pool.end().catch(() => {});
    throw new StorageStartupError(
      `Схема ${schema} не совпадает с файлами миграций (изменены: ${status.checksumMismatch.join(',') || '—'}, ` +
        `неизвестны: ${status.unknownApplied.join(',') || '—'}). Сервер не запускается.`
    );
  }
  if (status.pending.length) {
    if (env.DB_AUTO_MIGRATE === '1') {
      status = await migrate(pool, schema, log);
    } else {
      await pool.end().catch(() => {});
      throw new StorageStartupError(
        `Схема ${schema}: не применены миграции ${status.pending.join(', ')}. Выполните «npm run db:migrate» ` +
          '(или запустите с DB_AUTO_MIGRATE=1). Сервер не запускается.'
      );
    }
  }
  return {
    store: new PostgresStore(pool, schema),
    description: `postgres (${masked}, схема ${schema}, версия ${status.currentVersion})`,
    warnings: [],
  };
}
