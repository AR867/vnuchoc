/**
 * Request and daily-call limits of the assistant, per person or address and for the whole service.
 * (Conversation building and provider calls live in server/ai/.)
 */
export interface AiBudgetConfig {
  rateLimitPerMinute: number;
  dailyLimitPerIp: number;
  dailyGlobalBudget: number;
  maxOutputTokens: number;
}

export interface AiAllowanceResult {
  allowed: boolean;
  useCloud: boolean;
  reason?: 'rate_limited' | 'ip_daily_cap' | 'global_daily_cap';
  remainingGlobalToday: number;
  remainingIpToday: number;
}

/**
 * Controls AI request rates and daily cloud token/call budgets per IP and globally.
 */
export class AiBudgetLimiter {
  private config: AiBudgetConfig;
  private minuteWindows = new Map<string, { count: number; resetAt: number }>();
  private ipDailyCounts = new Map<string, number>();
  private globalDailyCount = 0;
  private currentDayKey: string;

  constructor(config?: Partial<AiBudgetConfig>) {
    this.config = {
      rateLimitPerMinute: Math.max(1, config?.rateLimitPerMinute ?? 30),
      dailyLimitPerIp: Math.max(1, config?.dailyLimitPerIp ?? 150),
      dailyGlobalBudget: Math.max(1, config?.dailyGlobalBudget ?? 2000),
      maxOutputTokens: Math.max(128, config?.maxOutputTokens ?? 1200),
    };
    this.currentDayKey = new Date().toISOString().slice(0, 10);
  }

  private rotateDayIfNeeded(now = new Date()) {
    const dayKey = now.toISOString().slice(0, 10);
    if (dayKey !== this.currentDayKey) {
      this.currentDayKey = dayKey;
      this.ipDailyCounts.clear();
      this.globalDailyCount = 0;
    }
  }

  public checkRequest(ip: string, nowMs = Date.now()): AiAllowanceResult {
    this.rotateDayIfNeeded(new Date(nowMs));

    // 1. Per-minute rate limit check
    const minuteEntry = this.minuteWindows.get(ip);
    if (!minuteEntry || nowMs > minuteEntry.resetAt) {
      this.minuteWindows.set(ip, { count: 1, resetAt: nowMs + 60_000 });
    } else {
      minuteEntry.count += 1;
      if (minuteEntry.count > this.config.rateLimitPerMinute) {
        return {
          allowed: false,
          useCloud: false,
          reason: 'rate_limited',
          remainingGlobalToday: Math.max(0, this.config.dailyGlobalBudget - this.globalDailyCount),
          remainingIpToday: Math.max(0, this.config.dailyLimitPerIp - (this.ipDailyCounts.get(ip) || 0)),
        };
      }
    }

    // 2. Daily global budget check
    const ipUsed = this.ipDailyCounts.get(ip) || 0;
    if (this.globalDailyCount >= this.config.dailyGlobalBudget) {
      return {
        allowed: true,
        useCloud: false,
        reason: 'global_daily_cap',
        remainingGlobalToday: 0,
        remainingIpToday: Math.max(0, this.config.dailyLimitPerIp - ipUsed),
      };
    }

    // 3. Daily per-IP budget check
    if (ipUsed >= this.config.dailyLimitPerIp) {
      return {
        allowed: true,
        useCloud: false,
        reason: 'ip_daily_cap',
        remainingGlobalToday: Math.max(0, this.config.dailyGlobalBudget - this.globalDailyCount),
        remainingIpToday: 0,
      };
    }

    return {
      allowed: true,
      useCloud: true,
      remainingGlobalToday: Math.max(0, this.config.dailyGlobalBudget - this.globalDailyCount),
      remainingIpToday: Math.max(0, this.config.dailyLimitPerIp - ipUsed),
    };
  }

  public recordCloudCall(ip: string, nowMs = Date.now()): void {
    this.rotateDayIfNeeded(new Date(nowMs));
    this.globalDailyCount += 1;
    this.ipDailyCounts.set(ip, (this.ipDailyCounts.get(ip) || 0) + 1);
  }

  public getStats(nowMs = Date.now()) {
    this.rotateDayIfNeeded(new Date(nowMs));
    return {
      day: this.currentDayKey,
      globalDailyUsed: this.globalDailyCount,
      dailyGlobalBudget: this.config.dailyGlobalBudget,
      dailyLimitPerIp: this.config.dailyLimitPerIp,
      rateLimitPerMinute: this.config.rateLimitPerMinute,
      maxOutputTokens: this.config.maxOutputTokens,
    };
  }
}
