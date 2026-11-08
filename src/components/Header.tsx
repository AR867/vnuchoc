import React, { useState, useEffect } from 'react';
import {
  Menu,
  X,
  ShieldAlert,
  Phone,
  BookOpen,
  MessageSquare,
  Newspaper,
  Settings,
  HeartHandshake,
  Bookmark,
  History,
  LifeBuoy,
  HeartPulse,
  Users,
  Lightbulb,
  Sun,
  Moon,
  Bell,
  User,
  Home,
  GraduationCap,
  CheckCircle2,
  ArrowRight,
  Search,
  Trash2,
  Check,
  SlidersHorizontal,
  Mic,
  LogIn,
  UserPlus,
  Heart,
  Video,
  Eye,
  Server,
} from 'lucide-react';
import { ViewType, ReminderItem, UserNotificationItem } from '../types';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { VinniFaceIcon } from './VinniMascot';
import { PWAInstallButton } from './pwa/PWAInstallButton';
import { SMART_NOTIFICATION_CATEGORIES } from '../utils/vnuchok10';

interface HeaderProps {
  currentView: ViewType;
  onNavigate: (view: ViewType) => void;
  onOpenEmergency: () => void;
  onOpenSearch?: () => void;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onStartVoiceVinni?: () => void;
}

const DEFAULT_REMINDERS: ReminderItem[] = [
  {
    id: 'r1',
    title: 'Позвонить дочери и узнать как дела',
    dateOrDay: 'Сегодня',
    time: '14:00',
    repeat: 'once',
    completed: false,
    createdAt: 1730000000000,
  },
  {
    id: 'r2',
    title: 'Передать показания счётчиков воды и света',
    dateOrDay: '20 число месяца',
    time: '10:00',
    repeat: 'monthly',
    completed: false,
    createdAt: 1730000000000,
  },
  {
    id: 'r3',
    title: 'Оплатить квитанцию ЖКХ без комиссии',
    dateOrDay: '10 число месяца',
    time: '11:00',
    repeat: 'monthly',
    completed: false,
    createdAt: 1730000000000,
  },
];

const DEFAULT_NOTIFICATIONS: UserNotificationItem[] = [
  {
    id: 'notif-welcome-8',
    type: 'academy',
    title: 'Добро пожаловать в Декабрьское обновление 2026 💙',
    message: '42 обучающих видеоурока с Винни, каталог 100 живых эмоций, режим «Мне удобно» и семейные видеовстречи.',
    createdAt: 1730000000000,
    read: false,
    targetView: 'videos',
  },
  {
    id: 'notif-security-tip',
    type: 'security',
    title: 'Памятка безопасности',
    message: 'Никогда не называйте коды из СМС по телефону — проверяйте сомнительные сообщения в разделе «Безопасность».',
    createdAt: 1730000000000,
    read: false,
    targetView: 'scam',
  },
];

export const Header: React.FC<HeaderProps> = ({
  currentView,
  onNavigate,
  onOpenEmergency,
  onOpenSearch,
  onOpenAuth,
  onStartVoiceVinni,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
  const [reminders, setReminders] = useState<ReminderItem[]>(DEFAULT_REMINDERS);
  const [notifications, setNotifications] = useState<UserNotificationItem[]>(DEFAULT_NOTIFICATIONS);
  const { user } = useAuth();
  const { playClickSound, settings, updateSettings, toggleComfortableMode } = useSettings();

  const notifPrefs = {
    enableReminders: settings.notificationSettings?.enableReminders ?? true,
    enableCalendar: settings.notificationSettings?.enableCalendar ?? true,
    enableFamily: settings.notificationSettings?.enableFamily ?? true,
    enableImportant: settings.notificationSettings?.enableImportant ?? true,
    enableAcademy: settings.notificationSettings?.enableAcademy ?? true,
    enableSecurity: settings.notificationSettings?.enableSecurity ?? true,
  };

  useEffect(() => {
    try {
      const saved = localStorage.getItem('vnuchok_reminders_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setReminders(parsed);
        }
      }
      const savedNotifs = localStorage.getItem('vnuchok_notifications_v1');
      if (savedNotifs) {
        const parsedNotifs = JSON.parse(savedNotifs);
        if (Array.isArray(parsedNotifs)) {
          setNotifications(parsedNotifs);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [currentView, notificationsOpen]);

  const saveNotificationsList = (next: UserNotificationItem[]) => {
    setNotifications(next);
    try {
      localStorage.setItem('vnuchok_notifications_v1', JSON.stringify(next));
    } catch {}
  };

  const markNotificationRead = (id: string) => {
    const next = notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
    saveNotificationsList(next);
  };

  const markAllNotificationsRead = () => {
    const next = notifications.map((n) => ({ ...n, read: true }));
    saveNotificationsList(next);
  };

  const deleteNotification = (id: string) => {
    const next = notifications.filter((n) => n.id !== id);
    saveNotificationsList(next);
  };

  const toggleNotifPref = (key: keyof typeof notifPrefs) => {
    updateSettings({
      notificationSettings: {
        ...notifPrefs,
        [key]: !notifPrefs[key],
      },
    });
  };

  const visibleNotifications = notifications.filter((n) => {
    if (n.type === 'reminder' && !notifPrefs.enableReminders) return false;
    if (n.type === 'calendar' && !notifPrefs.enableCalendar) return false;
    if ((n.type === 'family' || n.type === 'instruction') && !notifPrefs.enableFamily) return false;
    if (n.type === 'important' && !notifPrefs.enableImportant) return false;
    if ((n.type === 'academy' || n.type === 'achievement') && !notifPrefs.enableAcademy) return false;
    if (n.type === 'security' && !notifPrefs.enableSecurity) return false;
    return true;
  });

  const activeReminders = notifPrefs.enableReminders ? reminders.filter((r) => !r.completed) : [];
  const unreadCount =
    visibleNotifications.filter((n) => !n.read).length + activeReminders.length;

  const handleNav = (view: ViewType) => {
    playClickSound();
    onNavigate(view);
    setMenuOpen(false);
    setNotificationsOpen(false);
  };

  const handleOpenAuth = (mode: 'login' | 'register') => {
    playClickSound();
    setMenuOpen(false);
    setNotificationsOpen(false);
    if (onOpenAuth) {
      onOpenAuth(mode);
    } else {
      onNavigate('auth');
    }
  };

  const handleVoiceMicClick = () => {
    playClickSound();
    setMenuOpen(false);
    setNotificationsOpen(false);
    if (onStartVoiceVinni) {
      onStartVoiceVinni();
    } else {
      onNavigate('chat');
    }
  };

  const toggleTheme = () => {
    playClickSound();
    updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
  };

  const quickDesktopNav: Array<{ view: ViewType; label: string }> = [
    { view: 'home', label: 'Главная' },
    { view: 'chat', label: 'Помощник' },
    { view: 'videos', label: 'Видеоуроки' },
    { view: 'instructions', label: 'Инструкции' },
    { view: 'scenarios', label: 'Академия' },
    { view: 'scam', label: 'Безопасность' },
    { view: 'family', label: 'Семья' },
  ];

  const navItems: Array<{ view: ViewType; label: string; icon: React.ReactNode }> = [
    { view: 'home', label: 'Главная страница', icon: <VinniFaceIcon size={20} /> },
    { view: 'chat', label: 'ИИ-помощник Винни (голос, чтение и экран)', icon: <MessageSquare className="w-5 h-5 text-sky-500" /> },
    { view: 'videos', label: 'Обучающие видеоуроки с Винни (42 урока)', icon: <Video className="w-5 h-5 text-indigo-600" /> },
    { view: 'instructions', label: 'Каталог инструкций (128 гидов)', icon: <BookOpen className="w-5 h-5 text-sky-600" /> },
    { view: 'scenarios', label: 'Академия цифровой грамотности (10 курсов)', icon: <GraduationCap className="w-5 h-5 text-sky-500" /> },
    { view: 'scam', label: 'Центр цифровой безопасности 2.0', icon: <ShieldAlert className="w-5 h-5 text-amber-500" /> },
    { view: 'family', label: 'Семейный круг и Видеовстречи', icon: <Users className="w-5 h-5 text-sky-500" /> },
    { view: 'news', label: 'Проверенные новости дня', icon: <Newspaper className="w-5 h-5 text-sky-600" /> },
    { view: 'profile', label: 'Личный кабинет и достижения', icon: <User className="w-5 h-5 text-sky-500" /> },
    { view: 'phones', label: 'Моя цифровая аптечка (112)', icon: <Phone className="w-5 h-5 text-red-500" /> },
    { view: 'favorites', label: 'Умный планировщик и Избранное', icon: <Bookmark className="w-5 h-5 text-sky-500" /> },
    { view: 'health', label: 'Дневник здоровья (давление)', icon: <HeartPulse className="w-5 h-5 text-teal-600" /> },
    { view: 'social', label: 'Пенсии, льготы и Помощь рядом', icon: <HeartHandshake className="w-5 h-5 text-sky-600" /> },
    { view: 'svo', label: 'Помощь участникам СВО', icon: <HeartHandshake className="w-5 h-5 text-teal-500" /> },
    { view: 'feedback', label: 'Центр обращений и обратной связи', icon: <Lightbulb className="w-5 h-5 text-amber-500" /> },
    { view: 'admin_status', label: 'Центр состояния платформы (Admin)', icon: <Server className="w-5 h-5 text-emerald-600" /> },
    { view: 'history', label: 'История общения с Винни', icon: <History className="w-5 h-5 text-sky-500" /> },
    { view: 'settings', label: 'Настройки Винни и доступности', icon: <Settings className="w-5 h-5 text-sky-500" /> },
  ];

  return (
    <>
      <header className="sticky top-1.5 z-40 mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-1">
        <div className="relative flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 py-2 sm:py-2.5 bg-white/85 dark:bg-[#081736]/90 backdrop-blur-xl border border-sky-200/85 dark:border-sky-800/70 rounded-2xl shadow-[0_8px_30px_rgba(2,132,199,0.12)] transition-all">
          {/* Left on Mobile: Signature Menu Button [☰] + Glowing Heart & Brand */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setNotificationsOpen(false);
                setMenuOpen(true);
              }}
              className="md:hidden w-11 h-11 rounded-2xl bg-gradient-to-br from-[#38BDF8] via-[#0284C7] to-[#1D4ED8] text-white shadow-[0_4px_14px_rgba(2,132,199,0.45)] border border-sky-200/50 flex items-center justify-center shrink-0 active:scale-95 transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              aria-label="Открыть меню всех разделов"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Brand Logo */}
            <button
              type="button"
              onClick={() => handleNav('home')}
              className="flex items-center gap-2 sm:gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-xl group shrink-0 cursor-pointer"
              aria-label="Внучок — на главную"
            >
              {/* Glowing Heart Emblem on Mobile, 3D Vinni Emblem on Desktop */}
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-[#06132E] via-[#0B2559] to-[#0284C7] flex items-center justify-center shadow-md border border-sky-400/50 group-hover:scale-105 transition-transform shrink-0">
                <Heart className="w-5 h-5 text-sky-300 fill-sky-400/80 md:hidden drop-shadow-[0_0_8px_rgba(56,189,248,0.8)]" />
                <span className="hidden md:inline-flex">
                  <VinniFaceIcon size={26} />
                </span>
              </div>
              <div className="shrink-0">
                <div className="font-black text-lg sm:text-xl leading-none text-slate-900 dark:text-white tracking-tight flex items-center gap-1 whitespace-nowrap">
                  <span>Внучок</span>
                  <span className="hidden sm:inline text-sky-500">💙</span>
                  {settings.holidayTheme !== false && (
                    <span title="Новогоднее обновление • Внучок 8.0" className="hidden 2xl:inline text-sm">
                      🎄
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-extrabold text-sky-700 dark:text-sky-300 leading-tight mt-0.5 flex items-center gap-1 whitespace-nowrap">
                  <span>Всегда рядом</span>
                  <span className="text-sky-500">💙</span>
                </div>
              </div>
            </button>
          </div>

          {/* Desktop Spatial Navigation */}
          <nav
            aria-label="Основная навигация"
            className="hidden xl:flex items-center gap-0.5 bg-[#F0F7FF] dark:bg-[#061126] p-1 rounded-xl border border-sky-200/70 dark:border-sky-900/70 shrink-0"
          >
            {quickDesktopNav.map((item) => {
              const active = currentView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => handleNav(item.view)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    active
                      ? 'bg-[#06132E] text-white shadow-xs dark:bg-sky-500 dark:text-slate-950'
                      : 'text-slate-700 dark:text-slate-300 hover:text-sky-700 dark:hover:text-white hover:bg-white/80 dark:hover:bg-white/5'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right actions: Search, SOS, Theme Switcher, Notifications, Login, Profile, Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Universal Smart Search Button (visible on sm+, in drawer on xs) */}
            {onOpenSearch && (
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  onOpenSearch();
                }}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] sm:px-3 py-2 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-[#163268] text-slate-800 dark:text-sky-100 border border-sky-200/80 dark:border-sky-800/70 text-xs font-extrabold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                aria-label="Единый умный поиск по всему сайту"
                title="Единый умный поиск"
              >
                <Search className="w-4 h-4 text-sky-600 dark:text-sky-300 shrink-0" />
                <span className="hidden md:inline">Поиск</span>
              </button>
            )}

            {/* One-Click «Мне удобно» Senior Mode Button */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                toggleComfortableMode();
              }}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 font-extrabold text-xs rounded-xl border transition-all cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                settings.comfortableMode
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700'
              }`}
              aria-label="Режим Мне удобно: очень крупный шрифт и максимальная чёткость"
              title="Включить или выключить режим «Мне удобно» (крупный текст и кнопки)"
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span>{settings.comfortableMode ? 'Мне удобно ✓' : 'Мне удобно'}</span>
            </button>

            {/* Emergency SOS Button */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onOpenEmergency();
              }}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/60 text-red-700 dark:text-red-300 font-extrabold text-xs rounded-xl border border-red-200 dark:border-red-800/80 transition-all cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              aria-label="Экстренная помощь: Мне кажется, меня обманывают"
            >
              <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
              <span>SOS Защита</span>
            </button>

            {/* Theme Switcher Button (visible on sm+, in drawer on xs) */}
            <button
              type="button"
              onClick={toggleTheme}
              className="hidden sm:flex min-w-[40px] min-h-[40px] p-2 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-[#163268] text-slate-700 dark:text-sky-200 border border-sky-200/80 dark:border-sky-800/70 items-center justify-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              aria-label={settings.theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
              title={settings.theme === 'dark' ? 'Переключить на светлую тему' : 'Переключить на тёмную тему'}
            >
              {settings.theme === 'dark' ? (
                <Sun className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300" />
              ) : (
                <Moon className="w-4 h-4 sm:w-5 sm:h-5 text-sky-700" />
              )}
            </button>

            {/* Unified Notification Center Bell Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setNotificationsOpen((prev) => !prev);
                }}
                className={`relative min-w-[40px] min-h-[40px] p-2 rounded-xl border flex items-center justify-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  notificationsOpen
                    ? 'bg-sky-100 dark:bg-sky-900/70 text-sky-700 dark:text-sky-300 border-sky-400'
                    : 'bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-[#163268] text-slate-700 dark:text-sky-200 border-sky-200/80 dark:border-sky-800/70'
                }`}
                aria-label={`Единый центр уведомлений (${unreadCount})`}
                title="Единый центр уведомлений и напоминаний"
              >
                <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow-xs border border-white dark:border-slate-900">
                    {unreadCount}
                  </span>
                )}
              </button>

              {/* Unified Notification Center Popover */}
              {notificationsOpen && (
                <div
                  className="absolute right-0 mt-2 w-80 sm:w-[410px] rounded-2xl bg-white dark:bg-[#0B1936] border border-sky-200 dark:border-sky-800 shadow-2xl p-4 z-50 space-y-3 animate-in fade-in"
                  role="dialog"
                  aria-label="Единый центр уведомлений"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-sky-900/60">
                    <div>
                      <div className="font-black text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Bell className="w-4 h-4 text-sky-500" />
                        <span>Единый центр уведомлений</span>
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Новых событий: {unreadCount}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setNotifSettingsOpen((v) => !v)}
                        className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="Настройки типов уведомлений"
                        aria-label="Настройки типов уведомлений"
                      >
                        <SlidersHorizontal className="w-4 h-4" />
                      </button>
                      {visibleNotifications.some((n) => !n.read) && (
                        <button
                          type="button"
                          onClick={markAllNotificationsRead}
                          className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300 text-[11px] font-bold hover:bg-sky-100 cursor-pointer"
                        >
                          Прочитать все
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                        aria-label="Закрыть уведомления"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Notification Types Settings Panel (6 Categories) */}
                  {notifSettingsOpen && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                        Какие уведомления показывать (6 категорий):
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-xs">
                        {SMART_NOTIFICATION_CATEGORIES.map((cat) => {
                          const prefKey =
                            cat.id === 'reminder'
                              ? ('enableReminders' as const)
                              : cat.id === 'calendar'
                              ? ('enableCalendar' as const)
                              : cat.id === 'family'
                              ? ('enableFamily' as const)
                              : cat.id === 'important'
                              ? ('enableImportant' as const)
                              : cat.id === 'academy'
                              ? ('enableAcademy' as const)
                              : ('enableSecurity' as const);
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => toggleNotifPref(prefKey)}
                              className={`px-2.5 py-1.5 rounded-lg border text-left font-bold flex items-center justify-between cursor-pointer ${
                                notifPrefs[prefKey]
                                  ? 'bg-sky-50 dark:bg-sky-950/70 border-sky-400 text-sky-800 dark:text-sky-200'
                                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400'
                              }`}
                            >
                              <span className="truncate">
                                {cat.icon} {cat.label}
                              </span>
                              <span>{notifPrefs[prefKey] ? '✓' : '—'}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 max-h-68 overflow-y-auto pr-1">
                    {/* Ecosystem Notifications */}
                    {visibleNotifications.map((notif) => (
                      <div
                        key={notif.id}
                        className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 ${
                          notif.read
                            ? 'bg-slate-50/80 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800 opacity-80'
                            : 'bg-[#F0F7FF] dark:bg-[#10254F]/80 border-sky-300 dark:border-sky-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            markNotificationRead(notif.id);
                            if (notif.targetView) handleNav(notif.targetView);
                          }}
                          className="text-left flex-1 min-w-0 cursor-pointer"
                        >
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                            {notif.title}
                          </div>
                          <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mt-0.5">
                            {notif.message}
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {!notif.read && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(notif.id)}
                              title="Отметить прочитанным"
                              className="p-1 rounded-md hover:bg-sky-200/60 dark:hover:bg-sky-800 text-sky-700 dark:text-sky-300"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteNotification(notif.id)}
                            title="Удалить уведомление"
                            className="p-1 rounded-md hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}

                    {/* Active Planner Reminders */}
                    {activeReminders.slice(0, 4).map((rem) => (
                      <div
                        key={rem.id}
                        className="p-2.5 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F]/70 border border-sky-200/70 dark:border-sky-800/60 flex items-start gap-2.5"
                      >
                        <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                            ⏰ {rem.title}
                          </div>
                          <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300 mt-0.5">
                            {rem.date || rem.dateOrDay || 'Ежемесячно'} {rem.time ? `в ${rem.time}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}

                    {visibleNotifications.length === 0 && activeReminders.length === 0 && (
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 py-3 text-center">
                        Новых уведомлений и напоминаний сейчас нет.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleNav('favorites')}
                    className="w-full py-2.5 px-3 rounded-xl bg-[#06132E] hover:bg-[#0B224E] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Открыть Умный планировщик</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* Dedicated Login Button when Guest (!user) */}
            {!user && (
              <button
                type="button"
                onClick={() => handleOpenAuth('login')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black border transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  currentView === 'auth'
                    ? 'bg-[#06132E] text-white border-[#06132E] dark:bg-sky-500 dark:text-slate-950'
                    : 'bg-sky-600 hover:bg-sky-500 text-white border-sky-500 shadow-xs'
                }`}
                aria-label="Войти в существующий аккаунт"
              >
                <LogIn className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span>Войти</span>
              </button>
            )}

            {/* Profile / Personal Cabinet Avatar Button (on mobile, when guest, Войти is shown above and Профиль is in bottom dock) */}
            <button
              type="button"
              onClick={() => handleNav('profile')}
              className={`${!user ? 'hidden sm:flex' : 'flex'} items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 rounded-full sm:rounded-xl text-xs sm:text-sm font-extrabold border transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                currentView === 'profile'
                  ? 'bg-[#06132E] text-white border-[#06132E] dark:bg-sky-500 dark:text-slate-950 dark:border-sky-400'
                  : 'bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-[#163268] text-slate-800 dark:text-sky-100 border-sky-200/80 dark:border-sky-700/60'
              }`}
              aria-label={user ? `Личный кабинет: ${user.username}` : 'Личный кабинет и настройки'}
            >
              <span className="w-7 h-7 sm:w-6 sm:h-6 rounded-full sm:rounded-lg bg-gradient-to-br from-sky-500 to-blue-700 text-white flex items-center justify-center text-xs font-black shrink-0 shadow-2xs">
                {user ? user.username.charAt(0).toUpperCase() : <User className="w-3.5 h-3.5" />}
              </span>
              <span className={`${user ? 'hidden md:inline' : 'hidden 2xl:inline'} max-w-[96px] truncate`}>
                {user ? user.username : 'Кабинет'}
              </span>
            </button>

            {/* Desktop Drawer Menu Button */}
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setNotificationsOpen(false);
                setMenuOpen(true);
              }}
              className="hidden md:inline-flex p-2.5 rounded-xl bg-[#06132E] hover:bg-[#0D2758] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 shadow-xs transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
              aria-label="Открыть меню всех разделов"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* VINNUCHOK 8.0 SIGNATURE MOBILE BOTTOM DOCK WITH CENTRAL VOICE BUTTON  */}
      {/* ===================================================================== */}
      <nav
        aria-label="Быстрая мобильная навигация"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-2 pb-1.5 pt-1 pointer-events-none"
      >
        <div className="pointer-events-auto max-w-md mx-auto bg-white/95 dark:bg-[#08152E]/95 backdrop-blur-2xl border border-sky-200/90 dark:border-sky-800/80 rounded-3xl px-1.5 py-1.5 shadow-[0_-6px_30px_rgba(2,132,199,0.2)] grid grid-cols-5 items-center gap-0.5">
          {/* 1. Главная */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className={`min-h-[48px] flex flex-col items-center justify-center py-1 px-0.5 rounded-2xl font-extrabold text-[10.5px] leading-tight transition-all active:scale-95 cursor-pointer focus:outline-none ${
              currentView === 'home'
                ? 'text-blue-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60'
                : 'text-slate-600 dark:text-slate-300 hover:text-sky-600'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Главная</span>
          </button>

          {/* 2. Помощник */}
          <button
            type="button"
            onClick={() => handleNav('chat')}
            className={`min-h-[48px] flex flex-col items-center justify-center py-1 px-0.5 rounded-2xl font-extrabold text-[10.5px] leading-tight transition-all active:scale-95 cursor-pointer focus:outline-none ${
              currentView === 'chat'
                ? 'text-blue-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60'
                : 'text-slate-600 dark:text-slate-300 hover:text-sky-600'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Помощник</span>
          </button>

          {/* 3. CENTRAL GLOWING VOICE COMMUNICATION BUTTON (🎙️) */}
          <div className="flex flex-col items-center justify-center -mt-6">
            <button
              type="button"
              onClick={handleVoiceMicClick}
              aria-label="Голосовое общение с Винни"
              title="Начать голосовой разговор с Винни"
              className="w-14 h-14 rounded-full bg-gradient-to-b from-[#38BDF8] via-[#0284C7] to-[#1E3A8A] text-white border-4 border-white dark:border-[#08152E] shadow-[0_8px_24px_rgba(2,132,199,0.65)] flex items-center justify-center active:scale-90 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Mic className="w-6 h-6 drop-shadow-xs" />
            </button>
            <span className="text-[10px] font-black text-sky-700 dark:text-sky-300 mt-0.5">
              Голос
            </span>
          </div>

          {/* 4. Новости */}
          <button
            type="button"
            onClick={() => handleNav('news')}
            className={`min-h-[48px] flex flex-col items-center justify-center py-1 px-0.5 rounded-2xl font-extrabold text-[10.5px] leading-tight transition-all active:scale-95 cursor-pointer focus:outline-none ${
              currentView === 'news'
                ? 'text-blue-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60'
                : 'text-slate-600 dark:text-slate-300 hover:text-sky-600'
            }`}
          >
            <Newspaper className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Новости</span>
          </button>

          {/* 5. Профиль */}
          <button
            type="button"
            onClick={() => handleNav('profile')}
            className={`min-h-[48px] flex flex-col items-center justify-center py-1 px-0.5 rounded-2xl font-extrabold text-[10.5px] leading-tight transition-all active:scale-95 cursor-pointer focus:outline-none ${
              currentView === 'profile' || currentView === 'auth'
                ? 'text-blue-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60'
                : 'text-slate-600 dark:text-slate-300 hover:text-sky-600'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="mt-0.5 whitespace-nowrap">Профиль</span>
          </button>
        </div>
      </nav>

      {/* Accessible Slide-Over Drawer Menu */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm animate-in fade-in"
          onClick={() => setMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Меню всех разделов сервиса Внучок"
        >
          <div
            className="absolute top-0 left-0 md:left-auto md:right-0 w-full max-w-sm h-full bg-white dark:bg-[#08152E] border-r md:border-r-0 md:border-l border-sky-200 dark:border-sky-900 p-6 shadow-2xl flex flex-col justify-between overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-sky-100 dark:border-sky-900/70">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#06132E] flex items-center justify-center">
                    <VinniFaceIcon size={28} />
                  </div>
                  <div>
                    <div className="font-black text-lg text-slate-900 dark:text-white">Внучок 💙</div>
                    <div className="text-xs font-bold text-sky-700 dark:text-sky-300">Все разделы экосистемы</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setMenuOpen(false);
                  }}
                  className="p-2 rounded-xl hover:bg-sky-50 dark:hover:bg-sky-950 text-slate-600 dark:text-slate-300 cursor-pointer"
                  aria-label="Закрыть меню"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              {/* Separate Login & Create Account Buttons in Drawer when Guest */}
              {!user ? (
                <div className="grid grid-cols-2 gap-2 my-3">
                  <button
                    type="button"
                    onClick={() => handleOpenAuth('login')}
                    className="p-2.5 rounded-xl bg-[#06132E] hover:bg-[#0D2758] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Войти</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAuth('register')}
                    className="p-2.5 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 border border-sky-300 dark:border-sky-700 text-slate-900 dark:text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4 text-sky-600 dark:text-sky-300" />
                    <span>Создать аккаунт</span>
                  </button>
                </div>
              ) : (
                <div className="my-3">
                  <button
                    type="button"
                    onClick={() => handleNav('profile')}
                    className="w-full p-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <User className="w-4 h-4" />
                    <span>Личный кабинет ({user.username})</span>
                  </button>
                </div>
              )}

              {/* Theme Switcher Row */}
              <button
                type="button"
                onClick={toggleTheme}
                className="w-full mb-3 p-2.5 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200 dark:border-sky-800 text-xs font-extrabold text-slate-800 dark:text-sky-100 flex items-center justify-center gap-2 cursor-pointer"
              >
                {settings.theme === 'dark' ? (
                  <>
                    <Sun className="w-4 h-4 text-amber-400" />
                    <span>Переключить на светлую тему</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 text-sky-700" />
                    <span>Переключить на тёмную тему</span>
                  </>
                )}
              </button>

              {/* Emergency Button */}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenEmergency();
                }}
                className="w-full mb-3 p-3.5 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 border border-red-300 dark:border-red-800 rounded-2xl flex items-center gap-3 text-red-800 dark:text-red-200 font-extrabold text-sm text-left transition-all cursor-pointer"
              >
                <ShieldAlert className="w-6 h-6 text-red-600 flex-shrink-0" />
                <div>
                  <div>Мне кажется, меня обманывают!</div>
                  <div className="text-xs font-medium opacity-85">Экстренная памятка безопасности</div>
                </div>
              </button>

              {/* Navigation Items */}
              <nav className="space-y-1 mt-2">
                {navItems.map((item) => (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => handleNav(item.view)}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-bold text-left transition-colors cursor-pointer ${
                      currentView === item.view
                        ? 'bg-[#E0F2FE] dark:bg-sky-900/50 text-[#06132E] dark:text-white border border-sky-300 dark:border-sky-700'
                        : 'text-slate-800 dark:text-slate-200 hover:bg-[#F0F7FF] dark:hover:bg-white/5'
                    }`}
                  >
                    {item.icon}
                    <span className="text-sm sm:text-base">{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>

            <div className="pt-4 border-t border-sky-100 dark:border-sky-900/70 space-y-2">
              <div className="px-1 pb-2">
                <PWAInstallButton variant="banner" />
              </div>
              <button
                type="button"
                onClick={() => handleNav('contacts')}
                className="w-full text-left px-3.5 py-2 text-sm font-bold text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400 flex items-center gap-2 cursor-pointer"
              >
                <LifeBuoy className="w-4 h-4" /> Контакты и канал MAX
              </button>
              <button
                type="button"
                onClick={() => handleNav('privacy')}
                className="w-full text-left px-3.5 py-2 text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Политика конфиденциальности
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
