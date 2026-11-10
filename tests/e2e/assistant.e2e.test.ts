/**
 * Vinni AI 2.0 · the assistant screen in a real browser (Chromium): start screen, streaming, stop/retry, real actions,
 * confirmations, memory with consent, history, documents, voice (browser speech API replaced by a controllable test
 * double — the screen's states are what is tested), lessons, settings, phone layout.
 * The model is a scripted endpoint; people and phrases are synthetic.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { startServer, randomSecret, testName, api, register, type TestServer } from '../security/harness.ts';
import { startFakeGemini, type FakeGemini } from '../fixtures/fakeGemini.ts';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const require_ = createRequire(import.meta.url);
function loadPlaywright(): any | null {
  try {
    return require_('playwright');
  } catch {
    /* fall through */
  }
  try {
    const root = execFileSync('npm', ['root', '-g'], { encoding: 'utf-8' }).trim();
    return require_(path.join(root, 'playwright'));
  } catch {
    return null;
  }
}
const pw = loadPlaywright();
const skip = !pw && 'Playwright не найден: сквозные тесты помощника пропущены';
const SWIFTSHADER = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const T = { timeout: 180_000 };

let fake: FakeGemini;
let server: TestServer;
let browser: any;
before(async () => {
  if (!pw) return;
  execFileSync('npx', ['vite', 'build'], { cwd: REPO_ROOT, stdio: 'pipe' });
  fake = await startFakeGemini();
  server = await startServer({
    sessionSecret: randomSecret(),
    extraEnv: { GEMINI_API_KEY: 'test-key-not-real', GEMINI_API_BASE_URL: fake.baseUrl, VNUCHOK_ALLOW_GEMINI_BASE_URL: '1', AI_RATE_LIMIT_PER_MINUTE: '1000', AI_RETRIES: '0', AI_DATA_KEY: 'cd'.repeat(32) },
  });
  browser = await pw.chromium.launch({ args: SWIFTSHADER });
});
after(async () => {
  await browser?.close();
  await server?.stop();
  await fake?.stop();
});
beforeEach(() => fake?.reset());

async function newPage(opts: Record<string, unknown> = {}, ...inits: Array<() => void>) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...opts });
  for (const init of inits) await ctx.addInitScript(init); // each one is serialised on its own, so it cannot use anything outside itself
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !/Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  page.on('pageerror', (e: unknown) => errors.push(`pageerror: ${String(e).slice(0, 200)}`));
  return { ctx, page, errors };
}
const open = async (page: any, q = 'chat') => page.goto(`${server.baseUrl}/?view=${q}`, { waitUntil: 'networkidle' });
const ask = async (page: any, text: string) => {
  await page.fill('#vinni-question-input', text);
  await page.getByRole('button', { name: /Отправить вопрос Винни/ }).click();
};
const nav = (page: any, name: string) => page.getByRole('navigation', { name: 'Разделы помощника' }).getByRole('button', { name });
/** wait until something becomes true (the model request may reach the test double a moment after the screen reacts) */
async function waitFor(cond: () => boolean, ms = 8000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('waitFor: условие не выполнилось');
    await new Promise((r) => setTimeout(r, 50));
  }
}
const noHScroll = (page: any) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function signedInPage() {
  const u = await register(server, testName('Тест Экран'), 'Пароль-12345-тест');
  const p = await newPage({});
  await p.page.addInitScript((t: string) => localStorage.setItem('vnuchok_auth_token', t), u.token);
  return { ...p, token: u.token, user: u.user };
}

test('стартовый экран: несколько понятных сценариев, а не десятки карточек; выбор сценария включает режим', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await open(page);
    const cards = page.getByRole('region', { name: 'С чего начать' }).getByRole('button');
    assert.equal(await cards.count(), 9);
    for (const name of ['Спросить о чём угодно', 'Помочь со смартфоном', 'Объяснить документ', 'Проверить подозрительное', 'Найти информацию', 'Учиться шаг за шагом', 'Составить текст', 'Помочь близкому', 'Объяснить сложное просто']) {
      await page.getByRole('button', { name: new RegExp(name) }).first().waitFor({ timeout: 3000 });
    }
    await page.getByRole('button', { name: /Проверить подозрительное/ }).click();
    await page.getByText('Режим: Проверка подозрительного').waitFor({ timeout: 3000 });
    fake.enqueue({ text: 'Это очень похоже на обман. Положите трубку.' });
    await ask(page, 'Звонят из банка и просят код из СМС');
    await page.getByText('Положите трубку.').first().waitFor({ timeout: 10_000 });
    assert.match(fake.requests[0].body.systemInstruction.parts[0].text, /ПРОВЕРКА НА МОШЕННИЧЕСТВО/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('поток: текст появляется по частям, «Остановить ответ» оставляет написанное и помечает ответ неполным', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fake.enqueue({ chunks: ['Первая часть. ', 'Вторая часть. ', 'Третья часть.'], chunkDelayMs: 2500 });
    await open(page);
    await ask(page, 'Расскажи длинно про почту');
    await page.getByRole('button', { name: 'Остановить ответ' }).waitFor({ timeout: 5000 });
    await page.getByText('Первая часть.').first().waitFor({ timeout: 8000 });
    await page.getByRole('button', { name: 'Остановить ответ' }).click();
    await page.getByText(/Ответ остановлен или оборвался/).first().waitFor({ timeout: 5000 });
    assert.ok((await page.getByText('Первая часть.').count()) > 0, 'написанное осталось');
    assert.equal(await page.getByRole('button', { name: 'Остановить ответ' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('пока ответ идёт потоком, ссылки в нём не нажимаются (сервер ещё не проверил их); после проверки становятся ссылками', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fake.enqueue({ chunks: ['Смотрите https://www.gosuslugi.ru/help ', 'и всё.'], chunkDelayMs: 2500 });
    await open(page);
    await ask(page, 'Где справка?');
    await page.getByText(/gosuslugi\.ru/).first().waitFor({ timeout: 8000 });
    assert.equal(await page.getByRole('button', { name: 'Остановить ответ' }).count(), 1, 'ответ ещё идёт');
    assert.equal(await page.locator('[data-msg-role="bot"] a[href*="gosuslugi"]').count(), 0, 'во время потока это не ссылка');
    await page.getByText('и всё.').first().waitFor({ timeout: 10_000 });
    await page.locator('[data-msg-role="bot"] a[href*="gosuslugi"]').first().waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('действия под ответом настоящие: «Объясни проще» задаёт новый вопрос с историей; копирование; переспросить', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    fake.enqueue({ text: 'Браузер — это программа для просмотра сайтов.' }, { text: 'Браузер — как окно в интернет.' });
    await open(page);
    await ask(page, 'Что такое браузер?');
    await page.getByText('программа для просмотра сайтов').first().waitFor({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Объясни проще' }).first().click();
    await page.getByText('как окно в интернет').first().waitFor({ timeout: 10_000 });
    const second = fake.requests.at(-1)!.body.contents;
    assert.match(JSON.stringify(second), /Что такое браузер/);
    assert.match(JSON.stringify(second), /программа для просмотра сайтов/, 'в истории — первый ответ');
    assert.match(second.at(-1).parts.at(-1).text, /Объясни проще/);
    await page.getByRole('button', { name: 'Копировать' }).last().click();
    await page.getByRole('button', { name: 'Скопировано' }).waitFor({ timeout: 3000 });
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /как окно в интернет/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('Винни показывает кнопки, которые открывают раздел и инструкцию; ссылки и источники — с настоящим адресом', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fake.onRequest((q) => {
      if (q.isSearch) return { text: 'Выплата будет 10 декабря.', grounding: { sources: [{ uri: 'https://example.gov.ru/n/1', title: 'example.gov.ru' }] } };
      const answered = JSON.stringify(q.body.contents).includes('functionResponse');
      if (answered) return { text: 'Нажмите кнопку ниже. Подробности: [Госуслуги](https://example.gov.ru/n/1) и [официальный сайт](https://evil.example/login)' };
      return { functionCalls: [{ name: 'open_section', args: { section: 'phones' } }, { name: 'search_web', args: { query: 'выплата декабрь' } }] };
    });
    await open(page);
    await ask(page, 'Покажи полезные телефоны и узнай про выплату');
    const btn = page.getByRole('button', { name: /Открыть: Полезные телефоны/ });
    await btn.waitFor({ timeout: 10_000 });
    await page.getByText('Источники в интернете').waitFor({ timeout: 5000 });
    await page.getByRole('link', { name: /example\.gov\.ru/ }).first().waitFor();
    // the words of a link never hide where it goes: the real address is shown next to them
    await page.getByRole('link', { name: /Госуслуги \(example\.gov\.ru\)/ }).waitFor({ timeout: 3000 });
    // an address the assistant had no right to give is removed by the server before the answer is shown
    assert.equal(await page.getByRole('link', { name: /evil\.example/ }).count(), 0);
    await page.getByText(/ссылку проверить не удалось/).first().waitFor({ timeout: 3000 });
    await btn.click();
    await page.waitForFunction(() => location.search.includes('view=phones'), null, { timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('карточка подтверждения: пока не нажали «Подтвердить», ничего не сохранено; после — запись в «Мои записи»', { ...T, skip }, async () => {
  const s = await signedInPage();
  try {
    fake.enqueue({ functionCalls: [{ name: 'save_note', args: { title: 'Рецепт блинов', text: 'Молоко, яйца, мука.' } }] }, { text: 'Я подготовил заметку — подтвердите кнопкой.' });
    await open(s.page);
    await ask(s.page, 'Сохрани рецепт блинов в заметки');
    await s.page.getByText(/Винни предлагает: Сохранить заметку «Рецепт блинов»/).waitFor({ timeout: 10_000 });
    assert.equal((await api(server, 'GET', '/api/ai/profile', undefined, s.token)).body.notes.length, 0);
    await s.page.getByRole('button', { name: 'Подтвердить' }).click();
    await s.page.getByText(/Заметка «Рецепт блинов» сохранена/).waitFor({ timeout: 5000 });
    assert.equal((await api(server, 'GET', '/api/ai/profile', undefined, s.token)).body.notes.length, 1);
    await nav(s.page, 'Мои записи').click();
    await s.page.getByRole('tab', { name: /Заметки \(1\)/ }).click();
    await s.page.getByText('Молоко, яйца, мука.').waitFor({ timeout: 5000 });
    assert.deepEqual(s.errors, []);
  } finally {
    await s.ctx.close();
  }
});

test('память: без согласия не включается; с согласием запись видна, исправляется, удаляется; ответ модели видит её только пока память включена', { ...T, skip }, async () => {
  const s = await signedInPage();
  try {
    await open(s.page);
    await nav(s.page, 'Память').click();
    await s.page.getByRole('heading', { name: /Что Винни помнит/ }).count();
    const enable = s.page.getByRole('button', { name: 'Включить личную память' });
    assert.equal(await enable.isDisabled(), true, 'без отметки согласия кнопка не работает');
    await s.page.getByLabel('Я прочитал(а) и согласен(на)').check();
    await enable.click();
    await s.page.getByText(/Память включена/).waitFor({ timeout: 5000 });
    await s.page.getByLabel('Добавить запись').fill('Внука зовут Миша');
    await s.page.getByRole('button', { name: 'Запомнить', exact: true }).click();
    await s.page.getByText('Внука зовут Миша').waitFor({ timeout: 5000 });
    // sensitive input is refused with an explanation
    await s.page.getByLabel('Добавить запись').fill('мой пароль 12345');
    await s.page.getByRole('button', { name: 'Запомнить', exact: true }).click();
    await s.page.getByRole('alert').filter({ hasText: /не запоминаю/ }).waitFor({ timeout: 5000 });
    // used in an answer, and the answer says what it relied on
    fake.enqueue({ text: 'Позвоните Мише по видео.' });
    await s.page.getByRole('button', { name: 'Назад к разговору' }).click();
    await ask(s.page, 'Кому мне позвонить по видео?');
    await s.page.getByText('Позвоните Мише по видео.').first().waitFor({ timeout: 10_000 });
    assert.match(fake.requests[0].body.systemInstruction.parts[0].text, /Внука зовут Миша/);
    await s.page.getByText(/Учтена ваша память \(1\)/).waitFor({ timeout: 3000 });
    // forget it
    await nav(s.page, 'Память').click();
    await s.page.getByRole('button', { name: 'Забыть', exact: true }).click();
    await s.page.getByText(/Пока ничего/).waitFor({ timeout: 5000 });
    assert.equal((await api(server, 'GET', '/api/ai/profile', undefined, s.token)).body.memory.items.length, 0);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.ctx.close();
  }
});

test('история: разговор сохраняется, находится поиском, переименовывается, скачивается и удаляется', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fake.enqueue({ text: 'Фото отправляют через кнопку со скрепкой.' });
    await open(page);
    await ask(page, 'Как отправить фотографию внучке?');
    await page.getByText('кнопку со скрепкой').first().waitFor({ timeout: 10_000 });
    await nav(page, 'История').click();
    await page.getByText('Как отправить фотографию внучке?').first().waitFor({ timeout: 5000 });
    await page.getByLabel('Поиск по разговорам').fill('скрепк');
    await page.getByText('Как отправить фотографию внучке?').first().waitFor();
    await page.getByLabel('Поиск по разговорам').fill('ничегонетакого');
    await page.getByText(/Ничего не найдено/).waitFor();
    await page.getByLabel('Поиск по разговорам').fill('');
    await page.getByRole('button', { name: 'Переименовать' }).first().click();
    await page.getByLabel('Новое название').fill('Фото внучке');
    await page.getByRole('button', { name: 'Сохранить' }).click();
    await page.getByText('Фото внучке').first().waitFor();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Скачать', exact: true }).first().click();
    const file = await dl;
    const text = fs.readFileSync(await file.path(), 'utf8');
    assert.match(text, /Вы: Как отправить фотографию внучке\?/);
    assert.match(text, /Винни: Фото отправляют/);
    await page.getByRole('button', { name: 'Продолжить' }).first().click();
    await page.getByText('кнопку со скрепкой').first().waitFor();
    await nav(page, 'История').click();
    await page.getByRole('button', { name: 'Удалить', exact: true }).first().click();
    await page.getByRole('button', { name: 'Да, удалить' }).click();
    await page.getByText(/Сохранённых разговоров пока нет/).waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('документ: файл читается сервером, виден как вложение, уходит модели как чужие данные; снимок без согласия не отправляется', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vnuchok-e2e-doc-'));
  try {
    fake.enqueue({ text: 'Нужно оплатить 1 500 рублей до 15 декабря 2026 года.' });
    await open(page);
    // the file is passed as bytes: a Cyrillic file name is part of what is tested, and does not depend on the locale of the machine
    await page.setInputFiles('[data-testid="assistant-file-input"]', { name: 'письмо.txt', mimeType: 'text/plain', buffer: Buffer.from('Уважаемый клиент! Оплатите 1 500 рублей до 15 декабря 2026 года.') });
    await page.getByText('письмо.txt').first().waitFor({ timeout: 8000 });
    await ask(page, 'Что от меня требуется?');
    await page.getByText('Нужно оплатить 1 500 рублей').first().waitFor({ timeout: 10_000 });
    assert.match(JSON.stringify(fake.requests[0].body.contents), /untrusted_document label=\\"письмо.txt\\"/);
    assert.match(fake.requests[0].body.systemInstruction.parts[0].text, /РАБОТА С ДОКУМЕНТОМ/);
    await page.getByRole('button', { name: /Убрать документ письмо.txt/ }).click();
    assert.equal(await page.getByText('письмо.txt').count() > 0, true, 'в самом сообщении имя остаётся');

    // a photo needs the person's agreement first
await page.setInputFiles('[data-testid="assistant-file-input"]', { name: 'экран.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
    await page.getByText(/Я согласен\(на\) на разовый разбор этого снимка/).waitFor({ timeout: 5000 });
    await page.fill('#vinni-question-input', 'Что на экране?');
    assert.equal(await page.getByRole('button', { name: /Отправить вопрос Винни/ }).isDisabled(), true);
    await page.getByLabel(/Я согласен\(на\) на разовый разбор/).check();
    assert.equal(await page.getByRole('button', { name: /Отправить вопрос Винни/ }).isDisabled(), false);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------- voice

function speechDouble() {
  // A controllable stand-in for the browser's speech recognition: the test decides when it "opens", what it "hears" and how it fails.
  (window as any).__speech = { instances: [] as any[] };
  class FakeRecognition {
    lang = '';
    continuous = false;
    interimResults = false;
    onstart: any = null;
    onresult: any = null;
    onerror: any = null;
    onend: any = null;
    constructor() {
      (window as any).__speech.instances.push(this);
    }
    start() {
      (window as any).__speech.started = ((window as any).__speech.started || 0) + 1;
    }
    stop() {
      this.onend?.();
    }
    abort() {
      (window as any).__speech.aborted = true;
      this.onend?.();
    }
  }
  (window as any).webkitSpeechRecognition = FakeRecognition;
  (window as any).SpeechRecognition = FakeRecognition;
}

test('голос: «слушаю» показывается только когда браузер открыл микрофон; согласие перед первым включением; текст попадает в поле; «Отмена» ничего не отправляет', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage({}, speechDouble);
  try {
    await open(page);
    await page.getByRole('button', { name: /Сказать вопрос голосом/ }).click();
    await page.getByText('Как работает голосовой ввод').waitFor({ timeout: 3000 });
    assert.equal(await page.evaluate(() => (window as any).__speech.started || 0), 0, 'без согласия микрофон не включается');
    await page.getByRole('button', { name: 'Включить микрофон' }).click();
    await page.getByText(/Включаю микрофон/).waitFor({ timeout: 3000 });
    assert.equal(await page.getByText(/Микрофон включён — говорите/).count(), 0, 'пока браузер не сообщил об открытии — «слушаю» нет');
    await page.evaluate(() => (window as any).__speech.instances.at(-1).onstart());
    await page.getByText(/Микрофон включён — говорите/).waitFor({ timeout: 3000 });
    await page.evaluate(() => (window as any).__speech.instances.at(-1).onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'как включить вай-фай' }], { isFinal: true })] }));
    await page.waitForFunction(() => (document.getElementById('vinni-question-input') as HTMLTextAreaElement).value.includes('как включить вай-фай'));
    assert.equal(fake.requests.length, 0, 'распознанное не отправляется само (кроме голосового режима)');

    // cancel: nothing is recognised and nothing sent
    await page.getByRole('button', { name: /Сказать вопрос голосом/ }).click();
    await page.evaluate(() => (window as any).__speech.instances.at(-1).onstart());
    await page.getByRole('button', { name: 'Отмена', exact: true }).click();
    assert.equal(await page.evaluate(() => (window as any).__speech.aborted), true);
    assert.equal(await page.getByText(/Микрофон включён — говорите/).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('голос: отказ в доступе к микрофону, «ничего не услышал» и браузер без распознавания — свои понятные сообщения; микрофон можно совсем отключить', { ...T, skip }, async () => {
  const a = await newPage({}, speechDouble);
  try {
    await a.page.addInitScript(() => localStorage.setItem('vnuchok_voice_note_seen_v1', '1'));
    await open(a.page);
    await a.page.getByRole('button', { name: /Сказать вопрос голосом/ }).click();
    await a.page.evaluate(() => (window as any).__speech.instances.at(-1).onerror({ error: 'not-allowed' }));
    await a.page.getByRole('alert').filter({ hasText: /Доступ к микрофону запрещён/ }).waitFor({ timeout: 3000 });
    await a.page.getByRole('button', { name: /Сказать вопрос голосом/ }).click();
    await a.page.evaluate(() => {
      const r = (window as any).__speech.instances.at(-1);
      r.onstart();
      r.onend();
    });
    await a.page.getByRole('alert').filter({ hasText: /Я ничего не услышал/ }).waitFor({ timeout: 3000 });
    // switch the microphone off completely
    await nav(a.page, 'Настройки').click();
    await a.page.getByLabel(/Показывать кнопку «Сказать голосом»/).uncheck();
    await a.page.getByRole('button', { name: 'Назад к разговору' }).click();
    assert.equal(await a.page.getByRole('button', { name: /Сказать вопрос голосом/ }).count(), 0);
  } finally {
    await a.ctx.close();
  }
  const b = await newPage({}, () => {
    delete (window as any).SpeechRecognition;
    delete (window as any).webkitSpeechRecognition;
  });
  try {
    await open(b.page);
    await b.page.getByText(/В этом браузере нет распознавания речи/).waitFor({ timeout: 3000 });
    assert.equal(await b.page.getByRole('button', { name: /Сказать вопрос голосом/ }).count(), 0, 'кнопки-пустышки нет');
    await b.page.fill('#vinni-question-input', 'пишу текстом');
    assert.equal(await b.page.getByRole('button', { name: /Отправить вопрос Винни/ }).isEnabled(), true);
  } finally {
    await b.ctx.close();
  }
});

test('голосовой режим: распознанное отправляется само, ответ приходит коротким и озвучивается; в подсказке модели — просьба писать для слуха', { ...T, skip }, async () => {
  const speechAndVoices = () => {
    (window as any).__spoken = [];
    const synth: any = {
      speak: (u: any) => {
        (window as any).__spoken.push(u.text);
        u.onstart?.();
        setTimeout(() => u.onend?.(), 20);
      },
      cancel: () => {},
      getVoices: () => [{ lang: 'ru-RU' }],
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    (window as any).SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
    };
    localStorage.setItem('vnuchok_voice_note_seen_v1', '1');
  };
  const { ctx, page, errors } = await newPage({}, speechDouble, speechAndVoices);
  try {
    fake.enqueue({ text: 'Откройте **Настройки** и нажмите Wi‑Fi. Подробнее на https://www.gosuslugi.ru/help' });
    await open(page);
    await nav(page, 'Настройки').click();
    await page.getByLabel('Голосовой режим').check();
    await page.getByRole('button', { name: 'Назад к разговору' }).click();
    await page.getByRole('button', { name: /Сказать вопрос голосом/ }).click();
    await page.evaluate(() => (window as any).__speech.instances.at(-1).onstart());
    await page.evaluate(() => (window as any).__speech.instances.at(-1).onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'как включить вай-фай' }], { isFinal: true })] }));
    await page.getByText(/Откройте/).first().waitFor({ timeout: 10_000 });
    assert.match(fake.requests[0].body.systemInstruction.parts[0].text, /ГОЛОСОВОЙ РЕЖИМ/);
    await page.waitForFunction(() => (window as any).__spoken.length > 0, null, { timeout: 5000 });
    const spoken: string = await page.evaluate(() => (window as any).__spoken[0]);
    assert.ok(!spoken.includes('**') && !spoken.includes('https://'), `для слуха разметка и адреса убраны: ${spoken}`);
    assert.match(spoken, /сайт gosuslugi\.ru/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ---------------------------------------------------------------------------------------------- lessons, settings, phone

test('урок: идёт по одному шагу; шаг засчитывается только после «Готово»; прогресс сохраняется и виден в списке', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fake.onRequest(() => ({ text: 'Шаг понятен. Скажите «Готово», когда выполните.' }));
    await open(page);
    await nav(page, 'Уроки').click();
    const first = page.getByRole('region', { name: 'Уроки с Винни' }).getByRole('button', { name: 'Начать урок' }).first();
    await first.waitFor({ timeout: 8000 });
    await first.click();
    const banner = page.getByRole('region', { name: 'Урок' });
    await banner.getByText(/шаг 1 из/).waitFor({ timeout: 8000 });
    await waitFor(() => fake.requests.length >= 1);
    assert.match(fake.requests[0].body.systemInstruction.parts[0].text, /Сейчас человек на шаге 1 из/);
    assert.equal(await page.evaluate(() => localStorage.getItem('vnuchok_lessons_local_v1')), null, 'пока «Готово» не нажато — прогресса нет');
    await banner.getByRole('button', { name: 'Готово, дальше' }).click();
    await banner.getByText(/шаг 2 из/).waitFor({ timeout: 8000 });
    await waitFor(() => fake.requests.length >= 2);
    assert.deepEqual(Object.values(JSON.parse((await page.evaluate(() => localStorage.getItem('vnuchok_lessons_local_v1'))) as string))[0], [0]);
    assert.match(fake.requests.at(-1)!.body.systemInstruction.parts[0].text, /Сейчас человек на шаге 2 из/);
    await banner.getByRole('button', { name: 'Не получилось' }).click();
    await page.waitForFunction(() => document.body.innerText.includes('Не получилось. Объясни этот шаг по-другому'), null, { timeout: 8000 });
    await banner.getByRole('button', { name: 'Закончить урок' }).click();
    await nav(page, 'Уроки').click();
    await page.getByText(/пройдено 1 из/).first().waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('настройки: стиль ответа и поиск в интернете сохраняются после перезагрузки и доходят до модели; прежние настройки приложения не затронуты', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    await open(page);
    const deviceBefore = await page.evaluate(() => localStorage.getItem('vnuchok_app_settings_v2'));
    await nav(page, 'Настройки').click();
    await page.getByLabel(/^Кратко/).check();
    await page.getByLabel('Искать в интернете').uncheck();
    await page.reload({ waitUntil: 'networkidle' });
    await nav(page, 'Настройки').click();
    assert.equal(await page.getByLabel(/^Кратко/).isChecked(), true);
    assert.equal(await page.getByLabel('Искать в интернете').isChecked(), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('vnuchok_app_settings_v2')), deviceBefore, 'настройки приложения не менялись');
    fake.enqueue({ text: 'Коротко.' });
    await page.getByRole('button', { name: 'Назад к разговору' }).click();
    await ask(page, 'Какой сегодня курс доллара?');
    await page.getByText('Коротко.').first().waitFor({ timeout: 10_000 });
    const sys = fake.requests[0].body.systemInstruction.parts[0].text as string;
    assert.match(sys, /Поиск в интернете сейчас недоступен/);
    assert.match(sys, /КРАТКИЙ ОТВЕТ/);
    // text size is the app's own setting and is changed here too
    await nav(page, 'Настройки').click();
    await page.getByRole('button', { name: 'Крупный', exact: true }).click();
    assert.match((await page.evaluate(() => localStorage.getItem('vnuchok_app_settings_v2'))) || '', /"fontSize":"large"/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

for (const vp of [{ name: 'узкий телефон', width: 360, height: 740 }, { name: 'телефон', width: 390, height: 844 }]) {
  test(`телефон (${vp.name} ${vp.width}×${vp.height}): нет горизонтальной прокрутки, поле ввода и кнопки доступны, панели открываются`, { ...T, skip }, async () => {
    const { ctx, page, errors } = await newPage({ viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true });
    try {
      await open(page);
      assert.equal(await noHScroll(page), true, 'старт');
      const send = await page.getByRole('button', { name: /Отправить вопрос Винни/ }).boundingBox();
      assert.ok(send && send.x >= 0 && send.x + send.width <= vp.width + 1, 'кнопка отправки целиком на экране');
      for (const name of ['История', 'Уроки', 'Память', 'Мои записи', 'Настройки']) {
        await nav(page, name).click();
        assert.equal(await noHScroll(page), true, `панель «${name}»`);
        await page.getByRole('button', { name: 'Назад к разговору' }).click();
      }
      fake.enqueue({ text: 'Длинный ответ. '.repeat(60) + 'https://www.example-very-long-address.ru/a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q/r/s/t/u/v/w' });
      await ask(page, 'Расскажи подробно');
      await page.getByText('Длинный ответ.').first().waitFor({ timeout: 10_000 });
      assert.equal(await noHScroll(page), true, 'после длинного ответа с длинной ссылкой');
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });
}

test('чужой текст из интернета и документов не становится разметкой страницы: теги показываются как текст', { ...T, skip }, async () => {
  const { ctx, page, errors } = await newPage();
  try {
    fake.enqueue({ text: 'Вот ответ <img src=x onerror=alert(1)> и <script>window.__pwned=1</script> [нажмите](javascript:alert(1))' });
    await open(page);
    await ask(page, 'Покажи пример');
    await page.getByText(/Вот ответ/).first().waitFor({ timeout: 10_000 });
    assert.equal(await page.evaluate(() => (window as any).__pwned), undefined);
    assert.equal(await page.locator('[data-msg-role="bot"] img[src="x"]').count(), 0);
    assert.equal(await page.locator('[data-msg-role="bot"] a[href^="javascript"]').count(), 0);
    assert.match(await page.locator('[data-msg-role="bot"]').last().innerText(), /<img src=x onerror=alert\(1\)>/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});
