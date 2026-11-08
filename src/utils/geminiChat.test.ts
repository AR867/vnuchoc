import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeminiContents, classifyGeminiError, AiBudgetLimiter } from './geminiChat.ts';

test('buildGeminiContents creates single turn for lone question', () => {
  const contents = buildGeminiContents('Как отправить фото в WhatsApp?');
  assert.equal(contents.length, 1);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts[0].text, 'Как отправить фото в WhatsApp?');
});

test('buildGeminiContents discards leading model turn and alternates turns', () => {
  const rawHistory = [
    { role: 'assistant', content: 'Здравствуйте! Я Винни.' },
    { role: 'user', content: 'Привет' },
    { role: 'assistant', content: 'Чем могу помочь?' },
  ];
  const contents = buildGeminiContents('Как настроить шрифт?', rawHistory);

  // First turn must be user
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts[0].text, 'Привет');
  assert.equal(contents[1].role, 'model');
  assert.equal(contents[1].parts[0].text, 'Чем могу помочь?');
  assert.equal(contents[2].role, 'user');
  assert.equal(contents[2].parts[0].text, 'Как настроить шрифт?');
});

test('buildGeminiContents prevents duplicating the latest question if already present in history', () => {
  const rawHistory = [
    { role: 'user', content: 'Как зайти на Госуслуги?' },
  ];
  const contents = buildGeminiContents('Как зайти на Госуслуги?', rawHistory);
  assert.equal(contents.length, 1);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts[0].text, 'Как зайти на Госуслуги?');
});

test('buildGeminiContents combines consecutive turns with same role', () => {
  const rawHistory = [
    { role: 'user', content: 'Вопрос один' },
    { role: 'user', content: 'И еще дополнение' },
  ];
  const contents = buildGeminiContents('И финал', rawHistory);
  assert.equal(contents.length, 1);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts.length, 3);
});

test('classifyGeminiError maps quota error properly', () => {
  const res = classifyGeminiError(new Error('Resource has been exhausted (e.g. check quota)'));
  assert.equal(res.status, 429);
  assert.equal(res.code, 'quota_exceeded');
  assert.match(res.userMessage, /квота/i);
});

test('classifyGeminiError maps missing API key properly without exposing secrets', () => {
  const res = classifyGeminiError({ status: 401, message: 'API_KEY_INVALID' });
  assert.equal(res.status, 503);
  assert.equal(res.code, 'ai_not_configured');
  assert.doesNotMatch(res.userMessage, /API_KEY_INVALID/);
  assert.match(res.userMessage, /настроен/i);
});

test('classifyGeminiError maps network failure properly', () => {
  const res = classifyGeminiError(new Error('fetch failed'));
  assert.equal(res.status, 503);
  assert.equal(res.code, 'connection_problem');
  assert.match(res.userMessage, /соединение/i);
});

test('classifyGeminiError maps timeout properly', () => {
  const res = classifyGeminiError(new Error('Request timed out after 30000ms'));
  assert.equal(res.status, 504);
  assert.equal(res.code, 'timeout');
  assert.match(res.userMessage, /ожидания/i);
});

test('buildGeminiContents attaches screenshot inlineData for screen explanation', () => {
  const contents = buildGeminiContents(
    'Объясни, что на этом скриншоте?',
    [],
    { mimeType: 'image/png', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA' }
  );
  assert.equal(contents.length, 1);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts.length, 2);
  assert.equal(contents[0].parts[0].inlineData?.mimeType, 'image/png');
  assert.equal(contents[0].parts[0].inlineData?.data, 'iVBORw0KGgoAAAANSUhEUgAAAAUA');
  assert.equal(contents[0].parts[1].text, 'Объясни, что на этом скриншоте?');
});

test('AiBudgetLimiter enforces per-minute rate limit, per-IP daily cap, and global daily budget', () => {
  const limiter = new AiBudgetLimiter({
    rateLimitPerMinute: 2,
    dailyLimitPerIp: 2,
    dailyGlobalBudget: 3,
    maxOutputTokens: 1000,
  });

  const now = Date.parse('2026-10-19T10:00:00Z');
  // 1st call from IP1
  const r1 = limiter.checkRequest('1.1.1.1', now);
  assert.equal(r1.allowed, true);
  assert.equal(r1.useCloud, true);
  limiter.recordCloudCall('1.1.1.1', now);

  // 2nd call from IP1
  const r2 = limiter.checkRequest('1.1.1.1', now + 1000);
  assert.equal(r2.allowed, true);
  assert.equal(r2.useCloud, true);
  limiter.recordCloudCall('1.1.1.1', now + 1000);

  // 3rd call within same minute from IP1 -> rate_limited
  const r3 = limiter.checkRequest('1.1.1.1', now + 2000);
  assert.equal(r3.allowed, false);
  assert.equal(r3.reason, 'rate_limited');

  // Next minute from IP1 -> allowed, but useCloud=false due to ip_daily_cap
  const r4 = limiter.checkRequest('1.1.1.1', now + 65_000);
  assert.equal(r4.allowed, true);
  assert.equal(r4.useCloud, false);
  assert.equal(r4.reason, 'ip_daily_cap');

  // Call from IP2 -> uses the 3rd global slot
  const r5 = limiter.checkRequest('2.2.2.2', now + 65_000);
  assert.equal(r5.allowed, true);
  assert.equal(r5.useCloud, true);
  limiter.recordCloudCall('2.2.2.2', now + 65_000);

  // Next call from IP2 -> hits global_daily_cap
  const r6 = limiter.checkRequest('2.2.2.2', now + 66_000);
  assert.equal(r6.allowed, true);
  assert.equal(r6.useCloud, false);
  assert.equal(r6.reason, 'global_daily_cap');
});

