import React, { useState, useEffect, useMemo } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ArrowRight,
  Bell,
  Plus,
  CheckCircle2,
  Circle,
  Trash2,
  Clock,
  Calendar,
  Pencil,
  Check,
  X,
  Flag,
  Users,
  History,
  Filter,
} from 'lucide-react';
import { Instruction, ReminderItem, ReminderPriority } from '../../types';
import { ALL_INSTRUCTIONS } from '../../data/instructions/index';
import { INSTRUCTIONS_DATA } from '../../data/instructionsData';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { VinniSectionCompanion } from '../VinniMascot';

interface FavoritesViewProps {
  onSelectInstruction: (inst: Instruction) => void;
  onNavigateToInstructions: () => void;
}

const REMINDERS_STORAGE_KEY = 'vnuchok_reminders_v1';

const DEFAULT_REMINDERS: ReminderItem[] = [
  {
    id: 'rem-meters',
    title: 'Передать показания счётчиков воды и света',
    dateOrDay: 'С 15 по 25 число каждого месяца',
    time: '11:00',
    repeat: 'monthly',
    priority: 'high',
    sharedWithFamily: false,
    instructionId: 'gos-jkh-meters',
    completed: false,
    createdAt: 1760000000000,
  },
  {
    id: 'rem-bills',
    title: 'Оплатить коммунальные услуги без комиссии',
    dateOrDay: 'До 10 числа каждого месяца',
    time: '12:00',
    repeat: 'monthly',
    priority: 'high',
    sharedWithFamily: false,
    instructionId: 'gos-jkh-pay',
    completed: false,
    createdAt: 1760000001000,
  },
];

const QUICK_REMINDER_TEMPLATES = [
  {
    title: 'Оплатить коммунальные услуги',
    dateOrDay: 'До 10 числа каждого месяца',
    time: '11:00',
    repeat: 'monthly' as const,
    priority: 'high' as const,
    instructionId: 'gos-jkh-pay',
  },
  {
    title: 'Записаться к врачу',
    dateOrDay: 'В начале месяца',
    time: '10:30',
    repeat: 'once' as const,
    priority: 'high' as const,
    instructionId: 'gos-doctor-appointment',
  },
  {
    title: 'Поздравить родственника с праздником или днём рождения',
    dateOrDay: 'В памятную дату',
    time: '10:00',
    repeat: 'once' as const,
    priority: 'normal' as const,
  },
  {
    title: 'Проверить важные документы (паспорт, полис ОМС, СНИЛС)',
    dateOrDay: '1 число месяца',
    time: '12:00',
    repeat: 'monthly' as const,
    priority: 'normal' as const,
  },
  {
    title: 'Оплатить интернет и мобильную связь',
    dateOrDay: '25 число каждого месяца',
    time: '14:00',
    repeat: 'monthly' as const,
    priority: 'normal' as const,
  },
  {
    title: 'Передать показания счётчиков (вода, свет)',
    dateOrDay: '20 число месяца',
    time: '10:00',
    repeat: 'monthly' as const,
    priority: 'high' as const,
    instructionId: 'gos-jkh-meters',
  },
];

const PRIORITY_META: Record<
  ReminderPriority,
  { label: string; badgeClass: string }
> = {
  high: {
    label: 'Важное',
    badgeClass: 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700',
  },
  normal: {
    label: 'Обычное',
    badgeClass: 'bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800',
  },
  low: {
    label: 'Без спешки',
    badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700',
  },
};

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  onSelectInstruction,
  onNavigateToInstructions,
}) => {
  const { user, isFavorite, toggleFavorite, syncProfile } = useAuth();
  const { playClickSound } = useSettings();

  // Combine ALL_INSTRUCTIONS and legacy INSTRUCTIONS_DATA without duplicates
  const combinedCatalog = useMemo(() => {
    const map = new Map<string, Instruction>();
    for (const item of ALL_INSTRUCTIONS) map.set(item.id, item);
    for (const item of INSTRUCTIONS_DATA) {
      if (!map.has(item.id)) map.set(item.id, item);
    }
    return Array.from(map.values());
  }, []);

  const favoriteInstructions = combinedCatalog.filter((item) => isFavorite(item.id));

  // Reminders state
  const [reminders, setReminders] = useState<ReminderItem[]>(() => {
    try {
      const saved = localStorage.getItem(REMINDERS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return DEFAULT_REMINDERS;
  });

  // Load reminders from server account if available
  useEffect(() => {
    if (user && Array.isArray(user.reminders) && user.reminders.length > 0) {
      setReminders(user.reminders);
    }
  }, [user?.id]);

  const [newTitle, setNewTitle] = useState('');
  const [newDateOrDay, setNewDateOrDay] = useState('Каждое 20 число');
  const [newExactDate, setNewExactDate] = useState('');
  const [newTime, setNewTime] = useState('10:00');
  const [newRepeat, setNewRepeat] = useState<'once' | 'daily' | 'weekly' | 'monthly'>('monthly');
  const [newPriority, setNewPriority] = useState<ReminderPriority>('normal');
  const [newSharedWithFamily, setNewSharedWithFamily] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string>('');
  const [plannerAction, setPlannerAction] = useState<'idle' | 'added' | 'completed'>('idle');
  const [eventTriggerKey, setEventTriggerKey] = useState(0);

  const triggerPlannerReaction = (act: 'added' | 'completed') => {
    setPlannerAction(act);
    setEventTriggerKey((k) => k + 1);
  };

  // Calendar / Priority filter
  const [calendarDateFilter, setCalendarDateFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<ReminderPriority | 'all'>('all');

  // Inline editing state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDateOrDay, setEditDateOrDay] = useState('');
  const [editExactDate, setEditExactDate] = useState('');
  const [editTime, setEditTime] = useState('10:00');
  const [editRepeat, setEditRepeat] = useState<'once' | 'daily' | 'weekly' | 'monthly'>('monthly');
  const [editPriority, setEditPriority] = useState<ReminderPriority>('normal');
  const [editSharedWithFamily, setEditSharedWithFamily] = useState(false);

  const persistReminders = (next: ReminderItem[]) => {
    setReminders(next);
    try {
      localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
    if (user) {
      syncProfile({ reminders: next });
    }
  };

  const handleAddReminder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    playClickSound();
    const formattedDateLabel = newExactDate
      ? new Date(newExactDate).toLocaleDateString('ru-RU', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : newDateOrDay.trim() || 'Каждый день';

    const item: ReminderItem = {
      id: `rem_${Date.now()}`,
      title: newTitle.trim(),
      dateOrDay: formattedDateLabel,
      exactDate: newExactDate || undefined,
      time: newTime || '10:00',
      repeat: newRepeat,
      priority: newPriority,
      sharedWithFamily: newSharedWithFamily,
      completed: false,
      createdAt: Date.now(),
    };
    persistReminders([item, ...reminders]);
    triggerPlannerReaction('added');
    setNewTitle('');
    setNewExactDate('');
    setNewSharedWithFamily(false);
  };

  const handleAddTemplate = (tpl: (typeof QUICK_REMINDER_TEMPLATES)[number]) => {
    playClickSound();
    const item: ReminderItem = {
      id: `rem_${Date.now()}`,
      title: tpl.title,
      dateOrDay: tpl.dateOrDay,
      time: tpl.time,
      repeat: tpl.repeat,
      priority: tpl.priority,
      sharedWithFamily: false,
      instructionId: tpl.instructionId,
      completed: false,
      createdAt: Date.now(),
    };
    persistReminders([item, ...reminders]);
    triggerPlannerReaction('added');
  };

  const startEditingReminder = (rem: ReminderItem) => {
    playClickSound();
    setEditingId(rem.id);
    setEditTitle(rem.title);
    setEditDateOrDay(rem.dateOrDay);
    setEditExactDate(rem.exactDate || '');
    setEditTime(rem.time);
    setEditRepeat(rem.repeat);
    setEditPriority(rem.priority || 'normal');
    setEditSharedWithFamily(Boolean(rem.sharedWithFamily));
  };

  const saveEditedReminder = (id: string) => {
    playClickSound();
    if (!editTitle.trim()) return;
    const next = reminders.map((r) =>
      r.id === id
        ? {
            ...r,
            title: editTitle.trim(),
            dateOrDay: editDateOrDay.trim() || r.dateOrDay,
            exactDate: editExactDate || undefined,
            time: editTime || r.time,
            repeat: editRepeat,
            priority: editPriority,
            sharedWithFamily: editSharedWithFamily,
          }
        : r
    );
    persistReminders(next);
    setEditingId(null);
  };

  const toggleReminderDone = (id: string) => {
    playClickSound();
    const target = reminders.find((r) => r.id === id);
    const becomingCompleted = target ? !target.completed : false;
    const next = reminders.map((r) =>
      r.id === id
        ? {
            ...r,
            completed: !r.completed,
            completedAt: !r.completed ? Date.now() : undefined,
          }
        : r
    );
    persistReminders(next);
    if (becomingCompleted) {
      triggerPlannerReaction('completed');
    }
  };

  const deleteReminder = (id: string) => {
    playClickSound();
    const next = reminders.filter((r) => r.id !== id);
    persistReminders(next);
  };

  const requestNotificationPermission = async () => {
    playClickSound();
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifStatus(
        'В вашем браузере всплывающие уведомления не поддерживаются. Все ваши напоминания надёжно сохранены внутри «Внучка» (на устройстве и в аккаунте).'
      );
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setNotifStatus(
          'Браузерные уведомления включены! Обратите внимание: они срабатывают, когда браузер открыт. Фоновые СМС/Push-уведомления без открытого браузера не используются.'
        );
        new Notification('Внучок 💙', {
          body: 'Напоминания о важных делах сохранены в Умном планировщике!',
          icon: '/pwa-192x192.png',
        });
      } else {
        setNotifStatus(
          'Разрешение на уведомления браузера не выдано. Все ваши напоминания всегда доступны в этом разделе и в Личном кабинете.'
        );
      }
    } catch {
      setNotifStatus('Напоминания сохранены внутри приложения и в вашем профиле.');
    }
  };

  const activeReminders = useMemo(() => {
    return reminders
      .filter((r) => !r.completed)
      .filter((r) => {
        if (priorityFilter !== 'all' && (r.priority || 'normal') !== priorityFilter) {
          return false;
        }
        if (calendarDateFilter && r.exactDate && r.exactDate !== calendarDateFilter) {
          return false;
        }
        return true;
      });
  }, [reminders, priorityFilter, calendarDateFilter]);

  const completedHistory = useMemo(() => {
    return reminders
      .filter((r) => r.completed)
      .sort((a, b) => (b.completedAt || b.createdAt) - (a.completedAt || a.createdAt));
  }, [reminders]);

  const importantCount = useMemo(
    () => reminders.filter((r) => !r.completed && r.priority === 'high').length,
    [reminders]
  );

  return (
    <div className="space-y-10 animate-in fade-in pb-12">
      {/* SECTION 1: FAVORITE INSTRUCTIONS */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              Избранное и Умный планировщик
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 mt-1">
              Сохранённые инструкции, календарь регулярных дел, приоритеты задач и история выполненных напоминаний.
            </p>
          </div>
          <button
            onClick={() => {
              playClickSound();
              onNavigateToInstructions();
            }}
            className="inline-flex items-center gap-2 px-5 py-3 bg-sky-500 hover:bg-sky-600 text-white font-extrabold rounded-2xl text-sm shadow-sm transition-transform active:scale-95 w-fit cursor-pointer"
          >
            <span>Все инструкции ({combinedCatalog.length})</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Contextual Vinni 8.0 Companion in Planner */}
        <VinniSectionCompanion
          section="favorites"
          plannerAction={plannerAction}
          plannerImportantCount={importantCount}
          eventTriggerKey={eventTriggerKey}
        />

        <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Bookmark className="w-6 h-6 text-amber-500" />
          <span>Сохранённые инструкции ({favoriteInstructions.length})</span>
        </h2>

        {favoriteInstructions.length === 0 ? (
          <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
            <Bookmark className="w-11 h-11 text-slate-300 dark:text-slate-600 mx-auto" />
            <h3 className="text-lg font-bold text-slate-700 dark:text-slate-300">
              В избранном пока нет сохранённых инструкций
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Нажимайте на значок флажка-закладки в любой пошаговой инструкции, чтобы она всегда была под рукой.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {favoriteInstructions.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  playClickSound();
                  onSelectInstruction(item);
                }}
                className="p-5 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 hover:border-sky-400 shadow-sm transition-all cursor-pointer flex flex-col justify-between group active:scale-[0.99]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-block px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold">
                      {item.icon || '📖'} {item.serviceName || item.category}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        playClickSound();
                        toggleFavorite(item.id);
                      }}
                      className="p-1.5 text-amber-500 hover:text-slate-400 cursor-pointer"
                      title="Удалить из избранного"
                    >
                      <BookmarkCheck className="w-5 h-5 fill-current" />
                    </button>
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                    {item.description}
                  </p>
                </div>

                <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800 text-xs font-bold text-sky-600 dark:text-sky-400 flex items-center justify-between">
                  <span>{item.steps.length} шагов</span>
                  <span>Открыть инструкцию →</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: SMART PERSONAL PLANNER ("УМНЫЙ ПЛАНИРОВЩИК И НАПОМИНАНИЯ") */}
      <section className="space-y-5 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
              <Bell className="w-7 h-7 text-teal-600 dark:text-teal-400" />
              <span>Умный планировщик и напоминания</span>
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-1">
              Планируйте оплату ЖКХ, передачу показаний счётчиков, запись к врачу и семейные события с выбором даты, приоритета и повторения.
            </p>
          </div>
          <button
            type="button"
            onClick={requestNotificationPermission}
            className="px-4 py-2.5 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-300 dark:border-teal-800 text-teal-900 dark:text-teal-200 font-extrabold text-xs sm:text-sm hover:bg-teal-100 transition-colors w-fit cursor-pointer"
          >
            🔔 Проверить уведомления браузера
          </button>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-700 dark:text-slate-300 font-medium">
          💡 <strong>Как работает Умный планировщик:</strong> все задачи сохраняются на устройстве и синхронизируются с аккаунтом. Родственники не видят ваши личные напоминания, если вы сами не отметили «Поделиться с Семейным кругом».
        </div>

        {notifStatus && (
          <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-xs sm:text-sm font-bold text-sky-900 dark:text-sky-200">
            {notifStatus}
          </div>
        )}

        {/* Quick Reminder Templates */}
        <div className="space-y-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Быстро добавить популярное напоминание:
          </span>
          <div className="flex flex-wrap gap-2">
            {QUICK_REMINDER_TEMPLATES.map((tpl, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleAddTemplate(tpl)}
                className="px-3.5 py-2 rounded-2xl bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 hover:border-teal-400 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 text-teal-600" />
                <span>{tpl.title}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Add Custom Reminder Form */}
        <form
          onSubmit={handleAddReminder}
          className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
        >
          <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">
            Создать новую задачу в планировщике
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-500 mb-1">О чём напомнить?</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Например: Оплатить интернет или записаться к терапевту"
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm sm:text-base font-medium focus:outline-none focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Когда (день / правило)?</label>
              <input
                type="text"
                value={newDateOrDay}
                onChange={(e) => setNewDateOrDay(e.target.value)}
                placeholder="Каждое 20 число"
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm sm:text-base font-medium focus:outline-none focus:border-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            {/* Exact Calendar Date */}
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">
                Точная дата в календаре (по желанию)
              </label>
              <input
                type="date"
                value={newExactDate}
                onChange={(e) => setNewExactDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold"
              />
            </div>

            {/* Time */}
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Время</label>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold"
                />
              </div>
            </div>

            {/* Repeat */}
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Повторение</label>
              <select
                value={newRepeat}
                onChange={(e) => setNewRepeat(e.target.value as any)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold"
              >
                <option value="monthly">Каждый месяц</option>
                <option value="weekly">Каждую неделю</option>
                <option value="daily">Каждый день</option>
                <option value="once">Один раз</option>
              </select>
            </div>

            {/* Priority */}
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Приоритет задачи</label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as ReminderPriority)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold"
              >
                <option value="high">⚡ Важное</option>
                <option value="normal">📌 Обычное</option>
                <option value="low">🌿 Без спешки</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newSharedWithFamily}
                onChange={(e) => setNewSharedWithFamily(e.target.checked)}
                className="w-4 h-4 accent-sky-600 rounded"
              />
              <Users className="w-4 h-4 text-sky-600" />
              <span>Добровольно поделиться этим напоминанием с Семейным кругом</span>
            </label>

            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="px-6 py-3 rounded-2xl bg-lime-400 hover:bg-lime-500 disabled:opacity-40 text-slate-950 font-black text-sm flex items-center gap-2 shadow-sm transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Сохранить напоминание</span>
            </button>
          </div>
        </form>

        {/* Calendar & Priority Filter Bar */}
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-slate-500">
              <Filter className="w-3.5 h-3.5 text-sky-600" /> Приоритет:
            </span>
            {(
              [
                { id: 'all', label: 'Все задачи' },
                { id: 'high', label: '⚡ Важные' },
                { id: 'normal', label: '📌 Обычные' },
                { id: 'low', label: '🌿 Без спешки' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setPriorityFilter(f.id);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  priorityFilter === f.id
                    ? 'bg-[#06132E] dark:bg-sky-500 text-white dark:text-slate-950 border-[#06132E]'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500">Календарь:</span>
            <input
              type="date"
              value={calendarDateFilter}
              onChange={(e) => setCalendarDateFilter(e.target.value)}
              aria-label="Фильтр задач по дате календаря"
              className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold"
            />
            {calendarDateFilter && (
              <button
                type="button"
                onClick={() => setCalendarDateFilter('')}
                className="text-xs font-bold text-sky-600 underline cursor-pointer"
              >
                Сбросить дату
              </button>
            )}
          </div>
        </div>

        {/* Active Upcoming Reminders List */}
        <div className="space-y-3">
          <div className="text-xs font-black uppercase tracking-wider text-slate-500">
            Ближайшие запланированные дела ({activeReminders.length}):
          </div>
          {activeReminders.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm font-bold text-slate-500">
              По выбранному фильтру активных задач нет. Добавьте напоминание выше или сбросьте фильтр.
            </div>
          ) : (
            activeReminders.map((rem) => {
              const linkedInstruction = rem.instructionId
                ? combinedCatalog.find((i) => i.id === rem.instructionId)
                : undefined;
              const isEditing = editingId === rem.id;
              const prio = rem.priority || 'normal';
              const prioMeta = PRIORITY_META[prio];

              return (
                <div
                  key={rem.id}
                  className="p-4 sm:p-5 rounded-3xl border-2 bg-white dark:bg-slate-900 border-teal-200 dark:border-teal-900/70 shadow-sm transition-all space-y-3"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="text-xs font-black uppercase text-teal-700 dark:text-teal-400">
                        Редактирование напоминания
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-teal-400 text-sm font-bold text-slate-900 dark:text-slate-100"
                          placeholder="Текст напоминания"
                        />
                        <input
                          type="text"
                          value={editDateOrDay}
                          onChange={(e) => setEditDateOrDay(e.target.value)}
                          className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                          placeholder="Дата или день"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="date"
                            value={editExactDate}
                            onChange={(e) => setEditExactDate(e.target.value)}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                          />
                          <input
                            type="time"
                            value={editTime}
                            onChange={(e) => setEditTime(e.target.value)}
                            className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                          />
                          <select
                            value={editRepeat}
                            onChange={(e) => setEditRepeat(e.target.value as any)}
                            className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                          >
                            <option value="monthly">Ежемесячно</option>
                            <option value="weekly">Еженедельно</option>
                            <option value="daily">Ежедневно</option>
                            <option value="once">Разово</option>
                          </select>
                          <select
                            value={editPriority}
                            onChange={(e) => setEditPriority(e.target.value as ReminderPriority)}
                            className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                          >
                            <option value="high">⚡ Важное</option>
                            <option value="normal">📌 Обычное</option>
                            <option value="low">🌿 Без спешки</option>
                          </select>
                          <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editSharedWithFamily}
                              onChange={(e) => setEditSharedWithFamily(e.target.checked)}
                              className="w-4 h-4 accent-sky-600 rounded"
                            />
                            <span>Семейное</span>
                          </label>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => saveEditedReminder(rem.id)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-4 h-4" /> Сохранить
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-4 h-4" /> Отмена
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <button
                          type="button"
                          onClick={() => toggleReminderDone(rem.id)}
                          className="mt-0.5 text-teal-600 dark:text-teal-400 hover:scale-110 transition-transform cursor-pointer"
                          aria-label="Отметить задачу выполненной"
                        >
                          <Circle className="w-7 h-7" />
                        </button>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">
                              {rem.title}
                            </h4>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-black inline-flex items-center gap-1 ${prioMeta.badgeClass}`}
                            >
                              <Flag className="w-3 h-3" /> {prioMeta.label}
                            </span>
                            {rem.sharedWithFamily && (
                              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-black inline-flex items-center gap-1">
                                <Users className="w-3 h-3" /> Семейный круг
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-500 dark:text-slate-400 mt-1">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5 text-teal-600" /> {rem.dateOrDay}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-sky-500" /> {rem.time}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">
                              {rem.repeat === 'monthly'
                                ? 'Ежемесячно'
                                : rem.repeat === 'weekly'
                                  ? 'Еженедельно'
                                  : rem.repeat === 'daily'
                                    ? 'Ежедневно'
                                    : 'Разово'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center">
                        {linkedInstruction && (
                          <button
                            type="button"
                            onClick={() => {
                              playClickSound();
                              onSelectInstruction(linkedInstruction);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 text-sky-700 dark:text-sky-300 font-extrabold text-xs transition-colors cursor-pointer"
                          >
                            📖 Инструкция
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditingReminder(rem)}
                          className="p-2 rounded-xl text-slate-500 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title="Редактировать напоминание"
                          aria-label="Редактировать напоминание"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteReminder(rem.id)}
                          className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                          title="Удалить напоминание"
                          aria-label="Удалить напоминание"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Completed Tasks History ("История выполненных задач") */}
        <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-black text-base sm:text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <History className="w-5 h-5 text-emerald-600" />
              <span>История выполненных задач ({completedHistory.length})</span>
            </h3>
          </div>

          {completedHistory.length === 0 ? (
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Когда вы отметите напоминание кружком слева как выполненное, оно сохранится здесь в истории.
            </p>
          ) : (
            <div className="space-y-2">
              {completedHistory.map((doneItem) => (
                <div
                  key={doneItem.id}
                  className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleReminderDone(doneItem.id)}
                      className="text-emerald-600 cursor-pointer"
                      aria-label="Вернуть задачу в активные"
                    >
                      <CheckCircle2 className="w-6 h-6 fill-emerald-500 text-white" />
                    </button>
                    <div>
                      <div className="font-bold text-sm line-through text-slate-500 dark:text-slate-400">
                        {doneItem.title}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Выполнено:{' '}
                        {doneItem.completedAt
                          ? new Date(doneItem.completedAt).toLocaleString('ru-RU', {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : doneItem.dateOrDay}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteReminder(doneItem.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Удалить из истории"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
