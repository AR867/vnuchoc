/**
 * Storage selection.
 *
 *   STORAGE_BACKEND=json      (default) data/*.json in VNUCHOK_DATA_DIR — the original format
 *   STORAGE_BACKEND=postgres  PostgreSQL / Supabase via DATABASE_URL
 *
 * The backend is never switched implicitly.
 *
 * Production safety (audit finding C1): with NODE_ENV=production the server REFUSES to start unless
 *   - STORAGE_BACKEND is set explicitly, and
 *   - it is not "json" together with DATABASE_URL (contradictory configuration), and
 *   - for "json", VNUCHOK_DATA_DIR points to an explicitly chosen directory — the default
 *     directory inside the application is temporary on Cloud Run / containers without a volume.
 * The only way to run production on temporary storage is the deliberate opt-in
 * VNUCHOK_ALLOW_EPHEMERAL_STORAGE=1 (data WILL be lost on restart; a warning is logged at every start).
 * These checks run before anything is created on disk, so a refused start leaves no trace.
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
  /** false when the data may disappear on restart (default directory / explicit opt-in). */
  durable: boolean;
  /** JSON backend only: the validated data directory. */
  dataDir?: string;
}

/** Throws StorageStartupError when the production configuration would silently lose data. */
export function assertProductionStoragePolicy(env: NodeJS.ProcessEnv): { ephemeralAllowed: boolean } {
  const ephemeralAllowed = (env.VNUCHOK_ALLOW_EPHEMERAL_STORAGE || '').trim() === '1';
  if (env.NODE_ENV !== 'production') return { ephemeralAllowed };

  const backend = (env.STORAGE_BACKEND || '').trim().toLowerCase();
  const hasDatabaseUrl = Boolean((env.DATABASE_URL || '').trim());
  if (!backend) {
    throw new StorageStartupError(
      'В production не задан STORAGE_BACKEND. Укажите STORAGE_BACKEND=postgres (рекомендуется) или ' +
        'STORAGE_BACKEND=json с постоянным каталогом VNUCHOK_DATA_DIR. Без явного выбора сервер не запускается, ' +
        'чтобы не работать на временном хранилище, которое теряется при перезапуске.'
    );
  }
  if (backend === 'json' && hasDatabaseUrl) {
    throw new StorageStartupError(
      'Противоречивая конфигурация: задан DATABASE_URL, но STORAGE_BACKEND=json. Если нужна база данных — ' +
        'укажите STORAGE_BACKEND=postgres; если нужны JSON-файлы — уберите DATABASE_URL. Сервер не запускается.'
    );
  }
  if (backend === 'json' && !(env.VNUCHOK_DATA_DIR || '').trim() && !ephemeralAllowed) {
    throw new StorageStartupError(
      'В production для STORAGE_BACKEND=json не задан VNUCHOK_DATA_DIR: каталог по умолчанию внутри приложения ' +
        'временный (теряется при перезапуске контейнера и на Cloud Run). Укажите путь к постоянному тому ' +
        '(VNUCHOK_DATA_DIR) или перейдите на STORAGE_BACKEND=postgres. Осознанно работать на временном хранилище ' +
        'можно только с VNUCHOK_ALLOW_EPHEMERAL_STORAGE=1.'
    );
  }
  return { ephemeralAllowed };
}

export async function openStoreFromEnv(opts: {
  env?: NodeJS.ProcessEnv;
  appDir: string;
  log?: (m: string) => void;
}): Promise<StoreStartupInfo> {
  const env = opts.env ?? process.env;
  const log = opts.log ?? ((m: string) => console.info(m));
  // Policy first: a refused start must not have created or changed anything on disk.
  const { ephemeralAllowed } = assertProductionStoragePolicy(env);
  const backend = (env.STORAGE_BACKEND || 'json').trim().toLowerCase();
  const isProduction = env.NODE_ENV === 'production';

  if (backend === 'json') {
    const dd = resolveAndValidateDataDir({ env, defaultDir: path.join(opts.appDir, 'data'), isProduction });
    const warnings = [...dd.warnings];
    if ((env.DATABASE_URL || '').trim()) {
      warnings.push('DATABASE_URL задан, но STORAGE_BACKEND не равен "postgres" — используются JSON-файлы.');
    }
    if (isProduction && ephemeralAllowed && !dd.explicit) {
      warnings.push(
        'ВНИМАНИЕ: включено VNUCHOK_ALLOW_EPHEMERAL_STORAGE=1 — аккаунты и данные хранятся ВРЕМЕННО и будут ' +
          'потеряны при перезапуске или замене контейнера. Не используйте это для реальных пользователей.'
      );
    }
    if (dd.initialisedNow) log(`[storage] Каталог данных инициализирован: ${dd.dir}`);
    if (dd.adopted) log(`[storage] Существующий каталог данных принят, добавлен маркер: ${dd.dir}`);
    return {
      store: new JsonStore(dd.dir),
      description: `json (${dd.dir})`,
      warnings,
      durable: dd.explicit,
      dataDir: dd.dir,
    };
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
    durable: true,
  };
}
