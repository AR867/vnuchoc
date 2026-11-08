/**
 * Resolution and validation of the JSON data directory (VNUCHOK_DATA_DIR).
 *
 * Safety rules:
 *  - An explicitly configured directory is NEVER created automatically. If a volume
 *    failed to mount, silently creating an empty directory would start the service
 *    with an empty account store (and new sign-ups would diverge from the real data).
 *  - An explicitly configured directory must carry a marker file written during an
 *    intentional first initialisation (VNUCHOK_DATA_DIR_INIT=1). An empty mount point
 *    without the marker is rejected. Existing deployments that already have data
 *    files are adopted automatically and get the marker.
 *  - Read, write and fsync are probed before use.
 *  - Corrupt core files stop the start-up instead of being treated as empty.
 *  - Messages contain paths and file names only, never file contents.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export const DATA_DIR_MARKER = '.vnuchok-data-dir.json';

export const CORE_DATA_FILES = [
  'users.json',
  'sessions.json',
  'conversations.json',
  'family.json',
  'suggestions.json',
  'feedback.json',
  'video_rooms.json',
  'account_tombstones.json',
  'health_diaries.json',
];

export class DataDirError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface DataDirResult {
  dir: string;
  explicit: boolean;
  initialisedNow: boolean;
  adopted: boolean;
  warnings: string[];
}

export interface DataDirOptions {
  env?: NodeJS.ProcessEnv;
  defaultDir: string;
  isProduction: boolean;
}

function probeWritable(dir: string) {
  const probe = path.join(dir, `.write-probe-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(probe, 'wx', 0o600);
    fs.writeSync(fd, 'ok');
    fs.fsyncSync(fd);
  } finally {
    if (fd !== null) fs.closeSync(fd);
    try {
      fs.unlinkSync(probe);
    } catch {
      /* ignore */
    }
  }
}

function hasAnyDataFile(dir: string): boolean {
  return CORE_DATA_FILES.some((f) => fs.existsSync(path.join(dir, f)));
}

function validateJsonFiles(dir: string) {
  const corrupt: string[] = [];
  for (const f of CORE_DATA_FILES) {
    const full = path.join(dir, f);
    if (!fs.existsSync(full)) continue;
    try {
      JSON.parse(fs.readFileSync(full, 'utf-8'));
    } catch {
      corrupt.push(f);
    }
  }
  if (corrupt.length > 0) {
    throw new DataDirError(
      'corrupt_data_file',
      `Файлы данных повреждены и не будут перезаписаны: ${corrupt.join(', ')} (каталог ${dir}). ` +
        'Восстановите их из резервной копии; сервер не запускается, чтобы не потерять аккаунты.'
    );
  }
}

function writeMarker(dir: string) {
  const marker = {
    format: 'vnuchok-data-dir',
    version: 1,
    storeId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const tmp = path.join(dir, `${DATA_DIR_MARKER}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(marker, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, DATA_DIR_MARKER));
}

export function resolveAndValidateDataDir(opts: DataDirOptions): DataDirResult {
  const env = opts.env ?? process.env;
  const raw = (env.VNUCHOK_DATA_DIR || '').trim();
  const explicit = raw.length > 0;
  const dir = explicit ? path.resolve(raw) : opts.defaultDir;
  const warnings: string[] = [];
  let initialisedNow = false;
  let adopted = false;

  if (explicit) {
    let st: fs.Stats;
    try {
      st = fs.statSync(dir);
    } catch {
      throw new DataDirError(
        'missing',
        `VNUCHOK_DATA_DIR указывает на несуществующий каталог: ${dir}. ` +
          'Каталог не создаётся автоматически — проверьте подключение тома.'
      );
    }
    if (!st.isDirectory()) {
      throw new DataDirError('not_directory', `VNUCHOK_DATA_DIR не является каталогом: ${dir}`);
    }
  } else if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  try {
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK);
    probeWritable(dir);
  } catch (err: any) {
    throw new DataDirError(
      'not_writable',
      `Нет прав на чтение/запись каталога данных ${dir} (${err?.code || 'error'}).`
    );
  }

  const markerPath = path.join(dir, DATA_DIR_MARKER);
  if (fs.existsSync(markerPath)) {
    try {
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf-8'));
      if (marker?.format !== 'vnuchok-data-dir') throw new Error('bad marker');
    } catch {
      throw new DataDirError('bad_marker', `Файл-маркер каталога данных повреждён: ${markerPath}`);
    }
  } else if (hasAnyDataFile(dir)) {
    // Existing deployment with data but without a marker (created before 1.1): adopt it.
    writeMarker(dir);
    adopted = true;
  } else if (explicit && env.VNUCHOK_DATA_DIR_INIT !== '1') {
    throw new DataDirError(
      'uninitialised',
      `Каталог ${dir} пуст и не инициализирован. Если это новый том, один раз запустите сервер ` +
        'с VNUCHOK_DATA_DIR_INIT=1. Если здесь должны быть данные — том не подключился.'
    );
  } else {
    writeMarker(dir);
    initialisedNow = true;
  }

  validateJsonFiles(dir);

  if (!explicit && opts.isProduction) {
    warnings.push(
      `Данные хранятся в каталоге по умолчанию (${dir}). На Cloud Run и в контейнерах без тома они ` +
        'теряются при перезапуске. Используйте STORAGE_BACKEND=postgres или постоянный том VNUCHOK_DATA_DIR.'
    );
  }

  return { dir, explicit, initialisedNow, adopted, warnings };
}
