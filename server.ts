import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { fileURLToPath } from 'url';
import {
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
  generateBackupCodes,
  buildOtpAuthUri,
} from './src/utils/twoFactor.ts';
import {
  findRelevantKnowledge,
  generateSmartVinniAnswer,
} from './src/utils/vinniBrain.ts';
import {
  getVinniSystemInstructionForMode,
  formatVinniAnswerByDetailMode,
  type VinniDetailMode,
} from './src/utils/ecosystem6.ts';
import {
  RUSSIAN_CITIES_COORDS,
  interpretWmoWeatherCode,
} from './src/utils/vnuchok10.ts';
import { validateUsername, validatePassword, normalizeUsernameLookup } from './src/utils/authValidator.ts';
import { sanitizeText } from './src/utils/sanitizer.ts';
import {
  evaluateSecret,
  constantTimeEqual,
  parseAdminAllowlist,
  sha256Hex,
  SESSION_SECRET_MIN_LENGTH,
  ADMIN_CODE_MIN_LENGTH,
} from './server/securityConfig.ts';
import { deriveRecoveryKey, sealRecoveryToken, openRecoveryToken } from './server/accountRecovery.ts';
import { RateLimiter } from './server/rateLimiter.ts';
import { checkSecondFactor, replenishIfLow, BACKUP_CODES_PER_SET, type SecondFactorCheck } from './server/twoFactorPolicy.ts';
import { openStoreFromEnv } from './server/storage/index.ts';
import type {
  Store,
  StoredUser,
  StoredConversation,
  StoredFamilyLink,
  StoredVideoRoom,
  StoredSuggestion,
  StoredFeedback,
} from './server/storage/types.ts';
import { startBackupScheduler, type BackupRunStatus } from './server/backup/scheduler.ts';
import { startDeletionJournal, StartupRefused, type JournalRuntime } from './server/deletion/startup.ts';
import { deleteAccount, revokeHealthConsent } from './server/deletion/lifecycle.ts';
import { JournalUnavailableError } from './server/deletion/journal.ts';
import { buildAssetLinks, buildAasa } from './server/androidLinks.ts';
import { NEW_LINK_RIGHTS, SHARE_TYPES, shareDenied, type ShareType } from './server/familyPermissions.ts';
import { FAMILY_INVITE_TTL_MS } from './server/storage/types.ts';
import { livezBody, readyzResult, publicHealthResult } from './server/health.ts';
import { parseTrustProxyHops } from './server/proxyConfig.ts';
import { buildCsp, inlineScriptHashes } from './server/securityHeaders.ts';
import { detectEmergency, emergencyReply, guardAnswer, boundHistory, HEALTH_POLICY_PROMPT, GENERAL_HONESTY_PROMPT } from './server/assistantSafety.ts';
import { looksLikeHealthQuestion } from './src/utils/healthSafety.ts';
import { CACHE_TTL_MS, makeFetchText, newsSourcesFromEnv, refreshNews, toApiResponse, type NewsCache } from './server/news.ts';
import { HEALTH_DIARY_CONSENT_VERSION } from './src/utils/healthDiary.ts';
import { isDemoRecordId } from './src/utils/healthDiaryStorage.ts';

dotenv.config({ quiet: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
// Storage (JSON files or PostgreSQL) is opened in startServer(); see server/storage/.
let store: Store;
let storageDescription = 'не инициализировано';
// Result of the last automatic backup run (shown in the admin dashboard).
let lastBackupStatus: BackupRunStatus = { ok: false, at: null };
// Write-ahead deletion journal (audit H3): null only where it is deliberately off (development, explicit override).
let deletionRuntime: JournalRuntime | null = null;

// ----------------- Secrets (no defaults: missing or weak secrets disable the dependent feature) -----------------
const sessionSecretCheck = evaluateSecret(process.env.SESSION_SECRET, SESSION_SECRET_MIN_LENGTH);
const SESSION_SECRET: string | null = sessionSecretCheck.value;
const adminCodeCheck = evaluateSecret(process.env.ADMIN_SECRET_CODE, ADMIN_CODE_MIN_LENGTH);
const ADMIN_SECRET_CODE: string | null = adminCodeCheck.value;
// Optional explicit allow-list of administrator ids. When set, ONLY these ids are administrators.
const ADMIN_USER_IDS = parseAdminAllowlist(process.env.ADMIN_USER_IDS);
const RECOVERY_KEY: Buffer | null = SESSION_SECRET ? deriveRecoveryKey(SESSION_SECRET) : null;

if (!SESSION_SECRET) {
  console.warn(
    `[security] SESSION_SECRET: ${sessionSecretCheck.status}. Защищённые токены восстановления аккаунтов отключены. ` +
      `Задайте случайную строку длиной от ${SESSION_SECRET_MIN_LENGTH} символов.`
  );
}
if (ADMIN_USER_IDS.size > 0) {
  console.info(`[security] Администраторы заданы списком ADMIN_USER_IDS (${ADMIN_USER_IDS.size}). Получение прав по коду отключено.`);
} else if (!ADMIN_SECRET_CODE) {
  console.warn(
    `[security] ADMIN_SECRET_CODE: ${adminCodeCheck.status}. Получение прав администратора по коду отключено.`
  );
}

// Same-disk snapshot of the JSON files on boot (JSON backend only). This is a convenience copy,
// NOT a real backup — real backups go to separate storage (see server/backup and npm run backup).
// A file that cannot be parsed is NOT copied, so a corrupted store never overwrites the last good copy.
function createSafeDataBackup(dataDir: string) {
  try {
    const backupDir = path.join(dataDir, 'backups');
    if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const filesToBackup = [
      'users.json',
      'conversations.json',
      'sessions.json',
      'family.json',
      'suggestions.json',
      'feedback.json',
      'video_rooms.json',
      'account_tombstones.json',
      'health_diaries.json',
    ];
    for (const fileName of filesToBackup) {
      const src = path.join(dataDir, fileName);
      if (fs.existsSync(src)) {
        try {
          JSON.parse(fs.readFileSync(src, 'utf-8'));
        } catch {
          console.error(`Data backup skipped: ${fileName} is not valid JSON; previous copy kept.`);
          continue;
        }
        fs.copyFileSync(src, path.join(backupDir, `${fileName}.bak`));
      }
    }
  } catch (err: any) {
    console.error('Data backup warning:', err?.message || err);
  }
}

// ----------------- Platform Telemetry & Health Tracking (Stage 10) -----------------
interface PlatformCriticalEvent {
  id: string;
  type: 'api_error' | 'auth_error' | 'client_error' | 'gemini_warning' | 'system_info';
  message: string;
  path?: string;
  timestamp: number;
}

const platformTelemetry = {
  startedAt: Date.now(),
  totalApiRequests: 0,
  apiErrorsCount: 0,
  authErrorsCount: 0,
  clientErrorsCount: 0,
  geminiErrorsCount: 0,
  responseTimesMs: [] as number[],
  recentEvents: [
    {
      id: `evt_boot_${Date.now()}`,
      type: 'system_info' as const,
      message: 'Сервер «Внучок» запущен. Автоматическая резервная копия базы данных создана.',
      timestamp: Date.now(),
    },
  ] as PlatformCriticalEvent[],
};

function recordPlatformEvent(
  type: PlatformCriticalEvent['type'],
  message: string,
  reqPath?: string
) {
  // Strictly sanitize message so passwords/tokens never enter telemetry
  const cleanMsg = sanitizeText(
    message.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, '[REDACTED_TOKEN]'),
    240
  );
  platformTelemetry.recentEvents.unshift({
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    message: cleanMsg,
    path: reqPath,
    timestamp: Date.now(),
  });
  if (platformTelemetry.recentEvents.length > 40) {
    platformTelemetry.recentEvents.length = 40;
  }
}

// ----------------- Accounts & sessions -----------------

/**
 * Single source of truth for administrator rights.
 * If ADMIN_USER_IDS is configured, it is authoritative (stored flags are ignored),
 * which lets the owner revoke rights obtained earlier through the old public default code.
 */
function isAdminUser(u: StoredUser | null | undefined): boolean {
  if (!u) return false;
  if (ADMIN_USER_IDS.size > 0) return ADMIN_USER_IDS.has(u.id);
  return u.isAdmin === true;
}

function serializePublicUser(u: StoredUser) {
  return {
    id: u.id,
    username: u.username,
    createdAt: u.createdAt,
    favorites: u.favorites || [],
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    isAdmin: isAdminUser(u),
    settings: u.settings || undefined,
    completedLessons: u.completedLessons || [],
    reminders: u.reminders || [],
    readInstructionIds: u.readInstructionIds || [],
    completedQuizIds: u.completedQuizIds || [],
    lessonHistory: u.lessonHistory || [],
    visitedVinniChat: Boolean(u.visitedVinniChat),
    scamChecksCount: u.scamChecksCount || 0,
    notifications: u.notifications || [],
  };
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordHash(password: string, salt: string, expectedHex: string): boolean {
  try {
    const computed = Buffer.from(hashPassword(password, salt), 'hex');
    const expected = Buffer.from(expectedHex, 'hex');
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

async function createSession(userId: string, remember: boolean): Promise<string> {
  const token = crypto.randomBytes(32).toString('hex');
  const duration = remember ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  await store.createSession(token, { userId, expiresAt: Date.now() + duration });
  return token;
}

function setSessionCookie(req: Request, res: Response, token: string, maxAgeMs: number) {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
  const isHttps = proto === 'https';
  res.cookie('vnuchok_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    maxAge: maxAgeMs,
  });
}

function sessionTokenOf(req: Request): string | undefined {
  return req.cookies?.vnuchok_session || req.headers.authorization?.replace('Bearer ', '') || undefined;
}

async function getSessionUser(req: Request): Promise<StoredUser | null> {
  const token = sessionTokenOf(req);
  if (!token) return null;
  const session = await store.getSession(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    await store.deleteSession(token);
    return null;
  }
  return store.getUserById(session.userId);
}

/** Express 4 does not catch rejected promises: route them to the error handler. */
type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
function ah(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// Rate limiting in-memory (per instance), with periodic cleanup of expired buckets
const rateLimiter = new RateLimiter();
function checkRateLimit(key: string, maxRequests = 20, windowMs = 60000): boolean {
  return rateLimiter.hit(key, maxRequests, windowMs);
}

function clientIpOf(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

// ----------------- Account recovery helpers -----------------
const recoveryStats = {
  sealedTokenRestores: 0,
  sealedTokenRejected: 0,
  sealedTokenConflicts: 0,
  legacyReregistrations: 0,
  legacyVaultIgnored: 0,
};

/** Issues a sealed recovery token for the account (or undefined when SESSION_SECRET is not configured). */
function issueRecoveryToken(u: StoredUser): string | undefined {
  if (!RECOVERY_KEY) return undefined;
  try {
    return sealRecoveryToken(u, RECOVERY_KEY);
  } catch {
    return undefined;
  }
}

/**
 * Restores an account that disappeared from server storage, using ONLY a token sealed by this server.
 * Never overwrites an existing record, never restores deleted accounts, never grants admin rights,
 * and writes nothing unless the password matches the sealed hash.
 */
async function tryRestoreFromSealedToken(
  token: unknown,
  normalizedUsername: string,
  password: string
): Promise<StoredUser | null> {
  if (!RECOVERY_KEY || typeof token !== 'string') return null;
  const payload = openRecoveryToken(token, RECOVERY_KEY);
  if (!payload) {
    recoveryStats.sealedTokenRejected += 1;
    return null;
  }
  if (normalizeUsernameLookup(payload.username) !== normalizedUsername) {
    recoveryStats.sealedTokenRejected += 1;
    return null;
  }
  if (await store.getUserById(payload.id)) {
    // Same id already exists (possibly under another name) — never overwrite.
    recoveryStats.sealedTokenConflicts += 1;
    recordPlatformEvent('auth_error', 'Восстановление отклонено: конфликт идентификатора аккаунта', '/api/auth/login');
    return null;
  }
  if (await store.isTombstoned(sha256Hex(payload.id))) {
    recoveryStats.sealedTokenRejected += 1;
    return null;
  }
  // The database may have lost its tombstones together with the account (that is exactly when this path is used): the
  // deletion journal, kept outside the database, still knows. If it cannot be read, refuse — never guess (audit H3).
  try {
    if (await deletionRuntime?.isAccountDeleted(sha256Hex(payload.id))) {
      recoveryStats.sealedTokenRejected += 1;
      return null;
    }
  } catch {
    recoveryStats.sealedTokenRejected += 1;
    return null;
  }
  if (!verifyPasswordHash(password, payload.salt, payload.passwordHash)) {
    return null;
  }
  const restored: StoredUser = {
    id: payload.id,
    username: payload.username.trim(),
    salt: payload.salt,
    passwordHash: payload.passwordHash,
    createdAt: payload.createdAt,
    favorites: [],
    recoveredAt: Date.now(),
    recoveryMethod: 'sealed_token',
  };
  if (payload.twoFactorEnabled && payload.twoFactorSecret) {
    restored.twoFactorEnabled = true;
    restored.twoFactorSecret = payload.twoFactorSecret;
    restored.twoFactorBackupCodes = payload.twoFactorBackupCodes || [];
  }
  const created = await store.createUser(restored);
  if (created !== 'ok') {
    // Someone took the name or id in the meantime: never overwrite.
    recoveryStats.sealedTokenConflicts += 1;
    return null;
  }
  recoveryStats.sealedTokenRestores += 1;
  recordPlatformEvent('system_info', 'Аккаунт восстановлен по защищённому токену после потери данных сервера', '/api/auth/login');
  return restored;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function jsonSize(v: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(v ?? null), 'utf8');
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

// ----------------- App & Middleware -----------------
const app = express();
app.disable('x-powered-by');
// Number of proxies in front of the server (server/proxyConfig.ts). 0 = reachable directly: X-Forwarded-For is ignored.
let trustProxyHops = 1;
try {
  trustProxyHops = parseTrustProxyHops(process.env.TRUST_PROXY_HOPS);
} catch (err: any) {
  console.error(`[config] ${err?.message || err}`);
  process.exit(1);
}
app.set('trust proxy', trustProxyHops);

const PRIMARY_DOMAIN = (process.env.PRIMARY_DOMAIN || '').trim().toLowerCase().replace(/\.+$/, '');

// Content-Security-Policy (server/securityHeaders.ts): production serves the built client, whose single inline script is allowed by
// its hash. The development server (Vite) injects its own inline code, so it runs without the policy.
// VNUCHOK_DISABLE_CSP=1 is an emergency switch for a deployment that must serve extra third-party scripts; it is logged.
let cspHeader: string | null = null;
if (process.env.NODE_ENV === 'production' && process.env.VNUCHOK_DISABLE_CSP !== '1') {
  try {
    const built = fs.readFileSync(path.join(__dirname, 'dist', 'index.html'), 'utf-8');
    cspHeader = buildCsp({ scriptHashes: inlineScriptHashes(built) });
  } catch {
    console.warn('[security] dist/index.html не найден: Content-Security-Policy не включена (соберите клиент: npm run build).');
  }
} else if (process.env.VNUCHOK_DISABLE_CSP === '1') {
  console.warn('[security] VNUCHOK_DISABLE_CSP=1: Content-Security-Policy ОТКЛЮЧЕНА по явной настройке.');
}

// Security headers & canonical www -> root domain redirect middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  if (cspHeader) res.setHeader('Content-Security-Policy', cspHeader);
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=()');

  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
  if (proto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  const rawHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  const host = rawHost.split(',')[0].trim().toLowerCase();
  const hostnameOnly = host.split(':')[0];

  // 1) Redirect www.<domain> -> https://<domain>
  if (hostnameOnly.startsWith('www.') && hostnameOnly.length > 4) {
    const bareDomain = hostnameOnly.slice(4);
    const targetDomain = PRIMARY_DOMAIN || bareDomain;
    return res.redirect(301, `https://${targetDomain}${req.originalUrl}`);
  }

  // 2) If PRIMARY_DOMAIN is configured and accessed via HTTP on that domain, redirect to HTTPS
  if (PRIMARY_DOMAIN && hostnameOnly === PRIMARY_DOMAIN && proto === 'http') {
    return res.redirect(301, `https://${PRIMARY_DOMAIN}${req.originalUrl}`);
  }

  next();
});

app.use(express.json({ limit: '8mb' }));
// Session cookies are random 256-bit tokens and are not signed; the secret is passed only when configured.
app.use(cookieParser(SESSION_SECRET ?? undefined));

const DEFAULT_SUGGESTIONS: StoredSuggestion[] = [
  {
    id: 'sug_seed_1',
    category: 'feature',
    title: 'Голосовое общение с Винни и озвучивание ответов',
    description: 'Очень удобно задавать вопрос голосом и сразу слушать ответ спокойным голосом без чтения мелкого текста.',
    authorName: 'Галина Николаевна',
    status: 'implemented',
    adminNote: 'Реализовано в обновлении Внучок 2.0! Доступно в разделе «Поговорить с Винни».',
    createdAt: Date.now() - 86400000 * 5,
  },
  {
    id: 'sug_seed_2',
    category: 'instruction',
    title: 'Пошаговые уроки в Академии цифровой грамотности',
    description: 'Хотелось бы короткие уроки с тестами для проверки знаний по безопасности и банковским приложениям.',
    authorName: 'Виктор Петрович',
    status: 'implemented',
    adminNote: 'Добавлена «Академия цифровой грамотности» с 8 категориями, практическими заданиями и уровнями.',
    createdAt: Date.now() - 86400000 * 3,
  },
  {
    id: 'sug_seed_3',
    category: 'wish',
    title: 'Добавить больше региональных телефонов социальной защиты',
    description: 'Спасибо за «Цифровую аптечку» и номер 112! Было бы здорово добавить быстрый поиск соцзащиты по областям.',
    rating: 5,
    authorName: 'Елена С.',
    status: 'planned',
    adminNote: 'Запланировано на следующий выпуск справочника.',
    createdAt: Date.now() - 86400000,
  },
];

function positiveIntEnv(name: string, fallback: number): number {
  const n = parseInt(process.env[name] || '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Ticket quotas (audit H1). Anonymous tickets have a separate, smaller quota. */
const SUGGESTION_LIMITS = {
  maxTotal: positiveIntEnv('SUGGESTIONS_MAX_TOTAL', 5000),
  maxPerUser: positiveIntEnv('SUGGESTIONS_MAX_PER_USER', 200),
  maxAnonymous: positiveIntEnv('SUGGESTIONS_MAX_ANONYMOUS', 300),
};

/** Suggestions as the public screen has always seen them: built-in examples while the store is empty. */
async function listSuggestionsOrDefaults(): Promise<StoredSuggestion[]> {
  const items = await store.listSuggestions();
  return items.length > 0 ? items : [...DEFAULT_SUGGESTIONS].sort((a, b) => b.createdAt - a.createdAt);
}

// ----------------- Real Gemini AI Vinni Setup -----------------
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      // GEMINI_API_BASE_URL: a staging / test double of the model endpoint. Never set it in production.
      ...(process.env.GEMINI_API_BASE_URL ? { baseUrl: process.env.GEMINI_API_BASE_URL } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

import { buildGeminiContents, classifyGeminiError, AiBudgetLimiter } from './src/utils/geminiChat.ts';

const aiBudgetLimiter = new AiBudgetLimiter({
  rateLimitPerMinute: parseInt(process.env.AI_RATE_LIMIT_PER_MINUTE || '30', 10) || 30,
  dailyLimitPerIp: parseInt(process.env.AI_DAILY_LIMIT_PER_IP || '150', 10) || 150,
  dailyGlobalBudget: parseInt(process.env.AI_DAILY_GLOBAL_BUDGET || '2000', 10) || 2000,
  maxOutputTokens: parseInt(process.env.AI_MAX_OUTPUT_TOKENS || '1200', 10) || 1200,
});

const VINNI_SYSTEM_PROMPT = `Ты — Винни, доброжелательный цифровой помощник сервиса «Внучок» (слоган: «Внучок — всегда рядом 💙»).
Твоя задача — терпеливо, тепло и понятно помогать людям старшего поколения (бабушкам, дедушкам, родителям) и их родственникам разбираться в смартфонах, компьютерах, Госуслугах, приложениях и цифровой безопасности.

ПРАВИЛА ОБЩЕНИЯ:
1. Пиши по-русски, спокойно, уважительно и по-доброму (на "вы" с маленькой буквы или нейтрально-уважительно).
2. Объясняй сложные вещи простыми словами без заумных терминов. Если термин необходим (например, "браузер", "логин", "приложение"), сразу кратко поясни его значение бытовым языком.
3. Разбивай инструкции на четкие нумерованные шаги (Шаг 1, Шаг 2...).
4. Если пользователь сообщает о подозрительном звонке, сообщении или просьбе перевести деньги — СРАЗУ и КАТЕГОРИЧЕСКИ предупреди о мошенничестве: "Никому не называйте коды из СМС, пароли и данные карты! Положите трубку!" Не делай пользователя виноватым.
5. Если пользователь прислал СКРИНШОТ или фото экрана («Покажи, что у тебя на экране»):
   - Сначала проверь, нет ли на снимке признаков обмана (поддельное уведомление банка, просьба ввести код из СМС, выигрыш лотереи, угроза блокировки, подозрительный адрес сайта). Если есть опасность — напиши об этом в первой строке крупно и понятно!
   - Затем простыми словами объясни, что именно сейчас открыто на экране, что означают надписи и на какую кнопку нужно (или не нужно) нажимать дальше по шагам.
6. НИКОГДА не проси у пользователя пароли, коды из СМС, PIN-коды, полные номера банковских карт или паспортные данные.
7. В экстренных случаях (угроза жизни, пожар, сильное недомогание, преступление) советуй немедленно звонить в экстренные службы: 112 (единый номер), 103 (скорая помощь), 102 (полиция).
8. Если информации недостаточно, задай один понятный уточняющий вопрос. Не перегружай текстом.
9. Не выдавай себя за живого человека или настоящего родственника пользователя — ты добрый робот-помощник Винни.

${HEALTH_POLICY_PROMPT}

${GENERAL_HONESTY_PROMPT}`;

// ----------------- API Endpoints -----------------

// Health endpoints (server/health.ts): /livez = process alive (no database), /readyz = storage answers (503 otherwise, so
// load balancers do not route traffic to a broken instance); /api/health and /healthz keep the old shape without internals.
async function storageIsHealthy(): Promise<boolean> {
  try {
    return store ? (await store.healthCheck()).ok : false;
  } catch {
    return false;
  }
}
app.get('/livez', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(livezBody(Date.now()));
});
app.get('/readyz', ah(async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const r = readyzResult(await storageIsHealthy(), Date.now());
  return res.status(r.code).json(r.body);
}));
async function handleHealthCheck(_req: Request, res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  const r = publicHealthResult(await storageIsHealthy(), Date.now());
  return res.status(r.code).json(r.body);
}

app.get('/api/health', ah(handleHealthCheck));
app.get('/healthz', ah(handleHealthCheck));

function resolvePublicBaseUrl(req: Request): string {
  if (PRIMARY_DOMAIN) return `https://${PRIMARY_DOMAIN}`;
  if (process.env.APP_URL && process.env.APP_URL.startsWith('http')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  return `${proto}://${host.split(',')[0].trim()}`;
}

app.get('/robots.txt', (req: Request, res: Response) => {
  const baseUrl = resolvePublicBaseUrl(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      `Sitemap: ${baseUrl}/sitemap.xml`,
      '',
    ].join('\n'),
  );
});

app.get('/sitemap.xml', (req: Request, res: Response) => {
  const baseUrl = resolvePublicBaseUrl(req);
  const views = ['', '?view=chat', '?view=instructions', '?view=scenarios', '?view=scam', '?view=social', '?view=health', '?view=phones', '?view=family', '?view=feedback', '?view=news', '?view=svo', '/privacy'];
  const today = new Date().toISOString().split('T')[0];
  const urlsXml = views
    .map((v) => {
      const loc = v.startsWith('/') ? `${baseUrl}${v}` : `${baseUrl}/${v}`;
      return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n  </url>`;
    })
    .join('\n');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>`);
});

// Feedback & Instruction Rating API
app.post('/api/feedback', ah(async (req: Request, res: Response) => {
  const clientIp = clientIpOf(req);
  if (!checkRateLimit(`fb:${clientIp}`, 15, 60000)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Пожалуйста, подождите минуту перед отправкой нового отзыва.' });
  }
  const { targetType, targetId, targetTitle, helpful, category, comment } = req.body || {};
  if (!targetType || !targetId) {
    return res.status(400).json({ error: 'invalid_payload', message: 'Не указан объект отзыва.' });
  }
  const entry: StoredFeedback = {
    id: `fb_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    targetType: ['instruction', 'scenario', 'general'].includes(targetType) ? targetType : 'general',
    targetId: sanitizeText(String(targetId), 120),
    targetTitle: targetTitle ? sanitizeText(String(targetTitle), 200) : undefined,
    helpful: typeof helpful === 'boolean' ? helpful : undefined,
    category: ['helpful', 'error_report', 'new_topic'].includes(category) ? category : 'helpful',
    comment: comment ? sanitizeText(String(comment), 1000) : undefined,
    createdAt: Date.now(),
  };
  await store.addFeedback(entry);
  return res.json({ status: 'ok', id: entry.id });
}));

app.get('/api/feedback/stats', ah(async (_req: Request, res: Response) => {
  return res.json(await store.feedbackStats());
}));

// AI Chat endpoint (supports text + optional screenshot image for "Покажи, что у тебя на экране")
app.post('/api/chat', async (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';

  // Server-side safety (audit B-05): a message that describes a danger happening NOW gets a fixed answer with
  // 112/103 at once — no model, no budget, and not even the rate limit may stand in the way of it.
  const emergency = detectEmergency(typeof req.body?.message === 'string' ? sanitizeText(req.body.message, 2600) : '');
  if (emergency) {
    const fixed = emergencyReply(emergency);
    console.info(`[safety] экстренный ответ без обращения к модели (${emergency})`);
    return res.json({
      answer: fixed.answer,
      relatedInstructions: [],
      quickPhones: fixed.quickPhones,
      followUpQuestions: [],
      source: 'safety',
      safety: { level: 'emergency', kind: emergency },
    });
  }

  const allowance = aiBudgetLimiter.checkRequest(clientIp);
  if (!allowance.allowed) {
    return res.status(429).json({
      error: 'rate_limited',
      message: 'Слишком много обращений за минуту. Пожалуйста, подождите немного перед следующим вопросом.',
    });
  }

  const { message, history, image, detailMode } = req.body || {};
  const validModes: VinniDetailMode[] = ['simple', 'step_by_step', 'brief', 'detailed'];
  const selectedMode: VinniDetailMode = validModes.includes(detailMode) ? detailMode : 'step_by_step';
  const modePromptModifier = getVinniSystemInstructionForMode(selectedMode);

  const hasImage = Boolean(image && typeof image.data === 'string' && image.data.trim().length > 0);
  if (hasImage && image.data.length > 6_000_000) {
    return res.status(400).json({
      error: 'image_too_large',
      message: 'Снимок экрана слишком большой (максимум 4 МБ). Пожалуйста, выберите изображение меньшего размера.',
    });
  }

  const cleanedInput = typeof message === 'string' ? sanitizeText(message, 2600) : '';
  const rawMessage =
    cleanedInput
      ? cleanedInput
      : hasImage
        ? 'Пожалуйста, посмотри на этот снимок экрана и объясни простыми словами, что здесь написано, безопасно ли это и что мне нажать дальше по шагам.'
        : '';

  if (!rawMessage) {
    return res.status(400).json({ error: 'empty', message: 'Вопрос не может быть пустым.' });
  }

  if (rawMessage.length > 2500) {
    return res.status(400).json({
      error: 'too_long',
      message: 'Сообщение слишком длинное (максимум 2500 знаков). Пожалуйста, задайте вопрос короче.',
    });
  }

  // Retrieve verified knowledge base context (Russian service guides, scam schemes, emergency phones)
  const knowledge = findRelevantKnowledge(rawMessage);
  const relatedInstructions = knowledge.matchedInstructions.map((inst) => ({
    id: inst.id,
    title: inst.title,
    serviceName: inst.serviceName || inst.category,
    icon: inst.icon || '📘',
  }));

  // A health question — by this message or by the last turns of the conversation — gets the strict policy and a checked
  // answer; every answer (cloud or built-in) passes through the same guard before it leaves the server.
  // The conversation comes from the client (body limit 8 MB): bound what the safety checks have to read.
  const historyTurns = boundHistory(history);
  const recentUserText = historyTurns.map((t) => String(t?.content ?? '')).join('\n');
  const isHealth = looksLikeHealthQuestion(rawMessage) || historyTurns.filter((t) => t?.role === 'user').slice(-2).some((t) => looksLikeHealthQuestion(String(t?.content ?? '')));
  const finish = (
    payload: { answer: string; relatedInstructions: unknown; quickPhones: unknown; followUpQuestions: unknown; source: 'gemini' | 'knowledge_base' },
    known: string,
    fallbackReason?: 'no_api_key' | 'daily_budget' | 'ai_error' | 'empty_ai_reply'
  ) => {
    const g = guardAnswer(payload.answer, { isHealth, known });
    if (g.replaced || g.linksRemoved || g.phonesRemoved) {
      console.info(`[safety] ответ изменён: заменён=${g.replaced} нарушения=${g.violations.join(',') || '-'} ссылок убрано=${g.linksRemoved} номеров убрано=${g.phonesRemoved}`);
    }
    return res.json({
      ...payload,
      answer: g.answer,
      quickPhones: g.quickPhones ?? payload.quickPhones,
      relatedInstructions: g.replaced ? [] : payload.relatedInstructions,
      followUpQuestions: g.replaced ? [] : payload.followUpQuestions,
      source: g.replaced ? 'safety' : payload.source,
      ...(fallbackReason ? { fallbackReason } : {}),
      ...(isHealth ? { safety: { level: 'health', replaced: g.replaced } } : {}),
    });
  };
  const answerLocally = (reason: 'no_api_key' | 'daily_budget' | 'ai_error' | 'empty_ai_reply') => {
    const localResult = generateSmartVinniAnswer(rawMessage, history, hasImage);
    const answer = formatVinniAnswerByDetailMode(localResult.answer, selectedMode);
    // The built-in engine's own texts are verified content: its links and numbers are kept, its health wording is checked.
    return finish({ ...localResult, answer }, answer, reason);
  };

  const ai = getGeminiClient();
  if (!ai || !allowance.useCloud) {
    if (!allowance.useCloud) {
      console.info(`[Gemini AI] Daily cloud budget cap reached (${allowance.reason}), answering via local Vinni Knowledge Engine`);
    } else {
      console.info('[Gemini AI] No API key configured, answering with verified local Vinni Brain');
    }
    return answerLocally(!allowance.useCloud ? 'daily_budget' : 'no_api_key');
  }

  const enrichedSystemInstruction = knowledge.ragContextText
    ? `${VINNI_SYSTEM_PROMPT}\n\n${modePromptModifier}\n\n${knowledge.ragContextText}`
    : `${VINNI_SYSTEM_PROMPT}\n\n${modePromptModifier}`;
  const maxOutputTokens = aiBudgetLimiter.getStats().maxOutputTokens;

  try {
    const contents = buildGeminiContents(rawMessage, history, hasImage ? image : null);
    aiBudgetLimiter.recordCloudCall(clientIp);

    console.info(
      `[Gemini AI] Requesting response with model gemini-3.8-flash (mode: ${selectedMode}, turns: ${contents.length}, hasImage: ${hasImage}, ragMatches: ${relatedInstructions.length})`
    );

    let replyText = '';
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents,
        config: {
          systemInstruction: enrichedSystemInstruction,
          maxOutputTokens,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      replyText = (response.text || '').trim();
    } catch (primaryErr: any) {
      console.warn('[Gemini AI] Primary model gemini-3.8-flash failed, trying gemini-3.1-flash-lite:', primaryErr?.message);
      const fallbackResponse = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents,
        config: {
          systemInstruction: enrichedSystemInstruction,
          temperature: 0.35,
          maxOutputTokens,
        },
      });
      replyText = (fallbackResponse.text || '').trim();
    }

    if (!replyText) return answerLocally('empty_ai_reply');

    // Links and numbers may only come from the question, the conversation or the verified knowledge given to the model.
    return finish(
      {
        answer: replyText,
        relatedInstructions,
        quickPhones: knowledge.quickPhones,
        followUpQuestions: knowledge.followUpQuestions,
        source: 'gemini',
      },
      `${rawMessage}\n${recentUserText}\n${knowledge.ragContextText}\n${JSON.stringify(knowledge.quickPhones)}`
    );
  } catch (err: any) {
    console.warn('[Gemini AI] Cloud models unavailable, answering via Vinni Knowledge Engine:', err?.message);
    return answerLocally('ai_error');
  }
});

// ----------------- News (real feeds only; see server/news.ts) -----------------
// There is no built-in «fallback» news: when no feed can be read the API answers with an empty list and an
// honest message. The feed list can be overridden with NEWS_FEEDS_JSON (staging, tests).
const NEWS_SOURCES = newsSourcesFromEnv(process.env.NEWS_FEEDS_JSON);
const fetchNewsText = makeFetchText(4000);
let newsCache: NewsCache = { items: [], updatedAt: 0, sourceStatus: {} };
let newsLastAttempt = 0;
let newsRefreshing: Promise<void> | null = null;

async function refreshNewsCache(): Promise<void> {
  // Concurrent requests share one refresh instead of each hitting the sources.
  if (!newsRefreshing) {
    newsRefreshing = (async () => {
      try {
        newsCache = await refreshNews(newsCache, NEWS_SOURCES, fetchNewsText, Date.now());
      } finally {
        newsLastAttempt = Date.now();
        newsRefreshing = null;
      }
    })();
  }
  return newsRefreshing;
}

app.get('/api/news', async (_req: Request, res: Response) => {
  const now = Date.now();
  // Refresh when the cache is old, or when it is empty and the last attempt was not just now.
  const due = now - newsLastAttempt > CACHE_TTL_MS || (newsCache.items.length === 0 && now - newsLastAttempt > 30_000);
  if (due) {
    try {
      await refreshNewsCache();
    } catch (err) {
      console.error('Failed refreshing news feeds:', err);
    }
  }
  return res.json(toApiResponse(newsCache, Date.now()));
});

// ----------------- Real Authentication API -----------------
app.post('/api/auth/register', ah(async (req: Request, res: Response) => {
  const clientIp = clientIpOf(req);
  if (!checkRateLimit(`reg:${clientIp}`, 12, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }

  // NOTE: `clientVaultEntry` may still be sent by older clients. It is ignored:
  // data stored in the browser is never used to decide who owns an account.
  const { username, password, restoreReason } = req.body || {};
  if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'missing_fields' });
  }
  if (req.body?.clientVaultEntry) recoveryStats.legacyVaultIgnored += 1;

  const userVal = validateUsername(username);
  if (!userVal.valid) {
    return res.status(400).json({ error: userVal.error || 'invalid_username' });
  }
  const passVal = validatePassword(password);
  if (!passVal.valid) {
    return res.status(400).json({ error: passVal.error || 'weak_password' });
  }

  const trimmedUsername = String(username).trim().replace(/\s+/g, ' ');
  const normalizedTarget = normalizeUsernameLookup(trimmedUsername);
  if (await store.getUserByUsername(normalizedTarget)) {
    return res.status(409).json({ error: 'username_taken' });
  }

  const userId = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(password, salt);

  const newUser: StoredUser = {
    id: userId,
    username: trimmedUsername,
    salt,
    passwordHash,
    createdAt: Date.now(),
    favorites: [],
  };
  // The person re-creates an account that this device remembers but the server lost.
  // This is an ordinary registration of a FREE name with a new id and a server-side hash;
  // the marker only helps the owner see how many accounts depended on the old mechanism.
  if (restoreReason === 'legacy_device_record') {
    newUser.recoveredAt = Date.now();
    newUser.recoveryMethod = 'legacy_reregistration';
  }

  // Uniqueness is enforced atomically by the store (two simultaneous sign-ups cannot both win).
  const created = await store.createUser(newUser);
  if (created !== 'ok') {
    return res.status(409).json({ error: 'username_taken' });
  }
  if (newUser.recoveryMethod) recoveryStats.legacyReregistrations += 1;

  const token = await createSession(userId, true);
  setSessionCookie(req, res, token, 30 * 24 * 60 * 60 * 1000);

  return res.json({
    status: 'ok',
    token,
    user: serializePublicUser(newUser),
    recoveryToken: issueRecoveryToken(newUser),
  });
}));

// Pending 2FA challenges live in the store (valid for 10 minutes, max 5 wrong codes each),
// so they work across several server instances.
const MAX_2FA_FAILURES_PER_CHALLENGE = 5;
const LOGIN_FAILURES_PER_ACCOUNT = 10;
const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

app.post('/api/auth/login', ah(async (req: Request, res: Response) => {
  const clientIp = clientIpOf(req);
  if (!checkRateLimit(`login:${clientIp}`, 15, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }

  // `clientVaultEntry` and `allowSeamlessRecovery` from older clients are accepted for
  // compatibility but IGNORED: login never creates accounts and never trusts client-side
  // id/username/salt/passwordHash. The only restore path is a token sealed by this server.
  const { username, password, remember, recoveryToken } = req.body || {};
  if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'missing_fields' });
  }
  if (req.body?.clientVaultEntry || req.body?.allowSeamlessRecovery) recoveryStats.legacyVaultIgnored += 1;

  const normalizedTarget = normalizeUsernameLookup(String(username));

  // Brute-force protection PER ACCOUNT (audit H10): the per-address limit above is walked around by spreading guesses over
  // many addresses. Failed attempts for one account — from anywhere — are capped; the lock is temporary and a correct
  // password after the window (or the recovery path) works again. Unknown names count too, so the lock itself does not
  // tell an attacker whether an account exists.
  const failKey = `login-fail:${normalizedTarget.slice(0, 120)}`;
  if (rateLimiter.isBlocked(failKey, LOGIN_FAILURES_PER_ACCOUNT)) {
    res.setHeader('Retry-After', String(Math.ceil(LOGIN_FAILURE_WINDOW_MS / 1000)));
    return res.status(429).json({
      error: 'account_temporarily_locked',
      message: 'Слишком много неудачных попыток входа в этот аккаунт. Подождите 15 минут и попробуйте снова.',
    });
  }

  let user = await store.getUserByUsername(normalizedTarget);

  if (!user && recoveryToken) {
    user = await tryRestoreFromSealedToken(recoveryToken, normalizedTarget, password);
  }

  if (!user) {
    rateLimiter.hit(failKey, LOGIN_FAILURES_PER_ACCOUNT, LOGIN_FAILURE_WINDOW_MS);
    return res.status(401).json({ error: 'user_not_found' });
  }

  if (!verifyPasswordHash(String(password), user.salt, user.passwordHash)) {
    rateLimiter.hit(failKey, LOGIN_FAILURES_PER_ACCOUNT, LOGIN_FAILURE_WINDOW_MS);
    return res.status(401).json({ error: 'wrong_password' });
  }
  rateLimiter.reset(failKey);

  // Check if 2-Factor Authentication is enabled for this user
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    const tempToken = crypto.randomBytes(24).toString('hex');
    await store.createChallenge(tempToken, {
      userId: user.id,
      remember: Boolean(remember),
      expiresAt: Date.now() + 10 * 60 * 1000,
      failures: 0,
    });
    return res.json({
      status: '2fa_required',
      twoFactorRequired: true,
      tempToken,
    });
  }

  const token = await createSession(user.id, Boolean(remember));
  setSessionCookie(
    req,
    res,
    token,
    remember ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  );

  return res.json({
    status: 'ok',
    token,
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
}));

app.post('/api/auth/2fa/verify-login', ah(async (req: Request, res: Response) => {
  const clientIp = clientIpOf(req);
  if (!checkRateLimit(`2fa:${clientIp}`, 15, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }

  const { tempToken, code } = req.body || {};
  if (!tempToken || !code) {
    return res.status(400).json({ error: 'missing_fields' });
  }

  const challengeToken = String(tempToken);
  const challenge = await store.getChallenge(challengeToken);
  if (!challenge || Date.now() > challenge.expiresAt) {
    await store.deleteChallenge(challengeToken);
    return res.status(401).json({ error: 'challenge_expired' });
  }

  // The code is checked and a backup code is consumed atomically (two parallel requests
  // with the same backup code cannot both succeed).
  let check = { ok: false } as SecondFactorCheck;
  let newBackupCodes = [] as string[];
  let hasSecret = false as boolean;
  const user = await store.updateUser(challenge.userId, (u) => {
    hasSecret = Boolean(u.twoFactorSecret);
    if (!u.twoFactorSecret) return false;
    check = checkSecondFactor(u.twoFactorSecret, u.twoFactorBackupCodes, code);
    if (!check.ok || check.method !== 'backup') return false;
    // Backup codes are single-use. If few are left, top up so the person is never locked out;
    // the new codes are returned once in this response and shown on screen.
    const topped = replenishIfLow(check.remainingBackupCodes);
    u.twoFactorBackupCodes = topped.codes;
    newBackupCodes = topped.issued;
  });
  if (!user || !hasSecret) {
    await store.deleteChallenge(challengeToken);
    return res.status(401).json({ error: 'user_not_found' });
  }

  if (!check.ok) {
    const failures = await store.recordChallengeFailure(challengeToken);
    if (failures >= MAX_2FA_FAILURES_PER_CHALLENGE) {
      // Too many wrong codes for this password check: start over with the password.
      await store.deleteChallenge(challengeToken);
      return res.status(401).json({ error: 'challenge_expired' });
    }
    return res.status(401).json({ error: 'invalid_2fa_code' });
  }

  await store.deleteChallenge(challengeToken);
  const token = await createSession(user.id, challenge.remember);
  setSessionCookie(
    req,
    res,
    token,
    challenge.remember ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
  );

  return res.json({
    status: 'ok',
    token,
    user: serializePublicUser(user),
    usedBackupCode: (check as SecondFactorCheck).ok && (check as any).method === 'backup',
    backupCodesRemaining: (user.twoFactorBackupCodes || []).length,
    newBackupCodes: newBackupCodes.length > 0 ? newBackupCodes : undefined,
    recoveryToken: issueRecoveryToken(user),
  });
}));

// Setup 2FA (generates a pending secret and a fresh set of backup codes; nothing is active until /enable)
app.post('/api/auth/2fa/setup', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  let alreadyEnabled = false as boolean;
  const user = await store.updateUser(sessionUser.id, (u) => {
    if (u.twoFactorEnabled && u.twoFactorSecret) {
      alreadyEnabled = true;
      return false;
    }
    u.twoFactorPendingSecret = u.twoFactorPendingSecret || generateBase32Secret();
    u.twoFactorPendingBackupCodes =
      Array.isArray(u.twoFactorPendingBackupCodes) && u.twoFactorPendingBackupCodes.length > 0
        ? u.twoFactorPendingBackupCodes
        : generateBackupCodes(BACKUP_CODES_PER_SET);
  });
  if (!user) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  if (alreadyEnabled) {
    // Re-running setup must not reveal the active codes of an enabled 2FA.
    return res.status(409).json({ error: 'already_enabled' });
  }

  const secret = user.twoFactorPendingSecret as string;
  const otpauthUrl = buildOtpAuthUri(user.username, secret, 'Внучок');
  // The code of the PENDING secret is still returned so the existing screen keeps working.
  // It does not weaken an active 2FA: setup is refused once 2FA is enabled.
  const currentCode = generateTotpCode(secret);

  return res.json({
    secret,
    otpauthUrl,
    currentCode,
    backupCodes: user.twoFactorPendingBackupCodes,
  });
}));

// Enable 2FA after verifying 6-digit code
app.post('/api/auth/2fa/enable', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const { code } = req.body || {};
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (cleanCode.length !== 6) {
    return res.status(400).json({ error: 'invalid_2fa_code' });
  }

  let outcome = 'invalid' as 'ok' | 'not_initialized' | 'invalid';
  const user = await store.updateUser(sessionUser.id, (u) => {
    if (!u.twoFactorPendingSecret) {
      outcome = 'not_initialized';
      return false;
    }
    const pendingCodes =
      Array.isArray(u.twoFactorPendingBackupCodes) && u.twoFactorPendingBackupCodes.length > 0
        ? u.twoFactorPendingBackupCodes
        : generateBackupCodes(BACKUP_CODES_PER_SET);
    const check = checkSecondFactor(u.twoFactorPendingSecret, pendingCodes, cleanCode);
    if (!check.ok) {
      outcome = 'invalid';
      return false;
    }
    u.twoFactorSecret = u.twoFactorPendingSecret;
    delete u.twoFactorPendingSecret;
    u.twoFactorEnabled = true;
    // If a backup code was used to confirm, it is consumed like any other use.
    u.twoFactorBackupCodes = check.remainingBackupCodes;
    delete u.twoFactorPendingBackupCodes;
    outcome = 'ok';
  });
  if (!user || outcome === 'not_initialized') {
    return res.status(400).json({ error: 'setup_not_initialized' });
  }
  if (outcome !== 'ok') {
    return res.status(400).json({ error: 'invalid_2fa_code' });
  }

  return res.json({
    status: 'enabled',
    backupCodes: user.twoFactorBackupCodes,
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
}));

// 2FA status. Never returns the live code or stored backup codes (a stolen session must not
// be enough to bypass the second factor); only how many backup codes are left.
app.get('/api/auth/2fa/info', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  return res.json({
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    backupCodes: [],
    backupCodesRemaining: (user.twoFactorBackupCodes || []).length,
    currentCode: null,
  });
}));

/** Re-authentication for sensitive 2FA operations: password AND a valid second factor. */
function reauthWithPasswordAndCode(
  user: StoredUser,
  password: unknown,
  code: unknown
): { ok: true; remainingBackupCodes: string[] } | { ok: false; error: string } {
  if (typeof password !== 'string' || !password || typeof code === 'undefined' || code === null || code === '') {
    return { ok: false, error: 'reauth_required' };
  }
  if (!verifyPasswordHash(password, user.salt, user.passwordHash)) {
    return { ok: false, error: 'wrong_password' };
  }
  const check = checkSecondFactor(user.twoFactorSecret, user.twoFactorBackupCodes, code);
  if (!check.ok) return { ok: false, error: 'invalid_2fa_code' };
  return { ok: true, remainingBackupCodes: check.remainingBackupCodes };
}

// Disable 2FA — requires the password and a current code (or an unused backup code)
app.post('/api/auth/2fa/disable', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!checkRateLimit(`2fa-reauth:${sessionUser.id}`, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }

  const { password, code } = req.body || {};
  let failure = null as string | null;
  let wasEnabled = true as boolean;
  const user = await store.updateUser(sessionUser.id, (u) => {
    if (!u.twoFactorEnabled || !u.twoFactorSecret) {
      wasEnabled = false;
      return false;
    }
    const reauth = reauthWithPasswordAndCode(u, password, code);
    if (!reauth.ok) {
      failure = reauth.error;
      return false;
    }
    u.twoFactorEnabled = false;
    delete u.twoFactorSecret;
    delete u.twoFactorPendingSecret;
    delete u.twoFactorBackupCodes;
    delete u.twoFactorPendingBackupCodes;
  });
  if (!user) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  if (!wasEnabled) {
    return res.json({ status: 'disabled', user: serializePublicUser(user) });
  }
  if (failure) {
    return res.status(failure === 'reauth_required' ? 400 : 403).json({
      error: failure,
      message: 'Для отключения двухфакторной защиты введите пароль и код из приложения или резервный код.',
    });
  }

  return res.json({
    status: 'disabled',
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
}));

// Issue a fresh set of backup codes — requires the password and a valid second factor
app.post('/api/auth/2fa/backup-codes', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!checkRateLimit(`2fa-reauth:${sessionUser.id}`, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }
  const { password, code } = req.body || {};
  let failure = null as string | null;
  let fresh = [] as string[];
  const user = await store.updateUser(sessionUser.id, (u) => {
    if (!u.twoFactorEnabled || !u.twoFactorSecret) {
      failure = 'two_factor_not_enabled';
      return false;
    }
    const reauth = reauthWithPasswordAndCode(u, password, code);
    if (!reauth.ok) {
      failure = reauth.error;
      return false;
    }
    fresh = generateBackupCodes(BACKUP_CODES_PER_SET);
    u.twoFactorBackupCodes = fresh;
  });
  if (!user || failure === 'two_factor_not_enabled') {
    return res.status(400).json({ error: 'two_factor_not_enabled' });
  }
  if (failure) {
    return res.status(failure === 'reauth_required' ? 400 : 403).json({ error: failure });
  }
  return res.json({
    status: 'ok',
    backupCodes: fresh,
    backupCodesRemaining: fresh.length,
    recoveryToken: issueRecoveryToken(user),
  });
}));

app.get('/api/auth/me', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.json({ user: null });
  }
  return res.json({
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
}));

app.post('/api/auth/sync-profile', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const {
    settings,
    completedLessons,
    reminders,
    readInstructionIds,
    completedQuizIds,
    lessonHistory,
    visitedVinniChat,
    scamChecksCount,
    notifications,
  } = req.body || {};
  // Bounded profile: rejects oversized payloads instead of growing storage without limit.
  if (
    (settings !== undefined && settings !== null && (!isPlainObject(settings) || jsonSize(settings) > 16 * 1024)) ||
    (reminders !== undefined && jsonSize(reminders) > 64 * 1024) ||
    (lessonHistory !== undefined && jsonSize(lessonHistory) > 64 * 1024) ||
    (notifications !== undefined && jsonSize(notifications) > 64 * 1024)
  ) {
    return res.status(413).json({ error: 'payload_too_large' });
  }

  const current = await store.updateUser(sessionUser.id, (u) => {
    if (settings && typeof settings === 'object') {
      u.settings = { ...(u.settings || {}), ...settings };
    }
    if (Array.isArray(completedLessons)) {
      u.completedLessons = completedLessons.filter((id: unknown) => typeof id === 'string').slice(0, 100);
    }
    if (Array.isArray(reminders)) {
      u.reminders = reminders.slice(0, 100);
    }
    if (Array.isArray(readInstructionIds)) {
      u.readInstructionIds = readInstructionIds.filter((id: unknown) => typeof id === 'string').slice(0, 200);
    }
    if (Array.isArray(completedQuizIds)) {
      u.completedQuizIds = completedQuizIds.filter((id: unknown) => typeof id === 'string').slice(0, 100);
    }
    if (Array.isArray(lessonHistory)) {
      u.lessonHistory = lessonHistory.slice(0, 100);
    }
    if (typeof visitedVinniChat === 'boolean') {
      u.visitedVinniChat = visitedVinniChat;
    }
    if (typeof scamChecksCount === 'number') {
      u.scamChecksCount = Math.max(0, Math.min(10000, scamChecksCount));
    }
    if (Array.isArray(notifications)) {
      u.notifications = notifications.slice(0, 80);
    }
  });
  if (!current) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  return res.json({ status: 'ok', user: serializePublicUser(current) });
}));

app.post('/api/auth/logout', ah(async (req: Request, res: Response) => {
  const token = sessionTokenOf(req);
  if (token) {
    await store.deleteSession(token);
  }
  res.clearCookie('vnuchok_session');
  return res.json({ status: 'ok' });
}));

// Change the password (audit SEC-16): the current password (and a 2FA code when 2FA is on) is required, every OTHER sign-in of the
// account ends at once (a stolen session dies with the old password), and the person gets a fresh recovery token.
app.post('/api/auth/change-password', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  // Only FAILED proofs of identity (wrong current password or code) count towards the limit, not typos in the new password.
  const pwFailKey = `pw-change-fail:${user.id}`;
  if (rateLimiter.isBlocked(pwFailKey, 5)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Слишком много неверных попыток. Подождите 15 минут.' });
  }
  const { currentPassword, newPassword, code } = req.body || {};
  if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string' || !newPassword) {
    return res.status(400).json({ error: 'missing_fields', message: 'Введите текущий и новый пароль.' });
  }
  if (!verifyPasswordHash(currentPassword, user.salt, user.passwordHash)) {
    rateLimiter.hit(pwFailKey, 5, 15 * 60 * 1000);
    return res.status(403).json({ error: 'wrong_password', message: 'Текущий пароль неверен. Пароль не изменён.' });
  }
  let remainingBackupCodes: string[] | null = null;
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    if (typeof code === 'undefined' || code === null || code === '') {
      return res.status(400).json({ error: 'two_factor_required', message: 'Введите код из приложения-аутентификатора или резервный код.' });
    }
    const check = checkSecondFactor(user.twoFactorSecret, user.twoFactorBackupCodes, code);
    if (!check.ok) {
      rateLimiter.hit(pwFailKey, 5, 15 * 60 * 1000);
      return res.status(403).json({ error: 'invalid_2fa_code', message: 'Код не подошёл. Пароль не изменён.' });
    }
    if (check.method === 'backup') remainingBackupCodes = check.remainingBackupCodes;
  }
  const passVal = validatePassword(newPassword);
  if (!passVal.valid) {
    return res.status(400).json({ error: passVal.error || 'weak_password', message: 'Новый пароль слишком простой.' });
  }
  if (newPassword === currentPassword) {
    return res.status(400).json({ error: 'same_password', message: 'Новый пароль должен отличаться от текущего.' });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(newPassword, salt);
  const updated = await store.updateUser(user.id, (u) => {
    u.salt = salt;
    u.passwordHash = passwordHash;
    if (remainingBackupCodes) u.twoFactorBackupCodes = remainingBackupCodes;
  });
  if (!updated) return res.status(404).json({ error: 'user_not_found' });
  const ended = await store.deleteUserSessions(user.id, sessionTokenOf(req));
  rateLimiter.reset(pwFailKey);
  rateLimiter.reset(`login-fail:${normalizeUsernameLookup(user.username).slice(0, 120)}`);
  return res.json({ status: 'ok', otherSessionsEnded: ended, recoveryToken: issueRecoveryToken(updated) });
}));

// «Sign out everywhere»: ends every session of the account, this one included.
app.post('/api/auth/logout-all', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const ended = await store.deleteUserSessions(user.id);
  res.clearCookie('vnuchok_session');
  return res.json({ status: 'ok', sessionsEnded: ended });
}));

app.post('/api/auth/favorites/toggle', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const { instructionId } = req.body || {};
  if (!instructionId || typeof instructionId !== 'string' || instructionId.length > 200) {
    return res.status(400).json({ error: 'invalid_id' });
  }
  const current = await store.updateUser(user.id, (u) => {
    const favorites = Array.isArray(u.favorites) ? u.favorites : [];
    const idx = favorites.indexOf(instructionId);
    if (idx !== -1) favorites.splice(idx, 1);
    else favorites.push(instructionId);
    u.favorites = favorites.slice(0, 500);
  });
  if (!current) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  return res.json({ favorites: current.favorites });
}));

app.delete('/api/auth/account', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  // Deleting an account cannot be undone, so a stolen or forgotten signed-in session is not enough: the person confirms with
  // the password (and a code from the authenticator or a backup code when two-factor is on).
  if (!checkRateLimit(`account-delete:${user.id}`, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Слишком много попыток подтверждения. Подождите 15 минут.' });
  }
  const { password: confirmPassword, code: confirmCode } = req.body || {};
  if (typeof confirmPassword !== 'string' || !confirmPassword) {
    return res.status(400).json({ error: 'reauth_required', message: 'Для удаления аккаунта введите пароль.' });
  }
  if (!verifyPasswordHash(confirmPassword, user.salt, user.passwordHash)) {
    return res.status(403).json({ error: 'wrong_password', message: 'Неверный пароль. Аккаунт не удалён.' });
  }
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    if (typeof confirmCode === 'undefined' || confirmCode === null || confirmCode === '') {
      return res.status(400).json({ error: 'two_factor_required', message: 'Введите код из приложения-аутентификатора или резервный код.' });
    }
    if (!checkSecondFactor(user.twoFactorSecret, user.twoFactorBackupCodes, confirmCode).ok) {
      return res.status(403).json({ error: 'invalid_2fa_code', message: 'Код не подошёл. Аккаунт не удалён.' });
    }
  }
  // Write-ahead (audit H3, D-08): the deletion is written to the journal FIRST and read back. If that fails,
  // nothing is deleted. Then one atomic database operation removes the account, sessions, conversations, family
  // links, video rooms and the health diary, and a tombstone prevents restoring the id with a recovery token.
  try {
    await deleteAccount(store, deletionRuntime?.journal ?? null, user.id);
  } catch (err: any) {
    if (err instanceof JournalUnavailableError) {
      console.error(`[deletion] журнал недоступен — удаление аккаунта отклонено, ничего не удалено (${(err.cause as any)?.code || 'error'})`);
      return res.status(503).json({
        error: 'deletion_journal_unavailable',
        message: 'Сейчас не удаётся надёжно удалить аккаунт. Ничего не удалено — попробуйте позже.',
      });
    }
    // The journal already knows about the deletion: it is finished automatically, and can be repeated safely.
    console.error(`[deletion] удаление аккаунта прервано, будет завершено автоматически (${err?.code || 'error'})`);
    void deletionRuntime?.reconcileNow();
    return res.status(500).json({
      error: 'deletion_incomplete',
      message: 'Удаление начато, но не завершено. Оно будет завершено автоматически; можно повторить запрос.',
    });
  }
  deletionRuntime?.afterEvent();
  res.clearCookie('vnuchok_session');
  return res.json({ status: 'deleted' });
}));

// ----------------- Семейный круг (Family Circle) API -----------------
app.get('/api/family/links', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.json({ links: [] });
  }
  return res.json({ links: await store.listFamilyLinksForUser(user.id) });
}));

app.post('/api/family/invite', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized', message: 'Войдите в аккаунт, чтобы создать семейное приглашение.' });
  }
  const existingPending = await store.findPendingInviteByPrimary(user.id);
  if (existingPending && Date.now() - existingPending.createdAt <= FAMILY_INVITE_TTL_MS) {
    return res.json({ status: 'ok', link: existingPending });
  }
  if (existingPending) {
    // The old code has expired: it is withdrawn and a fresh one is issued below.
    await store.updateFamilyLink(existingPending.id, (l) => {
      if (l.status !== 'pending') return false;
      l.status = 'revoked';
      l.updatedAt = Date.now();
    });
  }

  if (!checkRateLimit(`fam-invite:${user.id}`, 10, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Слишком много приглашений. Попробуйте позже.' });
  }
  // 48 random bits (12 hex chars). Older 6-char codes stay valid; the client validator accepts 6–12 chars.
  const rawHex = crypto.randomBytes(6).toString('hex').toUpperCase();
  const inviteCode = `FAM-${rawHex}`;
  const now = Date.now();
  const newLink: StoredFamilyLink = {
    id: `fam_${now}_${crypto.randomBytes(3).toString('hex')}`,
    inviteCode,
    primaryUserId: user.id,
    primaryUsername: user.username,
    status: 'pending',
    // Nothing is allowed until the primary person turns each right on (audit B-07).
    permissions: { ...NEW_LINK_RIGHTS },
    sharedInstructions: [],
    createdAt: now,
    updatedAt: now,
  };
  await store.createFamilyLink(newLink);
  return res.json({ status: 'ok', link: newLink });
}));

app.post('/api/family/accept', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized', message: 'Войдите в свой аккаунт, чтобы принять приглашение родственника.' });
  }
  // Invite codes are short: limit guessing per account and per address.
  const ip = clientIpOf(req);
  if (
    !checkRateLimit(`fam-accept:user:${user.id}`, 10, 15 * 60 * 1000) ||
    !checkRateLimit(`fam-accept:ip:${ip}`, 20, 15 * 60 * 1000)
  ) {
    return res.status(429).json({
      error: 'rate_limited',
      message: 'Слишком много попыток ввода кода. Подождите 15 минут и попробуйте снова.',
    });
  }
  const rawCode = String(req.body?.inviteCode || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!rawCode) {
    return res.status(400).json({ error: 'invalid_code', message: 'Укажите код приглашения (например, FAM-1A2B3C).' });
  }

  const result = await store.acceptFamilyInvite(rawCode, user.id, user.username, Date.now());
  if (result.status === 'not_found') {
    return res.status(404).json({ error: 'not_found', message: 'Приглашение не найдено или уже было использовано.' });
  }
  if (result.status === 'expired') {
    return res.status(410).json({ error: 'expired', message: 'Срок действия приглашения истёк. Попросите родственника создать новое.' });
  }
  if (result.status === 'self_invite') {
    return res.status(400).json({ error: 'self_invite', message: 'Нельзя привязать свой собственный аккаунт к самому себе.' });
  }
  return res.json({ status: 'ok', link: result.link });
}));

app.patch('/api/family/links/:id/permissions', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const linkId = String(req.params.id);
  const existing = await store.getFamilyLink(linkId);
  if (!existing || existing.status === 'revoked') {
    return res.status(404).json({ error: 'not_found' });
  }
  // Only primary user can manage permissions
  if (existing.primaryUserId !== user.id) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Только основной пользователь может изменять разрешения семейного доступа.',
    });
  }

  const { allowShareInstructions, allowSharedReminders, allowSendTips, helperRole } = req.body || {};
  const link = await store.updateFamilyLink(linkId, (l) => {
    // Re-checked under the lock (the link might have been revoked meanwhile).
    if (l.status === 'revoked' || l.primaryUserId !== user.id) return false;
    if (typeof allowShareInstructions === 'boolean') l.permissions.allowShareInstructions = allowShareInstructions;
    if (typeof allowSharedReminders === 'boolean') l.permissions.allowSharedReminders = allowSharedReminders;
    if (typeof allowSendTips === 'boolean') l.permissions.allowSendTips = allowSendTips;
    if (helperRole === 'helper' || helperRole === 'coordinator') l.helperRole = helperRole;
    l.updatedAt = Date.now();
  });
  return res.json({ status: 'ok', link });
}));

app.post('/api/family/links/:id/share', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const linkId = String(req.params.id);
  const existing = await store.getFamilyLink(linkId);
  if (!existing || existing.status !== 'active') {
    return res.status(404).json({ error: 'not_found' });
  }
  if (existing.primaryUserId !== user.id && existing.helperUserId !== user.id) {
    return res.status(403).json({ error: 'forbidden' });
  }
  const {
    type,
    instructionId,
    title,
    note,
    externalUrl,
    lessonId,
    reminderDate,
    reminderTime,
  } = req.body || {};

  const cleanType: ShareType = SHARE_TYPES.includes(type) ? type : 'instruction';

  // Enforced here, not only in the interface (server/familyPermissions.ts); the primary person is never restricted.
  const permissionError = (l: StoredFamilyLink): string | null => (l.helperUserId !== user.id ? null : shareDenied(l.permissions, cleanType));
  const denied = permissionError(existing);
  if (denied) {
    return res.status(403).json({ error: 'permission_denied', message: denied });
  }

  if (!title) {
    return res.status(400).json({ error: 'missing_fields' });
  }
  // Only ordinary web links may be sent to a relative (no javascript:, data:, file: …).
  if (externalUrl) {
    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(String(externalUrl));
    } catch {
      parsedUrl = null;
    }
    if (!parsedUrl || (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:')) {
      return res.status(400).json({ error: 'invalid_url', message: 'Можно отправлять только ссылки, начинающиеся с https://' });
    }
  }

  const itemId = `fitem_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  let raceDenied = false as boolean;
  const link = await store.updateFamilyLink(linkId, (l) => {
    // Membership and permissions are re-checked under the lock.
    if (l.status !== 'active' || (l.primaryUserId !== user.id && l.helperUserId !== user.id) || permissionError(l)) {
      raceDenied = true;
      return false;
    }
    l.sharedInstructions.unshift({
      id: itemId,
      type: cleanType,
      instructionId: sanitizeText(String(instructionId || itemId), 100),
      title: sanitizeText(String(title), 200),
      sharedBy: user.username,
      note: note ? sanitizeText(String(note), 400) : undefined,
      externalUrl: externalUrl ? sanitizeText(String(externalUrl), 300) : undefined,
      lessonId: lessonId ? sanitizeText(String(lessonId), 100) : undefined,
      reminderDate: reminderDate ? sanitizeText(String(reminderDate), 40) : undefined,
      reminderTime: reminderTime ? sanitizeText(String(reminderTime), 20) : undefined,
      status: 'pending',
      sharedAt: Date.now(),
    });
    l.sharedInstructions = l.sharedInstructions.slice(0, 40);
    l.updatedAt = Date.now();
  });
  if (!link || raceDenied) {
    return res.status(403).json({ error: 'forbidden' });
  }
  return res.json({ status: 'ok', link });
}));

app.post('/api/family/links/:id/respond', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const linkId = String(req.params.id);
  const existing = await store.getFamilyLink(linkId);
  if (!existing || existing.status !== 'active') {
    return res.status(404).json({ error: 'not_found' });
  }
  if (existing.primaryUserId !== user.id && existing.helperUserId !== user.id) {
    return res.status(403).json({ error: 'forbidden' });
  }
  const { itemId, decision } = req.body || {};
  if (!itemId || !['accepted', 'declined'].includes(decision)) {
    return res.status(400).json({ error: 'invalid_payload' });
  }
  let ownItem = false as boolean;
  const link = await store.updateFamilyLink(linkId, (l) => {
    if (l.status !== 'active' || (l.primaryUserId !== user.id && l.helperUserId !== user.id)) return false;
    const targetItem = l.sharedInstructions.find((it) => it.id === itemId || it.instructionId === itemId);
    if (!targetItem) return false;
    // Only the recipient decides; the sender cannot accept their own suggestion on the other person's behalf.
    if (normalizeUsernameLookup(targetItem.sharedBy) === normalizeUsernameLookup(user.username)) {
      ownItem = true;
      return false;
    }
    targetItem.status = decision;
    l.updatedAt = Date.now();
  });
  if (ownItem) {
    return res.status(403).json({ error: 'forbidden', message: 'Решение принимает получатель.' });
  }
  return res.json({ status: 'ok', link });
}));

app.post('/api/family/links/:id/revoke', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const linkId = String(req.params.id);
  const existing = await store.getFamilyLink(linkId);
  if (!existing) {
    return res.status(404).json({ error: 'not_found' });
  }
  if (existing.primaryUserId !== user.id && existing.helperUserId !== user.id) {
    return res.status(403).json({ error: 'forbidden' });
  }
  await store.updateFamilyLink(linkId, (l) => {
    if (l.primaryUserId !== user.id && l.helperUserId !== user.id) return false;
    l.status = 'revoked';
    l.updatedAt = Date.now();
  });
  return res.json({ status: 'revoked' });
}));

// ----------------- API Telemetry Middleware -----------------
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  platformTelemetry.totalApiRequests += 1;
  res.on('finish', () => {
    const duration = Date.now() - start;
    platformTelemetry.responseTimesMs.push(duration);
    if (platformTelemetry.responseTimesMs.length > 200) {
      platformTelemetry.responseTimesMs.shift();
    }
    if (res.statusCode >= 400) {
      if (req.path.startsWith('/auth')) {
        platformTelemetry.authErrorsCount += 1;
        recordPlatformEvent('auth_error', `Код ответа ${res.statusCode} при обращении к авторизации`, req.path);
      } else if (res.statusCode >= 500) {
        platformTelemetry.apiErrorsCount += 1;
        recordPlatformEvent('api_error', `Ошибка сервера ${res.statusCode}`, req.path);
      }
    }
  });
  next();
});

// ----------------- Real Weather API (Stage 5: Утренний Винни / Мой день) -----------------
const weatherCache = new Map<
  string,
  {
    cityId: string;
    cityName: string;
    temperatureC: number;
    windSpeedKmh: number;
    weatherCode: number;
    description: string;
    icon: string;
    fetchedAt: number;
    source: string;
  }
>();

app.get('/api/weather', async (req: Request, res: Response) => {
  const cityId = String(req.query.city || 'moscow').trim().toLowerCase();
  const cityConfig =
    RUSSIAN_CITIES_COORDS.find((c) => c.id === cityId) || RUSSIAN_CITIES_COORDS[0];

  const cached = weatherCache.get(cityConfig.id);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return res.json({ status: 'ok', weather: cached });
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${cityConfig.lat}&longitude=${cityConfig.lon}&current=temperature_2m,wind_speed_10m,weather_code&timezone=auto`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (response.ok) {
      const data = (await response.json()) as any;
      const current = data?.current || {};
      const temp = typeof current.temperature_2m === 'number' ? Math.round(current.temperature_2m) : null;
      const wind = typeof current.wind_speed_10m === 'number' ? Math.round(current.wind_speed_10m) : 0;
      const code = typeof current.weather_code === 'number' ? current.weather_code : 0;

      if (temp !== null) {
        const wmo = interpretWmoWeatherCode(code);
        const entry = {
          cityId: cityConfig.id,
          cityName: cityConfig.name,
          temperatureC: temp,
          windSpeedKmh: wind,
          weatherCode: code,
          description: wmo.description,
          icon: wmo.icon,
          fetchedAt: Date.now(),
          source: 'Open-Meteo метеосервис (реальные данные)',
        };
        weatherCache.set(cityConfig.id, entry);
        return res.json({ status: 'ok', weather: entry });
      }
    }
  } catch {
    // Fall back to cached entry if available, or report unavailable honestly
  }

  if (cached) {
    return res.json({ status: 'ok', weather: cached, stale: true });
  }
  return res.json({
    status: 'unavailable',
    weather: null,
    message: 'Внешний метеосервис временно недоступен. Погода обновится автоматически при следующем подключении.',
  });
});

// ----------------- Семейные видеовстречи (Stage 7: Family Video Meetings) -----------------
/** Public shape of a room: no internal user ids; joinUrl/hostName are the names the UI reads. */
function serializeVideoRoom(r: StoredVideoRoom) {
  return {
    id: r.id,
    roomCode: r.roomCode,
    title: r.title,
    hostUsername: r.hostUsername,
    hostName: r.hostUsername,
    jitsiRoomName: r.jitsiRoomName,
    jitsiUrl: r.jitsiUrl,
    joinUrl: r.jitsiUrl,
    createdAt: r.createdAt,
  };
}

// Only the signed-in person's own rooms and rooms of their active family circle are listed.
app.get('/api/family/video-rooms', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized', rooms: [] });
  }
  const circle = await store.activeCircleUserIds(sessionUser.id);
  const rooms = (await store.listVideoRoomsByHosts([...circle], 20)).map(serializeVideoRoom);
  return res.json({ status: 'ok', rooms });
}));

app.post('/api/family/video-rooms', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({
      error: 'unauthorized',
      message: 'Войдите в аккаунт, чтобы создать семейную видеовстречу.',
    });
  }
  if (!checkRateLimit(`vroom:${sessionUser.id}`, 10, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Слишком много новых комнат. Попробуйте позже.' });
  }
  const { title } = req.body || {};
  const cleanTitle =
    sanitizeText(String(title || 'Семейная видеовстреча «Внучок»'), 100) ||
    'Семейная видеовстреча «Внучок»';
  const roomCode = `FAM-VIDEO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  // The public meeting address carries 128 random bits so it cannot be guessed.
  const jitsiRoomName = `VnuchokFamilyCare_${crypto.randomBytes(16).toString('hex')}`;
  const room: StoredVideoRoom = {
    id: `vroom_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    roomCode,
    title: cleanTitle,
    hostUsername: sessionUser.username,
    hostUserId: sessionUser.id,
    jitsiRoomName,
    jitsiUrl: `https://meet.jit.si/${jitsiRoomName}`,
    createdAt: Date.now(),
  };
  await store.createVideoRoom(room);
  return res.json({ status: 'ok', room: serializeVideoRoom(room) });
}));

// ----------------- Центр предложений и Обратной связи 10.0 API -----------------
app.get('/api/suggestions', ah(async (_req: Request, res: Response) => {
  // Public suggestions list NEVER exposes private user tickets or screenshots of other users
  const items = (await listSuggestionsOrDefaults())
    .filter((item: any) => !item.isPrivateTicket)
    .map((item: any) => ({
      ...item,
      ownerClientToken: undefined,
      // Internal account ids are not published in the public list.
      userId: undefined,
    }));
  return res.json({ items });
}));

app.get('/api/feedback-tickets/mine', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  const clientToken = String(req.headers['x-feedback-token'] || req.query.clientToken || '').trim();
  const mine = (await listSuggestionsOrDefaults())
    .filter((item: any) => {
      if (isAdminUser(sessionUser)) return true;
      if (sessionUser?.id && item.userId && item.userId === sessionUser.id) return true;
      if (clientToken && clientToken.length >= 8 && item.ownerClientToken === clientToken) return true;
      return false;
    })
    .map((item: any) => ({
      ...item,
      ownerClientToken: undefined,
    }));

  return res.json({ items: mine });
}));

app.post('/api/suggestions', ah(async (req: Request, res: Response) => {
  const clientIp = clientIpOf(req);
  if (!checkRateLimit(`sug:${clientIp}`, 12, 60000)) {
    return res.status(429).json({
      error: 'rate_limited',
      message: 'Пожалуйста, подождите минуту перед отправкой следующего обращения.',
    });
  }

  const sessionUser = await getSessionUser(req);
  const {
    category,
    title,
    description,
    rating,
    authorName,
    screenshotDataUrl,
    isPrivateTicket,
    clientToken,
  } = req.body || {};
  const validCategories = ['feature', 'bug', 'question', 'instruction', 'wish', 'rating'];
  const cleanCategory = validCategories.includes(category) ? category : 'wish';
  const cleanTitle = sanitizeText(String(title || ''), 160);
  const cleanDesc = sanitizeText(String(description || ''), 1500);

  if (!cleanTitle || cleanTitle.length < 3) {
    return res.status(400).json({ error: 'invalid_title', message: 'Пожалуйста, напишите краткий заголовок (не менее 3 символов).' });
  }
  if (!cleanDesc || cleanDesc.length < 5) {
    return res.status(400).json({ error: 'invalid_description', message: 'Пожалуйста, опишите ваше обращение подробнее.' });
  }

  const cleanRating =
    typeof rating === 'number' && rating >= 1 && rating <= 5 ? Math.round(rating) : undefined;
  const displayAuthor = sessionUser
    ? sessionUser.username
    : sanitizeText(String(authorName || 'Пользователь «Внучка»'), 60) || 'Пользователь «Внучка»';

  const safeScreenshot =
    typeof screenshotDataUrl === 'string' &&
    screenshotDataUrl.startsWith('data:image/') &&
    screenshotDataUrl.length < 700000
      ? screenshotDataUrl
      : undefined;

  const entry: StoredSuggestion = {
    id: `sug_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    category: cleanCategory,
    title: cleanTitle,
    description: cleanDesc,
    rating: cleanRating,
    authorName: displayAuthor,
    userId: sessionUser?.id,
    ownerClientToken: typeof clientToken === 'string' ? clientToken.slice(0, 64) : undefined,
    screenshotDataUrl: safeScreenshot,
    isPrivateTicket: Boolean(isPrivateTicket || cleanCategory === 'bug' || cleanCategory === 'question' || safeScreenshot),
    status: 'new',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  // The built-in examples become real rows on the first write (as the JSON format always did).
  await store.ensureSuggestionsSeeded(DEFAULT_SUGGESTIONS);
  // Quotas refuse the NEW ticket; existing tickets are never deleted to make room (audit H1).
  const created = await store.createSuggestion(entry, SUGGESTION_LIMITS);
  if (created.status === 'quota_exceeded') {
    return res.status(429).json({
      error: 'quota_exceeded',
      message:
        created.scope === 'anonymous'
          ? 'Лимит анонимных обращений исчерпан. Войдите в аккаунт, чтобы отправить обращение.'
          : created.scope === 'user'
            ? 'Вы отправили слишком много обращений. Дождитесь ответа на предыдущие.'
            : 'Приём обращений временно приостановлен. Попробуйте позже.',
    });
  }
  return res.json({ status: 'ok', item: { ...entry, ownerClientToken: undefined } });
}));

app.post('/api/suggestions/claim-admin', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized', message: 'Сначала войдите в свой аккаунт.' });
  }
  // Allow-list mode: administrators are defined only by ADMIN_USER_IDS on the server.
  // No code mode without a strong ADMIN_SECRET_CODE (there is no default value any more).
  if (ADMIN_USER_IDS.size > 0 || !ADMIN_SECRET_CODE) {
    return res.status(403).json({
      error: 'admin_claim_disabled',
      message: 'Получение прав администратора по коду отключено на сервере. Обратитесь к владельцу проекта.',
    });
  }
  // Brute-force protection: 5 attempts per 15 minutes per account and per address.
  const ip = clientIpOf(req);
  const userKey = `admin-claim:user:${sessionUser.id}`;
  const ipKey = `admin-claim:ip:${ip}`;
  const windowMs = 15 * 60 * 1000;
  if (rateLimiter.isBlocked(userKey, 5) || rateLimiter.isBlocked(ipKey, 5)) {
    return res.status(429).json({
      error: 'rate_limited',
      message: 'Слишком много попыток. Подождите 15 минут.',
    });
  }
  const { code } = req.body || {};
  if (typeof code !== 'string' || !constantTimeEqual(code.trim(), ADMIN_SECRET_CODE)) {
    rateLimiter.hit(userKey, 5, windowMs);
    rateLimiter.hit(ipKey, 5, windowMs);
    platformTelemetry.authErrorsCount += 1;
    recordPlatformEvent('auth_error', 'Неудачная попытка подтверждения кода администратора', '/api/suggestions/claim-admin');
    return res.status(403).json({ error: 'invalid_admin_code', message: 'Неверный код владельца проекта.' });
  }
  const current = await store.updateUser(sessionUser.id, (u) => {
    u.isAdmin = true;
    u.adminGrantedAt = Date.now();
  });
  if (!current) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  recordPlatformEvent('system_info', `Подтверждены права администратора`, '/api/suggestions/claim-admin');
  return res.json({ status: 'ok', user: serializePublicUser(current) });
}));

app.patch('/api/suggestions/:id', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser || !isAdminUser(sessionUser)) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Доступ запрещён: требуется подтверждённая роль администратора на сервере.',
    });
  }
  const { status, adminNote } = req.body || {};
  await store.ensureSuggestionsSeeded(DEFAULT_SUGGESTIONS);
  const target = await store.updateSuggestion(String(req.params.id), (s) => {
    if (['new', 'accepted', 'in_progress', 'resolved', 'planned', 'implemented', 'rejected'].includes(status)) {
      s.status = status;
    }
    if (typeof adminNote === 'string') {
      s.adminNote = sanitizeText(adminNote, 400);
    }
    s.updatedAt = Date.now();
  });
  if (!target) {
    return res.status(404).json({ error: 'not_found' });
  }
  return res.json({ status: 'ok', item: target });
}));

app.delete('/api/suggestions/:id', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  if (!sessionUser || !isAdminUser(sessionUser)) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Доступ запрещён: требуется подтверждённая роль администратора на сервере.',
    });
  }
  await store.ensureSuggestionsSeeded(DEFAULT_SUGGESTIONS);
  await store.deleteSuggestion(String(req.params.id));
  return res.json({ status: 'deleted' });
}));

// ----------------- Stage 10: Client Error Reporting & Protected Admin Status API -----------------
app.post('/api/telemetry/client-error', (req: Request, res: Response) => {
  if (!checkRateLimit(`telemetry:${clientIpOf(req)}`, 30, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }
  const { message, pageUrl } = req.body || {};
  platformTelemetry.clientErrorsCount += 1;
  recordPlatformEvent(
    'client_error',
    sanitizeText(String(message || 'Ошибка клиентского интерфейса'), 180),
    sanitizeText(String(pageUrl || '/'), 80)
  );
  return res.json({ status: 'recorded' });
});

app.get('/api/admin/status', ah(async (req: Request, res: Response) => {
  const sessionUser = await getSessionUser(req);
  // Strictly enforce server-side admin role verification
  if (!sessionUser || !isAdminUser(sessionUser)) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Доступ к Центру состояния платформы разрешён только администраторам, подтверждённым на сервере.',
    });
  }

  const [userStats, conversationsCount, suggestionsCount, familyLinksCount, activeSessionsCount, storageHealth] =
    await Promise.all([
      store.userStats(),
      store.countConversations(),
      store.countSuggestions(),
      store.countFamilyLinks(),
      store.countActiveSessions(Date.now()),
      store.healthCheck(),
    ]);

  const avgResponseTimeMs =
    platformTelemetry.responseTimesMs.length > 0
      ? Math.round(
          platformTelemetry.responseTimesMs.reduce((a, b) => a + b, 0) /
            platformTelemetry.responseTimesMs.length
        )
      : 4;

  const geminiKeyConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 10
  );

  return res.json({
    status: 'ok',
    metrics: {
      appStatus: 'Работает штатно (Внучок Декабрь 2026 / 10.0)',
      serverStatus: 'Активен (Express + Vite SPA)',
      uptimeSeconds: Math.floor((Date.now() - platformTelemetry.startedAt) / 1000),
      geminiAvailable: geminiKeyConfigured,
      geminiStatusLabel: geminiKeyConfigured
        ? 'Подключён (gemini-3.8-flash + локальная база знаний Винни)'
        : 'Автономный интеллектуальный движок Винни (ключ Gemini не задан)',
      databaseStatus: storageHealth.ok
        ? store.kind === 'postgres'
          ? 'Исправна (PostgreSQL)'
          : 'Исправна (JSON-хранилище)'
        : 'Недоступна — проверьте подключение к хранилищу',
      storageBackend: store.kind,
      // Moved here from the public health endpoint: only an administrator sees installation details.
      memoryUsageMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      aiBudget: aiBudgetLimiter.getStats(),
      backupVerified: lastBackupStatus.ok,
      deletionJournal: deletionRuntime ? deletionRuntime.status() : { mode: 'not_started', lastReconcile: null },
      lastBackupAt: lastBackupStatus.at,
      totalApiRequests: platformTelemetry.totalApiRequests,
      apiErrorsCount: platformTelemetry.apiErrorsCount,
      authErrorsCount: platformTelemetry.authErrorsCount,
      clientErrorsCount: platformTelemetry.clientErrorsCount,
      avgResponseTimeMs,
      activeSessionsCount,
      registeredUsersCount: userStats.total,
      conversationsCount,
      feedbackTicketsCount: suggestionsCount,
      familyLinksCount,
      recentEvents: platformTelemetry.recentEvents.slice(0, 20),
      // Security configuration state (statuses only, never values)
      securityConfig: {
        sessionSecret: sessionSecretCheck.status,
        accountRecoveryTokens: RECOVERY_KEY ? 'enabled' : 'disabled',
        adminMode: ADMIN_USER_IDS.size > 0 ? 'allowlist' : ADMIN_SECRET_CODE ? 'code' : 'disabled',
      },
      accountRecovery: { ...recoveryStats },
      accountsRecovered: userStats.recovered,
    },
  });
}));

// ----------------- Conversation History API -----------------
app.get('/api/chat/conversations', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.json({ conversations: [] });
  }
  return res.json({ conversations: await store.listConversations(user.id) });
}));

app.post('/api/chat/conversations', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  if (!checkRateLimit(`convo-save:${user.id}`, 60, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }
  const { id, title, messages } = req.body || {};
  if (typeof id !== 'string' || !id || id.length > 120 || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'invalid_data' });
  }
  // Keep only well-formed messages; bound text length and overall size.
  const cleanMessages = messages
    .slice(-50)
    .filter(
      (m: any) =>
        isPlainObject(m) && (m.role === 'user' || m.role === 'bot') && typeof m.text === 'string'
    )
    .map((m: any) => ({ ...m, text: m.text.slice(0, 8000) }));
  if (jsonSize(cleanMessages) > 256 * 1024) {
    return res.status(413).json({ error: 'payload_too_large' });
  }

  const rawTitle =
    typeof title === 'string' && title.trim()
      ? title
      : typeof cleanMessages[0]?.text === 'string'
        ? cleanMessages[0].text
        : 'Разговор с Винни';
  // Ownership: the (owner, id) pair is the key, so one person can never replace another's conversation.
  const convoEntry: StoredConversation = {
    id,
    userId: user.id,
    title: rawTitle.slice(0, 50),
    messages: cleanMessages,
    updatedAt: Date.now(),
  };
  await store.upsertConversation(convoEntry);
  return res.json({ status: 'ok', conversation: convoEntry });
}));

app.delete('/api/chat/conversations/:id', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  await store.deleteConversation(user.id, String(req.params.id));
  return res.json({ status: 'deleted' });
}));

app.delete('/api/chat/conversations', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  await store.deleteAllConversations(user.id);
  return res.json({ status: 'cleared' });
}));

// ----------------- Health diary (opt-in server copy) -----------------
// The diary is kept on the device by default. A copy is stored on the server only after the person
// gives consent, and that consent is RECORDED ON THE SERVER (time + version of the consent text). A flag
// sent by a client is never trusted (audit H7). The copy is readable only by its owner; withdrawing the
// consent deletes the copy atomically, and no device can bring it back afterwards. Demo records
// (bp-seed-*, med-seed-*) are not personal data and are never stored.
const MAX_HEALTH_ENTRIES = 2000;

function sanitizeHealthList(list: unknown): any[] | null {
  if (!Array.isArray(list) || list.length > MAX_HEALTH_ENTRIES) return null;
  const out: any[] = [];
  for (const item of list) {
    if (!isPlainObject(item) || typeof item.id !== 'string' || item.id.length > 100) return null;
    if (isDemoRecordId(item.id)) continue;
    out.push(item);
  }
  return out;
}

app.get('/api/health-diary', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const consent = user.healthDiaryConsent;
  const stored = await store.getHealthDiary(user.id);
  // A consent covers only what was written AFTER it. A copy that predates the consent (stored by a version
  // before P1.2, when the server recorded no consent) is never returned, not even after a new consent: it may
  // hold another person's readings (audit C3). It stays untouched until the person deletes it
  // (DELETE /api/health-diary) or their next save replaces it. `legacyCopy` lets the client offer that.
  const record = consent && stored && stored.updatedAt >= consent.at ? stored : null;
  return res.json({
    consent: Boolean(consent),
    consentAt: consent?.at ?? null,
    consentVersion: consent?.version ?? null,
    stored: Boolean(record),
    legacyCopy: Boolean(stored) && !record,
    data: record?.data ?? null,
    updatedAt: record?.updatedAt ?? null,
  });
}));

app.post('/api/health-diary/consent', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!checkRateLimit(`health-consent:${user.id}`, 20, 60 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }
  if (req.body?.version !== HEALTH_DIARY_CONSENT_VERSION) {
    return res.status(400).json({
      error: 'unknown_consent_version',
      message: 'Текст согласия обновился. Обновите страницу и подтвердите согласие ещё раз.',
    });
  }
  const granted = await store.grantHealthDiaryConsent(user.id, { at: Date.now(), version: HEALTH_DIARY_CONSENT_VERSION });
  if (!granted) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  const fresh = await store.getUserById(user.id);
  return res.json({ status: 'ok', consentAt: fresh?.healthDiaryConsent?.at ?? null });
}));

app.put('/api/health-diary', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!checkRateLimit(`health-diary:${user.id}`, 60, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }
  // `consent` in the body (sent by older clients) is deliberately ignored.
  const bp = sanitizeHealthList(req.body?.bloodPressure);
  const meds = sanitizeHealthList(req.body?.medications);
  if (!bp || !meds) {
    return res.status(400).json({ error: 'invalid_data' });
  }
  const data = { bloodPressure: bp, medications: meds };
  if (jsonSize(data) > 512 * 1024) {
    return res.status(413).json({ error: 'payload_too_large' });
  }
  const record = { data, updatedAt: Date.now() };
  const written = await store.putHealthDiaryWithConsent(user.id, record);
  if (written === 'no_user') {
    return res.status(404).json({ error: 'user_not_found' });
  }
  if (written === 'no_consent') {
    return res.status(403).json({
      error: 'consent_required',
      message: 'Копия дневника в аккаунте выключена. Включите её и подтвердите согласие.',
    });
  }
  return res.json({ status: 'ok', updatedAt: record.updatedAt });
}));

// Withdraws the consent: the copy is deleted and the consent removed in one atomic step.
app.delete('/api/health-diary', ah(async (req: Request, res: Response) => {
  const user = await getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  let revoked: 'revoked' | 'not_found';
  try {
    // Write-ahead (audit H3): the withdrawal is journaled first, so an older backup can never bring the consent
    // or the diary back. If the journal is down, nothing changes and the person is told so.
    revoked = await revokeHealthConsent(store, deletionRuntime?.journal ?? null, user.id);
  } catch (err: any) {
    if (err instanceof JournalUnavailableError) {
      console.error(`[deletion] журнал недоступен — отзыв согласия отклонён, дневник не тронут (${(err.cause as any)?.code || 'error'})`);
      return res.status(503).json({
        error: 'deletion_journal_unavailable',
        message: 'Сейчас не удаётся надёжно отозвать согласие. Ничего не изменено — попробуйте позже.',
      });
    }
    console.error(`[deletion] отзыв согласия прерван, будет завершён автоматически (${err?.code || 'error'})`);
    void deletionRuntime?.reconcileNow();
    return res.status(500).json({ error: 'consent_revoke_incomplete', message: 'Отзыв начат, но не завершён. Он будет завершён автоматически; можно повторить запрос.' });
  }
  if (revoked === 'not_found') {
    return res.status(404).json({ error: 'user_not_found' });
  }
  deletionRuntime?.afterEvent();
  return res.json({ status: 'deleted', consent: false });
}));

// ----------------- Google Play TWA Digital Asset Links -----------------
// Honest by construction (server/androidLinks.ts): only real certificate fingerprints are ever served; with none
// configured the answer is an empty list («no Android app is linked»), never an invented one.
app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  let committed: unknown = [];
  try {
    committed = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', '.well-known', 'assetlinks.json'), 'utf-8'));
  } catch {
    /* no committed file: environment only */
  }
  return res.json(buildAssetLinks(process.env, committed));
});

// ----------------- Apple App Store iOS Universal Links (AASA) -----------------
// There is no iOS app: without IOS_APP_ID the file is empty instead of naming an invented app id.
app.get(['/.well-known/apple-app-site-association', '/apple-app-site-association'], (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.json(buildAasa(process.env));
});

// ----------------- Google Play & Apple App Store Privacy Policy & Data Deletion -----------------
app.get(['/privacy', '/data-deletion'], (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Политика конфиденциальности и удаление данных — Внучок</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; line-height: 1.65; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px 16px; }
    .card { max-width: 760px; margin: 0 auto; background: #ffffff; border-radius: 24px; padding: 32px 24px; border: 1px solid #e2e8f0; box-shadow: 0 4px 20px rgba(0,0,0,0.04); }
    h1 { color: #0d9488; margin-top: 0; font-size: 1.75rem; }
    h2 { color: #0f172a; margin-top: 1.5rem; font-size: 1.25rem; }
    .badge { display: inline-block; background: #f0fdfa; color: #0f766e; border: 1px solid #99f6e4; border-radius: 12px; padding: 6px 12px; font-weight: 700; font-size: 0.9rem; margin-bottom: 16px; }
    .back { display: inline-block; margin-top: 24px; background: #0d9488; color: #fff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">Официальная политика конфиденциальности для Google Play и Apple App Store</div>
    <h1>Политика конфиденциальности приложения «Внучок»</h1>
    <p>Сервис «Внучок — цифровой сервис для старших» (Package ID / Bundle ID: <code>ru.vnuchok.app</code>) создан для помощи людям старшего поколения и их близким. Мы бережно относимся к вашей безопасности и конфиденциальности.</p>
    <h2>1. Какие данные обрабатываются</h2>
    <ul>
      <li><strong>Без регистрации:</strong> Вы можете пользоваться инструкциями, памятками, проверкой безопасности, дневником здоровья, новостями и чатом с Винни без создания аккаунта. Настройки шрифта, темы и записи дневника здоровья хранятся локально на вашем устройстве. Копия дневника здоровья сохраняется в аккаунте только если вы сами включите «Копию дневника в аккаунте» (отдельное согласие); её видите только вы, и её можно удалить в любой момент.</li>
      <li><strong>При добровольной регистрации:</strong> Сохраняется только выбранное вами имя пользователя (логин), зашифрованный хеш пароля, список избранных инструкций и сохранённые диалоги с помощником Винни. Мы не запрашиваем паспортные данные, номера банковских карт, СМС-коды или геолокацию.</li>
      <li><strong>Разрешения устройства (Микрофон и Фото):</strong> Доступ к микрофону запрашивается только при нажатии кнопки голосового ввода вопроса. Доступ к изображениям используется только когда вы сами выбираете скриншот экрана для разбора с помощником Винни.</li>
      <li><strong>Запросы к ИИ-помощнику Винни:</strong> Текст вопроса передаётся по защищённому каналу HTTPS на сервер для формирования ответа через Google Gemini API и не передаётся третьим лицам в рекламных целях. Приложение не содержит рекламы и сторонних рекламных трекеров (IDFA / GAID).</li>
    </ul>
    <h2>2. Как полностью удалить аккаунт и все данные (Account & Data Deletion — Google Play / App Store Guideline 5.1.1(v))</h2>
    <p>Вы можете в любой момент самостоятельно и безвозвратно удалить свой аккаунт и всю историю диалогов прямо внутри приложения:</p>
    <ol>
      <li>Откройте приложение «Внучок» и перейдите в раздел <strong>«Профиль»</strong> (кнопка в верхней панели).</li>
      <li>Нажмите кнопку <strong>«Удалить аккаунт и стереть все данные»</strong> и подтвердите удаление паролем (при включённой двухфакторной защите — ещё и кодом): так никто не сможет стереть ваш аккаунт с оставленного открытым телефона.</li>
      <li>Сразу удаляются: учётная запись, избранное, сохранённые диалоги, семейные связи, видеокомнаты, копия дневника здоровья с согласием и ваши личные обращения в поддержку. Публичные предложения остаются без вашего имени и без снимка экрана (слова, которые вы сами написали в тексте, автоматически не убираются).</li>
      <li>Остаётся: необратимый «отпечаток» номера аккаунта (по нему нельзя узнать вас; он нужен, чтобы удалённый аккаунт не вернулся из старой копии) и запись об удалении в отдельном зашифрованном журнале. Зашифрованные резервные копии хранятся ограниченное время и затем удаляются автоматически; если копию когда-либо восстановят, удаление применяется к ней заново.</li>
    </ol>
    <h2>3. Безопасность и отказ от медицинского вмешательства</h2>
    <p>Раздел «Дневник здоровья» предназначен исключительно для личного самоконтроля пользователя (запись показателей тонометра и личных заметок о приёме лекарств) и не ставит медицинских диагнозов. При ухудшении самочувствия обращайтесь к врачу или по номеру 103 / 112.</p>
    <a class="back" href="/">← Вернуться в приложение «Внучок»</a>
  </div>
</body>
</html>`);
});

// ----------------- Block Source Archive Downloads -----------------
app.all(['/vnuchok-project.zip', '/api/download-zip', '*.zip'], (_req: Request, res: Response) => {
  return res.status(404).json({ error: 'not_found', message: 'Resource not found' });
});

// ----------------- API 404 Fallback -----------------
// Prevent API 404s from returning HTML index.html
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'not_found', message: 'API endpoint not found' });
});

// ----------------- Vite Dev / Prod Setup -----------------
const SELF_HEALING_SW_SCRIPT = `// Self-healing Service Worker for Vnuchok
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      } catch (e) {}
      try {
        await self.clients.claim();
        await self.registration.unregister();
        const clients = await self.clients.matchAll({ type: 'window' });
        for (const client of clients) {
          client.navigate(client.url);
        }
      } catch (e) {}
    })()
  );
});
`;

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  let storageProtectedDirs: string[] = [];

  // A redirected model endpoint would receive the API key and every question: production refuses it unless the operator
  // says, explicitly, that this is a staging double (GEMINI_API_BASE_URL is for staging and tests).
  if (isProd && process.env.GEMINI_API_BASE_URL && process.env.VNUCHOK_ALLOW_GEMINI_BASE_URL !== '1') {
    console.error('[ai] GEMINI_API_BASE_URL задан в production: вопросы и ключ ушли бы на чужой адрес. Уберите переменную (для стенда — VNUCHOK_ALLOW_GEMINI_BASE_URL=1).');
    process.exit(1);
  }

  // ---- Storage: refuse to start rather than run on a wrong or empty store ----
  try {
    const opened = await openStoreFromEnv({ appDir: __dirname, log: (m) => console.info(m) });
    store = opened.store;
    storageDescription = opened.description;
    for (const w of opened.warnings) console.warn(`[storage] ${w}`);
    console.info(`[storage] Хранилище: ${storageDescription}`);
    if (opened.dataDir) createSafeDataBackup(opened.dataDir);
    storageProtectedDirs = opened.dataDir ? [opened.dataDir] : [];
  } catch (err: any) {
    console.error(`[storage] ${err?.message || err}`);
    process.exit(1);
  }

  // ---- Deletion journal (audit H3): production refuses to start without it ----
  try {
    deletionRuntime = await startDeletionJournal({ env: process.env, isProd, store, protectedDirs: storageProtectedDirs });
  } catch (err: any) {
    console.error(`[deletion] ${err instanceof StartupRefused ? err.message : err?.message || err}`);
    process.exit(1);
  }

  // Optional in-process backup schedule (BACKUP_INTERVAL_HOURS). Recommended for a single VPS;
  // on Cloud Run use a scheduled job running «npm run backup» instead.
  startBackupScheduler({
    getStore: () => store,
    onResult: (status) => {
      lastBackupStatus = status;
      recordPlatformEvent(
        status.ok ? 'system_info' : 'api_error',
        status.ok ? 'Резервная копия создана и проверена' : `Резервная копия не создана: ${status.error || 'ошибка'}`,
        '/backup'
      );
    },
  });

  // Always serve a valid JavaScript self-healing script for /sw.js, /registerSW.js, and /workbox-*.js
  // so browsers with previously installed Workbox service workers never get stuck on MIME type text/html
  app.get(['/sw.js', '/registerSW.js', '/workbox-*.js'], (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    return res.status(200).send(SELF_HEALING_SW_SCRIPT);
  });

  const publicPath = path.join(__dirname, 'public');
  if (fs.existsSync(publicPath)) {
    app.use(express.static(publicPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json');
        }
      },
    }));
  }

  if (!isProd) {
    // If a browser loads a stale precached index.html in dev mode that requests /assets/index-<OLD_HASH>.js,
    // return a valid JS module that clears the stale SW/caches and dynamically loads /src/main.tsx!
    app.get('/assets/*.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      return res.status(200).send(`
(async () => {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch (e) {}
  try {
    await import('/src/main.tsx');
  } catch (e) {
    const u = new URL(window.location.href);
    if (!u.searchParams.has('_v8_recovered')) {
      u.searchParams.set('_v8_recovered', String(Date.now()));
      window.location.replace(u.toString());
    }
  }
})();
`);
    });

    app.get('/assets/*.css', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send('/* stale css recovered */');
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    if (!fs.existsSync(distPath)) {
      console.warn('Warning: dist/ directory not found in production! Please run "npm run build" first.');
    }
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json');
        }
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        }
      },
    }));

    // Prevent missing /assets/*.js from returning index.html (text/html) and causing a white screen
    app.get('/assets/*.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      return res.status(200).send(`
(async () => {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch (e) {}
  const u = new URL(window.location.href);
  if (!u.searchParams.has('_v8_recovered')) {
    u.searchParams.set('_v8_recovered', String(Date.now()));
    window.location.replace(u.toString());
  }
})();
`);
    });

    app.get('/assets/*.css', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send('/* stale css recovered */');
    });

    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api')) {
        return res.status(404).json({ error: 'not_found' });
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Global error handler (prevents leaking stack traces)
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err?.message || err);
    if (req.path.startsWith('/api')) {
      return res.status(500).json({
        error: 'internal_server_error',
        message: 'Произошла временная ошибка на сервере. Пожалуйста, попробуйте чуть позже.',
      });
    }
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Временная заминка — Внучок</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #fdfbf7; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .box { max-width: 480px; background: #fff; border: 2px solid #e2e8f0; border-radius: 24px; padding: 32px 24px; text-align: center; box-shadow: 0 10px 30px rgba(0,0,0,0.06); }
    h1 { margin-top: 0; font-size: 1.6rem; }
    p { color: #475569; line-height: 1.6; }
    a { display: inline-block; margin-top: 16px; background: #0284c7; color: #fff; text-decoration: none; font-weight: 700; padding: 14px 28px; border-radius: 16px; }
  </style>
</head>
<body>
  <div class="box">
    <h1>Временная заминка на сервере</h1>
    <p>Не переживайте, мы уже восстанавливаем работу. Нажмите кнопку ниже, чтобы вернуться на главную страницу сервиса «Внучок».</p>
    <a href="/">Вернуться на главную</a>
  </div>
</body>
</html>`);
  });

  // Preload news cache (can be disabled for isolated test runs)
  if (process.env.VNUCHOK_DISABLE_NEWS_PRELOAD !== '1') {
    refreshNewsCache().catch((err: unknown) => console.error('Initial news fetch error:', err));
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT} (prod=${isProd}, storage=${store.kind})`);
  });

  // Graceful shutdown (Cloud Run / Docker send SIGTERM): stop accepting connections,
  // let in-flight requests finish, close the database pool, then exit.
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[server] ${signal}: завершаю работу`);
    const force = setTimeout(() => {
      console.warn('[server] Принудительное завершение по таймауту');
      process.exit(0);
    }, 8000);
    force.unref();
    server.close(async () => {
      try {
        await store.close();
      } catch {
        /* ignore */
      }
      console.info('[server] Остановлен корректно');
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

startServer();
