/**
 * Where backups are written. A backup on the same disk as the data is NOT a backup:
 *
 *  - LocalDirectoryDestination: a directory on ANOTHER disk / volume (e.g. a second disk on a VPS,
 *    or a Cloud Storage bucket mounted into Cloud Run). The directory must already exist,
 *    must not be inside the data directory, and must not be on the same filesystem as the data
 *    (unless explicitly allowed for tests). Files are written atomically with mode 0600.
 *  - S3Destination: any S3-compatible object storage (Supabase Storage S3 endpoint, Yandex Object
 *    Storage, Google Cloud Storage interoperability, AWS S3, MinIO). Requests are signed with AWS
 *    Signature V4; the bucket must be private.
 *
 * Environment (see server/backup/config.ts): BACKUP_TARGET=dir|s3, BACKUP_DIR, BACKUP_S3_*.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { XMLParser } from 'fast-xml-parser';
import { BackupError } from './format.ts';

export interface BackupObject {
  name: string;
  size: number;
  modified: number;
}

export interface BackupDestination {
  describe(): string;
  put(name: string, data: Buffer): Promise<void>;
  get(name: string): Promise<Buffer>;
  list(): Promise<BackupObject[]>;
  remove(name: string): Promise<void>;
}

const NAME_RE = /^[A-Za-z0-9._-]{1,200}$/;
function checkName(name: string) {
  if (!NAME_RE.test(name)) throw new BackupError('bad_name', 'Недопустимое имя файла резервной копии.');
}

function isInside(child: string, parent: string) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export class LocalDirectoryDestination implements BackupDestination {
  readonly dir: string;

  constructor(dir: string, opts: { protectedDirs?: string[]; allowSameDisk?: boolean } = {}) {
    const resolved = path.resolve(dir);
    let st: fs.Stats;
    try {
      st = fs.statSync(resolved);
    } catch {
      throw new BackupError('backup_dir_missing', `Каталог резервных копий не существует: ${resolved} (не создаётся автоматически).`);
    }
    if (!st.isDirectory()) throw new BackupError('backup_dir_invalid', `BACKUP_DIR не является каталогом: ${resolved}`);
    try {
      fs.accessSync(resolved, fs.constants.R_OK | fs.constants.W_OK);
    } catch {
      throw new BackupError('backup_dir_not_writable', `Нет прав на запись в каталог резервных копий: ${resolved}`);
    }
    for (const p of opts.protectedDirs || []) {
      if (!p) continue;
      const protectedDir = path.resolve(p);
      if (isInside(resolved, protectedDir) || isInside(protectedDir, resolved)) {
        throw new BackupError('backup_dir_overlaps_data', 'Каталог резервных копий не может находиться внутри каталога данных (и наоборот).');
      }
      if (!opts.allowSameDisk && fs.existsSync(protectedDir) && fs.statSync(protectedDir).dev === st.dev) {
        throw new BackupError(
          'backup_same_disk',
          'Каталог резервных копий находится на том же диске, что и данные. Подключите отдельный диск/том или используйте BACKUP_TARGET=s3.'
        );
      }
    }
    if ((st.mode & 0o077) !== 0) {
      try {
        fs.chmodSync(resolved, 0o700);
      } catch {
        /* reported by the caller's checks */
      }
    }
    this.dir = resolved;
  }

  describe() {
    return `каталог ${this.dir}`;
  }

  async put(name: string, data: Buffer) {
    checkName(name);
    const full = path.join(this.dir, name);
    const tmp = `${full}.partial`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, full);
    const dfd = fs.openSync(this.dir, 'r');
    try {
      fs.fsyncSync(dfd);
    } catch {
      /* not supported on every filesystem */
    } finally {
      fs.closeSync(dfd);
    }
  }

  async get(name: string) {
    checkName(name);
    return fs.readFileSync(path.join(this.dir, name));
  }

  async list() {
    return fs
      .readdirSync(this.dir)
      .filter((f) => NAME_RE.test(f) && !f.endsWith('.partial'))
      .map((f) => {
        const st = fs.statSync(path.join(this.dir, f));
        return { name: f, size: st.size, modified: st.mtimeMs };
      });
  }

  async remove(name: string) {
    checkName(name);
    fs.rmSync(path.join(this.dir, name), { force: true });
  }
}

// ---------------- AWS Signature V4 (S3) ----------------

const hmac = (key: Buffer | string, data: string) => crypto.createHmac('sha256', key).update(data, 'utf8').digest();
const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex');

/** RFC 3986 encoding as required by SigV4 (unreserved characters are kept). */
export function uriEncode(value: string, encodeSlash = true): string {
  let out = '';
  for (const ch of Buffer.from(value, 'utf8')) {
    const c = String.fromCharCode(ch);
    if (/[A-Za-z0-9_.~-]/.test(c)) out += c;
    else if (c === '/' && !encodeSlash) out += c;
    else out += `%${ch.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

export interface SigV4Input {
  method: string;
  host: string;
  path: string; // already URI-encoded canonical path
  query: Record<string, string>;
  headers: Record<string, string>; // lower-case names, excluding host
  payloadHash: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  amzDate: string; // YYYYMMDDTHHMMSSZ
}

export function signV4(input: SigV4Input): { authorization: string; signature: string; canonicalRequest: string } {
  const dateStamp = input.amzDate.slice(0, 8);
  const allHeaders: Record<string, string> = { host: input.host, ...input.headers };
  const names = Object.keys(allHeaders).map((h) => h.toLowerCase()).sort();
  const canonicalHeaders = names.map((h) => `${h}:${String(allHeaders[h]).trim().replace(/\s+/g, ' ')}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalQuery = Object.keys(input.query)
    .sort()
    .map((k) => `${uriEncode(k)}=${uriEncode(input.query[k])}`)
    .join('&');
  const canonicalRequest = [input.method, input.path, canonicalQuery, canonicalHeaders, signedHeaders, input.payloadHash].join('\n');
  const scope = `${dateStamp}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', input.amzDate, scope, sha256(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${input.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, input.service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
  return {
    signature,
    canonicalRequest,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

export interface S3Options {
  endpoint: string; // https://host[:port][/base-path]
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix?: string;
}

export class S3Destination implements BackupDestination {
  private readonly opts: S3Options;
  private readonly base: URL;

  constructor(opts: S3Options) {
    for (const k of ['endpoint', 'region', 'bucket', 'accessKeyId', 'secretAccessKey'] as const) {
      if (!opts[k]) throw new BackupError('s3_config', `Не задан параметр S3: ${k}`);
    }
    const base = new URL(opts.endpoint);
    if (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) {
      throw new BackupError('s3_config', 'BACKUP_S3_ENDPOINT должен использовать https://');
    }
    this.opts = { ...opts, prefix: (opts.prefix || 'vnuchok-backups/').replace(/^\/+/, '') };
    this.base = base;
  }

  describe() {
    return `S3 ${this.base.host}/${this.opts.bucket}/${this.opts.prefix}`;
  }

  private async request(method: string, key: string | null, query: Record<string, string> = {}, body?: Buffer) {
    const basePath = this.base.pathname.replace(/\/+$/, '');
    const objectPath = key === null ? '' : `/${uriEncode(key, false)}`;
    const canonicalPath = `${basePath}/${uriEncode(this.opts.bucket)}${objectPath}` || '/';
    const payload = body ?? Buffer.alloc(0);
    const payloadHash = sha256(payload);
    const amzDate = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const headers: Record<string, string> = { 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
    if (body) headers['content-type'] = 'application/octet-stream';
    const { authorization } = signV4({
      method,
      host: this.base.host,
      path: canonicalPath,
      query,
      headers,
      payloadHash,
      region: this.opts.region,
      service: 's3',
      accessKeyId: this.opts.accessKeyId,
      secretAccessKey: this.opts.secretAccessKey,
      amzDate,
    });
    const qs = Object.keys(query)
      .sort()
      .map((k) => `${uriEncode(k)}=${uriEncode(query[k])}`)
      .join('&');
    const url = `${this.base.protocol}//${this.base.host}${canonicalPath}${qs ? `?${qs}` : ''}`;
    const res = await fetch(url, {
      method,
      headers: { ...headers, authorization },
      body: body ? new Uint8Array(body) : undefined,
    });
    if (!res.ok && !(method === 'DELETE' && res.status === 404)) {
      // The response body may contain request details; only the status is reported.
      throw new BackupError('s3_error', `S3 ${method} вернул HTTP ${res.status}`);
    }
    return res;
  }

  async put(name: string, data: Buffer) {
    checkName(name);
    await this.request('PUT', `${this.opts.prefix}${name}`, {}, data);
  }

  async get(name: string) {
    checkName(name);
    const res = await this.request('GET', `${this.opts.prefix}${name}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async list() {
    const out: BackupObject[] = [];
    let token: string | undefined;
    const parser = new XMLParser({ ignoreAttributes: true });
    for (let page = 0; page < 100; page++) {
      const query: Record<string, string> = { 'list-type': '2', prefix: this.opts.prefix || '' };
      if (token) query['continuation-token'] = token;
      const res = await this.request('GET', null, query);
      const xml = parser.parse(await res.text());
      const result = xml?.ListBucketResult || {};
      const contents = Array.isArray(result.Contents) ? result.Contents : result.Contents ? [result.Contents] : [];
      for (const c of contents) {
        const name = String(c.Key || '').slice((this.opts.prefix || '').length);
        if (NAME_RE.test(name)) out.push({ name, size: Number(c.Size) || 0, modified: Date.parse(c.LastModified) || 0 });
      }
      if (String(result.IsTruncated) === 'true' && result.NextContinuationToken) token = String(result.NextContinuationToken);
      else break;
    }
    return out;
  }

  async remove(name: string) {
    checkName(name);
    await this.request('DELETE', `${this.opts.prefix}${name}`);
  }
}
