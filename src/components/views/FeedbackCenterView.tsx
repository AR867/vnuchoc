import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquarePlus,
  Star,
  Sparkles,
  Trash2,
  ShieldCheck,
  Send,
  AlertCircle,
  Lock,
  ImagePlus,
  X,
  Server,
} from 'lucide-react';
import { SuggestionCategory, SuggestionItem, SuggestionStatus, ViewType } from '../../types';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';

interface FeedbackCenterViewProps {
  onNavigate?: (view: ViewType) => void;
}

const CLIENT_FEEDBACK_TOKEN_KEY = 'vnuchok_feedback_client_token_v10';

function getOrCreateFeedbackClientToken(): string {
  try {
    let tok = localStorage.getItem(CLIENT_FEEDBACK_TOKEN_KEY);
    if (!tok) {
      tok = `fbtok_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      localStorage.setItem(CLIENT_FEEDBACK_TOKEN_KEY, tok);
    }
    return tok;
  } catch {
    return 'fbtok_guest';
  }
}

const CATEGORY_OPTIONS: Array<{
  id: SuggestionCategory;
  label: string;
  icon: string;
  placeholderTitle: string;
}> = [
  {
    id: 'feature',
    label: 'Предложить новую функцию',
    icon: '💡',
    placeholderTitle: 'Например: Добавить калькулятор субсидий ЖКХ',
  },
  {
    id: 'instruction',
    label: 'Предложить новую инструкцию или видеоурок',
    icon: '📘',
    placeholderTitle: 'Например: Как оформить путёвку в санаторий через Госуслуги',
  },
  {
    id: 'bug',
    label: 'Сообщить об ошибке',
    icon: '🛠️',
    placeholderTitle: 'Например: На моём телефоне мелковата кнопка в разделе...',
  },
  {
    id: 'question',
    label: 'Задать вопрос команде',
    icon: '❓',
    placeholderTitle: 'Например: Как синхронизировать напоминания с дочерью?',
  },
  {
    id: 'wish',
    label: 'Написать пожелание',
    icon: '💙',
    placeholderTitle: 'Например: Спасибо за помощника Винни, хотелось бы...',
  },
  {
    id: 'rating',
    label: 'Оценить существующую функцию',
    icon: '⭐',
    placeholderTitle: 'Например: Оценка голосового режима Винни',
  },
];

const STATUS_BADGES: Record<
  SuggestionStatus,
  { label: string; className: string }
> = {
  new: {
    label: '🆕 Новое',
    className: 'bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300',
  },
  accepted: {
    label: '📥 Принято',
    className: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300',
  },
  in_progress: {
    label: '⚙️ В работе',
    className: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
  },
  resolved: {
    label: '✅ Решено',
    className: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300',
  },
  planned: {
    label: '📅 Запланировано',
    className: 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300',
  },
  implemented: {
    label: '✅ Реализовано',
    className: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300',
  },
  rejected: {
    label: 'Отклонено',
    className: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400',
  },
};

export const FeedbackCenterView: React.FC<FeedbackCenterViewProps> = ({ onNavigate }) => {
  const { user, refreshUser } = useAuth();
  const { playClickSound } = useSettings();

  const [items, setItems] = useState<SuggestionItem[]>([]);
  const [myTickets, setMyTickets] = useState<SuggestionItem[]>([]);
  const [activeFeedTab, setActiveFeedTab] = useState<'public' | 'mine'>('public');
  const [filterStatus, setFilterStatus] = useState<SuggestionStatus | 'all'>('all');

  // Form state
  const [category, setCategory] = useState<SuggestionCategory>('feature');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rating, setRating] = useState<number>(5);
  const [authorName, setAuthorName] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string>('');
  const [isPrivateTicket, setIsPrivateTicket] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitAlert, setSubmitAlert] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Admin panel state
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminCode, setAdminCode] = useState('');
  const [adminMsg, setAdminMsg] = useState<string | null>(null);

  const loadSuggestions = async () => {
    const token = getOrCreateFeedbackClientToken();
    const [list, mine] = await Promise.all([
      api.getSuggestions(),
      api.getMyFeedbackTickets(token),
    ]);
    setItems(list);
    setMyTickets(mine);
  };

  useEffect(() => {
    loadSuggestions();
  }, [user?.id]);

  const handleScreenshotSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      setScreenshotDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setSubmitAlert(null);
    if (title.trim().length < 3 || description.trim().length < 5) {
      setSubmitAlert({
        type: 'err',
        text: 'Пожалуйста, заполните заголовок и описание вашего обращения.',
      });
      return;
    }

    setSubmitting(true);
    const clientToken = getOrCreateFeedbackClientToken();
    const res = await api.createSuggestion({
      category,
      title: title.trim(),
      description: description.trim(),
      rating: category === 'rating' ? rating : undefined,
      authorName: authorName.trim() || undefined,
      screenshotDataUrl: screenshotDataUrl || undefined,
      isPrivateTicket,
      clientToken,
    });
    setSubmitting(false);

    if (res.item) {
      setTitle('');
      setDescription('');
      setScreenshotDataUrl('');
      await loadSuggestions();
      if (isPrivateTicket) {
        setActiveFeedTab('mine');
      }
      setSubmitAlert({
        type: 'ok',
        text: isPrivateTicket
          ? 'Спасибо! Ваше личное обращение сохранено во вкладке «Мои обращения» (статус: Новое).'
          : 'Спасибо! Ваше обращение опубликовано в Центре предложений.',
      });
    } else {
      setSubmitAlert({
        type: 'err',
        text: res.message || 'Не удалось отправить обращение. Попробуйте чуть позже.',
      });
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setAdminMsg(null);
    if (!user) {
      setAdminMsg('Для входа в панель владельца сначала войдите в свой аккаунт в разделе «Профиль».');
      return;
    }
    const res = await api.claimAdminRole(adminCode.trim());
    if (res.user?.isAdmin) {
      await refreshUser();
      setAdminCode('');
      setAdminMsg('Права администратора подтверждены сервером! Теперь вы можете менять статусы и открыть Центр состояния платформы.');
    } else {
      setAdminMsg(res.message || 'Неверный код владельца проекта.');
    }
  };

  const handleUpdateStatus = async (id: string, status: SuggestionStatus) => {
    playClickSound();
    const res = await api.updateSuggestionStatus(id, { status });
    if (res.item) {
      await loadSuggestions();
    }
  };

  const handleDeleteSpam = async (id: string) => {
    playClickSound();
    const ok = await api.deleteSuggestion(id);
    if (ok) {
      await loadSuggestions();
    }
  };

  const activeCategoryMeta =
    CATEGORY_OPTIONS.find((c) => c.id === category) || CATEGORY_OPTIONS[0];

  const sourceList = activeFeedTab === 'mine' ? myTickets : items;
  const visibleItems = sourceList.filter((item) => {
    if (filterStatus === 'all') return item.status !== 'rejected' || user?.isAdmin;
    return item.status === filterStatus;
  });

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in pb-12">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleScreenshotSelect}
        className="hidden"
      />

      {/* Header Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-indigo-600 via-sky-600 to-teal-600 text-white shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider bg-black/20 px-3 py-1 rounded-full">
            <Sparkles className="w-3.5 h-3.5" /> Внучок 10.0 • Обратная связь и Мои обращения
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigate('admin_status');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold border border-white/25 cursor-pointer"
            >
              <Server className="w-3.5 h-3.5" />
              <span>Центр состояния платформы</span>
            </button>
          )}
        </div>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight">
          Центр обращений, идей и обратной связи
        </h1>
        <p className="text-sm sm:text-base text-sky-50 font-medium max-w-2xl">
          Сообщите об ошибке, предложите улучшение, задайте вопрос, прикрепите скриншот или отслеживайте статус своих личных обращений (`Новое`, `Принято`, `В работе`, `Решено`).
        </p>
      </div>

      {/* Submission Form */}
      <form
        onSubmit={handleSubmit}
        className="p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
      >
        <div className="flex items-center gap-2.5">
          <MessageSquarePlus className="w-6 h-6 text-sky-600 dark:text-sky-400" />
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
            Отправить обращение или отзыв
          </h2>
        </div>

        {/* 6 Feedback Categories */}
        <div className="space-y-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 block">
            Выберите тему обращения:
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {CATEGORY_OPTIONS.map((opt) => {
              const active = category === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setCategory(opt.id);
                  }}
                  className={`p-3 rounded-2xl border-2 text-left text-xs sm:text-sm font-extrabold flex items-center gap-2 transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-500 text-sky-950 dark:text-sky-200'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-300'
                  }`}
                >
                  <span className="text-lg shrink-0">{opt.icon}</span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Star Rating if category === 'rating' */}
        {category === 'rating' && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
            <span className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
              Ваша оценка функции (от 1 до 5 звёзд):
            </span>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setRating(star);
                  }}
                  className="p-1.5 cursor-pointer transition-transform hover:scale-110"
                  aria-label={`Оценка ${star} из 5`}
                >
                  <Star
                    className={`w-7 h-7 ${
                      star <= rating
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-slate-300 dark:text-slate-600'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300 mb-1">
              Краткий заголовок
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={activeCategoryMeta.placeholderTitle}
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm sm:text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300 mb-1">
              Ваше имя (по желанию)
            </label>
            <input
              type="text"
              value={user ? user.username : authorName}
              disabled={Boolean(user)}
              onChange={(e) => setAuthorName(e.target.value)}
              placeholder="Например: Нина Ивановна"
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm sm:text-base font-bold text-slate-900 dark:text-white disabled:opacity-70"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300 mb-1">
            Подробное описание предложения, вопроса или ошибки
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Опишите простыми словами, что случилось или какую функцию вы хотели бы видеть..."
            className="w-full p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm sm:text-base font-medium text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
          />
        </div>

        {/* Screenshot Attachment & Private Ticket Checkbox */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <ImagePlus className="w-4 h-4 text-sky-600" />
              <span>Прикрепить скриншот</span>
            </button>

            {screenshotDataUrl && (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-sky-50 dark:bg-sky-900/50 border border-sky-200 text-xs font-bold text-sky-800 dark:text-sky-200">
                <span>Скриншот прикреплён ✓</span>
                <button
                  type="button"
                  onClick={() => setScreenshotDataUrl('')}
                  className="text-rose-600 hover:underline cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isPrivateTicket}
              onChange={(e) => setIsPrivateTicket(e.target.checked)}
              className="w-4 h-4 accent-sky-600 rounded"
            />
            <span>Личное обращение (видно только мне и администраторам)</span>
          </label>
        </div>

        {submitAlert && (
          <div
            className={`p-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center gap-2 ${
              submitAlert.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-300'
                : 'bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-200 border border-red-300'
            }`}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{submitAlert.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="px-6 py-3.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-base flex items-center gap-2 shadow-md transition-transform active:scale-95 cursor-pointer"
        >
          <Send className="w-5 h-5" />
          <span>{submitting ? 'Отправка...' : 'Отправить обращение'}</span>
        </button>
      </form>

      {/* Public Suggestions vs My Private Tickets Feed */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setActiveFeedTab('public');
              }}
              className={`px-4 py-2 rounded-2xl text-sm font-black transition cursor-pointer ${
                activeFeedTab === 'public'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              Общая лента предложений ({items.length})
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setActiveFeedTab('mine');
              }}
              className={`px-4 py-2 rounded-2xl text-sm font-black transition cursor-pointer ${
                activeFeedTab === 'mine'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              🔒 Мои обращения ({myTickets.length})
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'Все' },
              { id: 'new', label: '🆕 Новое' },
              { id: 'accepted', label: '📥 Принято' },
              { id: 'in_progress', label: '⚙️ В работе' },
              { id: 'resolved', label: '✅ Решено' },
              { id: 'implemented', label: '✅ Реализовано' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setFilterStatus(tab.id as any);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                  filterStatus === tab.id
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3.5">
          {visibleItems.length === 0 ? (
            <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-sm font-bold text-slate-500">
              {activeFeedTab === 'mine'
                ? 'У вас пока нет отправленных обращений в этом списке.'
                : 'Предложений с выбранным статусом пока нет.'}
            </div>
          ) : (
            visibleItems.map((item) => {
              const catMeta =
                CATEGORY_OPTIONS.find((c) => c.id === item.category) || CATEGORY_OPTIONS[0];
              const statusMeta = STATUS_BADGES[item.status] || STATUS_BADGES.new;

              return (
                <div
                  key={item.id}
                  className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-300">
                        {catMeta.icon} {catMeta.label}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-lg text-xs font-black ${statusMeta.className}`}>
                        {statusMeta.label}
                      </span>
                      {item.isPrivateTicket && (
                        <span className="px-2.5 py-0.5 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-200 text-xs font-black">
                          🔒 Личное обращение
                        </span>
                      )}
                      {item.rating && (
                        <span className="text-xs font-black text-amber-500">
                          {'★'.repeat(item.rating)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-slate-400">
                      Автор: {item.authorName}
                    </span>
                  </div>

                  <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
                    {item.description}
                  </p>

                  {item.screenshotDataUrl && (
                    <div className="pt-1">
                      <img
                        src={item.screenshotDataUrl}
                        alt="Прикреплённый скриншот"
                        className="max-h-48 rounded-2xl border border-slate-200 dark:border-slate-700"
                      />
                    </div>
                  )}

                  {item.adminNote && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200">
                      💬 <strong>Ответ команды «Внучок»:</strong> {item.adminNote}
                    </div>
                  )}

                  {/* Server-Protected Admin Controls (visible ONLY when user.isAdmin === true) */}
                  {user?.isAdmin && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-black uppercase text-slate-400 mr-1">
                          Статус:
                        </span>
                        {(
                          [
                            { st: 'new', lbl: 'Новое' },
                            { st: 'accepted', lbl: 'Принято' },
                            { st: 'in_progress', lbl: 'В работе' },
                            { st: 'resolved', lbl: 'Решено' },
                            { st: 'implemented', lbl: 'Реализовано' },
                            { st: 'rejected', lbl: 'Отклонить' },
                          ] as Array<{ st: SuggestionStatus; lbl: string }>
                        ).map((btn) => (
                          <button
                            key={btn.st}
                            type="button"
                            onClick={() => handleUpdateStatus(item.id, btn.st)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-extrabold border cursor-pointer ${
                              item.status === btn.st
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {btn.lbl}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteSpam(item.id)}
                        className="px-3 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Удалить спам</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Project Owner Admin Panel Section (Server-side protected) */}
      <section className="p-5 rounded-3xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-700 dark:text-slate-300">
            <Lock className="w-4 h-4 text-slate-500" />
            <span>
              Административная панель владельца проекта{' '}
              {user?.isAdmin ? '(Активна — подтверждено сервером)' : '(Защищена на сервере)'}
            </span>
          </div>
          {!user?.isAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen(!adminOpen)}
              className="text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              {adminOpen ? 'Скрыть' : 'Вход для владельца'}
            </button>
          )}
        </div>

        {user?.isAdmin ? (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                Вы авторизованы как администратор проекта. Кнопки изменения статусов (`Новое`, `Принято`, `В работе`, `Решено`) доступны под каждой карточкой.
              </span>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('admin_status')}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
              >
                Открыть Центр состояния платформы →
              </button>
            )}
          </div>
        ) : (
          adminOpen && (
            <form onSubmit={handleClaimAdmin} className="space-y-2.5 pt-2">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Управление обращениями защищено на стороне сервера. Обычные пользователи видят только публичные предложения и свои собственные личные обращения. Для активации роли администратора войдите в аккаунт и введите серверный ключ владельца (`VNUCHOK-OWNER-2026`).
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={adminCode}
                  onChange={(e) => setAdminCode(e.target.value)}
                  placeholder="Код владельца проекта"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-sky-600 text-white text-xs sm:text-sm font-black cursor-pointer"
                >
                  Подтвердить права на сервере
                </button>
              </div>
              {adminMsg && (
                <p className="text-xs font-bold text-amber-800 dark:text-amber-300">{adminMsg}</p>
              )}
            </form>
          )
        )}
      </section>
    </div>
  );
};
