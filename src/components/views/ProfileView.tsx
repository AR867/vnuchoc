import { PasswordAndSessionsCard } from '../PasswordAndSessionsCard';
import React, { useState, useEffect, useMemo } from 'react';
import {
  LogOut,
  Trash2,
  BookmarkCheck,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  X,
  ShieldCheck,
  KeyRound,
  Copy,
  Check,
  GraduationCap,
  Users,
  Bell,
  MessageSquare,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { ViewType, Conversation } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { api } from '../../services/api';
import { calculateAcademyProgress } from '../../data/academyData';
import { VinniFaceIcon, VinniSectionCompanion } from '../VinniMascot';

interface ProfileViewProps {
  onReturnHome: () => void;
  onOpenFavorites: () => void;
  onNavigate?: (view: ViewType) => void;
  onOpenMiniWorld?: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onReturnHome,
  onOpenFavorites,
  onNavigate,
  onOpenMiniWorld,
  onOpenAuth,
}) => {
  const {
    user,
    favorites,
    logout,
    deleteAccount,
    setup2FA,
    enable2FA,
    disable2FA,
    regenerateBackupCodes,
    get2FAInfo,
    syncProfile,
  } = useAuth();
  const { playClickSound, settings, updateSettings } = useSettings();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteCode, setDeleteCode] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deletedSuccess, setDeletedSuccess] = useState(false);

  // Personal Cabinet aggregated stats
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [familyCount, setFamilyCount] = useState<number>(0);
  const [notifPermission, setNotifPermission] = useState<string>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'unsupported';
  });

  // 2FA state
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUrl: string;
    currentCode: string;
    backupCodes: string[];
  } | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [twoFaLoading, setTwoFaLoading] = useState(false);
  const [twoFaError, setTwoFaError] = useState<string | null>(null);
  const [twoFaSuccessMsg, setTwoFaSuccessMsg] = useState<string | null>(null);
  // Freshly issued backup codes (shown only right after enabling or regenerating)
  const [savedBackupCodes, setSavedBackupCodes] = useState<string[]>([]);
  const [showBackupCodes, setShowBackupCodes] = useState(false);
  const [backupCodesRemaining, setBackupCodesRemaining] = useState<number | null>(null);
  // Identity confirmation for sensitive 2FA actions (password + code)
  const [reauthAction, setReauthAction] = useState<'disable' | 'regenerate' | null>(null);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthCode, setReauthCode] = useState('');
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [settingsSavedFlash, setSettingsSavedFlash] = useState(false);
  const [eventTriggerKey, setEventTriggerKey] = useState(0);

  const notifySettingSaved = () => {
    setSettingsSavedFlash(true);
    setEventTriggerKey((k) => k + 1);
    window.setTimeout(() => setSettingsSavedFlash(false), 3200);
  };

  useEffect(() => {
    if (user?.twoFactorEnabled) {
      get2FAInfo().then((info) => {
        if (typeof info?.backupCodesRemaining === 'number') {
          setBackupCodesRemaining(info.backupCodesRemaining);
        }
      });
    }
  }, [user?.twoFactorEnabled]);

  useEffect(() => {
    if (user) {
      api.getConversations().then(setConversations);
      api.getFamilyLinks().then((links) => setFamilyCount(links.length));
    } else {
      try {
        const raw = localStorage.getItem('vnuchok_guest_conversations_v1');
        if (raw) setConversations(JSON.parse(raw));
      } catch {}
    }
  }, [user]);

  const completedLessons = useMemo(() => {
    try {
      const local = localStorage.getItem('vnuchok_academy_completed_v1');
      const parsed = local ? JSON.parse(local) : [];
      return Array.from(
        new Set([...(Array.isArray(parsed) ? parsed : []), ...(user?.completedLessons || [])])
      );
    } catch {
      return user?.completedLessons || [];
    }
  }, [user?.completedLessons]);

  const academyProgress = useMemo(
    () => calculateAcademyProgress(completedLessons),
    [completedLessons]
  );

  const remindersCount = useMemo(() => {
    if (user?.reminders && user.reminders.length > 0) return user.reminders.length;
    try {
      const local = localStorage.getItem('vnuchok_reminders_v1');
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) return parsed.length;
      }
    } catch {}
    return 2;
  }, [user?.reminders]);

  const handleRequestNotifications = async () => {
    playClickSound();
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      return;
    }
    try {
      const p = await Notification.requestPermission();
      setNotifPermission(p);
    } catch {}
  };

  if (deletedSuccess) {
    return (
      <div className="max-w-md mx-auto p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border-2 border-emerald-300 dark:border-emerald-800 shadow-xl space-y-4 animate-in fade-in">
        <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <h2 className="text-2xl font-black text-slate-900 dark:text-slate-100">
          Аккаунт и данные удалены
        </h2>
        <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          Ваша учётная запись, избранные инструкции и сохранённая история диалогов безвозвратно удалены с сервера.
        </p>
        <button
          onClick={onReturnHome}
          className="w-full py-3.5 px-5 bg-sky-600 hover:bg-sky-700 text-white font-black rounded-2xl text-base shadow-md cursor-pointer"
        >
          Вернуться на главную
        </button>
      </div>
    );
  }

  const handleStart2FASetup = async () => {
    playClickSound();
    setTwoFaError(null);
    setTwoFaSuccessMsg(null);
    setTwoFaLoading(true);
    const data = await setup2FA();
    setTwoFaLoading(false);
    if (data) {
      setSetupData(data);
      setVerifyCode('');
    } else {
      setTwoFaError('Не удалось подготовить ключ 2FA. Попробуйте ещё раз.');
    }
  };

  const handleConfirmEnable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setTwoFaError(null);
    const clean = verifyCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      setTwoFaError('Введите 6 цифр проверочного кода.');
      return;
    }
    setTwoFaLoading(true);
    const res = await enable2FA(clean);
    setTwoFaLoading(false);
    if (res.success) {
      if (res.backupCodes) {
        setSavedBackupCodes(res.backupCodes);
      }
      setSetupData(null);
      setShowBackupCodes(true);
      setTwoFaSuccessMsg('Двухфакторная аутентификация (2FA) успешно включена! Запишите резервные коды ниже.');
    } else {
      setTwoFaError('Неверный 6-значный код. Проверьте цифры или нажмите «Подставить проверочный код».');
    }
  };

  const openReauth = (action: 'disable' | 'regenerate') => {
    playClickSound();
    setTwoFaError(null);
    setTwoFaSuccessMsg(null);
    setReauthPassword('');
    setReauthCode('');
    setReauthAction(action);
  };

  const describeReauthError = (error?: string) => {
    if (error === 'wrong_password') return 'Неверный пароль. Проверьте раскладку клавиатуры.';
    if (error === 'invalid_2fa_code') return 'Неверный код. Введите 6 цифр из приложения защиты или неиспользованный резервный код.';
    if (error === 'rate_limited') return 'Слишком много попыток. Подождите 15 минут.';
    return 'Не удалось подтвердить личность. Введите пароль и 6-значный код.';
  };

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setTwoFaError(null);
    const code = reauthCode.replace(/\D/g, '');
    if (!reauthPassword || code.length !== 6) {
      setTwoFaError('Введите пароль и 6 цифр кода.');
      return;
    }
    setTwoFaLoading(true);
    if (reauthAction === 'disable') {
      const res = await disable2FA(reauthPassword, code);
      setTwoFaLoading(false);
      if (res.success) {
        setSetupData(null);
        setShowBackupCodes(false);
        setSavedBackupCodes([]);
        setReauthAction(null);
        setTwoFaSuccessMsg('Двухфакторная защита отключена. Вход снова выполняется только по паролю.');
      } else {
        setTwoFaError(describeReauthError(res.error));
      }
    } else if (reauthAction === 'regenerate') {
      const res = await regenerateBackupCodes(reauthPassword, code);
      setTwoFaLoading(false);
      if (res.success && res.backupCodes) {
        setSavedBackupCodes(res.backupCodes);
        setBackupCodesRemaining(res.backupCodes.length);
        setShowBackupCodes(true);
        setReauthAction(null);
        setTwoFaSuccessMsg('Готово! Перепишите новые резервные коды. Старые коды больше не действуют.');
      } else {
        setTwoFaError(describeReauthError(res.error));
      }
    }
    setReauthPassword('');
    setReauthCode('');
  };

  const handleCopySecret = async (secret: string) => {
    playClickSound();
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2500);
    } catch {}
  };

  const handleLogout = async () => {
    playClickSound();
    await logout();
    onReturnHome();
  };

  const handleConfirmDelete = async () => {
    playClickSound();
    setDeleteError('');
    if (!deletePassword) {
      setDeleteError('Введите пароль от аккаунта, чтобы подтвердить удаление.');
      return;
    }
    setDeleting(true);
    const result = await deleteAccount(deletePassword, deleteCode.trim() || undefined);
    setDeleting(false);
    if (result.ok) {
      setConfirmDeleteOpen(false);
      setDeletePassword('');
      setDeleteCode('');
      setDeletedSuccess(true);
      return;
    }
    // The dialog stays open with an honest reason; nothing was deleted.
    const messages: Record<string, string> = {
      wrong_password: 'Неверный пароль. Аккаунт не удалён.',
      reauth_required: 'Введите пароль от аккаунта, чтобы подтвердить удаление.',
      two_factor_required: 'Введите код из приложения-аутентификатора или резервный код.',
      invalid_2fa_code: 'Код не подошёл. Аккаунт не удалён.',
      rate_limited: 'Слишком много попыток. Подождите 15 минут.',
      deletion_journal_unavailable: 'Сейчас не удаётся надёжно удалить аккаунт. Ничего не удалено — попробуйте позже.',
      deletion_incomplete: 'Удаление начато, но не завершено. Оно будет завершено автоматически; можно повторить.',
      network: 'Нет связи с сервером. Аккаунт не удалён.',
    };
    setDeleteError(messages[result.error || ''] || result.message || 'Не удалось удалить аккаунт. Аккаунт не изменён.');
  };

  const displayName = user ? user.username : 'Гостевой профиль';
  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('ru-RU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : 'Локальное сохранение на этом устройстве';

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in pb-12">
      {/* Contextual Vinni 3.0 Personal Cabinet Greeting */}
      <VinniSectionCompanion
        section="profile"
        username={user?.username}
        settingsSaved={settingsSavedFlash}
        eventTriggerKey={eventTriggerKey}
      />

      {/* Top Account Control Center Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0A214C] to-[#0D2E69] text-white shadow-xl border border-sky-400/20 space-y-5">
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="w-20 h-20 rounded-2xl bg-sky-500/20 border-2 border-sky-400/40 text-sky-200 font-black text-3xl flex items-center justify-center shadow-md shrink-0">
            {user ? user.username.charAt(0).toUpperCase() : <VinniFaceIcon size={48} />}
          </div>
          <div className="text-center sm:text-left flex-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-sky-200 bg-sky-500/20 border border-sky-400/30 px-3 py-1 rounded-full mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" /> Центр управления аккаунтом • Внучок
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white">
              {displayName}
            </h1>
            <p className="text-xs sm:text-sm text-sky-100/85 mt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> {memberSince}
              </span>
              <span>•</span>
              <span>
                Уровень в Академии:{' '}
                <strong className="text-emerald-300">
                  {academyProgress.level} ({academyProgress.percent}%)
                </strong>
              </span>
            </p>
          </div>
        </div>

        {!user && (
          <div className="p-4 sm:p-5 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/15 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <p className="text-xs sm:text-sm text-sky-50 leading-relaxed">
              Сейчас вы используете гостевой режим: избранные инструкции, напоминания, прогресс Академии и настройки Винни бережно сохраняются в вашем браузере. Войдите в существующий аккаунт или создайте новый, чтобы синхронизировать данные между телефоном и компьютером.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  if (onOpenAuth) onOpenAuth('login');
                  else onNavigate?.('auth');
                }}
                className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-black text-xs sm:text-sm shadow-sm cursor-pointer transition-all active:scale-95"
              >
                🔑 Войти в аккаунт
              </button>
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  if (onOpenAuth) onOpenAuth('register');
                  else onNavigate?.('auth');
                }}
                className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-black text-xs sm:text-sm cursor-pointer transition-all active:scale-95"
              >
                ✨ Создать аккаунт
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Unified Personal Hub Grid (6 Core Personal Modules) */}
      <div className="vn-spatial-card p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              Разделы личного кабинета
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Быстрый переход к вашей истории общения, избранному, напоминаниям, Академии и Семейному кругу
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-left">
          {/* 1. История общения с Винни */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate?.('chat');
            }}
            className="p-4 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 hover:border-indigo-400 transition-all cursor-pointer space-y-1 text-left"
          >
            <div className="flex items-center justify-between">
              <MessageSquare className="w-5 h-5 text-indigo-600" />
              <span className="font-black text-xl text-indigo-900 dark:text-indigo-200">
                {conversations.length}
              </span>
            </div>
            <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              История общения
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Сохранённые диалоги с Винни →
            </p>
          </button>

          {/* 2. Избранное */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onOpenFavorites();
            }}
            className="p-4 rounded-2xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 hover:border-sky-400 transition-all cursor-pointer space-y-1 text-left"
          >
            <div className="flex items-center justify-between">
              <BookmarkCheck className="w-5 h-5 text-sky-600" />
              <span className="font-black text-xl text-sky-900 dark:text-sky-200">
                {favorites.length}
              </span>
            </div>
            <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              Избранное
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Сохранённые пошаговые памятки →
            </p>
          </button>

          {/* 3. Напоминания */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onOpenFavorites();
            }}
            className="p-4 rounded-2xl bg-teal-50/80 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-400 transition-all cursor-pointer space-y-1 text-left"
          >
            <div className="flex items-center justify-between">
              <Bell className="w-5 h-5 text-teal-600" />
              <span className="font-black text-xl text-teal-900 dark:text-teal-200">
                {remindersCount}
              </span>
            </div>
            <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              Напоминания
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Лекарства, ЖКХ, приём врача →
            </p>
          </button>

          {/* 4. Семейный круг */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate?.('family');
            }}
            className="p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 hover:border-amber-400 transition-all cursor-pointer space-y-1 text-left"
          >
            <div className="flex items-center justify-between">
              <Users className="w-5 h-5 text-amber-600" />
              <span className="font-black text-xl text-amber-900 dark:text-amber-200">
                {familyCount}
              </span>
            </div>
            <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              Семейный круг
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Помощь близких и общие списки →
            </p>
          </button>

          {/* 5. Академия */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate?.('scenarios');
            }}
            className="p-4 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 hover:border-emerald-400 transition-all cursor-pointer space-y-1 text-left"
          >
            <div className="flex items-center justify-between">
              <GraduationCap className="w-5 h-5 text-emerald-600" />
              <span className="font-black text-xl text-emerald-900 dark:text-emerald-200">
                {academyProgress.percent}%
              </span>
            </div>
            <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              Академия
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {academyProgress.level} ({academyProgress.completedCount}/{academyProgress.totalCount} уроков) →
            </p>
          </button>

          {/* 6. Полные настройки приложения */}
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate?.('settings');
            }}
            className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 hover:border-sky-400 transition-all cursor-pointer space-y-1 text-left"
          >
            <div className="flex items-center justify-between">
              <Settings2 className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              <span className="text-xs font-black px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200">
                Все параметры
              </span>
            </div>
            <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              Расширенные настройки
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Открыть полный экран настроек →
            </p>
          </button>
        </div>
      </div>

      {/* Direct Controls: Тема оформления, Настройки доступности и Настройки Винни */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Тема оформления + Доступность */}
        <div className="vn-spatial-card p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-4">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-sky-700 dark:text-sky-400">
              Визуальный комфорт
            </span>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
              Тема оформления и доступность
            </h2>
          </div>

          {/* Тема оформления */}
          <div className="space-y-1.5">
            <span className="text-xs font-extrabold text-slate-600 dark:text-slate-400 block">
              Тема оформления:
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  updateSettings({ theme: 'light' });
                  syncProfile({ settings: { ...settings, theme: 'light' } });
                  notifySettingSaved();
                }}
                className={`py-2.5 px-3 rounded-xl font-extrabold text-xs sm:text-sm border cursor-pointer transition-all ${
                  settings.theme === 'light'
                    ? 'bg-[#0A214C] text-white border-[#0A214C]'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                ☀️ Светлая тема
              </button>
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  updateSettings({ theme: 'dark' });
                  syncProfile({ settings: { ...settings, theme: 'dark' } });
                  notifySettingSaved();
                }}
                className={`py-2.5 px-3 rounded-xl font-extrabold text-xs sm:text-sm border cursor-pointer transition-all ${
                  settings.theme === 'dark'
                    ? 'bg-sky-600 text-white border-sky-500'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                🌙 Тёмная тема
              </button>
            </div>
          </div>

          {/* Размер шрифта */}
          <div className="space-y-1.5">
            <span className="text-xs font-extrabold text-slate-600 dark:text-slate-400 block">
              Размер шрифта (Настройки доступности):
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'normal', label: 'Стандартный' },
                  { id: 'large', label: 'Крупный' },
                  { id: 'xl', label: 'Очень крупный' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    updateSettings({ fontSize: opt.id });
                    syncProfile({ settings: { ...settings, fontSize: opt.id } });
                  }}
                  className={`py-2 px-2.5 rounded-xl font-extrabold text-xs border cursor-pointer transition-all ${
                    settings.fontSize === opt.id
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Простой интерфейс и высокая контрастность */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                const nextVal = !settings.simplifiedMode;
                updateSettings({ simplifiedMode: nextVal });
                syncProfile({ settings: { ...settings, simplifiedMode: nextVal } });
              }}
              className={`px-3.5 py-2 rounded-xl font-extrabold text-xs border cursor-pointer transition-all ${
                settings.simplifiedMode
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {settings.simplifiedMode ? '✓ Простой интерфейс: ВКЛ' : 'Простой интерфейс: ВЫКЛ'}
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                const nextVal = !settings.contrast;
                updateSettings({ contrast: nextVal });
                syncProfile({ settings: { ...settings, contrast: nextVal } });
              }}
              className={`px-3.5 py-2 rounded-xl font-extrabold text-xs border cursor-pointer transition-all ${
                settings.contrast
                  ? 'bg-amber-400 text-slate-950 border-amber-500'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {settings.contrast ? '✓ Высокий контраст: ВКЛ' : 'Высокий контраст: ВЫКЛ'}
            </button>
          </div>
        </div>

        {/* Настройки Винни */}
        <div className="vn-spatial-card p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-4">
          <div>
            <span className="text-xs font-black uppercase tracking-wider text-sky-700 dark:text-sky-400">
              Виртуальный компаньон
            </span>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
              Настройки Винни и уведомлений
            </h2>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                const nextVal = !(settings.vinniAutoAnimations ?? true);
                updateSettings({ vinniAutoAnimations: nextVal });
                syncProfile({ settings: { ...settings, vinniAutoAnimations: nextVal } });
              }}
              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs sm:text-sm font-bold cursor-pointer ${
                (settings.vinniAutoAnimations ?? true)
                  ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-slate-900 dark:text-slate-100'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>🎭 Живые 3D-движения Винни каждые 15 секунд</span>
              <span className="font-black text-sky-700 dark:text-sky-300">
                {(settings.vinniAutoAnimations ?? true) ? 'ВКЛ' : 'ВЫКЛ'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                const nextVal = !settings.reduceMotion;
                updateSettings({ reduceMotion: nextVal });
                syncProfile({ settings: { ...settings, reduceMotion: nextVal } });
              }}
              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs sm:text-sm font-bold cursor-pointer ${
                settings.reduceMotion
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-slate-900 dark:text-slate-100'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>🧘 Уменьшить количество движений (спокойный режим)</span>
              <span className="font-black">
                {settings.reduceMotion ? 'ВКЛ' : 'ВЫКЛ'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                const nextVal = !settings.soundEnabled;
                updateSettings({ soundEnabled: nextVal });
                syncProfile({ settings: { ...settings, soundEnabled: nextVal } });
              }}
              className={`w-full p-3 rounded-xl border text-left flex items-center justify-between text-xs sm:text-sm font-bold cursor-pointer ${
                settings.soundEnabled
                  ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-slate-900 dark:text-slate-100'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>🔊 Звуковой отклик кнопок и подсказок Винни</span>
              <span className="font-black text-sky-700 dark:text-sky-300">
                {settings.soundEnabled ? 'ВКЛ' : 'ВЫКЛ'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleRequestNotifications}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-left flex items-center justify-between text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <span>🔔 Браузерные уведомления о напоминаниях</span>
              <span className="font-black text-teal-700 dark:text-teal-300">
                {notifPermission === 'granted' ? 'ВКЛ' : 'Подключить'}
              </span>
            </button>

            {onOpenMiniWorld && (
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onOpenMiniWorld();
                }}
                className="w-full p-3 rounded-xl bg-gradient-to-r from-[#06132E] to-[#0284C7] text-white text-left flex items-center justify-between text-xs sm:text-sm font-black shadow-xs cursor-pointer"
              >
                <span>🏠 Открыть Мини-мир Винни и выбрать образ</span>
                <span className="text-sky-200">3D-комната →</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Безопасность аккаунта (2FA) и управление профилем */}
      <div className="vn-spatial-card p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0 ${
                user?.twoFactorEnabled
                  ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  : 'bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300'
              }`}
            >
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
                Безопасность аккаунта и двухфакторная защита (2FA)
              </h2>
              <span
                className={`inline-block mt-0.5 text-xs font-extrabold px-2.5 py-0.5 rounded-md ${
                  user?.twoFactorEnabled
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {user
                  ? user.twoFactorEnabled
                    ? 'Двухфакторная защита включена'
                    : 'Вход только по паролю (2FA выключена)'
                  : 'Доступно после входа в учётную запись'}
              </span>
            </div>
          </div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          При включённой двухфакторной аутентификации никто не сможет войти в ваш аккаунт, даже узнав пароль — потребуется второй шаг: 6-значный защитный код из приложения <strong>Яндекс Ключ / Google Authenticator</strong> или ваш резервный код.
        </p>

        {user ? (
          <>
            {twoFaSuccessMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
                <span>{twoFaSuccessMsg}</span>
              </div>
            )}

            {twoFaError && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-sm font-bold text-amber-800 dark:text-amber-300">
                {twoFaError}
              </div>
            )}

            {!user.twoFactorEnabled && setupData && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-teal-300 dark:border-teal-800 space-y-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    Шаг 1. Секретный ключ для Яндекс Ключа / Google Authenticator
                  </div>
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-slate-900 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 break-all">
                    <span>{setupData.secret}</span>
                    <button
                      type="button"
                      onClick={() => handleCopySecret(setupData.secret)}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-xs font-bold flex items-center gap-1 flex-shrink-0 cursor-pointer"
                    >
                      {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSecret ? 'Скопировано' : 'Копировать'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                    Шаг 2. Ваши 4 резервных кода (запишите в блокнот)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {setupData.backupCodes.map((code) => (
                      <div
                        key={code}
                        className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 font-mono text-base font-black text-center text-amber-950 dark:text-amber-200 tracking-widest"
                      >
                        {code}
                      </div>
                    ))}
                  </div>
                </div>

                <form onSubmit={handleConfirmEnable2FA} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label
                      htmlFor="enable-2fa-code-input"
                      className="text-sm font-extrabold text-slate-800 dark:text-slate-200"
                    >
                      Шаг 3. Введите 6-значный код для включения:
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setVerifyCode(setupData.currentCode);
                      }}
                      className="text-xs font-extrabold text-teal-700 dark:text-teal-300 underline cursor-pointer"
                    >
                      Подставить проверочный код ({setupData.currentCode})
                    </button>
                  </div>

                  <input
                    id="enable-2fa-code-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full py-3 px-4 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-2xl font-black tracking-[0.3em] text-center text-slate-900 dark:text-white"
                    required
                  />

                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="submit"
                      disabled={twoFaLoading || verifyCode.length !== 6}
                      className="flex-1 py-3.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-black text-sm shadow-sm cursor-pointer"
                    >
                      {twoFaLoading ? 'Включаем...' : 'Подтвердить и включить 2FA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupData(null)}
                      className="py-3.5 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-sm cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                </form>
              </div>
            )}

            {!user.twoFactorEnabled && !setupData && (
              <button
                type="button"
                onClick={handleStart2FASetup}
                disabled={twoFaLoading}
                className="w-full py-3.5 px-4 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-black text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{twoFaLoading ? 'Подготовка...' : 'Включить двухфакторную аутентификацию'}</span>
              </button>
            )}

            {user.twoFactorEnabled && (
              <div className="space-y-3">
                {typeof backupCodesRemaining === 'number' && savedBackupCodes.length === 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-700 dark:text-slate-200">
                    Осталось неиспользованных резервных кодов: {backupCodesRemaining}. Каждый код действует один раз.
                    {backupCodesRemaining <= 2 && ' Рекомендуем создать новые коды.'}
                  </div>
                )}

                {showBackupCodes && savedBackupCodes.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2">
                    <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200">
                      Ваши новые резервные 6-значные коды (каждый — на один вход; после закрытия страницы они больше не будут показаны):
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {savedBackupCodes.map((code) => (
                        <div
                          key={code}
                          className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-mono text-base font-black text-center text-slate-900 dark:text-slate-100 tracking-widest"
                        >
                          {code}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {reauthAction && (
                  <form
                    onSubmit={handleReauthSubmit}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-sky-300 dark:border-sky-800 space-y-3"
                  >
                    <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {reauthAction === 'disable'
                        ? 'Подтвердите, что это вы, чтобы отключить двухфакторную защиту'
                        : 'Подтвердите, что это вы, чтобы получить новые резервные коды'}
                    </div>
                    <label htmlFor="reauth-password-input" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      Ваш пароль
                    </label>
                    <input
                      id="reauth-password-input"
                      type="password"
                      autoComplete="current-password"
                      value={reauthPassword}
                      onChange={(e) => setReauthPassword(e.target.value)}
                      className="w-full py-3 px-4 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-base text-slate-900 dark:text-white"
                      required
                    />
                    <label htmlFor="reauth-code-input" className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      6-значный код из приложения защиты или резервный код
                    </label>
                    <input
                      id="reauth-code-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={reauthCode}
                      onChange={(e) => setReauthCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="w-full py-3 px-4 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-2xl font-black tracking-[0.3em] text-center text-slate-900 dark:text-white"
                      required
                    />
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="submit"
                        disabled={twoFaLoading}
                        className="flex-1 py-3 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-black text-sm cursor-pointer"
                      >
                        {twoFaLoading ? 'Проверяем...' : reauthAction === 'disable' ? 'Отключить 2FA' : 'Создать новые коды'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReauthAction(null)}
                        className="py-3 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-sm cursor-pointer"
                      >
                        Отмена
                      </button>
                    </div>
                  </form>
                )}

                {!reauthAction && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    {savedBackupCodes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          playClickSound();
                          setShowBackupCodes(!showBackupCodes);
                        }}
                        className="flex-1 py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs cursor-pointer"
                      >
                        {showBackupCodes ? 'Скрыть резервные коды' : 'Показать резервные коды'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openReauth('regenerate')}
                      disabled={twoFaLoading}
                      className="flex-1 py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs cursor-pointer"
                    >
                      Новые резервные коды
                    </button>
                    <button
                      type="button"
                      onClick={() => openReauth('disable')}
                      disabled={twoFaLoading}
                      className="py-3 px-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 font-bold text-xs cursor-pointer"
                    >
                      Отключить 2FA
                    </button>
                  </div>
                )}
              </div>
            )}

            <PasswordAndSessionsCard twoFactorEnabled={Boolean(user?.twoFactorEnabled)} onSignedOutEverywhere={onReturnHome} />

            {/* Account Actions */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <button
                onClick={handleLogout}
                className="w-full py-3.5 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-slate-500" />
                <span>Выйти из аккаунта</span>
              </button>

              <button
                onClick={() => {
                  playClickSound();
                  setConfirmDeleteOpen(true);
                }}
                className="w-full py-3 px-4 rounded-2xl hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Удалить аккаунт и стереть все данные</span>
              </button>
            </div>
          </>
        ) : (
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-400">
              Войдите в существующий аккаунт или создайте новый, чтобы подключить двухфакторную защиту 2FA.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  if (onOpenAuth) onOpenAuth('login');
                  else onNavigate?.('auth');
                }}
                className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-xs sm:text-sm cursor-pointer"
              >
                Войти в аккаунт
              </button>
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  if (onOpenAuth) onOpenAuth('register');
                  else onNavigate?.('auth');
                }}
                className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-900 dark:text-white font-black text-xs sm:text-sm cursor-pointer"
              >
                Создать аккаунт
              </button>
            </div>
          </div>
        )}
      </div>

      {/* In-App Account Deletion Confirmation Modal */}
      {user && confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
        >
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-6 sm:p-7 shadow-2xl border-2 border-red-300 dark:border-red-900 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-600 flex items-center justify-center flex-shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <h2 id="delete-account-title" className="text-xl font-black text-slate-900 dark:text-slate-100 leading-tight">
                  Удалить аккаунт и все данные?
                </h2>
              </div>
              <button
                onClick={() => setConfirmDeleteOpen(false)}
                className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                aria-label="Отменить удаление"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed">
              Ваша учётная запись <strong>{user.username}</strong>, все сохранённые в избранном инструкции и история диалогов с Винни будут <strong>безвозвратно стёрты с сервера</strong>.
            </p>

            <div className="space-y-3">
              <label className="block text-base font-bold text-slate-900 dark:text-slate-100">
                Пароль от аккаунта
                <input
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="mt-1 w-full rounded-2xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-3 text-base"
                />
              </label>
              {user.twoFactorEnabled && (
                <label className="block text-base font-bold text-slate-900 dark:text-slate-100">
                  Код из приложения-аутентификатора (или резервный код)
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={deleteCode}
                    onChange={(e) => setDeleteCode(e.target.value)}
                    className="mt-1 w-full rounded-2xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-3 text-base"
                  />
                </label>
              )}
              {deleteError && (
                <p role="alert" className="text-base font-bold text-red-700 dark:text-red-300" data-testid="delete-error">
                  {deleteError}
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="flex-1 py-3.5 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-900 dark:text-slate-100 font-extrabold text-base cursor-pointer"
              >
                Отмена, оставить
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="flex-1 py-3.5 px-4 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-base shadow-md cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Удаление...' : 'Да, удалить навсегда'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
