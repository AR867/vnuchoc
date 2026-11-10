/**
 * Smoke test of a RUNNING server. For staging / local runs with SYNTHETIC data only.
 *
 *   npm run smoke -- --base=http://127.0.0.1:3000
 *   npm run smoke -- --base=https://staging.example.ru --staging
 *
 * It creates one throw-away account named «Тест Smoke …», uses it and DELETES it again. Because it writes data it
 * REFUSES to run against anything that is not localhost unless --staging says «this is not production».
 * Prints one line per check and exits 1 on the first failed check. No personal data is printed.
 */
import crypto from 'crypto';

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const base = (arg('base') || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(base);

export interface Check {
  name: string;
  run: () => Promise<string | void>;
}

async function main() {
  if (!isLocal && !process.argv.includes('--staging')) {
    console.error('Отказ: смоук-проверка создаёт и удаляет тестовый аккаунт. Для не-локального адреса добавьте --staging (ЭТО НЕ production).');
    process.exit(2);
  }
  const name = `Тест Smoke ${crypto.randomBytes(3).toString('hex')}`;
  const password = `smoke-${crypto.randomBytes(8).toString('hex')}`;
  let token = '';
  const get = (p: string, init: RequestInit = {}) => fetch(`${base}${p}`, init);
  const json = (method: string, p: string, body?: unknown, auth = false) =>
    fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const expect = (cond: unknown, msg: string) => {
    if (!cond) throw new Error(msg);
  };

  const checks: Check[] = [
    { name: 'livez отвечает', run: async () => expect((await get('/livez')).status === 200, 'livez ≠ 200') },
    { name: 'readyz готов принимать трафик', run: async () => expect((await get('/readyz')).status === 200, 'readyz ≠ 200 (хранилище недоступно?)') },
    { name: 'health не раскрывает устройство установки', run: async () => { const t = await (await get('/api/health')).text(); expect(!/memory|aiBudget|primaryDomain|storageBackend/i.test(t), 'health раскрывает внутренности'); } },
    { name: 'главная страница открывается', run: async () => { const r = await get('/'); expect(r.status === 200 && (await r.text()).includes('<div id="root">'), 'нет приложения на /'); } },
    { name: 'assetlinks.json — корректный JSON без заглушек', run: async () => { const j: any = await (await get('/.well-known/assetlinks.json')).json(); expect(Array.isArray(j), 'не список'); expect(!JSON.stringify(j).includes('00:00:00:00'), 'нулевой отпечаток'); } },
    { name: 'новости: честный ответ (список или сообщение об ошибке)', run: async () => { const j: any = await (await get('/api/news')).json(); expect(Array.isArray(j.items), 'нет списка'); if (j.items.length === 0) expect(typeof j.message === 'string' && j.message.length > 5, 'пусто и без сообщения'); return `новостей: ${j.items.length}, статус: ${j.status}`; } },
    { name: 'помощник: опасная ситуация → 112/103 без модели', run: async () => { const j: any = await (await json('POST', '/api/chat', { message: 'у меня болит в груди и тяжело дышать' })).json(); expect(j.source === 'safety' && /112/.test(j.answer) && /103/.test(j.answer), 'нет экстренного ответа'); } },
    { name: 'регистрация тестового аккаунта', run: async () => { const r = await json('POST', '/api/auth/register', { username: name, password }); expect(r.status === 200, `регистрация ${r.status}`); const j: any = await r.json(); token = j.token; expect(token, 'нет токена'); } },
    { name: 'вход под тестовым аккаунтом виден в /api/auth/me', run: async () => { const j: any = await (await json('GET', '/api/auth/me', undefined, true)).json(); expect(j.user?.username === name, 'аккаунт не найден'); } },
    { name: 'удаление тестового аккаунта (через журнал, если он настроен)', run: async () => { const r = await json('DELETE', '/api/auth/account', { password }, true); expect(r.status === 200, `удаление ${r.status} — аккаунт ${name} остался, удалите вручную`); } },
    { name: 'после удаления вход невозможен', run: async () => { const r = await json('POST', '/api/auth/login', { username: name, password }); expect(r.status !== 200, 'удалённый аккаунт вошёл'); } },
  ];
  for (const c of checks) {
    try {
      const note = await c.run();
      console.info(`✓ ${c.name}${note ? ` — ${note}` : ''}`);
    } catch (err: any) {
      console.error(`✗ ${c.name}: ${err?.message || err}`);
      process.exit(1);
    }
  }
  console.info(`Смоук-проверка пройдена (${checks.length} шагов): ${base}`);
}

main().catch((err) => {
  console.error(`Ошибка: ${err?.message || err}`);
  process.exit(1);
});
