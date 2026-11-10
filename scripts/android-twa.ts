/**
 * Generates twa-manifest.json (Bubblewrap) from android/twa-manifest.template.json for a REAL production host and
 * says plainly what is still missing before the Android app can be published. It never creates keys.
 *
 *   npm run android:twa -- --host=app.example.ru --keystore=/secure/path/android.keystore --alias=vnuchok-key [--out=dir]
 *
 * Refused on purpose: a host that is a temporary preview (AI Studio / *.run.app / localhost / an IP), a URL instead of a
 * host name, a missing host. The previous manifest pointed at someone else's preview address — a TWA built from it would
 * open a stranger's page inside the app.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

export function validateProductionHost(host: string | undefined): string {
  const h = String(host || '').trim().toLowerCase();
  if (!h) throw new Error('Укажите настоящий домен сервиса: --host=app.example.ru');
  if (/[/:@\s?#]/.test(h)) throw new Error('--host — это имя домена без https:// и пути.');
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(h)) throw new Error('--host не похож на доменное имя.');
  if (/(^|\.)run\.app$/.test(h) || h.startsWith('ais-') || /(^|\.)(localhost|local|internal|invalid|test|example)$/.test(h) || /^example\./.test(h)) {
    throw new Error('Это временный или тестовый адрес. TWA нужно собирать на постоянный домен сервиса.');
  }
  return h;
}

export function renderManifest(template: string, host: string, keystore: string, alias: string): string {
  return template.replaceAll('__PRODUCTION_HOST__', host).replaceAll('__KEYSTORE_PATH__', keystore).replaceAll('__KEY_ALIAS__', alias);
}

function main() {
  const host = validateProductionHost(arg('host'));
  const keystore = arg('keystore') || '';
  const alias = arg('alias') || '';
  const template = fs.readFileSync(path.join(root, 'android', 'twa-manifest.template.json'), 'utf-8');
  const out = path.resolve(arg('out') || root);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'twa-manifest.json'), renderManifest(template, host, keystore || '__KEYSTORE_PATH__', alias || '__KEY_ALIAS__'));
  const missing: string[] = [];
  if (!keystore || !fs.existsSync(keystore)) missing.push('файл ключа подписи (keystore) — создаёт и хранит владелец, в репозиторий не кладётся');
  if (!alias) missing.push('псевдоним ключа (--alias)');
  if (!process.env.ANDROID_APP_SHA256_FINGERPRINTS) missing.push('ANDROID_APP_SHA256_FINGERPRINTS — SHA-256 отпечаток сертификата из Play Console (App Signing); без него /.well-known/assetlinks.json пуст и приложение откроется с адресной строкой');
  missing.push('аккаунт разработчика Google Play и решение владельца о публикации (публикация мной не выполняется)');
  console.info(JSON.stringify({ written: path.join(out, 'twa-manifest.json'), host, readyToPublish: false, stillMissing: missing }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err: any) {
    console.error(`Ошибка: ${err?.message || err}`);
    process.exit(1);
  }
}
