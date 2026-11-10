import { NewsItem, User, Conversation, FeedbackSubmission } from '../types';
import {
  generateSmartVinniAnswer,
  type VinniRelatedInstruction,
  type VinniQuickPhone,
} from '../utils/vinniBrain';

import {
  formatVinniAnswerByDetailMode,
  type VinniDetailMode,
} from '../utils/ecosystem6';
import { normalizeUsernameLookup } from '../utils/authValidator';
import { HEALTH_DIARY_CONSENT_VERSION } from '../utils/healthDiary';

export interface ChatResponse {
  answer?: string;
  relatedInstructions?: VinniRelatedInstruction[];
  quickPhones?: VinniQuickPhone[];
  followUpQuestions?: string[];
  source?: 'gemini' | 'knowledge_base' | 'safety';
  /** set by the client when the server could not answer and the built-in knowledge base was used instead */
  degraded?: 'server_unavailable' | 'network_error';
  error?: string;
  message?: string;
}

export interface NewsResponse {
  items: NewsItem[];
  /** when real items were last read from the sources (ms); 0 = never */
  updatedAt: number;
  sourceStatus: Record<string, 'ok' | 'error'>;
  status?: 'ok' | 'partial' | 'unavailable';
  /** the items are old: the last refresh failed */
  stale?: boolean;
  message?: string;
}

export const NEWS_UNAVAILABLE_MESSAGE = 'Не удалось загрузить новости. Попробуйте позже.';
const NEWS_UNAVAILABLE: NewsResponse = {
  items: [],
  updatedAt: 0,
  sourceStatus: {},
  status: 'unavailable',
  stale: false,
  message: NEWS_UNAVAILABLE_MESSAGE,
};

const API_BASE = '';
const TOKEN_STORAGE_KEY = 'vnuchok_auth_token';
// Legacy (pre-1.1) device records with salt + password hash. They are NO LONGER sent to the
// server for sign-in; they only tell this device that the person used the name here before,
// so the UI can offer "restore account". Each record is removed once a sealed token replaces it.
const LOCAL_VAULT_STORAGE_KEY = 'vnuchok_local_accounts_v1';
// Opaque recovery tokens sealed by the server (the browser cannot read or change them).
const RECOVERY_TOKENS_STORAGE_KEY = 'vnuchok_account_recovery_v2';

interface LocalVaultAccountEntry {
  id: string;
  username: string;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

function getLocalVaultEntry(username: string): LocalVaultAccountEntry | null {
  try {
    const raw = localStorage.getItem(LOCAL_VAULT_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, LocalVaultAccountEntry>;
    const key = normalizeUsernameLookup(username);
    return map[key] || null;
  } catch {
    return null;
  }
}

function removeLocalVaultEntry(username: string) {
  try {
    const raw = localStorage.getItem(LOCAL_VAULT_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, LocalVaultAccountEntry>;
    const key = normalizeUsernameLookup(username);
    if (key && map[key]) {
      delete map[key];
      if (Object.keys(map).length === 0) localStorage.removeItem(LOCAL_VAULT_STORAGE_KEY);
      else localStorage.setItem(LOCAL_VAULT_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

function readRecoveryTokens(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RECOVERY_TOKENS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function getRecoveryToken(username: string): string | null {
  const key = normalizeUsernameLookup(username);
  const token = key ? readRecoveryTokens()[key] : null;
  return typeof token === 'string' && token.startsWith('vr1.') ? token : null;
}

/** Stores a fresh sealed token; the legacy hash record for this name is then no longer needed. */
function saveRecoveryToken(username: string | undefined, token: unknown) {
  if (!username || typeof token !== 'string' || !token.startsWith('vr1.')) return;
  try {
    const key = normalizeUsernameLookup(username);
    if (!key) return;
    const map = readRecoveryTokens();
    map[key] = token;
    localStorage.setItem(RECOVERY_TOKENS_STORAGE_KEY, JSON.stringify(map));
    removeLocalVaultEntry(username);
  } catch {}
}

function removeRecoveryToken(username: string) {
  try {
    const key = normalizeUsernameLookup(username);
    const map = readRecoveryTokens();
    if (key && map[key]) {
      delete map[key];
      localStorage.setItem(RECOVERY_TOKENS_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

/** True when this device remembers the name (legacy record or sealed token). */
function deviceRemembersAccount(username: string): boolean {
  return Boolean(getLocalVaultEntry(username) || getRecoveryToken(username));
}

function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {}
}

function getHeaders(json = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getStoredToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export const api = {
  async sendChat(
    message: string,
    history: Array<{ role: string; content: string }>,
    image?: { mimeType: string; data: string } | null,
    detailMode?: VinniDetailMode
  ): Promise<ChatResponse> {
    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          message,
          history,
          image: image || undefined,
          detailMode: detailMode || 'step_by_step',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.answer) {
        const localFallback = generateSmartVinniAnswer(message, history, Boolean(image));
        return {
          ...localFallback,
          answer: formatVinniAnswerByDetailMode(localFallback.answer, detailMode),
          degraded: 'server_unavailable',
        };
      }
      return data;
    } catch {
      const localFallback = generateSmartVinniAnswer(message, history, Boolean(image));
      return {
        ...localFallback,
        answer: formatVinniAnswerByDetailMode(localFallback.answer, detailMode),
        degraded: 'network_error',
      };
    }
  },

  async submitFeedback(payload: FeedbackSubmission): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/feedback`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify(payload),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async fetchNews(): Promise<NewsResponse> {
    try {
      const res = await fetch(`${API_BASE}/api/news`, {
        headers: getHeaders(false),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as NewsResponse;
      return Array.isArray(data?.items) ? data : NEWS_UNAVAILABLE;
    } catch {
      // No invented items and no «just updated»: an honest empty state.
      return NEWS_UNAVAILABLE;
    }
  },

  async getMe(): Promise<User | null> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return null;
      const data = await res.json();
      saveRecoveryToken(data.user?.username, data.recoveryToken);
      return data.user || null;
    } catch (err) {
      return null;
    }
  },

  async login(
    username: string,
    password: string,
    remember: boolean
  ): Promise<{
    user?: User;
    twoFactorRequired?: boolean;
    tempToken?: string;
    error?: string;
    canRestore?: boolean;
  }> {
    try {
      // Only the server-sealed token is sent. The legacy hash record never leaves the device.
      const recoveryToken = getRecoveryToken(username);
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          username: username.trim(),
          password,
          remember,
          recoveryToken: recoveryToken || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const error = data.error || 'login_failed';
        return {
          error,
          canRestore: error === 'user_not_found' && deviceRemembersAccount(username),
        };
      }
      if (data.twoFactorRequired && data.tempToken) {
        return { twoFactorRequired: true, tempToken: data.tempToken };
      }
      if (data.token) {
        setStoredToken(data.token);
      }
      saveRecoveryToken(data.user?.username, data.recoveryToken);
      return { user: data.user };
    } catch (err) {
      return { error: 'network' };
    }
  },

  async verifyLogin2FA(
    tempToken: string,
    code: string
  ): Promise<{ user?: User; error?: string; newBackupCodes?: string[]; backupCodesRemaining?: number }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/verify-login`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ tempToken, code }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'invalid_2fa_code' };
      if (data.token) {
        setStoredToken(data.token);
      }
      saveRecoveryToken(data.user?.username, data.recoveryToken);
      return {
        user: data.user,
        newBackupCodes: Array.isArray(data.newBackupCodes) ? data.newBackupCodes : undefined,
        backupCodesRemaining:
          typeof data.backupCodesRemaining === 'number' ? data.backupCodesRemaining : undefined,
      };
    } catch {
      return { error: 'network' };
    }
  },

  async setup2FA(): Promise<{
    secret: string;
    otpauthUrl: string;
    currentCode: string;
    backupCodes: string[];
  } | null> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/setup`, {
        method: 'POST',
        headers: getHeaders(false),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  async enable2FA(code: string): Promise<{ user?: User; backupCodes?: string[]; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/enable`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'invalid_2fa_code' };
      saveRecoveryToken(data.user?.username, data.recoveryToken);
      return { user: data.user, backupCodes: data.backupCodes };
    } catch {
      return { error: 'network' };
    }
  },

  /** Requires the password and a code from the authenticator app (or an unused backup code). */
  async disable2FA(password: string, code: string): Promise<{ user?: User; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/disable`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ password, code }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'disable_failed' };
      saveRecoveryToken(data.user?.username, data.recoveryToken);
      return { user: data.user };
    } catch {
      return { error: 'network' };
    }
  },

  /** Issues a fresh set of backup codes. Requires the password and a valid code. */
  async regenerateBackupCodes(
    password: string,
    code: string,
    username?: string
  ): Promise<{ backupCodes?: string[]; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/backup-codes`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ password, code }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed' };
      saveRecoveryToken(username, data.recoveryToken);
      return { backupCodes: Array.isArray(data.backupCodes) ? data.backupCodes : [] };
    } catch {
      return { error: 'network' };
    }
  },

  async get2FAInfo(): Promise<{
    twoFactorEnabled: boolean;
    backupCodes: string[];
    backupCodesRemaining?: number;
    currentCode: string | null;
  } | null> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/info`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  /**
   * Registration. With restore=true the person re-creates an account that this device
   * remembers but the server no longer has: it is a normal registration of a FREE name
   * (new account, password checked and stored by the server), only marked for statistics.
   */
  async register(
    username: string,
    password: string,
    restore = false
  ): Promise<{ user?: User; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/register`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          username: username.trim(),
          password,
          restoreReason: restore ? 'legacy_device_record' : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'register_failed' };
      if (data.token) {
        setStoredToken(data.token);
      }
      saveRecoveryToken(data.user?.username, data.recoveryToken);
      return { user: data.user };
    } catch (err) {
      return { error: 'network' };
    }
  },

  async logout(): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        headers: getHeaders(false),
      });
    } catch (e) {}
    setStoredToken(null);
  },

  async changePassword(username: string | undefined, currentPassword: string, newPassword: string, code?: string): Promise<{ ok: boolean; error?: string; message?: string; otherSessionsEnded?: number }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/change-password`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ currentPassword, newPassword, ...(code ? { code } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: data.error || 'failed', message: data.message };
      // Tokens sealed before the change hold the OLD password: the person gets a fresh one for this device.
      if (username && data.recoveryToken) saveRecoveryToken(username, data.recoveryToken);
      return { ok: true, otherSessionsEnded: data.otherSessionsEnded };
    } catch {
      return { ok: false, error: 'network' };
    }
  },

  async logoutAll(): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/logout-all`, { method: 'POST', headers: getHeaders(false) });
      if (res.ok) setStoredToken(null);
      return res.ok;
    } catch {
      return false;
    }
  },

  async toggleFavorite(instructionId: string): Promise<string[]> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/favorites/toggle`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ instructionId }),
      });
      const data = await res.json();
      return data.favorites || [];
    } catch (e) {
      return [];
    }
  },

  async deleteAccount(username: string | undefined, password: string, code?: string): Promise<{ ok: boolean; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/account`, {
        method: 'DELETE',
        headers: getHeaders(true),
        body: JSON.stringify({ password, ...(code ? { code } : {}) }),
      });
      if (res.ok) {
        setStoredToken(null);
        // The deleted account must not be offered for restore on this device.
        if (username) {
          removeRecoveryToken(username);
          removeLocalVaultEntry(username);
        }
        return { ok: true };
      }
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data.error || 'failed', message: data.message };
    } catch (e) {
      return { ok: false, error: 'network' };
    }
  },

  async getConversations(): Promise<Conversation[]> {
    try {
      const res = await fetch(`${API_BASE}/api/chat/conversations`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.conversations || [];
    } catch (e) {
      return [];
    }
  },

  async saveConversation(convo: { id: string; title: string; messages: any[] }): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/chat/conversations`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify(convo),
      });
    } catch (e) {}
  },

  async deleteConversation(id: string): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/chat/conversations/${id}`, {
        method: 'DELETE',
        headers: getHeaders(false),
      });
    } catch (e) {}
  },

  async clearConversations(): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/chat/conversations`, {
        method: 'DELETE',
        headers: getHeaders(false),
      });
    } catch (e) {}
  },

  async syncProfile(payload: {
    settings?: Record<string, any>;
    completedLessons?: string[];
    reminders?: any[];
    readInstructionIds?: string[];
    completedQuizIds?: string[];
    lessonHistory?: any[];
    visitedVinniChat?: boolean;
    scamChecksCount?: number;
    notifications?: any[];
  }): Promise<User | null> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/sync-profile`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.user || null;
    } catch {
      return null;
    }
  },

  // Семейный круг (Family Circle)
  async getFamilyLinks(): Promise<any[]> {
    try {
      const res = await fetch(`${API_BASE}/api/family/links`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.links || [];
    } catch {
      return [];
    }
  },

  async createFamilyInvite(): Promise<{ link?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/invite`, {
        method: 'POST',
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { link: data.link };
    } catch {
      return { error: 'network', message: 'Ошибка сети при создании приглашения.' };
    }
  },

  async acceptFamilyInvite(inviteCode: string): Promise<{ link?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/accept`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ inviteCode }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { link: data.link };
    } catch {
      return { error: 'network', message: 'Ошибка сети при подключении к семейному кругу.' };
    }
  },

  async updateFamilyPermissions(
    linkId: string,
    permissions: {
      allowShareInstructions?: boolean;
      allowSharedReminders?: boolean;
      allowSendTips?: boolean;
      helperRole?: 'helper' | 'coordinator';
    }
  ): Promise<{ link?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/links/${linkId}/permissions`, {
        method: 'PATCH',
        headers: getHeaders(true),
        body: JSON.stringify(permissions),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { link: data.link };
    } catch {
      return { error: 'network' };
    }
  },

  async shareFamilyInstruction(
    linkId: string,
    payload: {
      type?: 'instruction' | 'tip' | 'link' | 'lesson' | 'reminder';
      instructionId: string;
      title: string;
      note?: string;
      externalUrl?: string;
      lessonId?: string;
      reminderDate?: string;
      reminderTime?: string;
    }
  ): Promise<{ link?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/links/${linkId}/share`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { link: data.link };
    } catch {
      return { error: 'network' };
    }
  },

  async respondToFamilyItem(
    linkId: string,
    itemId: string,
    decision: 'accepted' | 'declined'
  ): Promise<{ link?: any; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/links/${linkId}/respond`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ itemId, decision }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed' };
      return { link: data.link };
    } catch {
      return { error: 'network' };
    }
  },

  async revokeFamilyLink(linkId: string): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/family/links/${linkId}/revoke`, {
        method: 'POST',
        headers: getHeaders(false),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Центр предложений (Suggestions & Admin Moderation)
  async getSuggestions(): Promise<any[]> {
    try {
      const res = await fetch(`${API_BASE}/api/suggestions`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.items || [];
    } catch {
      return [];
    }
  },

  async getMyFeedbackTickets(clientToken?: string): Promise<any[]> {
    try {
      const url = clientToken
        ? `${API_BASE}/api/feedback-tickets/mine?clientToken=${encodeURIComponent(clientToken)}`
        : `${API_BASE}/api/feedback-tickets/mine`;
      const res = await fetch(url, {
        headers: getHeaders(false),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.items || [];
    } catch {
      return [];
    }
  },

  async createSuggestion(payload: {
    category: string;
    title: string;
    description: string;
    rating?: number;
    authorName?: string;
    screenshotDataUrl?: string;
    isPrivateTicket?: boolean;
    clientToken?: string;
  }): Promise<{ item?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/suggestions`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { item: data.item };
    } catch {
      return { error: 'network', message: 'Ошибка сети при отправке обращения.' };
    }
  },

  async claimAdminRole(code: string): Promise<{ user?: User; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/suggestions/claim-admin`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { user: data.user };
    } catch {
      return { error: 'network', message: 'Ошибка сети.' };
    }
  },

  async updateSuggestionStatus(
    id: string,
    payload: { status?: string; adminNote?: string }
  ): Promise<{ item?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/suggestions/${id}`, {
        method: 'PATCH',
        headers: getHeaders(true),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'failed', message: data.message };
      return { item: data.item };
    } catch {
      return { error: 'network' };
    }
  },

  async deleteSuggestion(id: string): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/suggestions/${id}`, {
        method: 'DELETE',
        headers: getHeaders(false),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Real Weather API (Утренний Винни / Мой день)
  async fetchWeather(cityId = 'moscow'): Promise<{
    status: string;
    weather: {
      cityId: string;
      cityName: string;
      temperatureC: number;
      windSpeedKmh: number;
      weatherCode: number;
      description: string;
      icon: string;
      fetchedAt: number;
      source: string;
    } | null;
    message?: string;
  }> {
    try {
      const res = await fetch(`${API_BASE}/api/weather?city=${encodeURIComponent(cityId)}`);
      if (!res.ok) return { status: 'unavailable', weather: null };
      return await res.json();
    } catch {
      return { status: 'unavailable', weather: null };
    }
  },

  // Семейные видеовстречи (Family Video Rooms)
  async getFamilyVideoRooms(): Promise<any[]> {
    try {
      const res = await fetch(`${API_BASE}/api/family/video-rooms`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return [];
      const data = await res.json();
      return data.rooms || [];
    } catch {
      return [];
    }
  },

  async createFamilyVideoRoom(
    title: string,
    hostName?: string
  ): Promise<{ room?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/video-rooms`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ title, hostName }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { error: data.error || 'failed', message: data.message };
      }
      const data = await res.json();
      return { room: data.room };
    } catch {
      return { error: 'network' };
    }
  },

  // Дневник здоровья: копия в аккаунте только по согласию, которое фиксируется на сервере
  async getHealthDiary(): Promise<{
    consent: boolean;
    consentAt: number | null;
    stored: boolean;
    data: { bloodPressure: any[]; medications: any[] } | null;
    updatedAt: number | null;
  } | null> {
    try {
      const res = await fetch(`${API_BASE}/api/health-diary`, { headers: getHeaders(false) });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  /** Records the consent on the server (the only thing that allows the copy to be stored). */
  async grantHealthDiaryConsent(): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/health-diary/consent`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ version: HEALTH_DIARY_CONSENT_VERSION }),
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async saveHealthDiary(bloodPressure: any[], medications: any[]): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/health-diary`, {
        method: 'PUT',
        headers: getHeaders(true),
        body: JSON.stringify({ bloodPressure, medications }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { ok: false, error: data.error || 'failed' };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'network' };
    }
  },

  /** Withdraws the consent: the copy is deleted on the server and cannot be re-created by any device. */
  async deleteHealthDiary(): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/health-diary`, { method: 'DELETE', headers: getHeaders(false) });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Центр состояния платформы (Protected Admin Status & Telemetry)
  async getPlatformStatus(): Promise<{ status: string; metrics?: any; error?: string; message?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/admin/status`, {
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) return { status: 'forbidden', error: data.error, message: data.message };
      return data;
    } catch {
      return { status: 'error', message: 'Не удалось получить метрики платформы.' };
    }
  },

  async reportClientError(message: string, pageUrl?: string): Promise<void> {
    try {
      await fetch(`${API_BASE}/api/telemetry/client-error`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ message, pageUrl }),
      });
    } catch {}
  },
};


