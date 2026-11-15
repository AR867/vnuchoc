/**
 * Home · first screen. One calm picture: a greeting, the 3D Vinnie, one big «Спросить Винни» button and
 * three more big ways in. Everything is in rem (follows the text-size setting) and reachable in 1–2 taps.
 */
import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, MessageSquare, Phone, Users, Siren, Accessibility, Sparkles, Smile, Globe2 } from 'lucide-react';
import { Vinnie3D } from '../../vinnie3d/Vinnie3D';
import { pointVinniAt } from '../../features/vinni3d/pointAt.ts';
import { VinniMascot } from '../VinniMascot';
import { Button, Card, Notice } from '../ui';
import type { ViewType } from '../../types';

export interface HomeHeroProps {
  userName?: string | null;
  /** a supporting line from Vinnie (rotates on tap) */
  supportText: string;
  /** play Vinnie's greeting on arrival (first visit / first visit this session) */
  playGreeting: boolean;
  onAsk: () => void;
  onNavigate: (view: ViewType) => void;
  onClickSound?: () => void;
  /** extra action when Vinnie is tapped (e.g. a new supporting phrase) */
  onActivateExtra?: () => void;
}

const GREETED_KEY = 'vnuchok_vinnie_greeted_user_v1';

const greetingWord = (hour: number): string => (hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер');

function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1024px)').matches : false));
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

export const HomeHero: React.FC<HomeHeroProps> = ({ userName, supportText, playGreeting, onAsk, onNavigate, onClickSound, onActivateExtra }) => {
  const wide = useWideScreen();
  const [hintOpen, setHintOpen] = useState(false);
  const askRef = useRef<HTMLDivElement>(null);
  const [reaction, setReaction] = useState<{ type: 'greeting'; nonce: number } | null>(playGreeting ? { type: 'greeting', nonce: 1 } : null);

  // Vinnie greets a person once per browser session, when they appear on the home screen signed in
  // (right after signing in, or on returning later in the same session after a reload).
  useEffect(() => {
    if (!userName) return;
    try {
      if (sessionStorage.getItem(GREETED_KEY) === userName) return;
      sessionStorage.setItem(GREETED_KEY, userName);
    } catch {
      /* private mode: greet anyway */
    }
    setReaction((r) => ({ type: 'greeting', nonce: (r?.nonce ?? 0) + 1 }));
  }, [userName]);

  const go = (view: ViewType) => {
    onClickSound?.();
    onNavigate(view);
  };
  const hello = greetingWord(new Date().getHours());

  return (
    <section
      aria-labelledby="home-hero-title"
      className="rounded-[2rem] border border-sky-100 bg-gradient-to-b from-sky-50 via-white to-white p-5 shadow-[0_18px_44px_-24px_rgba(3,105,161,0.4)] dark:border-slate-700 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 sm:p-8"
    >
      <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-10">
        {/* Vinnie first on a phone (he is the first thing you see), on the right on a wide screen */}
        <div className="order-1 flex flex-col items-center gap-3 lg:order-2">
          <Vinnie3D
            height={wide ? 360 : 260}
            reaction={reaction}
            listenToBus
            onActivate={() => {
              // opening the hint: Vinnie also points at the big «Спросить Винни» button
              if (!hintOpen) requestAnimationFrame(() => pointVinniAt(askRef.current));
              setHintOpen((v) => !v);
              onActivateExtra?.();
            }}
            activateLabel="Винни: нажмите, чтобы получить подсказку"
            fallback={<VinniMascot size="hero" sectionContext="home" emotion="happy" showBubble={false} showMiniWorld={false} showStatusCard={false} />}
          />
        </div>

        <div className="order-2 space-y-5 lg:order-1">
          <div className="space-y-2">
            <h1 id="home-hero-title" className="text-3xl font-black leading-tight tracking-tight text-slate-900 dark:text-white sm:text-5xl">
              {hello}
              {userName ? `, ${userName}` : ''}!
            </h1>
            <p className="text-xl font-bold text-sky-900 dark:text-sky-100 sm:text-2xl">Я Винни, ваш помощник. Чем могу помочь?</p>
            <p className="text-base leading-relaxed text-slate-700 dark:text-slate-200">{supportText}</p>
          </div>

          <div ref={askRef}>
            <Button size="lg" fullWidth icon={<MessageSquare className="h-7 w-7" />} onClick={() => { onClickSound?.(); onAsk(); }}>
              Спросить Винни
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Button variant="secondary" size="md" icon={<BookOpen className="h-6 w-6 text-sky-700 dark:text-sky-300" />} onClick={() => go('instructions')}>
              Инструкции
            </Button>
            <Button variant="secondary" size="md" icon={<Phone className="h-6 w-6 text-sky-700 dark:text-sky-300" />} onClick={() => go('phones')}>
              Полезные телефоны
            </Button>
            <Button variant="secondary" size="md" icon={<Users className="h-6 w-6 text-sky-700 dark:text-sky-300" />} onClick={() => go('family')}>
              Семья
            </Button>
          </div>

          {hintOpen && (
            <Notice
              kind="info"
              title="Как со мной разговаривать"
              action={
                <Button size="md" onClick={() => { setHintOpen(false); onClickSound?.(); onAsk(); }}>
                  Открыть помощника
                </Button>
              }
            >
              Нажмите большую синюю кнопку «Спросить Винни» и напишите вопрос своими словами. Можно и говорить голосом, если телефон это позволяет.
            </Notice>
          )}
        </div>
      </div>
    </section>
  );
};

export const HomeAccountCard: React.FC<{ userName?: string | null; onNavigate: (view: ViewType) => void; tip: string }> = ({ userName, onNavigate, tip }) => (
  <div className="grid gap-4 md:grid-cols-2">
    <Card as="section" aria-labelledby="home-account-title">
      <h2 id="home-account-title" className="text-xl font-extrabold text-slate-900 dark:text-white">
        Ваш аккаунт
      </h2>
      {userName ? (
        <>
          <p className="mt-2 text-base leading-relaxed text-slate-700 dark:text-slate-200">
            Вы вошли как <strong>{userName}</strong>. История бесед и настройки сохраняются.
          </p>
          <div className="mt-4">
            <Button variant="secondary" size="md" onClick={() => onNavigate('profile')}>
              Мой кабинет
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-base leading-relaxed text-slate-700 dark:text-slate-200">
            Вы пока не вошли. Войдите, чтобы сохранять историю бесед и подключить родных. Без входа тоже можно спрашивать Винни.
          </p>
          <div className="mt-4">
            <Button size="md" onClick={() => onNavigate('auth')}>
              Войти или зарегистрироваться
            </Button>
          </div>
        </>
      )}
    </Card>
    <Card as="section" tone="soft" aria-labelledby="home-tip-title">
      <h2 id="home-tip-title" className="text-xl font-extrabold text-slate-900 dark:text-white">
        Совет дня
      </h2>
      <p className="mt-2 text-base leading-relaxed text-slate-800 dark:text-slate-100">{tip}</p>
    </Card>
  </div>
);

/** The helpers that used to hide in the old hero's small pills — kept, now as big, readable buttons. */
export const HomeToolsRow: React.FC<{
  comfortableMode: boolean;
  onToggleComfortable: () => void;
  onOpenEmergency: () => void;
  onOpenTour?: () => void;
  onOpenEmotions?: () => void;
  onOpenMiniWorld?: () => void;
  onClickSound?: () => void;
}> = ({ comfortableMode, onToggleComfortable, onOpenEmergency, onOpenTour, onOpenEmotions, onOpenMiniWorld, onClickSound }) => {
  const wrap = (fn: () => void) => () => {
    onClickSound?.();
    fn();
  };
  return (
    <section aria-labelledby="home-tools-title" className="space-y-3">
      <h2 id="home-tools-title" className="text-xl font-extrabold text-slate-900 dark:text-white">
        Удобства и помощь
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Button variant="danger" size="md" icon={<Siren className="h-6 w-6" />} onClick={wrap(onOpenEmergency)}>
          Экстренные номера
        </Button>
        <Button
          variant="secondary"
          size="md"
          aria-pressed={comfortableMode}
          icon={<Accessibility className="h-6 w-6 text-sky-700 dark:text-sky-300" />}
          onClick={wrap(onToggleComfortable)}
        >
          {comfortableMode ? 'Режим «Мне удобно»: включён' : 'Мне удобно: крупно и просто'}
        </Button>
        {onOpenTour && (
          <Button variant="secondary" size="md" icon={<Sparkles className="h-6 w-6 text-sky-700 dark:text-sky-300" />} onClick={wrap(onOpenTour)}>
            Знакомство с Винни
          </Button>
        )}
        {onOpenEmotions && (
          <Button variant="secondary" size="md" icon={<Smile className="h-6 w-6 text-sky-700 dark:text-sky-300" />} onClick={wrap(onOpenEmotions)}>
            Эмоции Винни
          </Button>
        )}
        {onOpenMiniWorld && (
          <Button variant="secondary" size="md" icon={<Globe2 className="h-6 w-6 text-sky-700 dark:text-sky-300" />} onClick={wrap(onOpenMiniWorld)}>
            Мини-мир Винни
          </Button>
        )}
      </div>
    </section>
  );
};
