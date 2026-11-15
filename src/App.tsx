import React, { useState, useEffect } from 'react';
import { ViewType, Instruction } from './types';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Header } from './components/Header';
import { EmergencyModal } from './components/EmergencyModal';
import { UniversalSearchModal } from './components/UniversalSearchModal';
import { VinniMiniWorldModal } from './components/VinniMiniWorldModal';
import { HomeView } from './components/views/HomeView';
import { ChatView } from './components/views/ChatView';
import { InstructionsView } from './components/views/InstructionsView';
import { ALL_INSTRUCTIONS } from './data/instructions';
import { ScamProtectionView } from './components/views/ScamProtectionView';
import { ScenariosView } from './components/views/ScenariosView';
import { SocialSupportView } from './components/views/SocialSupportView';
import { HealthDiaryView } from './components/views/HealthDiaryView';
import { NewsView } from './components/views/NewsView';
import { PhonesView } from './components/views/PhonesView';
import { SvoView } from './components/views/SvoView';
import { FavoritesView } from './components/views/FavoritesView';
import { HistoryView } from './components/views/HistoryView';
import { SettingsView } from './components/views/SettingsView';
import { AuthView } from './components/views/AuthView';
import { ProfileView } from './components/views/ProfileView';
import { ContactsView } from './components/views/ContactsView';
import { PrivacyView } from './components/views/PrivacyView';
import { FamilyCircleView } from './components/views/FamilyCircleView';
import { FeedbackCenterView } from './components/views/FeedbackCenterView';
import { VideoLibraryView } from './components/views/VideoLibraryView';
import { AdminPlatformStatusView } from './components/views/AdminPlatformStatusView';
import { canOpenVinniStudio } from './features/vinni3d/studio/studioAccess';
const VinniStudio = React.lazy(() => import('./features/vinni3d/studio/VinniStudio'));
import { VinniOnboardingTourModal } from './components/VinniOnboardingTourModal';
import { OfflineIndicator } from './components/pwa/OfflineIndicator';
import { VinniFaceIcon } from './components/VinniMascot';
import { api } from './services/api';
import { isOnboardingTourCompleted } from './utils/vnuchok10';
import type { VinniAccessoryId } from './utils/ecosystem6';
import { ArrowLeft, Home, MessageSquare, BookOpen, RefreshCw, Eye } from 'lucide-react';
import { APP_RELEASE_LABEL } from './config/release';

const VALID_VIEWS: ViewType[] = [
  'home',
  'chat',
  'instructions',
  'videos',
  'scam',
  'scenarios',
  'social',
  'health',
  'news',
  'phones',
  'svo',
  'favorites',
  'history',
  'settings',
  'auth',
  'profile',
  'contacts',
  'privacy',
  'family',
  'feedback',
  'admin_status',
  'vinni_studio',
  'not_found',
];

const READ_INSTRUCTIONS_STORAGE_KEY = 'vnuchok_read_instructions_v1';

function resolveInitialView(): ViewType {
  if (typeof window === 'undefined') return 'home';
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view') as ViewType | null;
  if (viewParam && VALID_VIEWS.includes(viewParam)) {
    return viewParam;
  }
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/index.html') return 'home';
  const cleanSegment = path.slice(1) as ViewType;
  if (VALID_VIEWS.includes(cleanSegment)) {
    return cleanSegment;
  }
  return 'not_found';
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('Application error boundary caught:', error);
    api.reportClientError(error.message, error.stack).catch(() => {});
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FDFBF7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center shadow-xl space-y-5">
            <div className="w-20 h-20 rounded-3xl bg-slate-900 text-white flex items-center justify-center mx-auto shadow-md">
              <VinniFaceIcon size={52} />
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100">
              Произошла небольшая заминка
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Не переживайте, вы ничего не сломали. Нажмите кнопку ниже, чтобы обновить страницу и вернуться на главную к Винни.
            </p>
            <button
              onClick={async () => {
                try {
                  if ('serviceWorker' in navigator) {
                    const regs = await navigator.serviceWorker.getRegistrations();
                    await Promise.all(regs.map((r) => r.unregister()));
                  }
                  if ('caches' in window) {
                    const keys = await window.caches.keys();
                    await Promise.all(keys.map((k) => window.caches.delete(k)));
                  }
                } catch {}
                window.location.href = '/';
              }}
              className="w-full py-4 px-6 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-lg flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer"
            >
              <RefreshCw className="w-5 h-5" />
              <span>Вернуться на главную</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppContent() {
  const { playClickSound, settings, updateSettings, speakText } = useSettings();
  const { user, favorites, syncProfile } = useAuth();
  const [currentView, setCurrentView] = useState<ViewType>(resolveInitialView);
  const [history, setHistory] = useState<ViewType[]>(['home']);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [universalSearchOpen, setUniversalSearchOpen] = useState(false);
  const [universalSearchInitialQuery, setUniversalSearchInitialQuery] = useState('');
  const [miniWorldOpen, setMiniWorldOpen] = useState(false);
  const [onboardingTourOpen, setOnboardingTourOpen] = useState(false);
  const [selectedInstruction, setSelectedInstruction] = useState<Instruction | null>(null);
  const [chatInitialPrompt, setChatInitialPrompt] = useState<string>('');
  const [instructionSearchQuery, setInstructionSearchQuery] = useState<string>('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [autoStartVoice, setAutoStartVoice] = useState<boolean>(false);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentView(resolveInitialView());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Persist user settings to account when logged in
  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      syncProfile({ settings }).catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, [
    user?.id,
    settings.fontSize,
    settings.theme,
    settings.contrast,
    settings.reduceMotion,
    settings.soundEnabled,
    settings.ttsEnabled,
    settings.ttsAutoRead,
    settings.ttsRate,
    settings.simplifiedMode,
    settings.holidayTheme,
    settings.vinniAutoAnimations,
    settings.vinniIntensity,
    settings.vinniExtraAnimations,
    settings.vinniBehaviorMode,
    settings.vinniSize,
    settings.vinniVisualIntensity,
    settings.vinniInteractive,
    settings.vinniAccessory,
    settings.vinniDetailMode,
  ]);

  const recordReadInstruction = (instId: string) => {
    if (!instId) return;
    try {
      const raw = localStorage.getItem(READ_INSTRUCTIONS_STORAGE_KEY);
      const current: string[] = raw ? JSON.parse(raw) : [];
      const next = [instId, ...current.filter((id) => id !== instId)].slice(0, 30);
      localStorage.setItem(READ_INSTRUCTIONS_STORAGE_KEY, JSON.stringify(next));
      if (user) {
        syncProfile({ readInstructionIds: next }).catch(() => {});
      }
    } catch {
      // ignore
    }
  };

  const navigateTo = (view: ViewType) => {
    if (view === currentView) return;
    setHistory((prev) => [...prev, view]);
    setCurrentView(view);
    try {
      const nextUrl = view === 'home' ? '/' : `/?view=${view}`;
      window.history.pushState({ view }, '', nextUrl);
    } catch {
      // ignore history errors in restricted iframes
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAuth = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setHistory((prev) => [...prev, 'auth']);
    setCurrentView('auth');
    try {
      window.history.pushState({ view: 'auth', mode }, '', `/?view=auth&mode=${mode}`);
    } catch {
      // ignore
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartVoiceVinni = () => {
    setAutoStartVoice(true);
    if (currentView !== 'chat') {
      navigateTo('chat');
    }
  };

  const handleBack = () => {
    playClickSound();
    if (history.length > 1) {
      const nextHistory = [...history];
      nextHistory.pop(); // remove current
      const prev = nextHistory[nextHistory.length - 1];
      setHistory(nextHistory);
      setCurrentView(prev);
      try {
        window.history.replaceState({ view: prev }, '', prev === 'home' ? '/' : `/?view=${prev}`);
      } catch {
        // ignore
      }
    } else {
      setCurrentView('home');
      setHistory(['home']);
      try {
        window.history.replaceState({ view: 'home' }, '', '/');
      } catch {
        // ignore
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectInstruction = (inst: Instruction | null) => {
    setSelectedInstruction(inst);
    if (inst) {
      recordReadInstruction(inst.id);
      navigateTo('instructions');
    }
  };

  const handleOpenInstructionById = (instructionId: string) => {
    const found = ALL_INSTRUCTIONS.find((item) => item.id === instructionId);
    if (found) {
      recordReadInstruction(found.id);
      setSelectedInstruction(found);
      navigateTo('instructions');
    } else {
      navigateTo('instructions');
    }
  };

  const handleAskVinni = (prompt: string) => {
    setChatInitialPrompt(prompt);
    navigateTo('chat');
  };

  const handleSearchFromHome = (query: string) => {
    setInstructionSearchQuery(query);
    setSelectedInstruction(null);
  };

  const handleSelectVinniAccessory = (accessoryId: VinniAccessoryId) => {
    playClickSound();
    updateSettings({ vinniAccessory: accessoryId });
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F4F8FD] dark:bg-[#060E20] text-slate-900 dark:text-slate-100 flex flex-col justify-between selection:bg-sky-200 selection:text-slate-900">
      <div>
        <a href="#main-content" className="vn-skip-link" onClick={(e) => { e.preventDefault(); const m = document.getElementById("main-content"); m?.focus(); m?.scrollIntoView({ block: "start" }); }}>
          Перейти к содержимому
        </a>
        <Header
          currentView={currentView}
          onNavigate={navigateTo}
          onOpenEmergency={() => setEmergencyOpen(true)}
          onOpenSearch={() => {
            setUniversalSearchInitialQuery('');
            setUniversalSearchOpen(true);
          }}
          onOpenAuth={handleOpenAuth}
          onStartVoiceVinni={handleStartVoiceVinni}
        />

        <main id="main-content" tabIndex={-1} className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-3 sm:pt-5 outline-none focus:outline-none">
          {/* Simple Interface Mode Top Control Bar */}
          {settings.simplifiedMode && (
            <div className="mb-5 p-4 sm:p-5 rounded-3xl bg-sky-50 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-700 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-sky-600 text-white flex items-center justify-center font-black shrink-0 shadow-sm">
                  <Eye className="w-6 h-6" />
                </div>
                <div>
                  <div className="font-black text-base sm:text-lg text-slate-900 dark:text-slate-100">
                    Включён режим простого интерфейса
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                    Крупные кнопки, высокая читаемость и быстрый вызов Винни
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {currentView !== 'chat' && (
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      navigateTo('chat');
                    }}
                    className="px-4 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-sm flex items-center gap-2 shadow-sm cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Позвать Винни</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    updateSettings({ simplifiedMode: false });
                  }}
                  className="px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-900 dark:text-slate-100 font-extrabold text-sm border border-slate-300 dark:border-slate-700 cursor-pointer"
                >
                  Вернуться к обычному интерфейсу
                </button>
              </div>
            </div>
          )}

          {/* Back button when not on Home */}
          {currentView !== 'home' && (
            <div className="mb-4">
              <button
                onClick={handleBack}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white dark:bg-[#0D1E40] hover:bg-sky-50 dark:hover:bg-[#132A56] border border-sky-200/80 dark:border-sky-800/60 text-slate-800 dark:text-slate-200 font-extrabold text-sm sm:text-base shadow-xs transition-all cursor-pointer"
                aria-label="Вернуться назад"
              >
                <ArrowLeft className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                <span>Назад</span>
              </button>
            </div>
          )}

          {/* Active View */}
          {currentView === 'home' && (
            <HomeView
              onNavigate={navigateTo}
              onSelectInstruction={handleSelectInstruction}
              onOpenEmergency={() => setEmergencyOpen(true)}
              onSearchQuery={handleSearchFromHome}
              onAskVinni={handleAskVinni}
              onOpenMiniWorld={() => setMiniWorldOpen(true)}
              onOpenOnboardingTour={() => setOnboardingTourOpen(true)}
              onOpenUniversalSearch={() => {
                setUniversalSearchInitialQuery('');
                setUniversalSearchOpen(true);
              }}
            />
          )}

          {currentView === 'chat' && (
            <ChatView
              initialPrompt={chatInitialPrompt}
              onClearInitialPrompt={() => setChatInitialPrompt('')}
              onOpenInstructionById={handleOpenInstructionById}
              onNavigate={(view) => {
                if ((VALID_VIEWS as string[]).includes(view)) navigateTo(view as ViewType);
              }}
              autoStartVoice={autoStartVoice}
              onClearAutoStartVoice={() => setAutoStartVoice(false)}
            />
          )}

          {currentView === 'instructions' && (
            <InstructionsView
              selectedInstruction={selectedInstruction}
              onSelectInstruction={(inst) => {
                if (inst) recordReadInstruction(inst.id);
                setSelectedInstruction(inst);
              }}
              onAskVinni={handleAskVinni}
              initialSearchQuery={instructionSearchQuery}
            />
          )}

          {currentView === 'scam' && (
            <ScamProtectionView
              onOpenEmergencyModal={() => setEmergencyOpen(true)}
              onAskVinni={handleAskVinni}
            />
          )}

          {currentView === 'scenarios' && (
            <ScenariosView
              onAskVinni={handleAskVinni}
              onNavigateToInstructions={() => navigateTo('instructions')}
            />
          )}

          {currentView === 'social' && <SocialSupportView onAskVinni={handleAskVinni} />}

          {currentView === 'health' && (
            <HealthDiaryView
              onBack={() => navigateTo('home')}
              onAskVinni={handleAskVinni}
            />
          )}

          {currentView === 'news' && <NewsView onAskVinni={handleAskVinni} />}

          {currentView === 'phones' && <PhonesView />}

          {currentView === 'svo' && <SvoView onAskVinni={handleAskVinni} />}

          {currentView === 'favorites' && (
            <FavoritesView
              onSelectInstruction={handleSelectInstruction}
              onNavigateToInstructions={() => navigateTo('instructions')}
            />
          )}

          {currentView === 'history' && <HistoryView onOpenChat={() => navigateTo('chat')} />}

          {currentView === 'settings' && <SettingsView onReturnHome={() => navigateTo('home')} />}

          {currentView === 'auth' && (
            <AuthView
              onSuccess={() => navigateTo('profile')}
              initialMode={authMode}
            />
          )}

          {currentView === 'profile' && (
            <ProfileView
              onReturnHome={() => navigateTo('home')}
              onOpenFavorites={() => navigateTo('favorites')}
              onNavigate={navigateTo}
              onOpenMiniWorld={() => setMiniWorldOpen(true)}
              onOpenAuth={handleOpenAuth}
            />
          )}

          {currentView === 'family' && (
            <FamilyCircleView
              onOpenInstructionById={handleOpenInstructionById}
              onNavigateProfile={() => {
                if (user) {
                  navigateTo('profile');
                } else {
                  handleOpenAuth('login');
                }
              }}
              onNavigate={navigateTo}
            />
          )}

          {currentView === 'videos' && (
            <VideoLibraryView
              onOpenInstructionById={handleOpenInstructionById}
              onAskVinniInChat={handleAskVinni}
            />
          )}

          {currentView === 'feedback' && (
            <FeedbackCenterView onNavigate={navigateTo} />
          )}

          {currentView === 'admin_status' && <AdminPlatformStatusView onNavigate={navigateTo} />}

          {currentView === 'vinni_studio' && (
            <React.Suspense fallback={<div className="p-6 text-slate-600">Загрузка студии…</div>}>
              <VinniStudio onNavigate={navigateTo} />
            </React.Suspense>
          )}

          {currentView === 'contacts' && <ContactsView />}

          {currentView === 'privacy' && <PrivacyView />}

          {currentView === 'not_found' && (
            <div className="my-8 p-6 sm:p-10 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-xl text-center space-y-6">
              <div className="w-20 h-20 rounded-3xl bg-slate-900 text-white flex items-center justify-center mx-auto shadow-lg">
                <VinniFaceIcon size={54} />
              </div>
              <div className="space-y-2">
                <div className="inline-block px-3.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-extrabold text-xs uppercase tracking-wider">
                  Ошибка 404 • Страница не найдена
                </div>
                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100">
                  Ой! Такой страницы по этому адресу нет
                </h1>
                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
                  Возможно, ссылка устарела или в адресе была опечатка. Не переживайте — Винни рядом! Выберите нужный раздел ниже:
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 max-w-2xl mx-auto pt-2">
                <button
                  onClick={() => navigateTo('home')}
                  className="p-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-base flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  <Home className="w-5 h-5" />
                  <span>На главную</span>
                </button>
                <button
                  onClick={() => navigateTo('chat')}
                  className="p-4 rounded-2xl bg-lime-400 hover:bg-lime-300 text-slate-950 font-extrabold text-base flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  <MessageSquare className="w-5 h-5" />
                  <span>Спросить Винни</span>
                </button>
                <button
                  onClick={() => navigateTo('instructions')}
                  className="p-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-base flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  <BookOpen className="w-5 h-5" />
                  <span>Инструкции</span>
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Emergency Modal */}
      <EmergencyModal
        isOpen={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        onOpenScamSection={() => {
          setEmergencyOpen(false);
          navigateTo('scam');
        }}
      />

      {/* Universal Smart Search Modal (Section 14) */}
      <UniversalSearchModal
        isOpen={universalSearchOpen}
        onClose={() => setUniversalSearchOpen(false)}
        initialQuery={universalSearchInitialQuery}
        onNavigate={navigateTo}
        onSelectInstruction={handleOpenInstructionById}
        onAskVinni={handleAskVinni}
        favoriteIds={favorites}
      />

      {/* Vinni Mini-World & Accessory Theme Selector Modal (Sections 10 & 11) */}
      <VinniMiniWorldModal
        isOpen={miniWorldOpen}
        onClose={() => setMiniWorldOpen(false)}
        selectedAccessory={(settings.vinniAccessory as VinniAccessoryId) || 'classic'}
        onSelectAccessory={handleSelectVinniAccessory}
        onNavigate={navigateTo}
        onSpeakText={(txt) => {
          if (settings.ttsEnabled) {
            speakText(txt);
          }
        }}
      />

      {/* Vinni Interactive Onboarding Tour & 100 Emotions Modal */}
      <VinniOnboardingTourModal
        isOpen={onboardingTourOpen}
        onClose={() => setOnboardingTourOpen(false)}
        onNavigate={navigateTo}
      />

      {/* Footer */}
      <footer className="mt-16 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 pt-10 pb-24 md:pb-10 px-4 text-center text-sm text-slate-500 space-y-4">
        <div className="flex flex-wrap items-center justify-center gap-5 sm:gap-6 font-bold text-slate-700 dark:text-slate-300">
          <button onClick={() => navigateTo('home')} className="hover:text-sky-500">
            Главная
          </button>
          <button onClick={() => navigateTo('chat')} className="hover:text-sky-500">
            Винни
          </button>
          <button onClick={() => navigateTo('videos')} className="hover:text-sky-500">
            Уроки с Винни
          </button>
          <button onClick={() => navigateTo('instructions')} className="hover:text-sky-500">
            Инструкции
          </button>
          <button onClick={() => navigateTo('scenarios')} className="hover:text-sky-500">
            Академия и сценарии
          </button>
          <button onClick={() => navigateTo('family')} className="hover:text-sky-500">
            Семейный круг
          </button>
          <button onClick={() => navigateTo('scam')} className="hover:text-sky-500">
            Антимошенник
          </button>
          <button onClick={() => navigateTo('phones')} className="hover:text-sky-500">
            Цифровая аптечка 112
          </button>
          <button onClick={() => navigateTo('health')} className="hover:text-sky-500">
            Дневник здоровья
          </button>
          <button onClick={() => navigateTo('feedback')} className="hover:text-sky-500">
            Центр предложений
          </button>
          <button onClick={() => navigateTo('admin_status')} className="hover:text-sky-500">
            Статус платформы
          </button>
          {canOpenVinniStudio(user) && (
            <button onClick={() => navigateTo('vinni_studio')} className="hover:text-sky-500" data-testid="footer-vinni-studio">
              Vinni 3D Studio
            </button>
          )}
          <button onClick={() => navigateTo('contacts')} className="hover:text-sky-500">
            Контакты
          </button>
          <button onClick={() => navigateTo('privacy')} className="hover:text-sky-500">
            Конфиденциальность
          </button>
        </div>

        <div className="text-xs text-slate-400 max-w-lg mx-auto space-y-1">
          <p>
            Внучок — всегда рядом 💙 • {APP_RELEASE_LABEL}
          </p>
          <p>
            Официальный канал в мессенджере MAX:{' '}
            <a
              href="https://max.ru/channel_vnuchokru"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-500 underline font-semibold"
            >
              max.ru/channel_vnuchokru
            </a>
          </p>
          <p className="pt-2 text-slate-400/80">
            При непосредственной угрозе жизни или имуществу немедленно звоните 112 или 102.
          </p>
        </div>
      </footer>

      {/* Offline Connectivity Banner */}
      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <SettingsProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </SettingsProvider>
    </AppErrorBoundary>
  );
}
