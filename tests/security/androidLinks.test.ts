/**
 * Release 1.1 · audit B-04: the Android / iOS link files and the TWA manifest never name an app that does not exist.
 * No placeholder fingerprint, no «TEAMID», no foreign preview host. Synthetic values only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildAssetLinks, buildAasa, normalizeFingerprint, sanitizeAssetLinks } from '../../server/androidLinks.ts';
import { startServer, randomSecret, type TestServer } from './harness.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const realFingerprint = () =>
  [...crypto.randomBytes(32)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');
const zeros = Array(32).fill('00').join(':');

test('B-04: отпечаток ключа — только настоящий: нули, одинаковые байты, чужой формат и мусор отвергаются', () => {
  assert.equal(normalizeFingerprint(zeros), null);
  assert.equal(normalizeFingerprint(Array(32).fill('FF').join(':')), null);
  assert.equal(normalizeFingerprint(Array(32).fill('aa').join(':')), null);
  assert.equal(normalizeFingerprint('AA:BB'), null);
  assert.equal(normalizeFingerprint(Array(31).fill('1A').join(':') + ':ZZ'), null);
  assert.equal(normalizeFingerprint(undefined), null);
  assert.equal(normalizeFingerprint(42), null);
  const fp = realFingerprint();
  assert.equal(normalizeFingerprint(fp.toLowerCase()), fp, 'нормализуется к верхнему регистру');
});

test('B-04: без настроенных отпечатков assetlinks пуст — даже если в репозиторий вернётся заглушка', () => {
  assert.deepEqual(buildAssetLinks({}), []);
  const placeholder = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'ru.vnuchok.app', sha256_cert_fingerprints: [zeros] } }];
  assert.deepEqual(buildAssetLinks({}, placeholder), [], 'нулевой отпечаток не отдаётся никогда');
  assert.deepEqual(sanitizeAssetLinks('not an array'), []);
  assert.deepEqual(sanitizeAssetLinks([{ target: { namespace: 'web', package_name: 'ru.vnuchok.app', sha256_cert_fingerprints: [realFingerprint()] } }]), [], 'чужое пространство имён');
  assert.deepEqual(sanitizeAssetLinks([{ target: { namespace: 'android_app', package_name: 'Bad Package!', sha256_cert_fingerprints: [realFingerprint()] } }]), [], 'неверное имя пакета');
});

test('B-04: настоящий отпечаток из окружения попадает в файл, смешанный с заглушкой — остаётся только настоящий', () => {
  const fp = realFingerprint();
  const out = buildAssetLinks({ ANDROID_APP_SHA256_FINGERPRINTS: `${zeros}, ${fp.toLowerCase()} ${fp}` });
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].target.sha256_cert_fingerprints, [fp], 'без нулей и без дублей');
  assert.equal(out[0].target.package_name, 'ru.vnuchok.app');
  const custom = buildAssetLinks({ ANDROID_APP_PACKAGE: 'ru.example.app', ANDROID_APP_SHA256_FINGERPRINTS: fp });
  assert.equal(custom[0].target.package_name, 'ru.example.app');
  assert.deepEqual(buildAssetLinks({ ANDROID_APP_PACKAGE: 'bad package', ANDROID_APP_SHA256_FINGERPRINTS: fp }), [], 'неверный пакет — пустой ответ, а не молчаливая подмена');
  const fromFile = buildAssetLinks({}, [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'ru.vnuchok.app', sha256_cert_fingerprints: [zeros, fp] } }]);
  assert.deepEqual(fromFile[0].target.sha256_cert_fingerprints, [fp]);
});

test('B-04: AASA без настоящего идентификатора приложения пуст (нет «TEAMID»)', () => {
  const empty = { applinks: { apps: [], details: [] }, webcredentials: { apps: [] } };
  assert.deepEqual(buildAasa({}), empty);
  assert.deepEqual(buildAasa({ IOS_APP_ID: 'TEAMID.ru.vnuchok.app' }), empty);
  assert.deepEqual(buildAasa({ IOS_APP_ID: 'bad id' }), empty);
  const ok = buildAasa({ IOS_APP_ID: 'ABCDE12345.ru.vnuchok.app' });
  assert.deepEqual(ok.applinks.details[0].appIDs, ['ABCDE12345.ru.vnuchok.app']);
  assert.deepEqual(ok.webcredentials.apps, ['ABCDE12345.ru.vnuchok.app']);
});

test('B-04: в репозитории нет заглушек — ни нулевого отпечатка, ни TEAMID, ни чужого адреса превью', () => {
  const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), 'utf-8');
  assert.deepEqual(JSON.parse(read('public', '.well-known', 'assetlinks.json')), []);
  assert.ok(!/TEAMID/.test(read('public', '.well-known', 'apple-app-site-association')));
  assert.ok(!/00:00:00:00/.test(read('server.ts')) && !/TEAMID/.test(read('server.ts')));
  assert.equal(fs.existsSync(path.join(ROOT, 'twa-manifest.json')), false, 'готовый twa-manifest.json создаётся скриптом для настоящего адреса и не хранится');
  const template = read('android', 'twa-manifest.template.json');
  assert.ok(!/run\.app|ais-pre-|localhost/.test(template), 'в шаблоне нет чужого адреса');
  assert.ok(template.includes('__PRODUCTION_HOST__'));
  assert.equal(JSON.parse(template).packageId, 'ru.vnuchok.app');
});

// ---------------------------- the served routes ----------------------------

let bare: TestServer;
let configured: TestServer;
const fp = realFingerprint();
before(async () => {
  bare = await startServer({ sessionSecret: randomSecret() });
  configured = await startServer({ sessionSecret: randomSecret(), extraEnv: { ANDROID_APP_SHA256_FINGERPRINTS: fp, IOS_APP_ID: 'ABCDE12345.ru.vnuchok.app' } });
});
after(async () => {
  await bare?.stop();
  await configured?.stop();
});

test('B-04: сервер без настроек отдаёт пустые списки (JSON), а с настройками — настоящие', async () => {
  const a = await fetch(`${bare.baseUrl}/.well-known/assetlinks.json`);
  assert.equal(a.status, 200);
  assert.match(a.headers.get('content-type') || '', /application\/json/);
  assert.deepEqual(await a.json(), []);
  const i = await fetch(`${bare.baseUrl}/.well-known/apple-app-site-association`);
  assert.deepEqual(await i.json(), { applinks: { apps: [], details: [] }, webcredentials: { apps: [] } });
  const i2 = await fetch(`${bare.baseUrl}/apple-app-site-association`);
  assert.equal(i2.status, 200);

  const c = (await (await fetch(`${configured.baseUrl}/.well-known/assetlinks.json`)).json()) as any[];
  assert.deepEqual(c[0].target.sha256_cert_fingerprints, [fp]);
  const cc = (await (await fetch(`${configured.baseUrl}/.well-known/apple-app-site-association`)).json()) as any;
  assert.deepEqual(cc.applinks.details[0].appIDs, ['ABCDE12345.ru.vnuchok.app']);
});

// ---------------------------- TWA manifest generator ----------------------------

function twa(args: string[]) {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/android-twa.ts', ...args], { cwd: ROOT, encoding: 'utf-8', env: { ...process.env, ANDROID_APP_SHA256_FINGERPRINTS: '' } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test('B-04: генератор TWA отказывается от временных и чужих адресов и не делает вид, что всё готово', () => {
  for (const bad of ['', 'ais-pre-abc-123.europe-west1.run.app', 'my-app.run.app', 'localhost', 'https://app.example.ru', 'app.example.ru/x', '192.168.0.1', 'example.com', 'x.test']) {
    // --out is a throw-away directory: even a broken validator can never write into the repository.
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-twa-bad-'));
    const r = twa([...(bad === '' ? [] : [`--host=${bad}`]), `--out=${scratch}`]);
    assert.equal(r.code, 1, `должен отказать для «${bad}»: ${r.out.slice(0, 120)}`);
  }
});

test('B-04: генератор TWA для настоящего адреса подставляет его везде и честно перечисляет, чего не хватает', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-twa-'));
  const r = twa(['--host=Vnuchok-Test.ru', `--out=${out}`]);
  assert.equal(r.code, 0, r.out);
  const manifest = fs.readFileSync(path.join(out, 'twa-manifest.json'), 'utf-8');
  assert.ok(!manifest.includes('__PRODUCTION_HOST__') && !/run\.app|ais-pre-/.test(manifest));
  const m = JSON.parse(manifest);
  assert.equal(m.host, 'vnuchok-test.ru');
  assert.equal(m.webManifestUrl, 'https://vnuchok-test.ru/manifest.webmanifest');
  const report = JSON.parse(r.out);
  assert.equal(report.readyToPublish, false);
  const missing = report.stillMissing.join(' | ');
  assert.match(missing, /keystore/);
  assert.match(missing, /ANDROID_APP_SHA256_FINGERPRINTS/);
  assert.match(missing, /Google Play/);
  assert.equal(fs.existsSync(path.join(ROOT, 'twa-manifest.json')), false, 'в репозиторий ничего не записано');
});
