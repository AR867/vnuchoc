import React, { createContext, useContext, useEffect, useState } from 'react';
import { User } from '../types';
import { api } from '../services/api';
import { clearDiary } from '../utils/healthDiaryStorage';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (
    username: string,
    password: string,
    remember: boolean
  ) => Promise<{
    success: boolean;
    twoFactorRequired?: boolean;
    tempToken?: string;
    error?: string;
    canRestore?: boolean;
  }>;
  verifyLogin2FA: (
    tempToken: string,
    code: string
  ) => Promise<{ success: boolean; error?: string; newBackupCodes?: string[]; backupCodesRemaining?: number }>;
  /** Completes a 2FA sign-in that was paused to show newly issued backup codes. */
  finishPendingLogin: () => void;
  setup2FA: () => Promise<{
    secret: string;
    otpauthUrl: string;
    currentCode: string;
    backupCodes: string[];
  } | null>;
  enable2FA: (code: string) => Promise<{ success: boolean; backupCodes?: string[]; error?: string }>;
  disable2FA: (password: string, code: string) => Promise<{ success: boolean; error?: string }>;
  regenerateBackupCodes: (
    password: string,
    code: string
  ) => Promise<{ success: boolean; backupCodes?: string[]; error?: string }>;
  get2FAInfo: () => Promise<{
    twoFactorEnabled: boolean;
    backupCodes: string[];
    backupCodesRemaining?: number;
    currentCode: string | null;
  } | null>;
  register: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  /** Re-creates, under the same free name, an account this device remembers but the server lost. */
  restoreAccount: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string, code?: string) => Promise<{ ok: boolean; error?: string; message?: string; otherSessionsEnded?: number }>;
  logoutAll: () => Promise<{ ok: boolean }>;
  toggleFavorite: (instructionId: string) => Promise<void>;
  isFavorite: (instructionId: string) => boolean;
  favorites: string[];
  deleteAccount: (password: string, code?: string) => Promise<{ ok: boolean; error?: string; message?: string }>;
  syncProfile: (payload: {
    settings?: Record<string, any>;
    completedLessons?: string[];
    reminders?: any[];
    readInstructionIds?: string[];
    completedQuizIds?: string[];
    lessonHistory?: any[];
    visitedVinniChat?: boolean;
    scamChecksCount?: number;
    notifications?: any[];
  }) => Promise<void>;
  refreshUser: () => Promise<void>;
}

const LOCAL_FAVORITES_KEY = 'vnuchok_guest_favorites';

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [guestFavorites, setGuestFavorites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_FAVORITES_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch (e) {
      return [];
    }
  });

  useEffect(() => {
    api
      .getMe()
      .then((me) => {
        setUser(me);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  const refreshUser = async () => {
    const me = await api.getMe();
    setUser(me);
  };

  const syncProfile = async (payload: {
    settings?: Record<string, any>;
    completedLessons?: string[];
    reminders?: any[];
    readInstructionIds?: string[];
    completedQuizIds?: string[];
    lessonHistory?: any[];
    visitedVinniChat?: boolean;
    scamChecksCount?: number;
    notifications?: any[];
  }) => {
    if (!user) return;
    const updated = await api.syncProfile(payload);
    if (updated) {
      setUser(updated);
    }
  };

  const login = async (username: string, password: string, remember: boolean) => {
    const res = await api.login(username, password, remember);
    if (res.twoFactorRequired && res.tempToken) {
      return { success: false, twoFactorRequired: true, tempToken: res.tempToken };
    }
    if (res.user) {
      setUser(res.user);
      return { success: true };
    }
    return { success: false, error: res.error, canRestore: res.canRestore };
  };

  // When new backup codes are issued during sign-in, the user is applied only after
  // the person has seen and confirmed them (otherwise the auth screen would close first).
  const [pendingLoginUser, setPendingLoginUser] = useState<User | null>(null);

  const verifyLogin2FA = async (tempToken: string, code: string) => {
    const res = await api.verifyLogin2FA(tempToken, code);
    if (res.user) {
      if (res.newBackupCodes && res.newBackupCodes.length > 0) {
        setPendingLoginUser(res.user);
      } else {
        setUser(res.user);
      }
      return {
        success: true,
        newBackupCodes: res.newBackupCodes,
        backupCodesRemaining: res.backupCodesRemaining,
      };
    }
    return { success: false, error: res.error };
  };

  const finishPendingLogin = () => {
    if (pendingLoginUser) {
      setUser(pendingLoginUser);
      setPendingLoginUser(null);
    }
  };

  const setup2FA = async () => {
    return await api.setup2FA();
  };

  const enable2FA = async (code: string) => {
    const res = await api.enable2FA(code);
    if (res.user) {
      setUser(res.user);
      return { success: true, backupCodes: res.backupCodes };
    }
    return { success: false, error: res.error };
  };

  const disable2FA = async (password: string, code: string) => {
    const res = await api.disable2FA(password, code);
    if (res.user) {
      setUser(res.user);
      return { success: true };
    }
    return { success: false, error: res.error };
  };

  const regenerateBackupCodes = async (password: string, code: string) => {
    const res = await api.regenerateBackupCodes(password, code, user?.username);
    if (res.backupCodes) {
      return { success: true, backupCodes: res.backupCodes };
    }
    return { success: false, error: res.error };
  };

  const get2FAInfo = async () => {
    return await api.get2FAInfo();
  };

  const register = async (username: string, password: string) => {
    const res = await api.register(username, password);
    if (res.user) {
      setUser(res.user);
      return { success: true };
    }
    return { success: false, error: res.error };
  };

  const restoreAccount = async (username: string, password: string) => {
    const res = await api.register(username, password, true);
    if (res.user) {
      setUser(res.user);
      return { success: true };
    }
    return { success: false, error: res.error };
  };

  const logout = async () => {
    await api.logout();
    setUser(null);
  };

  const changePassword = async (currentPassword: string, newPassword: string, code?: string) => api.changePassword(user?.username, currentPassword, newPassword, code);

  const logoutAll = async () => {
    const ok = await api.logoutAll();
    if (ok) setUser(null);
    return { ok };
  };

  const toggleFavorite = async (instructionId: string) => {
    if (user) {
      const updated = await api.toggleFavorite(instructionId);
      setUser({ ...user, favorites: updated });
    } else {
      setGuestFavorites((prev) => {
        const next = prev.includes(instructionId)
          ? prev.filter((id) => id !== instructionId)
          : [...prev, instructionId];
        try {
          localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(next));
        } catch (e) {}
        return next;
      });
    }
  };

  const isFavorite = (instructionId: string) => {
    if (user) {
      return (user.favorites || []).includes(instructionId);
    }
    return guestFavorites.includes(instructionId);
  };

  const deleteAccount = async (password: string, code?: string) => {
    const deletedUserId = user?.id;
    const result = await api.deleteAccount(user?.username, password, code);
    if (result.ok) {
      // The account's health diary is removed from this device as well (the server copy goes with the account).
      if (deletedUserId) {
        try {
          clearDiary(localStorage, deletedUserId);
        } catch {
          // storage may be unavailable
        }
      }
      setUser(null);
    }
    return result;
  };

  const favorites = user ? user.favorites || [] : guestFavorites;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        verifyLogin2FA,
        finishPendingLogin,
        setup2FA,
        enable2FA,
        disable2FA,
        regenerateBackupCodes,
        get2FAInfo,
        register,
        restoreAccount,
        logout,
        changePassword,
        logoutAll,
        toggleFavorite,
        isFavorite,
        favorites,
        deleteAccount,
        syncProfile,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};

