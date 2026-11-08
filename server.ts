import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { XMLParser } from 'fast-xml-parser';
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
import { checkSecondFactor, replenishIfLow, BACKUP_CODES_PER_SET } from './server/twoFactorPolicy.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
// VNUCHOK_DATA_DIR allows pointing the server at a persistent volume (and isolated test data).
const DATA_DIR = process.env.VNUCHOK_DATA_DIR
  ? path.resolve(process.env.VNUCHOK_DATA_DIR)
  : path.join(__dirname, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const CONVERSATIONS_FILE = path.join(DATA_DIR, 'conversations.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const FAMILY_FILE = path.join(DATA_DIR, 'family.json');
const SUGGESTIONS_FILE = path.join(DATA_DIR, 'suggestions.json');
const VIDEO_ROOMS_FILE = path.join(DATA_DIR, 'video_rooms.json');
const TOMBSTONES_FILE = path.join(DATA_DIR, 'account_tombstones.json');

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

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

// Create automatic safe reversible backup of existing JSON stores on server boot.
// A file that cannot be parsed is NOT copied, so a corrupted store never overwrites the last good backup.
function createSafeDataBackup() {
  try {
    const filesToBackup = [
      'users.json',
      'conversations.json',
      'sessions.json',
      'family.json',
      'suggestions.json',
      'feedback.json',
      'video_rooms.json',
      'account_tombstones.json',
    ];
    for (const fileName of filesToBackup) {
      const src = path.join(DATA_DIR, fileName);
      if (fs.existsSync(src)) {
        try {
          JSON.parse(fs.readFileSync(src, 'utf-8'));
        } catch {
          console.error(`Data backup skipped: ${fileName} is not valid JSON; previous backup kept.`);
          continue;
        }
        const dest = path.join(BACKUP_DIR, `${fileName}.bak`);
        fs.copyFileSync(src, dest);
      }
    }
  } catch (err) {
    console.error('Data backup warning:', err);
  }
}
createSafeDataBackup();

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

// ----------------- Persistent Storage Helpers -----------------
interface StoredUser {
  id: string;
  username: string;
  passwordHash: string;
  salt: string;
  createdAt: number;
  favorites: string[];
  twoFactorEnabled?: boolean;
  twoFactorSecret?: string;
  twoFactorPendingSecret?: string;
  twoFactorBackupCodes?: string[];
  twoFactorPendingBackupCodes?: string[];
  isAdmin?: boolean;
  adminGrantedAt?: number;
  recoveredAt?: number;
  recoveryMethod?: 'sealed_token' | 'legacy_reregistration';
  settings?: Record<string, any>;
  completedLessons?: string[];
  reminders?: any[];
  readInstructionIds?: string[];
  completedQuizIds?: string[];
  lessonHistory?: any[];
  visitedVinniChat?: boolean;
  scamChecksCount?: number;
  notifications?: any[];
}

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

interface StoredConversation {
  id: string;
  userId: string;
  title: string;
  messages: Array<{ role: 'user' | 'bot'; text: string; timestamp: number }>;
  updatedAt: number;
}

class StorageCorruptedError extends Error {
  constructor(file: string) {
    super(`Storage file ${path.basename(file)} is unreadable; refusing to continue to avoid overwriting accounts.`);
  }
}

function loadUsers(): Record<string, StoredUser> {
  if (!fs.existsSync(USERS_FILE)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
  } catch (err) {
    // Previously this returned {} and the next save overwrote every account.
    // Fail loudly instead: requests get HTTP 500, data on disk stays intact.
    console.error('Error loading users (file kept untouched):', (err as Error)?.message);
    throw new StorageCorruptedError(USERS_FILE);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new StorageCorruptedError(USERS_FILE);
  }
  return parsed as Record<string, StoredUser>;
}

// ----------------- Deleted-account tombstones (prevent resurrection through recovery tokens) -----------------
function loadTombstones(): Set<string> {
  try {
    if (fs.existsSync(TOMBSTONES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOMBSTONES_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return new Set(parsed.map((x: any) => String(x?.idHash || '')).filter(Boolean));
    }
  } catch (err) {
    console.error('Error loading account tombstones:', (err as Error)?.message);
  }
  return new Set();
}

function addTombstone(userId: string) {
  try {
    let list: Array<{ idHash: string; deletedAt: number }> = [];
    if (fs.existsSync(TOMBSTONES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TOMBSTONES_FILE, 'utf-8'));
      if (Array.isArray(parsed)) list = parsed;
    }
    list.push({ idHash: sha256Hex(userId), deletedAt: Date.now() });
    const tempFile = `${TOMBSTONES_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(list.slice(-50000), null, 2), 'utf-8');
    fs.renameSync(tempFile, TOMBSTONES_FILE);
  } catch (err) {
    console.error('Error saving account tombstone:', (err as Error)?.message);
  }
}

function saveUsers(users: Record<string, StoredUser>) {
  try {
    const tempFile = `${USERS_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(users, null, 2), 'utf-8');
    fs.renameSync(tempFile, USERS_FILE);
  } catch (err) {
    console.error('Error saving users:', err);
  }
}

function loadConversations(): StoredConversation[] {
  try {
    if (fs.existsSync(CONVERSATIONS_FILE)) {
      const data = fs.readFileSync(CONVERSATIONS_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.error('Error loading conversations:', err);
  }
  return [];
}

function saveConversations(convos: StoredConversation[]) {
  try {
    const tempFile = `${CONVERSATIONS_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(convos, null, 2), 'utf-8');
    fs.renameSync(tempFile, CONVERSATIONS_FILE);
  } catch (err) {
    console.error('Error saving conversations:', err);
  }
}

// Persistent sessions (backed by data/sessions.json)
const activeSessions: Map<string, { userId: string; expiresAt: number }> = new Map();

function loadSessions() {
  try {
    if (fs.existsSync(SESSIONS_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8')) as Record<
        string,
        { userId: string; expiresAt: number }
      >;
      const now = Date.now();
      for (const [token, entry] of Object.entries(raw)) {
        if (entry && entry.userId && entry.expiresAt > now) {
          activeSessions.set(token, entry);
        }
      }
    }
  } catch (err) {
    console.error('Error loading sessions:', err);
  }
}

function saveSessions() {
  try {
    const now = Date.now();
    const serializable: Record<string, { userId: string; expiresAt: number }> = {};
    for (const [token, entry] of activeSessions.entries()) {
      if (entry.expiresAt > now) {
        serializable[token] = entry;
      } else {
        activeSessions.delete(token);
      }
    }
    const tempFile = `${SESSIONS_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(serializable, null, 2), 'utf-8');
    fs.renameSync(tempFile, SESSIONS_FILE);
  } catch (err) {
    console.error('Error saving sessions:', err);
  }
}

loadSessions();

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

function createSession(userId: string, remember: boolean): string {
  const token = crypto.randomBytes(32).toString('hex');
  const duration = remember ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  activeSessions.set(token, {
    userId,
    expiresAt: Date.now() + duration,
  });
  saveSessions();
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

function getSessionUser(req: Request): StoredUser | null {
  const token = req.cookies?.vnuchok_session || req.headers.authorization?.replace('Bearer ', '');
  if (!token) return null;

  const session = activeSessions.get(token);
  if (!session) return null;

  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    saveSessions();
    return null;
  }

  const users = loadUsers();
  return users[session.userId] || null;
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
function tryRestoreFromSealedToken(
  users: Record<string, StoredUser>,
  token: unknown,
  normalizedUsername: string,
  password: string
): StoredUser | null {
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
  if (users[payload.id]) {
    // Same id already exists (possibly under another name) — never overwrite.
    recoveryStats.sealedTokenConflicts += 1;
    recordPlatformEvent('auth_error', 'Восстановление отклонено: конфликт идентификатора аккаунта', '/api/auth/login');
    return null;
  }
  if (loadTombstones().has(sha256Hex(payload.id))) {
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
  users[restored.id] = restored;
  saveUsers(users);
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
app.set('trust proxy', 1);

const PRIMARY_DOMAIN = (process.env.PRIMARY_DOMAIN || '').trim().toLowerCase().replace(/\.+$/, '');

// Security headers & canonical www -> root domain redirect middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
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

const FEEDBACK_FILE = path.join(DATA_DIR, 'feedback.json');

interface StoredFeedback {
  id: string;
  targetType: 'instruction' | 'scenario' | 'general';
  targetId: string;
  targetTitle?: string;
  helpful?: boolean;
  category?: 'helpful' | 'error_report' | 'new_topic';
  comment?: string;
  createdAt: number;
}

function loadFeedback(): StoredFeedback[] {
  try {
    if (fs.existsSync(FEEDBACK_FILE)) {
      return JSON.parse(fs.readFileSync(FEEDBACK_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Error loading feedback:', err);
  }
  return [];
}

function saveFeedback(items: StoredFeedback[]) {
  try {
    const tempFile = `${FEEDBACK_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(items, null, 2), 'utf-8');
    fs.renameSync(tempFile, FEEDBACK_FILE);
  } catch (err) {
    console.error('Error saving feedback:', err);
  }
}

interface StoredFamilyLink {
  id: string;
  inviteCode: string;
  primaryUserId: string;
  primaryUsername: string;
  helperUserId?: string;
  helperUsername?: string;
  helperRole?: 'helper' | 'coordinator';
  status: 'pending' | 'active' | 'revoked';
  permissions: {
    allowAccessibilitySettings: boolean;
    allowShareInstructions: boolean;
    allowSharedReminders?: boolean;
    allowSendTips?: boolean;
  };
  sharedInstructions: Array<{
    id?: string;
    type?: 'instruction' | 'tip' | 'link' | 'lesson' | 'reminder';
    instructionId: string;
    title: string;
    sharedBy: string;
    note?: string;
    externalUrl?: string;
    lessonId?: string;
    reminderDate?: string;
    reminderTime?: string;
    status?: 'pending' | 'accepted' | 'declined';
    sharedAt: number;
  }>;
  createdAt: number;
  updatedAt: number;
}

function loadFamilyLinks(): StoredFamilyLink[] {
  try {
    if (fs.existsSync(FAMILY_FILE)) {
      return JSON.parse(fs.readFileSync(FAMILY_FILE, 'utf-8'));
    }
  } catch (err) {
    console.error('Error loading family links:', err);
  }
  return [];
}

function saveFamilyLinks(links: StoredFamilyLink[]) {
  try {
    const tempFile = `${FAMILY_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(links, null, 2), 'utf-8');
    fs.renameSync(tempFile, FAMILY_FILE);
  } catch (err) {
    console.error('Error saving family links:', err);
  }
}

interface StoredSuggestion {
  id: string;
  category: 'feature' | 'bug' | 'instruction' | 'wish' | 'rating';
  title: string;
  description: string;
  rating?: number;
  authorName: string;
  userId?: string;
  status: 'new' | 'planned' | 'implemented' | 'rejected';
  adminNote?: string;
  createdAt: number;
}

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

function loadSuggestions(): StoredSuggestion[] {
  try {
    if (fs.existsSync(SUGGESTIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUGGESTIONS_FILE, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (err) {
    console.error('Error loading suggestions:', err);
  }
  return DEFAULT_SUGGESTIONS;
}

function saveSuggestions(items: StoredSuggestion[]) {
  try {
    const tempFile = `${SUGGESTIONS_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(items, null, 2), 'utf-8');
    fs.renameSync(tempFile, SUGGESTIONS_FILE);
  } catch (err) {
    console.error('Error saving suggestions:', err);
  }
}

// ----------------- Real Gemini AI Vinni Setup -----------------
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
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
9. Не выдавай себя за живого человека или настоящего родственника пользователя — ты добрый робот-помощник Винни.`;

// ----------------- API Endpoints -----------------

// Health check (/api/health and /healthz)
function handleHealthCheck(req: Request, res: Response) {
  const isKeyConfigured = Boolean(process.env.GEMINI_API_KEY);
  let storageWritable = false;
  try {
    storageWritable = fs.existsSync(DATA_DIR);
  } catch {
    storageWritable = false;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol;
  res.json({
    status: 'ok',
    service: 'vnuchok-web',
    timestamp: Date.now(),
    uptimeSeconds: Math.round(process.uptime()),
    geminiConfigured: isKeyConfigured,
    storageWritable,
    httpsEnabled: proto === 'https',
    primaryDomain: PRIMARY_DOMAIN || null,
    memoryUsageMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    aiBudget: aiBudgetLimiter.getStats(),
  });
}

app.get('/api/health', handleHealthCheck);
app.get('/healthz', handleHealthCheck);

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
app.post('/api/feedback', (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(`fb:${clientIp}`, 15, 60000)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Пожалуйста, подождите минуту перед отправкой нового отзыва.' });
  }
  const { targetType, targetId, targetTitle, helpful, category, comment } = req.body || {};
  if (!targetType || !targetId) {
    return res.status(400).json({ error: 'invalid_payload', message: 'Не указан объект отзыва.' });
  }
  const list = loadFeedback();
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
  list.push(entry);
  saveFeedback(list);
  return res.json({ status: 'ok', id: entry.id });
});

app.get('/api/feedback/stats', (_req: Request, res: Response) => {
  const list = loadFeedback();
  const helpfulCount = list.filter((x) => x.helpful === true).length;
  return res.json({ total: list.length, helpfulCount });
});

// AI Chat endpoint (supports text + optional screenshot image for "Покажи, что у тебя на экране")
app.post('/api/chat', async (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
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

  const ai = getGeminiClient();
  if (!ai || !allowance.useCloud) {
    if (!allowance.useCloud) {
      console.info(`[Gemini AI] Daily cloud budget cap reached (${allowance.reason}), answering via local Vinni Knowledge Engine`);
    } else {
      console.info('[Gemini AI] No API key configured, answering with verified local Vinni Brain');
    }
    const localResult = generateSmartVinniAnswer(rawMessage, history, hasImage);
    return res.json({
      ...localResult,
      answer: formatVinniAnswerByDetailMode(localResult.answer, selectedMode),
    });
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

    if (!replyText) {
      const localResult = generateSmartVinniAnswer(rawMessage, history, hasImage);
      return res.json({
        ...localResult,
        answer: formatVinniAnswerByDetailMode(localResult.answer, selectedMode),
      });
    }

    return res.json({
      answer: replyText,
      relatedInstructions,
      quickPhones: knowledge.quickPhones,
      followUpQuestions: knowledge.followUpQuestions,
      source: 'gemini',
    });
  } catch (err: any) {
    console.warn('[Gemini AI] Cloud models unavailable, answering via Vinni Knowledge Engine:', err?.message);
    const localResult = generateSmartVinniAnswer(rawMessage, history, hasImage);
    return res.json({
      ...localResult,
      answer: formatVinniAnswerByDetailMode(localResult.answer, selectedMode),
    });
  }
});

// ----------------- Real News Aggregator with Cache -----------------
interface NewsItem {
  id: string;
  title: string;
  src: 'РИА Новости' | 'ТАСС' | 'РБК';
  date: string;
  timestamp: number;
  cat: 'Все' | 'Россия' | 'Мир' | 'Общество' | 'Экономика' | 'Технологии' | 'Спорт';
  desc: string;
  url: string;
}

let cachedNews: {
  items: NewsItem[];
  updatedAt: number;
  sourceStatus: Record<string, 'ok' | 'error'>;
} = {
  items: [],
  updatedAt: 0,
  sourceStatus: { 'РИА Новости': 'ok', 'ТАСС': 'ok', 'РБК': 'ok' },
};

function classifyCategory(title: string, desc: string): NewsItem['cat'] {
  const text = `${title} ${desc}`.toLowerCase();
  if (text.includes('спорт') || text.includes('матч') || text.includes('турнир') || text.includes('кубок') || text.includes('олимпиад')) return 'Спорт';
  if (text.includes('технолог') || text.includes('ит ') || text.includes('ии') || text.includes('смартфон') || text.includes('нейросет') || text.includes('интернет') || text.includes('цифров')) return 'Технологии';
  if (text.includes('экономик') || text.includes('рубл') || text.includes('инфляци') || text.includes('пенси') || text.includes('банк') || text.includes('ставк') || text.includes('выплат')) return 'Экономика';
  if (text.includes('обществ') || text.includes('школ') || text.includes('врач') || text.includes('поезд') || text.includes('музе') || text.includes('погод') || text.includes('транспорт')) return 'Общество';
  if (text.includes('сша') || text.includes('кита') || text.includes('европ') || text.includes('мир') || text.includes('оон') || text.includes('стран') || text.includes('зарубеж')) return 'Мир';
  return 'Россия';
}

function formatDateRu(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    }
  } catch (e) {}
  return 'Недавно';
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
    });
    clearTimeout(timeout);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

async function refreshNewsFeeds(): Promise<typeof cachedNews> {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });

  const feeds: Array<{ src: NewsItem['src']; urls: string[] }> = [
    {
      src: 'РИА Новости',
      urls: ['https://ria.ru/export/rss2/archive/index.xml', 'https://ria.ru/export/rss2/index.xml'],
    },
    {
      src: 'ТАСС',
      urls: ['https://tass.ru/rss/v2.xml', 'http://tass.ru/rss/v2.xml'],
    },
    {
      src: 'РБК',
      urls: ['https://rssexport.rbc.ru/rbcnews/news/30/full.rss'],
    },
  ];

  const aggregated: NewsItem[] = [];
  const status: Record<string, 'ok' | 'error'> = {
    'РИА Новости': 'error',
    'ТАСС': 'error',
    'РБК': 'error',
  };

  for (const feed of feeds) {
    let success = false;
    for (const url of feed.urls) {
      try {
        const xml = await fetchWithTimeout(url, 4000);
        const parsed = parser.parse(xml);
        const channel = parsed?.rss?.channel || parsed?.feed;
        const rawItems = channel?.item || channel?.entry || [];
        const itemsList = Array.isArray(rawItems) ? rawItems : [rawItems];

        for (const item of itemsList.slice(0, 10)) {
          const rawTitle = item.title || '';
          const title = typeof rawTitle === 'string' ? rawTitle.trim() : String(rawTitle?.['#text'] || '').trim();
          const rawLink = item.link || '';
          const link = typeof rawLink === 'string' ? rawLink.trim() : String(rawLink?.['@_href'] || rawLink?.['#text'] || '').trim();
          const rawDesc = item.description || item.summary || '';
          let desc = typeof rawDesc === 'string' ? rawDesc : String(rawDesc?.['#text'] || '');
          // Strip HTML tags from description
          desc = desc.replace(/<[^>]+>/g, '').trim();

          const pubDate = item.pubDate || item.published || item.updated || '';
          const timestamp = new Date(pubDate).getTime() || Date.now();

          if (title && link) {
            aggregated.push({
              id: `${feed.src}-${title.slice(0, 20)}`,
              title,
              src: feed.src,
              date: formatDateRu(pubDate),
              timestamp,
              cat: classifyCategory(title, desc),
              desc: desc || 'Подробности читайте в оригинальной публикации источника.',
              url: link,
            });
          }
        }

        if (aggregated.length > 0) {
          success = true;
          status[feed.src] = 'ok';
          break;
        }
      } catch (err) {
        // try next URL
      }
    }
  }

  // Deduplicate and sort by recency
  const seenTitles = new Set<string>();
  const uniqueItems: NewsItem[] = [];

  for (const item of aggregated) {
    const key = item.title.toLowerCase().replace(/[^a-zа-я0-9]/gi, '');
    if (!seenTitles.has(key)) {
      seenTitles.add(key);
      uniqueItems.push(item);
    }
  }

  uniqueItems.sort((a, b) => b.timestamp - a.timestamp);

  // If live aggregated items found, store in cache
  if (uniqueItems.length > 0) {
    cachedNews = {
      items: uniqueItems,
      updatedAt: Date.now(),
      sourceStatus: status,
    };
  } else if (cachedNews.items.length === 0) {
    // Verified fallback snapshot
    cachedNews = {
      items: [
        {
          id: 'fb-1',
          title: 'Социальный фонд сообщил о графике выплат и пособий в текущем месяце',
          src: 'РИА Новости',
          date: 'Сегодня',
          timestamp: Date.now() - 3600000,
          cat: 'Экономика',
          desc: 'СФР напомнил гражданам о единых датах перечисления детских выплат и пенсий на банковские карты.',
          url: 'https://ria.ru',
        },
        {
          id: 'fb-2',
          title: 'В России расширили список услуг, доступных гражданам в электронном виде',
          src: 'ТАСС',
          date: 'Сегодня',
          timestamp: Date.now() - 7200000,
          cat: 'Общество',
          desc: 'На портале Госуслуг появились новые пошаговые сервисы для оформления справок без личного визита в ведомства.',
          url: 'https://tass.ru',
        },
        {
          id: 'fb-3',
          title: 'Центробанк предупредил о новых схемах телефонного мошенничества',
          src: 'РБК',
          date: 'Вчера',
          timestamp: Date.now() - 86400000,
          cat: 'Технологии',
          desc: 'Регулятор призвал не верить звонкам от имени сотрудников правоохранительных органов и проверять информацию лично.',
          url: 'https://www.rbc.ru',
        },
      ],
      updatedAt: Date.now(),
      sourceStatus: { 'РИА Новости': 'ok', 'ТАСС': 'ok', 'РБК': 'ok' },
    };
  }

  return cachedNews;
}

app.get('/api/news', async (req: Request, res: Response) => {
  // If cache is older than 8 minutes, refresh in background or synchronously
  const now = Date.now();
  if (now - cachedNews.updatedAt > 8 * 60 * 1000 || cachedNews.items.length === 0) {
    try {
      await refreshNewsFeeds();
    } catch (err) {
      console.error('Failed refreshing news feeds:', err);
    }
  }
  return res.json(cachedNews);
});

// ----------------- Real Authentication API -----------------
app.post('/api/auth/register', (req: Request, res: Response) => {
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
  const users = loadUsers();
  const existing = Object.values(users).find(
    (u) => normalizeUsernameLookup(u.username) === normalizedTarget
  );
  if (existing) {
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
    recoveryStats.legacyReregistrations += 1;
  }

  users[userId] = newUser;
  saveUsers(users);

  const token = createSession(userId, true);
  setSessionCookie(req, res, token, 30 * 24 * 60 * 60 * 1000);

  return res.json({
    status: 'ok',
    token,
    user: serializePublicUser(newUser),
    recoveryToken: issueRecoveryToken(newUser),
  });
});

// Short-lived pending 2FA challenges (valid for 10 minutes, max 5 wrong codes each)
const pending2faChallenges: Map<
  string,
  { userId: string; remember: boolean; expiresAt: number; failures: number }
> = new Map();
const MAX_2FA_FAILURES_PER_CHALLENGE = 5;

function cleanupExpiredChallenges() {
  const now = Date.now();
  for (const [k, v] of pending2faChallenges) {
    if (now > v.expiresAt) pending2faChallenges.delete(k);
  }
}

app.post('/api/auth/login', (req: Request, res: Response) => {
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

  const users = loadUsers();
  const normalizedTarget = normalizeUsernameLookup(String(username));
  let user = Object.values(users).find(
    (u) => normalizeUsernameLookup(u.username) === normalizedTarget
  );

  if (!user && recoveryToken) {
    user = tryRestoreFromSealedToken(users, recoveryToken, normalizedTarget, password) || undefined;
  }

  if (!user) {
    return res.status(401).json({ error: 'user_not_found' });
  }

  if (!verifyPasswordHash(String(password), user.salt, user.passwordHash)) {
    return res.status(401).json({ error: 'wrong_password' });
  }

  // Check if 2-Factor Authentication is enabled for this user
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    cleanupExpiredChallenges();
    const tempToken = crypto.randomBytes(24).toString('hex');
    pending2faChallenges.set(tempToken, {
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

  const token = createSession(user.id, Boolean(remember));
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
});

app.post('/api/auth/2fa/verify-login', (req: Request, res: Response) => {
  const clientIp = clientIpOf(req);
  if (!checkRateLimit(`2fa:${clientIp}`, 15, 60000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }

  const { tempToken, code } = req.body || {};
  if (!tempToken || !code) {
    return res.status(400).json({ error: 'missing_fields' });
  }

  const challenge = pending2faChallenges.get(String(tempToken));
  if (!challenge || Date.now() > challenge.expiresAt) {
    pending2faChallenges.delete(String(tempToken));
    return res.status(401).json({ error: 'challenge_expired' });
  }

  const users = loadUsers();
  const user = users[challenge.userId];
  if (!user || !user.twoFactorSecret) {
    pending2faChallenges.delete(String(tempToken));
    return res.status(401).json({ error: 'user_not_found' });
  }

  const check = checkSecondFactor(user.twoFactorSecret, user.twoFactorBackupCodes, code);
  if (!check.ok) {
    challenge.failures += 1;
    if (challenge.failures >= MAX_2FA_FAILURES_PER_CHALLENGE) {
      // Too many wrong codes for this password check: start over with the password.
      pending2faChallenges.delete(String(tempToken));
      return res.status(401).json({ error: 'challenge_expired' });
    }
    return res.status(401).json({ error: 'invalid_2fa_code' });
  }

  let newBackupCodes: string[] = [];
  if (check.method === 'backup') {
    // Backup codes are single-use. If few are left, top up so the person is never locked out;
    // the new codes are returned once in this response and shown on screen.
    const topped = replenishIfLow(check.remainingBackupCodes);
    user.twoFactorBackupCodes = topped.codes;
    newBackupCodes = topped.issued;
    saveUsers(users);
  }

  pending2faChallenges.delete(String(tempToken));
  const token = createSession(user.id, challenge.remember);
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
    usedBackupCode: check.method === 'backup',
    backupCodesRemaining: (user.twoFactorBackupCodes || []).length,
    newBackupCodes: newBackupCodes.length > 0 ? newBackupCodes : undefined,
    recoveryToken: issueRecoveryToken(user),
  });
});

// Setup 2FA (generates a pending secret and a fresh set of backup codes; nothing is active until /enable)
app.post('/api/auth/2fa/setup', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const users = loadUsers();
  const user = users[sessionUser.id];
  if (!user) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    // Re-running setup must not reveal the active codes of an enabled 2FA.
    return res.status(409).json({ error: 'already_enabled' });
  }

  const secret = user.twoFactorPendingSecret || generateBase32Secret(10);
  const backupCodes =
    Array.isArray(user.twoFactorPendingBackupCodes) && user.twoFactorPendingBackupCodes.length > 0
      ? user.twoFactorPendingBackupCodes
      : generateBackupCodes(BACKUP_CODES_PER_SET);

  user.twoFactorPendingSecret = secret;
  user.twoFactorPendingBackupCodes = backupCodes;
  saveUsers(users);

  const otpauthUrl = buildOtpAuthUri(user.username, secret, 'Внучок');
  // The code of the PENDING secret is still returned so the existing screen keeps working.
  // It does not weaken an active 2FA: setup is refused once 2FA is enabled.
  const currentCode = generateTotpCode(secret);

  return res.json({
    secret,
    otpauthUrl,
    currentCode,
    backupCodes,
  });
});

// Enable 2FA after verifying 6-digit code
app.post('/api/auth/2fa/enable', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const { code } = req.body || {};
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (cleanCode.length !== 6) {
    return res.status(400).json({ error: 'invalid_2fa_code' });
  }

  const users = loadUsers();
  const user = users[sessionUser.id];
  if (!user || !user.twoFactorPendingSecret) {
    return res.status(400).json({ error: 'setup_not_initialized' });
  }

  const pendingCodes =
    Array.isArray(user.twoFactorPendingBackupCodes) && user.twoFactorPendingBackupCodes.length > 0
      ? user.twoFactorPendingBackupCodes
      : generateBackupCodes(BACKUP_CODES_PER_SET);
  const check = checkSecondFactor(user.twoFactorPendingSecret, pendingCodes, cleanCode);
  if (!check.ok) {
    return res.status(400).json({ error: 'invalid_2fa_code' });
  }

  user.twoFactorSecret = user.twoFactorPendingSecret;
  delete user.twoFactorPendingSecret;
  user.twoFactorEnabled = true;
  // If a backup code was used to confirm, it is consumed like any other use.
  user.twoFactorBackupCodes = check.remainingBackupCodes;
  delete user.twoFactorPendingBackupCodes;
  saveUsers(users);

  return res.json({
    status: 'enabled',
    backupCodes: user.twoFactorBackupCodes,
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
});

// 2FA status. Never returns the live code or stored backup codes (a stolen session must not
// be enough to bypass the second factor); only how many backup codes are left.
app.get('/api/auth/2fa/info', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const users = loadUsers();
  const user = users[sessionUser.id];
  if (!user) {
    return res.status(404).json({ error: 'user_not_found' });
  }

  return res.json({
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
    backupCodes: [],
    backupCodesRemaining: (user.twoFactorBackupCodes || []).length,
    currentCode: null,
  });
});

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
app.post('/api/auth/2fa/disable', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!checkRateLimit(`2fa-reauth:${sessionUser.id}`, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }

  const users = loadUsers();
  const user = users[sessionUser.id];
  if (!user) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    return res.json({ status: 'disabled', user: serializePublicUser(user) });
  }

  const { password, code } = req.body || {};
  const reauth = reauthWithPasswordAndCode(user, password, code);
  if (!reauth.ok) {
    return res.status(reauth.error === 'reauth_required' ? 400 : 403).json({
      error: reauth.error,
      message: 'Для отключения двухфакторной защиты введите пароль и код из приложения или резервный код.',
    });
  }

  user.twoFactorEnabled = false;
  delete user.twoFactorSecret;
  delete user.twoFactorPendingSecret;
  delete user.twoFactorBackupCodes;
  delete user.twoFactorPendingBackupCodes;
  saveUsers(users);

  return res.json({
    status: 'disabled',
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
});

// Issue a fresh set of backup codes — requires the password and a valid second factor
app.post('/api/auth/2fa/backup-codes', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!checkRateLimit(`2fa-reauth:${sessionUser.id}`, 5, 15 * 60 * 1000)) {
    return res.status(429).json({ error: 'rate_limited' });
  }
  const users = loadUsers();
  const user = users[sessionUser.id];
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    return res.status(400).json({ error: 'two_factor_not_enabled' });
  }
  const { password, code } = req.body || {};
  const reauth = reauthWithPasswordAndCode(user, password, code);
  if (!reauth.ok) {
    return res.status(reauth.error === 'reauth_required' ? 400 : 403).json({ error: reauth.error });
  }
  const fresh = generateBackupCodes(BACKUP_CODES_PER_SET);
  user.twoFactorBackupCodes = fresh;
  saveUsers(users);
  return res.json({
    status: 'ok',
    backupCodes: fresh,
    backupCodesRemaining: fresh.length,
    recoveryToken: issueRecoveryToken(user),
  });
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.json({ user: null });
  }
  return res.json({
    user: serializePublicUser(user),
    recoveryToken: issueRecoveryToken(user),
  });
});

app.post('/api/auth/sync-profile', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const users = loadUsers();
  const current = users[sessionUser.id];
  if (!current) {
    return res.status(404).json({ error: 'user_not_found' });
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
  // Bounded profile: rejects oversized payloads instead of growing users.json without limit.
  if (
    (settings !== undefined && settings !== null && (!isPlainObject(settings) || jsonSize(settings) > 16 * 1024)) ||
    (reminders !== undefined && jsonSize(reminders) > 64 * 1024) ||
    (lessonHistory !== undefined && jsonSize(lessonHistory) > 64 * 1024) ||
    (notifications !== undefined && jsonSize(notifications) > 64 * 1024)
  ) {
    return res.status(413).json({ error: 'payload_too_large' });
  }
  if (settings && typeof settings === 'object') {
    current.settings = {
      ...(current.settings || {}),
      ...settings,
    };
  }
  if (Array.isArray(completedLessons)) {
    current.completedLessons = completedLessons
      .filter((id: unknown) => typeof id === 'string')
      .slice(0, 100);
  }
  if (Array.isArray(reminders)) {
    current.reminders = reminders.slice(0, 100);
  }
  if (Array.isArray(readInstructionIds)) {
    current.readInstructionIds = readInstructionIds
      .filter((id: unknown) => typeof id === 'string')
      .slice(0, 200);
  }
  if (Array.isArray(completedQuizIds)) {
    current.completedQuizIds = completedQuizIds
      .filter((id: unknown) => typeof id === 'string')
      .slice(0, 100);
  }
  if (Array.isArray(lessonHistory)) {
    current.lessonHistory = lessonHistory.slice(0, 100);
  }
  if (typeof visitedVinniChat === 'boolean') {
    current.visitedVinniChat = visitedVinniChat;
  }
  if (typeof scamChecksCount === 'number') {
    current.scamChecksCount = Math.max(0, Math.min(10000, scamChecksCount));
  }
  if (Array.isArray(notifications)) {
    current.notifications = notifications.slice(0, 80);
  }

  saveUsers(users);
  return res.json({ status: 'ok', user: serializePublicUser(current) });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = req.cookies?.vnuchok_session || req.headers.authorization?.replace('Bearer ', '');
  if (token) {
    activeSessions.delete(token);
    saveSessions();
  }
  res.clearCookie('vnuchok_session');
  return res.json({ status: 'ok' });
});

app.post('/api/auth/favorites/toggle', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const { instructionId } = req.body || {};
  if (!instructionId || typeof instructionId !== 'string') {
    return res.status(400).json({ error: 'invalid_id' });
  }

  const users = loadUsers();
  const current = users[user.id];
  if (!current) {
    return res.status(404).json({ error: 'user_not_found' });
  }

  current.favorites = current.favorites || [];
  const idx = current.favorites.indexOf(instructionId);
  if (idx !== -1) {
    current.favorites.splice(idx, 1);
  } else {
    current.favorites.push(instructionId);
  }

  saveUsers(users);
  return res.json({ favorites: current.favorites });
});

app.delete('/api/auth/account', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  // Delete user from users file
  const users = loadUsers();
  delete users[user.id];
  saveUsers(users);
  // Remember that this id was deleted, so a recovery token cannot bring the account back.
  addTombstone(user.id);

  // Remove video rooms hosted by this user
  saveVideoRooms(loadVideoRooms().filter((r) => r.hostUserId !== user.id));

  // Delete all conversations belonging to this user
  const convos = loadConversations();
  const filtered = convos.filter((c) => c.userId !== user.id);
  saveConversations(filtered);

  // Remove user's family links
  const familyLinks = loadFamilyLinks().filter(
    (l) => l.primaryUserId !== user.id && l.helperUserId !== user.id
  );
  saveFamilyLinks(familyLinks);

  // Delete all active sessions for this user
  for (const [t, sess] of activeSessions.entries()) {
    if (sess.userId === user.id) {
      activeSessions.delete(t);
    }
  }
  saveSessions();
  res.clearCookie('vnuchok_session');

  return res.json({ status: 'deleted' });
});

// ----------------- Семейный круг (Family Circle) API -----------------
app.get('/api/family/links', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.json({ links: [] });
  }
  const all = loadFamilyLinks();
  const userLinks = all.filter(
    (l) =>
      l.status !== 'revoked' &&
      (l.primaryUserId === user.id || l.helperUserId === user.id)
  );
  return res.json({ links: userLinks });
});

app.post('/api/family/invite', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized', message: 'Войдите в аккаунт, чтобы создать семейное приглашение.' });
  }
  const all = loadFamilyLinks();
  const existingPending = all.find(
    (l) => l.primaryUserId === user.id && l.status === 'pending'
  );
  if (existingPending) {
    return res.json({ status: 'ok', link: existingPending });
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
    permissions: {
      allowAccessibilitySettings: true,
      allowShareInstructions: true,
    },
    sharedInstructions: [],
    createdAt: now,
    updatedAt: now,
  };
  all.unshift(newLink);
  saveFamilyLinks(all);
  return res.json({ status: 'ok', link: newLink });
});

app.post('/api/family/accept', (req: Request, res: Response) => {
  const user = getSessionUser(req);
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

  const all = loadFamilyLinks();
  const target = all.find(
    (l) => l.inviteCode.toUpperCase() === rawCode && l.status === 'pending'
  );
  if (!target) {
    return res.status(404).json({ error: 'not_found', message: 'Приглашение не найдено или уже было использовано.' });
  }
  if (target.primaryUserId === user.id) {
    return res.status(400).json({ error: 'self_invite', message: 'Нельзя привязать свой собственный аккаунт к самому себе.' });
  }

  target.helperUserId = user.id;
  target.helperUsername = user.username;
  target.status = 'active';
  target.updatedAt = Date.now();
  saveFamilyLinks(all);
  return res.json({ status: 'ok', link: target });
});

app.patch('/api/family/links/:id/permissions', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const all = loadFamilyLinks();
  const link = all.find((l) => l.id === req.params.id && l.status !== 'revoked');
  if (!link) {
    return res.status(404).json({ error: 'not_found' });
  }
  // Only primary user can manage permissions
  if (link.primaryUserId !== user.id) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Только основной пользователь может изменять разрешения семейного доступа.',
    });
  }

  const {
    allowAccessibilitySettings,
    allowShareInstructions,
    allowSharedReminders,
    allowSendTips,
    helperRole,
  } = req.body || {};
  if (typeof allowAccessibilitySettings === 'boolean') {
    link.permissions.allowAccessibilitySettings = allowAccessibilitySettings;
  }
  if (typeof allowShareInstructions === 'boolean') {
    link.permissions.allowShareInstructions = allowShareInstructions;
  }
  if (typeof allowSharedReminders === 'boolean') {
    link.permissions.allowSharedReminders = allowSharedReminders;
  }
  if (typeof allowSendTips === 'boolean') {
    link.permissions.allowSendTips = allowSendTips;
  }
  if (helperRole === 'helper' || helperRole === 'coordinator') {
    link.helperRole = helperRole;
  }
  link.updatedAt = Date.now();
  saveFamilyLinks(all);
  return res.json({ status: 'ok', link });
});

app.post('/api/family/links/:id/share', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const all = loadFamilyLinks();
  const link = all.find((l) => l.id === req.params.id && l.status === 'active');
  if (!link) {
    return res.status(404).json({ error: 'not_found' });
  }
  if (link.primaryUserId !== user.id && link.helperUserId !== user.id) {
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

  const cleanType = ['instruction', 'tip', 'link', 'lesson', 'reminder'].includes(type)
    ? type
    : 'instruction';

  if (link.helperUserId === user.id) {
    if (cleanType === 'instruction' && !link.permissions.allowShareInstructions) {
      return res.status(403).json({
        error: 'permission_denied',
        message: 'Основной пользователь отключил разрешение на отправку инструкций.',
      });
    }
    if (cleanType === 'reminder' && link.permissions.allowSharedReminders === false) {
      return res.status(403).json({
        error: 'permission_denied',
        message: 'Основной пользователь отключил разрешение на семейные напоминания.',
      });
    }
    if ((cleanType === 'tip' || cleanType === 'link' || cleanType === 'lesson') && link.permissions.allowSendTips === false) {
      return res.status(403).json({
        error: 'permission_denied',
        message: 'Основной пользователь отключил разрешение на отправку подсказок и ссылок.',
      });
    }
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
  link.sharedInstructions.unshift({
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
  link.sharedInstructions = link.sharedInstructions.slice(0, 40);
  link.updatedAt = Date.now();
  saveFamilyLinks(all);
  return res.json({ status: 'ok', link });
});

app.post('/api/family/links/:id/respond', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const all = loadFamilyLinks();
  const link = all.find((l) => l.id === req.params.id && l.status === 'active');
  if (!link) {
    return res.status(404).json({ error: 'not_found' });
  }
  if (link.primaryUserId !== user.id && link.helperUserId !== user.id) {
    return res.status(403).json({ error: 'forbidden' });
  }
  const { itemId, decision } = req.body || {};
  if (!itemId || !['accepted', 'declined'].includes(decision)) {
    return res.status(400).json({ error: 'invalid_payload' });
  }
  const targetItem = link.sharedInstructions.find(
    (it) => it.id === itemId || it.instructionId === itemId
  );
  // Only the recipient decides; the sender cannot accept their own suggestion on the other person's behalf.
  if (targetItem && normalizeUsernameLookup(targetItem.sharedBy) === normalizeUsernameLookup(user.username)) {
    return res.status(403).json({ error: 'forbidden', message: 'Решение принимает получатель.' });
  }
  if (targetItem) {
    targetItem.status = decision;
    link.updatedAt = Date.now();
    saveFamilyLinks(all);
  }
  return res.json({ status: 'ok', link });
});

app.post('/api/family/links/:id/revoke', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const all = loadFamilyLinks();
  const link = all.find((l) => l.id === req.params.id);
  if (!link) {
    return res.status(404).json({ error: 'not_found' });
  }
  if (link.primaryUserId !== user.id && link.helperUserId !== user.id) {
    return res.status(403).json({ error: 'forbidden' });
  }
  link.status = 'revoked';
  link.updatedAt = Date.now();
  saveFamilyLinks(all);
  return res.json({ status: 'revoked' });
});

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
interface StoredVideoRoom {
  id: string;
  roomCode: string;
  title: string;
  hostUsername: string;
  hostUserId?: string;
  jitsiRoomName: string;
  jitsiUrl: string;
  createdAt: number;
}

function loadVideoRooms(): StoredVideoRoom[] {
  try {
    if (fs.existsSync(VIDEO_ROOMS_FILE)) {
      return JSON.parse(fs.readFileSync(VIDEO_ROOMS_FILE, 'utf-8'));
    }
  } catch {}
  return [];
}

function saveVideoRooms(rooms: StoredVideoRoom[]) {
  try {
    const temp = `${VIDEO_ROOMS_FILE}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(rooms.slice(0, 100), null, 2), 'utf-8');
    fs.renameSync(temp, VIDEO_ROOMS_FILE);
  } catch {}
}

/** Ids of people connected to the user through an ACTIVE family link (including the user). */
function familyCircleUserIds(userId: string): Set<string> {
  const ids = new Set<string>([userId]);
  for (const l of loadFamilyLinks()) {
    if (l.status !== 'active') continue;
    if (l.primaryUserId === userId && l.helperUserId) ids.add(l.helperUserId);
    if (l.helperUserId === userId) ids.add(l.primaryUserId);
  }
  return ids;
}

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
app.get('/api/family/video-rooms', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser) {
    return res.status(401).json({ error: 'unauthorized', rooms: [] });
  }
  const circle = familyCircleUserIds(sessionUser.id);
  const rooms = loadVideoRooms()
    .filter((r) => Boolean(r.hostUserId) && circle.has(r.hostUserId as string))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20)
    .map(serializeVideoRoom);
  return res.json({ status: 'ok', rooms });
});

app.post('/api/family/video-rooms', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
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
  const all = loadVideoRooms();
  all.unshift(room);
  saveVideoRooms(all);
  return res.json({ status: 'ok', room: serializeVideoRoom(room) });
});

// ----------------- Центр предложений и Обратной связи 10.0 API -----------------
app.get('/api/suggestions', (_req: Request, res: Response) => {
  // Public suggestions list NEVER exposes private user tickets or screenshots of other users
  const items = loadSuggestions()
    .filter((item: any) => !item.isPrivateTicket)
    .map((item: any) => ({
      ...item,
      ownerClientToken: undefined,
      // Internal account ids are not published in the public list.
      userId: undefined,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
  return res.json({ items });
});

app.get('/api/feedback-tickets/mine', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  const clientToken = String(req.headers['x-feedback-token'] || req.query.clientToken || '').trim();
  const all = loadSuggestions();
  const mine = all
    .filter((item: any) => {
      if (isAdminUser(sessionUser)) return true;
      if (sessionUser?.id && item.userId && item.userId === sessionUser.id) return true;
      if (clientToken && clientToken.length >= 8 && item.ownerClientToken === clientToken) return true;
      return false;
    })
    .map((item: any) => ({
      ...item,
      ownerClientToken: undefined,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);

  return res.json({ items: mine });
});

app.post('/api/suggestions', (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(`sug:${clientIp}`, 12, 60000)) {
    return res.status(429).json({
      error: 'rate_limited',
      message: 'Пожалуйста, подождите минуту перед отправкой следующего обращения.',
    });
  }

  const sessionUser = getSessionUser(req);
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

  const items = loadSuggestions();
  const entry: any = {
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

  items.unshift(entry);
  saveSuggestions(items.slice(0, 300));
  return res.json({ status: 'ok', item: { ...entry, ownerClientToken: undefined } });
});

app.post('/api/suggestions/claim-admin', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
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
  const users = loadUsers();
  const current = users[sessionUser.id];
  if (!current) {
    return res.status(404).json({ error: 'user_not_found' });
  }
  current.isAdmin = true;
  current.adminGrantedAt = Date.now();
  saveUsers(users);
  recordPlatformEvent('system_info', `Подтверждены права администратора для пользователя ${current.username}`, '/api/suggestions/claim-admin');
  return res.json({ status: 'ok', user: serializePublicUser(current) });
});

app.patch('/api/suggestions/:id', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser || !isAdminUser(sessionUser)) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Доступ запрещён: требуется подтверждённая роль администратора на сервере.',
    });
  }
  const items = loadSuggestions();
  const target: any = items.find((i) => i.id === req.params.id);
  if (!target) {
    return res.status(404).json({ error: 'not_found' });
  }
  const { status, adminNote } = req.body || {};
  if (['new', 'accepted', 'in_progress', 'resolved', 'planned', 'implemented', 'rejected'].includes(status)) {
    target.status = status;
  }
  if (typeof adminNote === 'string') {
    target.adminNote = sanitizeText(adminNote, 400);
  }
  target.updatedAt = Date.now();
  saveSuggestions(items);
  return res.json({ status: 'ok', item: target });
});

app.delete('/api/suggestions/:id', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  if (!sessionUser || !isAdminUser(sessionUser)) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Доступ запрещён: требуется подтверждённая роль администратора на сервере.',
    });
  }
  const items = loadSuggestions();
  const filtered = items.filter((i) => i.id !== req.params.id);
  saveSuggestions(filtered);
  return res.json({ status: 'deleted' });
});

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

app.get('/api/admin/status', (req: Request, res: Response) => {
  const sessionUser = getSessionUser(req);
  // Strictly enforce server-side admin role verification
  if (!sessionUser || !isAdminUser(sessionUser)) {
    return res.status(403).json({
      error: 'forbidden',
      message: 'Доступ к Центру состояния платформы разрешён только администраторам, подтверждённым на сервере.',
    });
  }

  const users = loadUsers();
  const convos = loadConversations();
  const suggestions = loadSuggestions();
  const familyLinks = loadFamilyLinks();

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
      databaseStatus: fs.existsSync(USERS_FILE) ? 'Исправна (JSON-хранилище + резервная копия backups/)' : 'Инициализирована',
      backupVerified: fs.existsSync(path.join(BACKUP_DIR, 'users.json.bak')),
      totalApiRequests: platformTelemetry.totalApiRequests,
      apiErrorsCount: platformTelemetry.apiErrorsCount,
      authErrorsCount: platformTelemetry.authErrorsCount,
      clientErrorsCount: platformTelemetry.clientErrorsCount,
      avgResponseTimeMs,
      activeSessionsCount: activeSessions.size,
      registeredUsersCount: Object.keys(users).length,
      conversationsCount: convos.length,
      feedbackTicketsCount: suggestions.length,
      familyLinksCount: familyLinks.length,
      recentEvents: platformTelemetry.recentEvents.slice(0, 20),
      // Security configuration state (statuses only, never values)
      securityConfig: {
        sessionSecret: sessionSecretCheck.status,
        accountRecoveryTokens: RECOVERY_KEY ? 'enabled' : 'disabled',
        adminMode: ADMIN_USER_IDS.size > 0 ? 'allowlist' : ADMIN_SECRET_CODE ? 'code' : 'disabled',
      },
      accountRecovery: { ...recoveryStats },
      accountsRecovered: Object.values(users).filter((u) => u.recoveredAt).length,
    },
  });
});

// ----------------- Conversation History API -----------------
app.get('/api/chat/conversations', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.json({ conversations: [] });
  }
  const convos = loadConversations();
  const userConvos = convos
    .filter((c) => c.userId === user.id)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return res.json({ conversations: userConvos });
});

app.post('/api/chat/conversations', (req: Request, res: Response) => {
  const user = getSessionUser(req);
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

  const convos = loadConversations();
  // Ownership: only a conversation with the same id AND the same owner is replaced.
  const existingIdx = convos.findIndex((c) => c.id === id && c.userId === user.id);

  const rawTitle =
    typeof title === 'string' && title.trim()
      ? title
      : typeof cleanMessages[0]?.text === 'string'
        ? cleanMessages[0].text
        : 'Разговор с Винни';
  const convoEntry: StoredConversation = {
    id,
    userId: user.id,
    title: rawTitle.slice(0, 50),
    messages: cleanMessages,
    updatedAt: Date.now(),
  };

  if (existingIdx !== -1) {
    convos[existingIdx] = convoEntry;
  } else {
    convos.unshift(convoEntry);
  }

  saveConversations(convos);
  return res.json({ status: 'ok', conversation: convoEntry });
});

app.delete('/api/chat/conversations/:id', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const { id } = req.params;
  const convos = loadConversations();
  const updated = convos.filter((c) => !(c.id === id && c.userId === user.id));
  saveConversations(updated);

  return res.json({ status: 'deleted' });
});

app.delete('/api/chat/conversations', (req: Request, res: Response) => {
  const user = getSessionUser(req);
  if (!user) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const convos = loadConversations();
  const updated = convos.filter((c) => c.userId !== user.id);
  saveConversations(updated);

  return res.json({ status: 'cleared' });
});

// ----------------- Google Play TWA Digital Asset Links -----------------
app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const assetLinksFile = path.join(__dirname, 'public', '.well-known', 'assetlinks.json');
  if (fs.existsSync(assetLinksFile)) {
    return res.sendFile(assetLinksFile);
  }
  return res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'ru.vnuchok.app',
        sha256_cert_fingerprints: [
          '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00',
        ],
      },
    },
  ]);
});

// ----------------- Apple App Store iOS Universal Links (AASA) -----------------
app.get(['/.well-known/apple-app-site-association', '/apple-app-site-association'], (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const aasaFile = path.join(__dirname, 'public', '.well-known', 'apple-app-site-association');
  if (fs.existsSync(aasaFile)) {
    return res.sendFile(aasaFile);
  }
  return res.json({
    applinks: {
      apps: [],
      details: [
        {
          appIDs: ['TEAMID.ru.vnuchok.app'],
          components: [
            {
              '/': '/*',
              comment: 'Открывать все разделы приложения Внучок в iOS-приложении',
            },
          ],
        },
      ],
    },
    webcredentials: {
      apps: ['TEAMID.ru.vnuchok.app'],
    },
  });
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
      <li><strong>Без регистрации:</strong> Вы можете пользоваться инструкциями, памятками, проверкой безопасности, дневником здоровья, новостями и чатом с Винни без создания аккаунта. Настройки шрифта, темы и записи дневника здоровья хранятся локально на вашем устройстве.</li>
      <li><strong>При добровольной регистрации:</strong> Сохраняется только выбранное вами имя пользователя (логин), зашифрованный хеш пароля, список избранных инструкций и сохранённые диалоги с помощником Винни. Мы не запрашиваем паспортные данные, номера банковских карт, СМС-коды или геолокацию.</li>
      <li><strong>Разрешения устройства (Микрофон и Фото):</strong> Доступ к микрофону запрашивается только при нажатии кнопки голосового ввода вопроса. Доступ к изображениям используется только когда вы сами выбираете скриншот экрана для разбора с помощником Винни.</li>
      <li><strong>Запросы к ИИ-помощнику Винни:</strong> Текст вопроса передаётся по защищённому каналу HTTPS на сервер для формирования ответа через Google Gemini API и не передаётся третьим лицам в рекламных целях. Приложение не содержит рекламы и сторонних рекламных трекеров (IDFA / GAID).</li>
    </ul>
    <h2>2. Как полностью удалить аккаунт и все данные (Account & Data Deletion — Google Play / App Store Guideline 5.1.1(v))</h2>
    <p>Вы можете в любой момент самостоятельно и безвозвратно удалить свой аккаунт и всю историю диалогов прямо внутри приложения:</p>
    <ol>
      <li>Откройте приложение «Внучок» и перейдите в раздел <strong>«Профиль»</strong> (кнопка в верхней панели).</li>
      <li>Нажмите кнопку <strong>«Удалить аккаунт и стереть все данные»</strong> и подтвердите действие в окне подтверждения.</li>
      <li>Ваша учётная запись, избранное и все сохранённые диалоги мгновенно и безвозвратно удаляются с сервера.</li>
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
    refreshNewsFeeds().catch((err) => console.error('Initial news fetch error:', err));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT} (prod=${isProd})`);
  });
}

startServer();
