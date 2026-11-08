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

export interface ChatResponse {
  answer?: string;
  relatedInstructions?: VinniRelatedInstruction[];
  quickPhones?: VinniQuickPhone[];
  followUpQuestions?: string[];
  source?: 'gemini' | 'knowledge_base';
  error?: string;
  message?: string;
}

export interface NewsResponse {
  items: NewsItem[];
  updatedAt: number;
  sourceStatus: Record<string, 'ok' | 'error'>;
}

const API_BASE = '';
const TOKEN_STORAGE_KEY = 'vnuchok_auth_token';
const LOCAL_VAULT_STORAGE_KEY = 'vnuchok_local_accounts_v1';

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

function saveLocalVaultEntry(entry?: LocalVaultAccountEntry | null) {
  if (!entry || !entry.username || !entry.salt || !entry.passwordHash) return;
  try {
    const raw = localStorage.getItem(LOCAL_VAULT_STORAGE_KEY);
    const map: Record<string, LocalVaultAccountEntry> = raw ? JSON.parse(raw) : {};
    const key = normalizeUsernameLookup(entry.username);
    if (key) {
      map[key] = entry;
      localStorage.setItem(LOCAL_VAULT_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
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
        };
      }
      return data;
    } catch {
      const localFallback = generateSmartVinniAnswer(message, history, Boolean(image));
      return {
        ...localFallback,
        answer: formatVinniAnswerByDetailMode(localFallback.answer, detailMode),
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
      return await res.json();
    } catch (err) {
      return {
        items: [],
        updatedAt: Date.now(),
        sourceStatus: { 'РИА Новости': 'error', 'ТАСС': 'error', 'РБК': 'error' },
      };
    }
  },

  async getMe(): Promise<User | null> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, {
        headers: getHeaders(false),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data.vaultSnapshot) {
        saveLocalVaultEntry(data.vaultSnapshot);
      }
      return data.user || null;
    } catch (err) {
      return null;
    }
  },

  async login(
    username: string,
    password: string,
    remember: boolean
  ): Promise<{ user?: User; twoFactorRequired?: boolean; tempToken?: string; error?: string }> {
    try {
      const clientVaultEntry = getLocalVaultEntry(username);
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          username: username.trim(),
          password,
          remember,
          clientVaultEntry: clientVaultEntry || undefined,
          allowSeamlessRecovery: !clientVaultEntry,
        }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'login_failed' };
      if (data.twoFactorRequired && data.tempToken) {
        return { twoFactorRequired: true, tempToken: data.tempToken };
      }
      if (data.token) {
        setStoredToken(data.token);
      }
      if (data.vaultSnapshot) {
        saveLocalVaultEntry(data.vaultSnapshot);
      }
      return { user: data.user };
    } catch (err) {
      return { error: 'network' };
    }
  },

  async verifyLogin2FA(tempToken: string, code: string): Promise<{ user?: User; error?: string }> {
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
      return { user: data.user };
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
      return { user: data.user, backupCodes: data.backupCodes };
    } catch {
      return { error: 'network' };
    }
  },

  async disable2FA(): Promise<{ user?: User; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/2fa/disable`, {
        method: 'POST',
        headers: getHeaders(false),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'disable_failed' };
      return { user: data.user };
    } catch {
      return { error: 'network' };
    }
  },

  async get2FAInfo(): Promise<{
    twoFactorEnabled: boolean;
    backupCodes: string[];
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

  async register(username: string, password: string): Promise<{ user?: User; error?: string }> {
    try {
      const clientVaultEntry = getLocalVaultEntry(username);
      const res = await fetch(`${API_BASE}/api/auth/register`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({
          username: username.trim(),
          password,
          clientVaultEntry: clientVaultEntry || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) return { error: data.error || 'register_failed' };
      if (data.token) {
        setStoredToken(data.token);
      }
      if (data.vaultSnapshot) {
        saveLocalVaultEntry(data.vaultSnapshot);
      }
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

  async deleteAccount(): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/api/auth/account`, {
        method: 'DELETE',
        headers: getHeaders(false),
      });
      if (res.ok) {
        setStoredToken(null);
      }
      return res.ok;
    } catch (e) {
      return false;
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
      allowAccessibilitySettings?: boolean;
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

  async createFamilyVideoRoom(title: string, hostName?: string): Promise<{ room?: any; error?: string }> {
    try {
      const res = await fetch(`${API_BASE}/api/family/video-rooms`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({ title, hostName }),
      });
      if (!res.ok) return { error: 'failed' };
      const data = await res.json();
      return { room: data.room };
    } catch {
      return { error: 'network' };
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


