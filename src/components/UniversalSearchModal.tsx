import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  X,
  Sparkles,
  ArrowRight,
  Phone,
  ExternalLink,
  BookOpen,
  GraduationCap,
  ShieldAlert,
  Newspaper,
  Compass,
  Star,
} from 'lucide-react';
import {
  runUniversalSearch,
  type UniversalSearchCategory,
  type UniversalSearchResultItem,
} from '../utils/ecosystem6';
import type { ViewType, NewsItem, ReminderItem } from '../types';

interface UniversalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  onNavigate: (view: ViewType) => void;
  onSelectInstruction?: (instructionId: string) => void;
  onAskVinni?: (question: string) => void;
  newsItems?: NewsItem[];
  favoriteIds?: string[];
  reminders?: ReminderItem[];
}

const CATEGORY_TABS: Array<{ id: 'all' | UniversalSearchCategory; label: string }> = [
  { id: 'all', label: 'Все результаты' },
  { id: 'instructions', label: 'Инструкции' },
  { id: 'services', label: 'Сервисы' },
  { id: 'courses', label: 'Академия' },
  { id: 'contacts', label: 'Телефоны и сайты' },
  { id: 'sections', label: 'Разделы' },
  { id: 'personal', label: 'Моё избранное' },
  { id: 'news', label: 'Новости' },
];

const EXAMPLE_NATURAL_QUERIES = [
  'Как оплатить свет через телефон?',
  'Как записаться к врачу на Госуслугах?',
  'Электронная почта спам и письма',
  'Проверить подозрительную ссылку мошенников',
  'Как увеличить шрифт на экране?',
  'Скорая помощь и вызов врача 122',
];

export const UniversalSearchModal: React.FC<UniversalSearchModalProps> = ({
  isOpen,
  onClose,
  initialQuery = '',
  onNavigate,
  onSelectInstruction,
  onAskVinni,
  newsItems = [],
  favoriteIds = [],
  reminders = [],
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [activeTab, setActiveTab] = useState<'all' | UniversalSearchCategory>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      if (initialQuery) setQuery(initialQuery);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen, initialQuery]);

  const mappedNews = useMemo(
    () =>
      newsItems.map((n) => ({
        id: n.id,
        title: n.title,
        summary: n.desc,
        category: n.cat,
        date: n.date,
      })),
    [newsItems]
  );

  const allResults = useMemo(() => {
    return runUniversalSearch({
      query,
      newsItems: mappedNews,
      favoriteInstructionIds: favoriteIds,
      reminders,
    });
  }, [query, mappedNews, favoriteIds, reminders]);

  const filteredResults = useMemo(() => {
    if (activeTab === 'all') return allResults;
    return allResults.filter((r) => r.category === activeTab);
  }, [allResults, activeTab]);

  if (!isOpen) return null;

  const handleSelectResult = (item: UniversalSearchResultItem) => {
    if (item.category === 'instructions' && item.entityId && onSelectInstruction) {
      onSelectInstruction(item.entityId);
      onClose();
      return;
    }
    onNavigate(item.targetView);
    onClose();
  };

  const getCategoryIcon = (cat: UniversalSearchCategory) => {
    switch (cat) {
      case 'instructions':
        return <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'services':
        return <Compass className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
      case 'courses':
        return <GraduationCap className="w-4 h-4 text-violet-600 dark:text-violet-400" />;
      case 'contacts':
        return <ShieldAlert className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      case 'news':
        return <Newspaper className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
      case 'personal':
        return <Star className="w-4 h-4 text-amber-500" />;
      default:
        return <Sparkles className="w-4 h-4 text-blue-500" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-md p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Единый умный поиск по экосистеме Внучок"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 rounded-[28px] border border-slate-200/90 dark:border-slate-800 shadow-2xl overflow-hidden my-4 sm:my-8 animate-in fade-in zoom-in-95 duration-200">
        {/* Top Search Bar */}
        <div className="p-4 sm:p-6 bg-gradient-to-r from-blue-50/80 via-indigo-50/50 to-sky-50/80 dark:from-slate-800/90 dark:via-slate-900 dark:to-slate-800/90 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-blue-600/10 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-xs font-extrabold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              Единый умный поиск • Внучок 6.0
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-sm font-bold transition-colors"
            >
              <X className="w-4 h-4" />
              Закрыть
            </button>
          </div>

          <div className="relative flex items-center">
            <Search className="w-6 h-6 text-blue-600 dark:text-blue-400 absolute left-4 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Напишите вопрос своими словами (например: Как оплатить свет через телефон?)"
              className="w-full pl-13 pr-12 py-4 rounded-2xl bg-white dark:bg-slate-950 border-2 border-blue-500/40 focus:border-blue-600 dark:border-slate-700 dark:focus:border-blue-400 text-slate-900 dark:text-white text-base sm:text-lg font-semibold placeholder:text-slate-400 focus:outline-none shadow-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Очистить запрос"
                className="absolute right-3.5 p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Example natural language queries */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 mr-1">
              Примеры:
            </span>
            {EXAMPLE_NATURAL_QUERIES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => {
                  setQuery(example);
                  setActiveTab('all');
                }}
                className="px-3 py-1.5 rounded-xl bg-white/90 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 text-xs font-semibold transition-colors"
              >
                {example}
              </button>
            ))}
          </div>
        </div>

        {/* Category Filter Tabs */}
        {query.trim().length >= 2 && (
          <div className="px-4 sm:px-6 py-3 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-2 overflow-x-auto no-scrollbar">
            {CATEGORY_TABS.map((tab) => {
              const count =
                tab.id === 'all'
                  ? allResults.length
                  : allResults.filter((r) => r.category === tab.id).length;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-blue-400'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] font-extrabold ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Results Area */}
        <div className="p-4 sm:p-6 max-h-[62vh] overflow-y-auto space-y-3">
          {query.trim().length < 2 ? (
            <div className="py-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center mx-auto text-3xl">
                🔍
              </div>
              <div className="max-w-lg mx-auto space-y-1.5">
                <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                  Ищите инструкции, сервисы, уроки Академии, новости и телефоны в одном окне
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Можно писать простыми разговорными фразами — умный поиск поймёт смысл и покажет подходящие пошаговые руководства, курсы и проверенные номера.
                </p>
              </div>
            </div>
          ) : filteredResults.length === 0 ? (
            <div className="py-8 text-center space-y-4">
              <p className="text-base font-bold text-slate-700 dark:text-slate-300">
                По запросу «{query}» точных совпадений в этой вкладке не найдено.
              </p>
              {onAskVinni && (
                <button
                  type="button"
                  onClick={() => {
                    onAskVinni(query);
                    onClose();
                  }}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md transition-all"
                >
                  <Sparkles className="w-4 h-4" />
                  Спросить об этом ИИ-помощника Винни
                </button>
              )}
            </div>
          ) : (
            <>
              {onAskVinni && (
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/50 dark:to-indigo-950/40 border border-blue-200/80 dark:border-blue-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="text-2xl">🤖</span>
                    <div>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Хотите, чтобы Винни разобрал ваш вопрос «{query.slice(0, 60)}» по шагам?
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Винни даст персональное объяснение и прочитает ответ вслух.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onAskVinni(query);
                      onClose();
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shrink-0 shadow-sm transition-colors"
                  >
                    Спросить Винни
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredResults.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 hover:bg-blue-50/60 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-700/80 transition-all flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-xl shrink-0 shadow-xs">
                        {item.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                            {getCategoryIcon(item.category)}
                            {item.categoryLabel}
                          </span>
                          {item.badge && (
                            <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {item.title}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={() => handleSelectResult(item)}
                        className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Открыть в приложении
                        <ArrowRight className="w-4 h-4" />
                      </button>

                      <div className="flex items-center gap-2">
                        {item.phone && (
                          <a
                            href={`tel:${item.phone.replace(/\s+/g, '')}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            {item.phone}
                          </a>
                        )}
                        {item.officialUrl && (
                          <a
                            href={item.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold hover:bg-slate-300"
                          >
                            Сайт
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
