/**
 * Release 1.1 · audit H10 and H6: guessing one account's password is capped no matter how many addresses the guesses
 * come from, and the address used for the per-address limits cannot be forged when the server is exposed directly.
 * Synthetic accounts only.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, expectStartupFailure, randomSecret, testName, type TestServer } from './harness.ts';
import { parseTrustProxyHops } from '../../server/proxyConfig.ts';
import { RateLimiter } from '../../server/rateLimiter.ts';

let behindProxy: TestServer; // TRUST_PROXY_HOPS default (1): X-Forwarded-For is the client address
let direct: TestServer; //      TRUST_PROXY_HOPS=0: X-Forwarded-For is ignored
before(async () => {
  behindProxy = await startServer({ sessionSecret: randomSecret() });
  direct = await startServer({ sessionSecret: randomSecret(), extraEnv: { TRUST_PROXY_HOPS: '0' } });
});
after(async () => {
  await behindProxy?.stop();
  await direct?.stop();
});

async function post(s: TestServer, path: string, body: unknown, fakeIp: string) {
  const r = await fetch(`${s.baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': fakeIp }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any, retryAfter: r.headers.get('retry-after') };
}
let ipCounter = 10;
const nextIp = () => `203.0.113.${(ipCounter++ % 250) + 1}`;

test('H10 (модульно): окно блокировки и сброс; настройка прокси разбирается строго', () => {
  const rl = new RateLimiter(1_000_000);
  const t0 = 1_000_000;
  for (let i = 0; i < 10; i++) rl.hit('k', 10, 900_000, t0 + i);
  assert.equal(rl.isBlocked('k', 10, t0 + 100), true);
  assert.equal(rl.isBlocked('k', 10, t0 + 900_001), false, 'окно истекло — блокировка снята');
  rl.hit('k', 10, 900_000, t0 + 1_000_000);
  rl.reset('k');
  assert.equal(rl.isBlocked('k', 10, t0 + 1_000_001), false);
  assert.equal(parseTrustProxyHops(undefined), 1);
  assert.equal(parseTrustProxyHops(''), 1);
  assert.equal(parseTrustProxyHops('0'), 0);
  assert.equal(parseTrustProxyHops('2'), 2);
  for (const bad of ['-1', 'yes', '1.5', '10', ' two ']) assert.throws(() => parseTrustProxyHops(bad), /TRUST_PROXY_HOPS/);
});

test('H10: пароль одного аккаунта нельзя подбирать, даже меняя адрес в каждой попытке', async () => {
  const name = testName('Тест Подбор');
  const reg = await post(behindProxy, '/api/auth/register', { username: name, password: 'right-pass-1' }, nextIp());
  assert.equal(reg.status, 200);
  const other = testName('Тест Другой');
  assert.equal((await post(behindProxy, '/api/auth/register', { username: other, password: 'other-pass-1' }, nextIp())).status, 200);

  for (let i = 0; i < 10; i++) {
    const r = await post(behindProxy, '/api/auth/login', { username: name, password: `wrong-${i}` }, nextIp());
    assert.equal(r.status, 401, `попытка ${i + 1} отклонена как неверный пароль`);
  }
  // The 11th attempt — even with the CORRECT password, even from a brand-new address — is refused.
  const locked = await post(behindProxy, '/api/auth/login', { username: name, password: 'right-pass-1' }, nextIp());
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error, 'account_temporarily_locked');
  assert.equal(locked.retryAfter, '900');
  assert.match(locked.body.message, /15 минут/);
  // The lock is about THIS account only.
  assert.equal((await post(behindProxy, '/api/auth/login', { username: other, password: 'other-pass-1' }, nextIp())).status, 200);
});

test('H10: верный вход сбрасывает счётчик неудач; неизвестное имя тоже считается (блокировка не выдаёт, есть ли аккаунт)', async () => {
  const name = testName('Тест Сброс');
  assert.equal((await post(behindProxy, '/api/auth/register', { username: name, password: 'reset-pass-1' }, nextIp())).status, 200);
  for (let i = 0; i < 9; i++) assert.equal((await post(behindProxy, '/api/auth/login', { username: name, password: 'nope' }, nextIp())).status, 401);
  assert.equal((await post(behindProxy, '/api/auth/login', { username: name, password: 'reset-pass-1' }, nextIp())).status, 200, '9 неудач — ещё не блокировка');
  for (let i = 0; i < 9; i++) assert.equal((await post(behindProxy, '/api/auth/login', { username: name, password: 'nope' }, nextIp())).status, 401, 'после успеха счёт начат заново');

  const ghost = testName('Тест Призрак');
  for (let i = 0; i < 10; i++) assert.equal((await post(behindProxy, '/api/auth/login', { username: ghost, password: 'x' }, nextIp())).status, 401);
  const r = await post(behindProxy, '/api/auth/login', { username: ghost, password: 'x' }, nextIp());
  assert.equal(r.status, 429, 'несуществующее имя блокируется так же, как существующее');
});

test('H6: за прокси (по умолчанию) адрес берётся из X-Forwarded-For; при TRUST_PROXY_HOPS=0 подделка заголовка не обходит лимит по адресу', async () => {
  // 20 attempts, each with a DIFFERENT forged address and a DIFFERENT (unknown) name, so only the per-address limit can fire.
  const run = async (s: TestServer) => {
    let limited = 0;
    for (let i = 0; i < 20; i++) {
      const r = await post(s, '/api/auth/login', { username: `Призрак ${randomSecret(4)}`, password: 'x' }, nextIp());
      if (r.status === 429) limited++;
    }
    return limited;
  };
  assert.equal(await run(behindProxy), 0, 'за прокси разные адреса — разные клиенты (поведение прежних версий)');
  const limited = await run(direct);
  assert.ok(limited >= 5, `при прямом доступе лимит по адресу действует, несмотря на подделку заголовка (ограничено: ${limited})`);
});

test('H6: неверное значение TRUST_PROXY_HOPS — отказ запуска с понятным сообщением', async () => {
  const out = await expectStartupFailure({ sessionSecret: randomSecret(), env: { TRUST_PROXY_HOPS: 'many' } });
  assert.match(out, /TRUST_PROXY_HOPS/);
});
