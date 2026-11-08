/**
 * Unit tests: row mapping, database configuration, AWS SigV4 signing and the S3 backup destination.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { canonicalUser, canonicalJson, rowToUser, userToParams } from '../../server/storage/rowMapping.ts';
import { buildPoolConfig, maskDatabaseUrl, resolveSchemaName } from '../../server/storage/pgConfig.ts';
import { S3Destination, signV4, uriEncode } from '../../server/backup/destinations.ts';

test('учётная запись переживает преобразование в строку таблицы и обратно без потерь', () => {
  const u: any = {
    id: 'usr_1790000000000_0a1b2c3d',
    username: 'Тест Ёлкин',
    passwordHash: 'ab'.repeat(64),
    salt: 'cd'.repeat(16),
    createdAt: 1790000000000,
    favorites: ['a', 'b'],
    twoFactorEnabled: true,
    twoFactorSecret: 'JBSWY3DPEHPK3PXP',
    twoFactorBackupCodes: ['111111'],
    isAdmin: false,
    recoveredAt: 1790000000500,
    recoveryMethod: 'sealed_token',
    settings: { fontSize: 'large' },
    reminders: [{ id: 'r1' }],
    futureField: { x: 1 },
  };
  const p = userToParams(u);
  assert.equal(p[2], 'тест елкин', 'normalised name (case, ё→е)');
  const row: any = {
    id: p[0], username: p[1], username_normalized: p[2], password_hash: p[3], salt: p[4], created_at: p[5],
    two_factor_enabled: p[6], two_factor_secret: p[7], two_factor_pending_secret: p[8],
    two_factor_backup_codes: JSON.parse(p[9] as string), two_factor_pending_backup_codes: null,
    is_admin: p[11], admin_granted_at: p[12], recovered_at: p[13], recovery_method: p[14], profile: JSON.parse(p[15] as string),
  };
  assert.equal(canonicalJson(rowToUser(row)), canonicalJson(u));
  assert.equal(canonicalUser(rowToUser(row)), canonicalUser(u));
});

test('настройки подключения: SSL с проверкой сертификата для внешних хостов, пароль не выводится', () => {
  const remote = buildPoolConfig({ DATABASE_URL: 'postgres://app:secret-pw@db.example.supabase.co:5432/postgres?sslmode=require' } as any);
  assert.deepEqual(Object.keys(remote.ssl as object), ['ca']);
  assert.ok(!String(remote.connectionString).includes('sslmode'));
  const local = buildPoolConfig({ DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/db' } as any);
  assert.equal(local.ssl, false);
  assert.throws(() => buildPoolConfig({ DATABASE_URL: 'postgres://u:p@h/db', DATABASE_SSL: 'require' } as any), /verify-full \| disable/);
  assert.throws(() => buildPoolConfig({ DATABASE_URL: 'mysql://u:p@h/db' } as any), /неверный формат/);
  assert.equal(maskDatabaseUrl('postgres://app:secret-pw@db.example.com:6543/postgres'), 'postgres://app:***@db.example.com:6543/postgres');
  assert.equal(resolveSchemaName({} as any), 'vnuchok');
  assert.throws(() => resolveSchemaName({ VNUCHOK_DB_SCHEMA: 'x; drop table' } as any));
});

test('AWS SigV4: официальные тест-векторы', () => {
  // aws-sig-v4-test-suite «get-vanilla»
  const a = signV4({
    method: 'GET',
    host: 'example.amazonaws.com',
    path: '/',
    query: {},
    headers: { 'x-amz-date': '20150830T123600Z' },
    payloadHash: crypto.createHash('sha256').update('').digest('hex'),
    region: 'us-east-1',
    service: 'service',
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
    amzDate: '20150830T123600Z',
  });
  assert.equal(a.signature, '5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31');
  // Amazon S3 documentation example «GET Object»
  const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
  const b = signV4({
    method: 'GET',
    host: 'examplebucket.s3.amazonaws.com',
    path: '/test.txt',
    query: {},
    headers: { range: 'bytes=0-9', 'x-amz-content-sha256': empty, 'x-amz-date': '20130524T000000Z' },
    payloadHash: empty,
    region: 'us-east-1',
    service: 's3',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    amzDate: '20130524T000000Z',
  });
  assert.equal(b.signature, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  assert.equal(uriEncode('a b/ё', false), 'a%20b/%D1%91');
});

test('S3-хранилище копий: запись, чтение, список и удаление с подписанными запросами', async () => {
  const objects = new Map<string, Buffer>();
  const creds = { accessKeyId: 'TESTKEY', secretAccessKey: crypto.randomBytes(20).toString('hex'), region: 'ru-central1' };
  let rejected = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url || '/', 'http://x');
      // Server-side signature check with the canonical request rebuilt from what was received.
      const query: Record<string, string> = {};
      url.searchParams.forEach((v, k) => (query[k] = v));
      const signedNames = /SignedHeaders=([^,]+)/.exec(String(req.headers.authorization))?.[1].split(';') || [];
      const headers: Record<string, string> = {};
      for (const h of signedNames) if (h !== 'host') headers[h] = String(req.headers[h]);
      const payloadHash = crypto.createHash('sha256').update(body).digest('hex');
      const expected = signV4({
        method: req.method || 'GET',
        host: String(req.headers.host),
        path: url.pathname,
        query,
        headers,
        payloadHash,
        region: creds.region,
        service: 's3',
        accessKeyId: creds.accessKeyId,
        secretAccessKey: creds.secretAccessKey,
        amzDate: String(req.headers['x-amz-date']),
      });
      if (req.headers.authorization !== expected.authorization || req.headers['x-amz-content-sha256'] !== payloadHash) {
        rejected++;
        res.writeHead(403).end();
        return;
      }
      const key = decodeURIComponent(url.pathname.replace(/^\/vnuchok-bucket\/?/, ''));
      if (req.method === 'PUT') {
        objects.set(key, body);
        res.writeHead(200).end();
      } else if (req.method === 'GET' && key) {
        const o = objects.get(key);
        if (!o) res.writeHead(404).end();
        else res.writeHead(200).end(o);
      } else if (req.method === 'GET') {
        const prefix = query.prefix || '';
        const items = [...objects.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.length}</Size><LastModified>2026-11-08T00:00:00.000Z</LastModified></Contents>`)
          .join('');
        res.writeHead(200, { 'content-type': 'application/xml' }).end(`<?xml version="1.0"?><ListBucketResult>${items}<IsTruncated>false</IsTruncated></ListBucketResult>`);
      } else if (req.method === 'DELETE') {
        objects.delete(key);
        res.writeHead(204).end();
      } else {
        res.writeHead(405).end();
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as any).port;
  try {
    const dest = new S3Destination({ endpoint: `http://127.0.0.1:${port}`, bucket: 'vnuchok-bucket', ...creds });
    const data = crypto.randomBytes(5000);
    await dest.put('vnuchok-backup-20261108T000000Z-abcdef.vnbk', data);
    assert.ok(objects.has('vnuchok-backups/vnuchok-backup-20261108T000000Z-abcdef.vnbk'));
    assert.deepEqual(await dest.get('vnuchok-backup-20261108T000000Z-abcdef.vnbk'), data);
    const list = await dest.list();
    assert.deepEqual(list.map((o) => o.name), ['vnuchok-backup-20261108T000000Z-abcdef.vnbk']);
    await dest.remove('vnuchok-backup-20261108T000000Z-abcdef.vnbk');
    assert.equal(objects.size, 0);
    assert.equal(rejected, 0);
    // Wrong credentials are refused by the server and reported without details.
    const bad = new S3Destination({ endpoint: `http://127.0.0.1:${port}`, bucket: 'vnuchok-bucket', ...creds, secretAccessKey: 'wrong' });
    await assert.rejects(bad.put('x.vnbk', data), /HTTP 403/);
    assert.throws(() => new S3Destination({ endpoint: 'http://storage.example.com', bucket: 'b', ...creds }), /https/);
  } finally {
    server.close();
  }
});
