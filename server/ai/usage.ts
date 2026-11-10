import type { AiConfig } from './config.ts';

/**
 * Token and cost accounting of the assistant. In memory, per day (UTC): enough to enforce budgets and to show an
 * operator what the assistant costs today. Counts only — never text. Restarting the server resets the day's counters
 * (documented limitation: the budget is per instance, like the other limiters).
 */
export interface UsageSnapshot {
  day: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCost: number | null;
  providerErrors: number;
  fallbackCalls: number;
  searches: number;
  toolCalls: number;
}

export class UsageTracker {
  private cfg: AiConfig;
  private day = '';
  private total = { requests: 0, input: 0, output: 0, errors: 0, fallbacks: 0, searches: 0, tools: 0 };
  private perKey = new Map<string, number>();
  constructor(cfg: AiConfig) {
    this.cfg = cfg;
  }
  private roll(now: number) {
    const d = new Date(now).toISOString().slice(0, 10);
    if (d !== this.day) {
      this.day = d;
      this.total = { requests: 0, input: 0, output: 0, errors: 0, fallbacks: 0, searches: 0, tools: 0 };
      this.perKey.clear();
    }
  }
  /** May this person (key = user id or address) and the service still spend tokens today? */
  check(key: string, now = Date.now()): { ok: boolean; reason?: 'service_budget' | 'user_budget' } {
    this.roll(now);
    if (this.cfg.dailyTokenBudget > 0 && this.total.input + this.total.output >= this.cfg.dailyTokenBudget) return { ok: false, reason: 'service_budget' };
    if (this.cfg.userDailyTokenBudget > 0 && (this.perKey.get(key) ?? 0) >= this.cfg.userDailyTokenBudget) return { ok: false, reason: 'user_budget' };
    return { ok: true };
  }
  record(key: string, u: { input: number; output: number; fallback?: boolean; searches?: number; tools?: number; error?: boolean }, now = Date.now()) {
    this.roll(now);
    this.total.requests++;
    this.total.input += u.input;
    this.total.output += u.output;
    if (u.error) this.total.errors++;
    if (u.fallback) this.total.fallbacks++;
    this.total.searches += u.searches ?? 0;
    this.total.tools += u.tools ?? 0;
    this.perKey.set(key, (this.perKey.get(key) ?? 0) + u.input + u.output);
  }
  snapshot(now = Date.now()): UsageSnapshot {
    this.roll(now);
    const { priceInputPerMtok: pi, priceOutputPerMtok: po } = this.cfg;
    return {
      day: this.day,
      requests: this.total.requests,
      inputTokens: this.total.input,
      outputTokens: this.total.output,
      estimatedCost: pi !== null && po !== null ? (this.total.input * pi + this.total.output * po) / 1_000_000 : null,
      providerErrors: this.total.errors,
      fallbackCalls: this.total.fallbacks,
      searches: this.total.searches,
      toolCalls: this.total.tools,
    };
  }
}
