import test from 'node:test';
import assert from 'node:assert/strict';
import { AiBudgetLimiter } from './geminiChat.ts';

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

