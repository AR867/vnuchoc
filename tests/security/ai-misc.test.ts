/**
 * Vinni AI 2.0 · smaller guarantees that do not belong to one module: address checks for the anti-scam scenario,
 * the context window, load protection, the admin status, and «no secrets in the browser's code».
 * Synthetic data only.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { urlSignals, scamHints } from '../../server/ai/services.ts';
import { normalizeHistory, buildContents, CONTEXT_MAX_TURNS, CONTEXT_TOTAL_CHARS } from '../../server/ai/context.ts';
import { UsageTracker } from '../../server/ai/usage.ts';
import { loadAiConfig } from '../../server/ai/config.ts';
import { startServer, randomSecret, api, register, testName, type TestServer } from './harness.ts';
import { startFakeGemini, type FakeGemini } from '../fixtures/fakeGemini.ts';

// ------------------------------------------------------------------ addresses in a suspicious message

test('адреса в подозрительном сообщении: подделки под известные сайты, сокращатели, цифры вместо имени, необычные символы', () => {
  const s = (u: string) => urlSignals(`Перейдите: ${u}`).join(' | ');
  assert.match(s('https://gosuslugi.ru.proverka-akkaunta.xyz/login'), /похож на адрес gosuslugi\.ru, но им не является/);
  assert.match(s('https://gosuslugi-ru.top/'), /похож на адрес gosuslugi\.ru/);
  assert.match(s('https://gosusluqi.ru/'), /похож на адрес gosuslugi\.ru/);
  assert.match(s('https://sberbank-online.example/'), /похож на адрес sberbank\.ru/);
  assert.match(s('https://bit.ly/3abcde'), /сокращённая ссылка скрывает настоящий адрес/);
  assert.match(s('http://185.12.34.56/pay'), /набор цифр/);
  assert.match(s('https://xn--80aswg.xn--p1ai/'), /необычные символы/);
  assert.match(s('http://example.org/'), /без защиты/);
  assert.match(s('https://user:pass@gosuslugi.ru.evil.example/'), /спрятаны имя и пароль/);
  assert.match(s('https://akciya-bonus-vyplata-pensiya.click/'), /необычное окончание|много дефисов/);
  // the official list is mentioned, but never as a guarantee about the message itself
  assert.match(s('https://www.gosuslugi.ru/help'), /входит в список официальных сайтов.*не подтверждает/);
  assert.match(s('https://esia.gosuslugi.ru/login'), /входит в список официальных сайтов/);
  assert.deepEqual(urlSignals('Без ссылок, просто текст.'), []);
  assert.ok(urlSignals(Array.from({ length: 20 }, (_, i) => `https://bit.ly/${i}`).join(' ')).length <= 5, 'не больше пяти адресов');
});

test('подсказка по мошенничеству собирает признаки по правилам и по адресам и не выдаёт их за вердикт', () => {
  const h = scamHints('Звонил сотрудник банка, просил назвать код из СМС и перейти по ссылке https://sberbank-secure.top/x');
  assert.match(h, /Предварительные признаки по правилам приложения \(это подсказка, а не вердикт/);
  assert.match(h, /Что видно по самим адресам.*ссылки не открывались/);
  assert.equal(scamHints('Привет, как дела?'), '', 'безобидный текст не получает ярлык «высокий риск»');
  assert.equal(scamHints('Погода сегодня хорошая'), '');
  assert.match(scamHints('Мне позвонили и сказали, что я выиграл приз'), /Предварительные признаки/);
});

// ------------------------------------------------------------------ context window

test('окно разговора: мусор отбрасывается, роли нормализуются, длинное укорачивается, начало всегда с вопроса человека', () => {
  const { turns, omitted } = normalizeHistory([null, 'x', 5, { role: 5, content: { a: 1 } }, { role: 'bot', content: 'ответ без вопроса' }, { role: 'user', content: 'вопрос' }, { role: 'assistant', content: 'ответ' }]);
  assert.deepEqual(turns.map((t) => t.role), ['user', 'model']);
  assert.ok(omitted >= 5);
  assert.deepEqual(normalizeHistory('строка'), { turns: [], omitted: 0 });
  const long = Array.from({ length: 100 }, (_, i) => ({ role: i % 2 ? 'model' : 'user', content: `ход ${i} ${'а'.repeat(3000)}` }));
  const w = normalizeHistory(long);
  assert.ok(w.turns.length <= CONTEXT_MAX_TURNS);
  assert.ok(w.turns.reduce((n, t) => n + t.text.length, 0) <= CONTEXT_TOTAL_CHARS);
  assert.equal(w.turns[0].role, 'user');
  assert.ok(w.turns.at(-1)!.text.startsWith('ход 99'), 'самые новые ходы сохранены');
  assert.ok(w.omitted > 50, 'сколько пропущено — известно, а не потеряно молча');
  const { contents } = buildContents({ history: [{ role: 'user', content: 'Как дела?' }], message: 'Как дела?' });
  assert.equal(contents.length, 1, 'дубликат вопроса из истории не задваивается');
  const merged = buildContents({ history: [{ role: 'user', content: 'а' }, { role: 'user', content: 'б' }], message: 'в' }).contents;
  assert.deepEqual(merged.map((c) => c.role), ['user'], 'подряд идущие реплики одной роли склеиваются');
});

// ------------------------------------------------------------------ usage accounting

test('учёт: токены и стоимость считаются по дням, лимиты на человека и на сервис, цена — только если задана', () => {
  const cfg = loadAiConfig({ GEMINI_API_KEY: 'k', AI_DAILY_TOKEN_BUDGET: '1000', AI_USER_DAILY_TOKEN_BUDGET: '400', AI_PRICE_INPUT_PER_MTOK: '0.5', AI_PRICE_OUTPUT_PER_MTOK: '2' } as any);
  const u = new UsageTracker(cfg);
  const day1 = Date.UTC(2026, 10, 10, 12);
  assert.equal(u.check('u:1', day1).ok, true);
  u.record('u:1', { input: 300, output: 100, searches: 1, tools: 2 }, day1);
  const r = u.check('u:1', day1);
  assert.deepEqual([r.ok, r.reason], [false, 'user_budget']);
  assert.equal(u.check('u:2', day1).ok, true, 'другому человеку доступно');
  u.record('u:2', { input: 500, output: 100, fallback: true }, day1);
  assert.deepEqual([u.check('u:3', day1).ok, u.check('u:3', day1).reason], [false, 'service_budget']);
  const snap = u.snapshot(day1);
  assert.equal(snap.requests, 2);
  assert.equal(snap.inputTokens, 800);
  assert.equal(snap.searches, 1);
  assert.equal(snap.fallbackCalls, 1);
  assert.ok(Math.abs(snap.estimatedCost! - (800 * 0.5 + 200 * 2) / 1_000_000) < 1e-12);
  assert.equal(u.check('u:1', day1 + 86_400_000).ok, true, 'новый день — новые лимиты');
  assert.equal(new UsageTracker(loadAiConfig({ GEMINI_API_KEY: 'k' } as any)).snapshot().estimatedCost, null, 'цена не задана — стоимость не выдумывается');
});

test('настройки: значения по умолчанию безопасны, мусор в переменных не ломает запуск, ключ не попадает в конфигурацию клиента', () => {
  const c = loadAiConfig({} as any);
  assert.equal(c.apiKey, null);
  assert.equal(c.primaryModel, 'gemini-3.8-flash');
  assert.equal(c.fallbackModel, 'gemini-3.1-flash-lite');
  assert.equal(c.webSearch, true);
  const bad = loadAiConfig({ AI_REQUEST_TIMEOUT_MS: 'abc', AI_RETRIES: '-5', AI_MAX_OUTPUT_TOKENS: '3', AI_MAX_TOOL_ROUNDS: '' } as any);
  assert.equal(bad.requestTimeoutMs, 45_000);
  assert.equal(bad.retries, 1);
  assert.equal(bad.maxOutputTokens, 1200);
  assert.equal(loadAiConfig({ AI_MODEL_FALLBACK: '' } as any).fallbackModel, null, 'пустая строка — запасной модели нет');
  assert.equal(loadAiConfig({ AI_MODEL_PRIMARY: 'x', AI_MODEL_FALLBACK: 'x' } as any).fallbackModel, null, 'та же модель вторым шагом не нужна');
  assert.equal(loadAiConfig({ AI_WEB_SEARCH: 'off' } as any).webSearch, false);
});

// ------------------------------------------------------------------ on a server

let fake: FakeGemini;
let srv: TestServer;
let small: TestServer;
before(async () => {
  fake = await startFakeGemini();
  const env = { GEMINI_API_KEY: 'test-key-AIza-not-real-0123456789', GEMINI_API_BASE_URL: fake.baseUrl, VNUCHOK_ALLOW_GEMINI_BASE_URL: '1', AI_RATE_LIMIT_PER_MINUTE: '1000', AI_RETRIES: '0' };
  srv = await startServer({ sessionSecret: randomSecret(), adminCode: 'админ-код-для-теста-ai-12345', extraEnv: env });
  small = await startServer({ sessionSecret: randomSecret(), extraEnv: { ...env, AI_MAX_CONCURRENT_TURNS: '2' } });
});
after(async () => {
  await srv?.stop();
  await small?.stop();
  await fake?.stop();
});
beforeEach(() => fake.reset());

async function sse(s: TestServer, message: string) {
  const res = await fetch(`${s.baseUrl}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) });
  const raw = await res.text();
  return raw.split('\n\n').map((b) => b.split('\n').find((l) => l.startsWith('data: '))).filter(Boolean).map((l) => JSON.parse(l!.slice(6))) as Array<{ type: string; [k: string]: any }>;
}

test('защита от наплыва: одновременных ответов не больше заданного; лишний запрос получает вежливый отказ, а опасная ситуация — всё равно ответ', async () => {
  fake.onRequest(() => ({ text: 'Медленный ответ.', delayMs: 1500 }));
  const slow = [sse(small, 'Расскажи про почту'), sse(small, 'Расскажи про банк')];
  await new Promise((r) => setTimeout(r, 400));
  const third = await sse(small, 'Расскажи про фото');
  const err = third.find((e) => e.type === 'error')!;
  assert.equal(err.code, 'rate_limited');
  assert.match(err.message, /много вопросов/);
  const emergency = await sse(small, 'Мне больно в груди и трудно дышать');
  assert.match(emergency.find((e) => e.type === 'final')!.answer, /103/);
  const done = await Promise.all(slow);
  assert.ok(done.every((ev) => ev.some((e) => e.type === 'final')), 'начатые ответы дошли до конца');
  const again = await sse(small, 'Теперь можно?');
  assert.ok(again.some((e) => e.type === 'final'), 'после освобождения места — снова отвечает');
});

test('статус платформы для администратора: считает запросы и токены, но не показывает ни ключ, ни модели, ни тексты', async () => {
  fake.enqueue({ text: 'Привет!', usage: { prompt: 111, output: 22 } });
  await sse(srv, 'Привет, Винни');
  const u = await register(srv, testName('Тест Админ'), 'Пароль-12345-тест');
  const claim = await api(srv, 'POST', '/api/suggestions/claim-admin', { code: 'админ-код-для-теста-ai-12345' }, u.token);
  assert.equal(claim.status, 200);
  const st = await api(srv, 'GET', '/api/admin/status', undefined, u.token);
  assert.equal(st.status, 200);
  const ai = st.body.metrics?.ai;
  assert.ok(ai, JSON.stringify(Object.keys(st.body.metrics ?? {})));
  assert.equal(ai.available, true);
  assert.ok(ai.usageToday.requests >= 1 && ai.usageToday.inputTokens >= 111);
  const text = JSON.stringify(st.body);
  assert.ok(!text.includes('AIza') && !/gemini-3/.test(text) && !text.includes('Привет, Винни'));
});

// ------------------------------------------------------------------ no secrets in the browser's code

test('в коде для браузера нет ключа, имён моделей и адресов провайдера', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const hits: string[] = [];
  const bad = /GEMINI_API_KEY|AIza[0-9A-Za-z_-]{10,}|gemini-3|generativelanguage\.googleapis|x-goog-api-key/;
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|js|html|css)$/.test(e.name) && !/\.test\.ts$/.test(e.name) && bad.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(root, p));
    }
  };
  walk(path.join(root, 'src'));
  const dist = path.join(root, 'dist', 'assets');
  if (fs.existsSync(dist)) walk(dist);
  assert.deepEqual(hits, []);
});
