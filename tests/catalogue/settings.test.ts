/**
 * Release 1.1 · P0 №8: no switch without an effect. Every setting the person can change is READ by something outside the
 * settings screen itself — otherwise the switch would look like it does something and do nothing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) files(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(full);
  }
  return out;
}

test('настройки: у каждой настройки есть потребитель вне экрана настроек', () => {
  const ctx = fs.readFileSync(path.join(ROOT, 'src/context/SettingsContext.tsx'), 'utf-8');
  const block = ctx.split('const DEFAULT_SETTINGS')[1].split('};')[0];
  const keys = [...block.matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 15, `найдено настроек: ${keys.length}`);
  const sources = files(path.join(ROOT, 'src'))
    .filter((f) => !/SettingsContext\.tsx$|SettingsView\.tsx$|types[\\/]index\.ts$/.test(f))
    .map((f) => fs.readFileSync(f, 'utf-8'));
  const unused = keys.filter((k) => !sources.some((s) => new RegExp(`\\b${k}\\b`).test(s)));
  assert.deepEqual(unused, [], 'настройки без потребителя — переключатель ничего не делает');
});

test('настройки: каждый вызов updateSettings на экране настроек использует существующую настройку', () => {
  const ctx = fs.readFileSync(path.join(ROOT, 'src/context/SettingsContext.tsx'), 'utf-8');
  const keys = new Set([...ctx.split('const DEFAULT_SETTINGS')[1].split('};')[0].matchAll(/^\s+(\w+):/gm)].map((m) => m[1]));
  const view = fs.readFileSync(path.join(ROOT, 'src/components/views/SettingsView.tsx'), 'utf-8');
  const used = new Set<string>();
  for (const m of view.matchAll(/updateSettings\(\{([^}]*)\}\)/g)) for (const k of m[1].matchAll(/(?:^|,)\s*(\w+)\s*:/g)) used.add(k[1]); // property names only, not the `?:` of a ternary
  assert.ok(used.size >= 8, `переключателей на экране: ${used.size}`);
  const unknown = [...used].filter((k) => !keys.has(k) && k !== 'notificationSettings');
  assert.deepEqual(unknown, [], 'экран настроек меняет несуществующие настройки');
});

test('вход: экран показывает понятное сообщение о временной блокировке, а не «проверьте данные»', () => {
  const view = fs.readFileSync(path.join(ROOT, 'src/components/views/AuthView.tsx'), 'utf-8');
  const api = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf-8');
  assert.ok(api.includes("error: 'account_temporarily_locked'"), 'сервер отдаёт этот код');
  const branch = view.slice(view.indexOf("res.error === 'account_temporarily_locked'"), view.indexOf("res.error === 'account_temporarily_locked'") + 400);
  assert.match(branch, /rate_limited/);
  assert.match(branch, /15 минут/);
});

test('политика конфиденциальности (страница и экран) говорит правду об удалении: подтверждение паролем, что удаляется, что остаётся', () => {
  const page = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf-8');
  const screen = fs.readFileSync(path.join(ROOT, 'src/components/views/PrivacyView.tsx'), 'utf-8');
  for (const [name, text] of [['страница /privacy', page], ['экран «Конфиденциальность»', screen]] as const) {
    assert.match(text, /подтвердите удаление паролем/, `${name}: подтверждение паролем`);
    assert.match(text, /двухфакторн/, `${name}: 2FA`);
    assert.match(text, /личные обращения в поддержку/, `${name}: обращения`);
    assert.match(text, /необратимый «отпечаток»/, `${name}: что остаётся`);
    assert.match(text, /резервные копии/, `${name}: резервные копии`);
    assert.match(text, /применяется к ней заново|применяется заново/, `${name}: восстановление применяет удаление`);
    assert.ok(!/удаляются с сервера мгновенно/.test(text), `${name}: нет обещания «мгновенно», которое неверно для копий`);
  }
});
