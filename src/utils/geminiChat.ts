export interface ChatTurnInput {
  role: string;
  content: string;
}

export interface GeminiImageAttachment {
  mimeType: string;
  data: string;
}

export interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface ClassifiedError {
  status: number;
  code: string;
  userMessage: string;
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

/**
 * Builds and normalizes contents array for Gemini API generateContent.
 * Supports optional screenshot/image attachment for "Покажи, что у тебя на экране".
 */
export function buildGeminiContents(
  userMessage: string,
  rawHistory?: ChatTurnInput[],
  imageAttachment?: GeminiImageAttachment | null
): GeminiContent[] {
  const trimmedLatest = userMessage.trim();
  const normalizedTurns: GeminiContent[] = [];

  if (Array.isArray(rawHistory)) {
    for (const item of rawHistory) {
      if (!item || typeof item.content !== 'string') continue;
      const text = item.content.trim();
      if (!text) continue;

      const role: 'user' | 'model' =
        item.role === 'user' ? 'user' : 'model';

      normalizedTurns.push({
        role,
        parts: [{ text }],
      });
    }
  }

  // Remove leading model turns (Gemini requires the conversation to start with 'user')
  while (normalizedTurns.length > 0 && normalizedTurns[0].role !== 'user') {
    normalizedTurns.shift();
  }

  // If the last item in normalizedTurns is already the user's latest question, remove it to avoid duplication
  if (
    normalizedTurns.length > 0 &&
    normalizedTurns[normalizedTurns.length - 1].role === 'user' &&
    normalizedTurns[normalizedTurns.length - 1].parts[0]?.text === trimmedLatest
  ) {
    normalizedTurns.pop();
  }

  const latestParts: GeminiPart[] = [];

  if (
    imageAttachment &&
    typeof imageAttachment.data === 'string' &&
    imageAttachment.data.trim().length > 0
  ) {
    const cleanMime = ALLOWED_IMAGE_MIMES.has(imageAttachment.mimeType)
      ? imageAttachment.mimeType
      : 'image/png';
    const cleanBase64 = imageAttachment.data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
    if (cleanBase64) {
      latestParts.push({
        inlineData: {
          mimeType: cleanMime,
          data: cleanBase64,
        },
      });
    }
  }

  latestParts.push({ text: trimmedLatest });

  // Append the current user prompt as the final turn
  normalizedTurns.push({
    role: 'user',
    parts: latestParts,
  });

  // Consolidate consecutive turns with the same role to enforce strict alternation
  const alternating: GeminiContent[] = [];
  for (const turn of normalizedTurns) {
    if (alternating.length === 0) {
      alternating.push({
        role: turn.role,
        parts: [...turn.parts],
      });
    } else {
      const last = alternating[alternating.length - 1];
      if (last.role === turn.role) {
        last.parts.push(...turn.parts);
      } else {
        alternating.push({
          role: turn.role,
          parts: [...turn.parts],
        });
      }
    }
  }

  // Keep at most the last 12 alternating turns to bound input token cost
  if (alternating.length > 12) {
    const sliced = alternating.slice(alternating.length - 12);
    if (sliced[0]?.role !== 'user') {
      sliced.shift();
    }
    return sliced;
  }

  return alternating;
}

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

/**
 * Classifies Gemini API / network errors into distinct status codes and user-friendly Russian messages.
 * Does NOT expose API keys or internal stack traces to the client.
 */
export function classifyGeminiError(err: any): ClassifiedError {
  if (!err) {
    return {
      status: 500,
      code: 'server_error',
      userMessage: 'Временная ошибка сервера. Пожалуйста, попробуйте еще раз чуть позже.',
    };
  }

  const msg = String(err?.message || err?.statusText || err || '').toLowerCase();
  const statusNum = Number(err?.status || err?.statusCode || 0);

  // Missing or unconfigured AI API key
  if (
    msg.includes('api_key_missing') ||
    msg.includes('api key not found') ||
    msg.includes('unauthenticated') ||
    msg.includes('invalid api key') ||
    statusNum === 401
  ) {
    return {
      status: 503,
      code: 'ai_not_configured',
      userMessage: 'Сервис ИИ-помощника пока не настроен. Пожалуйста, обратитесь к администратору или настройте ключ в параметрах.',
    };
  }

  // Rate limit / Quota exceeded
  if (
    statusNum === 429 ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests')
  ) {
    return {
      status: 429,
      code: 'quota_exceeded',
      userMessage: 'Превышена доступная квота запросов к ИИ-помощнику. Пожалуйста, подождите одну минуту и спросите снова.',
    };
  }

  // Network connection failure
  if (
    msg.includes('fetch failed') ||
    msg.includes('enotfound') ||
    msg.includes('econnrefused') ||
    msg.includes('econnreset') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  ) {
    return {
      status: 503,
      code: 'connection_problem',
      userMessage: 'Не удалось установить соединение с сервером ИИ. Проверьте подключение к сети и попробуйте снова.',
    };
  }

  // Timeout / deadline exceeded
  if (
    statusNum === 504 ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('aborterror')
  ) {
    return {
      status: 504,
      code: 'timeout',
      userMessage: 'Время ожидания ответа от ИИ-помощника истекло. Пожалуйста, повторите ваш вопрос.',
    };
  }

  // Default server error
  return {
    status: 500,
    code: 'server_error',
    userMessage: 'Временная ошибка сервера при обращении к ИИ-помощнику. Пожалуйста, попробуйте еще раз чуть позже.',
  };
}

