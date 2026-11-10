import React, { useState, useEffect } from 'react';
import { RefreshCw, ExternalLink, Search, AlertCircle, Clock, WifiOff, Sparkles, X } from 'lucide-react';
import { NewsItem } from '../../types';
import { api, NEWS_UNAVAILABLE_MESSAGE } from '../../services/api';
import { Button, Notice } from '../ui';
import { useSettings } from '../../context/SettingsContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { AnimatedNewsIcon } from '../AnimatedSectionIcons';
import { VinniSectionCompanion } from '../VinniMascot';

interface NewsViewProps {
  onAskVinni?: (prompt: string) => void;
}

export const NewsView: React.FC<NewsViewProps> = ({ onAskVinni }) => {
  const { playClickSound } = useSettings();
  const isOnline = useOnlineStatus();
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [updatedAt, setUpdatedAt] = useState<number>(0);
  const [sourceStatus, setSourceStatus] = useState<Record<string, 'ok' | 'error'>>({});
  const [feedMessage, setFeedMessage] = useState<string>('');
  const [feedStatus, setFeedStatus] = useState<'ok' | 'partial' | 'unavailable'>('ok');
  const [selectedCategory, setSelectedCategory] = useState<string>('Все');
  const [search, setSearch] = useState<string>('');
  const [newsAction, setNewsAction] = useState<'idle' | 'opened' | 'refreshed'>('idle');
  const [eventTriggerKey, setEventTriggerKey] = useState(0);

  const categories = ['Все', 'Россия', 'Мир', 'Общество', 'Экономика', 'Технологии', 'Спорт'];

  const loadNews = async () => {
    if (!navigator.onLine) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await api.fetchNews();
    setNews(res.items);
    setUpdatedAt(res.updatedAt);
    setSourceStatus(res.sourceStatus || {});
    setFeedStatus(res.status ?? (res.items.length > 0 ? 'ok' : 'unavailable'));
    setFeedMessage(res.message ?? (res.items.length > 0 ? '' : NEWS_UNAVAILABLE_MESSAGE));
    setLoading(false);
  };

  useEffect(() => {
    loadNews();
  }, [isOnline]);

  const handleRefresh = () => {
    playClickSound();
    setNewsAction('refreshed');
    setEventTriggerKey((k) => k + 1);
    loadNews();
  };

  const filteredNews = news.filter((item) => {
    const matchCat = selectedCategory === 'Все' || item.cat === selectedCategory;
    const q = search.toLowerCase().trim();
    const matchSearch =
      !q ||
      item.title.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.src.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  const featuredNews = filteredNews.length > 0 ? filteredNews[0] : null;
  const remainingNews = filteredNews.length > 1 ? filteredNews.slice(1) : [];

  const formattedTime = updatedAt
    ? new Date(updatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : '—';

  const downSources = Object.keys(sourceStatus).filter((k) => sourceStatus[k] === 'error');

  return (
    <div className="space-y-6 animate-in fade-in pb-12">
      {/* Editorial Hero Header */}
      <div className="relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0A214C] to-[#0284C7] text-white border border-sky-400/40 shadow-xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 w-72 h-72 rounded-full bg-sky-300/20 blur-3xl"
        />
        <div className="relative z-10 flex items-start sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur-md border border-sky-300/40 flex items-center justify-center flex-shrink-0 shadow-sm">
            <AnimatedNewsIcon size={50} />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-400/20 border border-sky-300/35 text-sky-100 text-xs font-extrabold mb-2">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" />
              <span>Официальные информационные агентства</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
              Проверенные новости
            </h1>
            <p className="text-sm sm:text-base text-sky-100 mt-1">
              Спокойная редакционная сводка РИА Новости, ТАСС и РБК без слухов, спама и кликбейта.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-3">
          <div className="text-xs font-extrabold text-sky-100 bg-white/10 border border-white/20 px-3.5 py-2.5 rounded-xl flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-sky-300" />
            <span>Обновлено: {formattedTime}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading || !isOnline}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-[#06132E] hover:bg-sky-50 text-xs sm:text-sm font-black shadow-sm transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-sky-600' : 'text-sky-600'}`} />
            <span>{loading ? 'Обновление...' : 'Обновить сводку'}</span>
          </button>
        </div>
      </div>

      {/* Contextual Vinni 3.0 Companion with Holographic Newspaper */}
      <VinniSectionCompanion
        section="news"
        newsCount={filteredNews.length}
        newsAction={newsAction}
        eventTriggerKey={eventTriggerKey}
        onAskVinni={onAskVinni}
      />

      {/* Offline Alert */}
      {!isOnline && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-start gap-3">
          <WifiOff className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-600" />
          <div className="text-sm space-y-1">
            <p className="font-bold">Вы находитесь вне сети (офлайн)</p>
            <p className="text-xs sm:text-sm text-amber-800 dark:text-amber-300 leading-relaxed">
              «Внучок» заботится о достоверности и не показывает устаревшие или фиктивные новости под видом свежих. Подключитесь к интернету и нажмите «Обновить сводку».
            </p>
          </div>
        </div>
      )}

      {/* Down source banner if any and online */}
      {isOnline && downSources.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0" />
          <span>
            Временно не отвечает источник: <strong>{downSources.join(', ')}</strong>. Показаны проверенные новости из доступных официальных лент.
          </span>
        </div>
      )}

      {/* Search & Topic Filters Panel */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 shadow-sm space-y-3">
        <div className="relative">
          <Search className="absolute left-4 top-3.5 w-5 h-5 text-sky-600 dark:text-sky-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по новостям и источникам (например: пенсии, социальные выплаты, здравоохранение, РБК)..."
            className="w-full pl-12 pr-20 py-3 bg-[#F4F8FD] dark:bg-[#061126] border-2 border-sky-200 dark:border-sky-800 rounded-2xl focus:outline-none focus:border-sky-500 text-base font-semibold text-slate-900 dark:text-white"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3.5 top-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Очистить</span>
            </button>
          )}
        </div>

        {/* Category filters */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
            Темы:
          </span>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                playClickSound();
                setSelectedCategory(cat);
              }}
              className={`px-4 py-2 rounded-2xl text-xs sm:text-sm font-black whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                  : 'bg-[#F0F7FF] dark:bg-[#10254F] border border-sky-200/80 dark:border-sky-800 text-slate-700 dark:text-sky-200 hover:bg-sky-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* News Content */}
      {news.length > 0 && feedStatus !== 'ok' && feedMessage && (
        <Notice kind="warning" title={feedStatus === 'partial' ? 'Не все источники ответили' : 'Новости'}>
          {feedMessage}
        </Notice>
      )}
      {loading && news.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200 dark:border-sky-800">
          <RefreshCw className="w-8 h-8 animate-spin text-sky-500 mx-auto mb-3" />
          <p className="font-bold text-slate-700 dark:text-slate-300">Загружаем новости…</p>
        </div>
      ) : !isOnline && news.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200 dark:border-sky-800 space-y-3">
          <WifiOff className="w-10 h-10 text-amber-500 mx-auto" />
          <h3 className="font-black text-lg text-slate-900 dark:text-slate-100">
            Свежие новости требуют подключения к сети
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Разделы «Инструкции», «Моя цифровая аптечка» и «Антимошенник» полностью доступны без интернета.
          </p>
        </div>
      ) : news.length === 0 ? (
        <div className="space-y-3" data-testid="news-unavailable">
          <Notice
            kind="error"
            title="Новости недоступны"
            action={
              <Button size="md" onClick={handleRefresh} disabled={loading}>
                Попробовать снова
              </Button>
            }
          >
            {feedMessage || NEWS_UNAVAILABLE_MESSAGE}
          </Notice>
        </div>
      ) : filteredNews.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-[#0B1936] rounded-3xl border border-sky-200 dark:border-sky-800">
          <p className="font-bold text-slate-700 dark:text-slate-300">
            В выбранной категории пока нет материалов по вашему запросу.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Featured Main Story (Главная новость) */}
          {featuredNews && (
            <article
              aria-label="Главная новость"
              className="vn-spatial-card relative overflow-hidden p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0B224E] to-[#0D2E69] text-white border border-sky-400/50 shadow-xl space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-sky-400 text-slate-950 font-black text-xs uppercase tracking-wider">
                    ★ Главная новость сводки
                  </span>
                  <span className="px-3 py-1 rounded-full bg-white/15 border border-white/20 text-sky-100 font-extrabold text-xs">
                    Источник: {featuredNews.src}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-white/10 text-sky-200 font-bold text-xs">
                    Категория: {featuredNews.cat}
                  </span>
                </div>
                <span className="text-xs font-bold text-sky-200 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{featuredNews.date}</span>
                </span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-snug">
                {featuredNews.title}
              </h2>

              {featuredNews.desc && (
                <p className="text-base sm:text-lg text-sky-100/95 leading-relaxed max-w-4xl">{featuredNews.desc}</p>
              )}

              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                <a
                  href={featuredNews.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    playClickSound();
                    setNewsAction('opened');
                    setEventTriggerKey((k) => k + 1);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-white text-[#06132E] hover:bg-sky-50 font-black text-xs sm:text-sm shadow-md transition-transform active:scale-95"
                >
                  <span>Читать полный материал на {featuredNews.src}</span>
                  <ExternalLink className="w-4 h-4 text-sky-600" />
                </a>
                {onAskVinni && (
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setNewsAction('opened');
                      setEventTriggerKey((k) => k + 1);
                      onAskVinni(
                        `Винни, объясни, пожалуйста, простыми словами суть этой новости: «${featuredNews.title}» (${featuredNews.desc}). Что это значит для пенсионеров и обычных граждан?`
                      );
                    }}
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/40 text-white font-extrabold text-xs sm:text-sm transition-transform active:scale-95 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-sky-300" />
                    <span>Объяснить простыми словами с Винни</span>
                  </button>
                )}
              </div>
            </article>
          )}

          {/* Editorial Grid of Remaining News Articles */}
          {remainingNews.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                Все материалы сводки ({remainingNews.length}):
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                {remainingNews.map((item) => (
                  <article
                    key={item.id}
                    className="vn-spatial-card p-5 sm:p-6 rounded-3xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/80 hover:border-sky-500 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] text-[#06132E] dark:text-sky-200 border border-sky-200 dark:border-sky-700 font-black uppercase tracking-wider">
                            {item.src}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                            {item.cat}
                          </span>
                        </div>
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{item.date}</span>
                        </span>
                      </div>

                      <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight leading-snug">
                        {item.title}
                      </h3>

                      <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                        {item.desc}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-sky-900/50 flex flex-wrap items-center justify-between gap-2">
                      {onAskVinni ? (
                        <button
                          type="button"
                          onClick={() => {
                            playClickSound();
                            setNewsAction('opened');
                            setEventTriggerKey((k) => k + 1);
                            onAskVinni(
                              `Винни, объясни, пожалуйста, простыми словами эту новость: «${item.title}» (${item.desc}).`
                            );
                          }}
                          className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-700 dark:text-sky-300 hover:underline cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Объяснить с Винни</span>
                        </button>
                      ) : (
                        <span className="text-xs font-bold text-slate-400">
                          Официальный источник
                        </span>
                      )}
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          playClickSound();
                          setNewsAction('opened');
                          setEventTriggerKey((k) => k + 1);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-sky-800/70 text-sky-700 dark:text-sky-300 font-extrabold text-xs sm:text-sm transition-colors"
                      >
                        <span>Открыть {item.src}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
