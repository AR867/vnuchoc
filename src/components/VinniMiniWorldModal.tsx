import React, { useState } from 'react';
import { X, Sparkles, Palette, ArrowRight, Volume2, CheckCircle2 } from 'lucide-react';
import {
  VINNI_ACCESSORY_THEMES,
  VINNI_MINI_WORLD_OBJECTS,
  type VinniAccessoryId,
  type VinniMiniWorldObject,
} from '../utils/ecosystem6';
import { VinniMascot } from './VinniMascot';
import type { ViewType } from '../types';

interface VinniMiniWorldModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedAccessory: VinniAccessoryId;
  onSelectAccessory: (accessoryId: VinniAccessoryId) => void;
  onNavigate: (view: ViewType) => void;
  onSpeakText?: (text: string) => void;
}

export const VinniMiniWorldModal: React.FC<VinniMiniWorldModalProps> = ({
  isOpen,
  onClose,
  selectedAccessory,
  onSelectAccessory,
  onNavigate,
  onSpeakText,
}) => {
  const [activeObject, setActiveObject] = useState<VinniMiniWorldObject>(
    VINNI_MINI_WORLD_OBJECTS[0]
  );

  if (!isOpen) return null;

  const currentTheme =
    VINNI_ACCESSORY_THEMES.find((t) => t.id === selectedAccessory) || VINNI_ACCESSORY_THEMES[0];

  const handleObjectClick = (obj: VinniMiniWorldObject) => {
    setActiveObject(obj);
    if (onSpeakText) {
      onSpeakText(obj.vinniReactionText);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Мини-мир Винни и оформление персонажа"
    >
      <div className="w-full max-w-5xl bg-slate-900 text-white rounded-[32px] border border-blue-500/30 shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
        {/* Header Bar */}
        <div className="px-5 sm:px-8 py-4 sm:py-5 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 border-b border-blue-500/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-xl">
              {currentTheme.floatingBadgeEmoji}
            </span>
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" />
                Интерактивное пространство • Внучок 6.0
              </div>
              <h2 className="text-lg sm:text-2xl font-extrabold text-white">
                Мини-мир Винни: Футуристическая голубая комната
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-sm font-bold transition-colors"
          >
            <X className="w-4 h-4" />
            Закрыть комнату
          </button>
        </div>

        {/* Main 3D Room Stage + Interactive Objects */}
        <div className="p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-950/90 via-slate-900 to-slate-950">
          {/* Left: Interactive 3D Futuristic Room Stage (7 cols) */}
          <div className="lg:col-span-7 relative rounded-[28px] p-5 sm:p-6 bg-gradient-to-b from-blue-900/40 via-indigo-950/50 to-slate-950/90 border border-cyan-400/25 shadow-inner overflow-hidden">
            {/* Ambient Holographic Grid & Floating Glow */}
            <div className="absolute -top-20 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-cyan-500/15 blur-3xl pointer-events-none" />
            <div className="relative z-10 flex flex-col items-center">
              {/* Active Accessory Badge */}
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/80 border border-cyan-400/30 text-xs font-bold text-cyan-200 mb-2">
                <span>Образ: {currentTheme.name}</span>
                <span>{currentTheme.floatingBadgeEmoji}</span>
              </div>

              {/* 3D Character on Floating Platform */}
              <div className="my-1">
                <VinniMascot
                  animationState={
                    activeObject.vinniMood === 'explaining'
                      ? 'speaking'
                      : activeObject.vinniMood === 'proud'
                        ? 'happy'
                        : activeObject.vinniMood
                  }
                  size="md"
                  showBubble={false}
                  showStateControls={false}
                  showStatusCard={false}
                  sectionContext="home"
                />
              </div>

              {/* Vinni's Live Speech Bubble inside Mini-World */}
              <div className="w-full mt-3 p-4 sm:p-5 rounded-2xl bg-slate-900/90 border border-blue-400/30 shadow-lg">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                    <span>{activeObject.icon}</span>
                    {activeObject.title}
                  </span>
                  {onSpeakText && (
                    <button
                      type="button"
                      onClick={() => onSpeakText(activeObject.vinniReactionText)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 text-cyan-200 text-xs font-bold border border-blue-400/30 transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Озвучить
                    </button>
                  )}
                </div>
                <p className="text-sm sm:text-base text-slate-100 leading-relaxed font-medium">
                  «{activeObject.vinniReactionText}»
                </p>
                {activeObject.actionView && activeObject.actionButtonLabel && (
                  <div className="mt-3 pt-3 border-t border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate(activeObject.actionView!);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white text-xs sm:text-sm font-extrabold shadow-md transition-all"
                    >
                      {activeObject.actionButtonLabel}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: 5 Interactive Holographic Room Objects (5 cols) */}
          <div className="lg:col-span-5 space-y-3">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                <span>🪐</span>
                Интерактивные предметы комнаты
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                Нажмите на любой голографический предмет, и Винни взаимодействует с ним и расскажет о его возможностях:
              </p>
            </div>

            <div className="space-y-2.5">
              {VINNI_MINI_WORLD_OBJECTS.map((obj) => {
                const isSelected = activeObject.id === obj.id;
                return (
                  <button
                    key={obj.id}
                    type="button"
                    onClick={() => handleObjectClick(obj)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center gap-3.5 ${
                      isSelected
                        ? 'bg-gradient-to-r from-blue-600/35 to-cyan-500/25 border-cyan-400 shadow-md'
                        : 'bg-slate-800/70 hover:bg-slate-800 border-slate-700/80'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-slate-900/90 border border-white/10 flex items-center justify-center text-2xl shrink-0">
                      {obj.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-cyan-300/90">
                        {obj.positionLabel}
                      </div>
                      <div className="text-sm sm:text-base font-extrabold text-white truncate">
                        {obj.title}
                      </div>
                      <div className="text-xs text-slate-300 truncate">{obj.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom: Vinni Visual Theme & Accessory Selector (Section 10) */}
        <div className="px-5 sm:px-8 py-5 bg-slate-950 border-t border-slate-800">
          <div className="flex items-center gap-2 mb-3">
            <Palette className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm sm:text-base font-extrabold text-white">
              Оформление и аксессуары Винни (автономные анимации работают автоматически)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {VINNI_ACCESSORY_THEMES.map((theme) => {
              const active = theme.id === selectedAccessory;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onSelectAccessory(theme.id)}
                  className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between gap-2 ${
                    active
                      ? 'bg-blue-950/80 border-cyan-400 ring-2 ring-cyan-400/30'
                      : 'bg-slate-900 hover:bg-slate-800/80 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-2xl">{theme.icon}</span>
                    {active ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-400/20 text-cyan-300 text-[10px] font-extrabold">
                        <CheckCircle2 className="w-3 h-3" />
                        Выбрано
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-400 text-[10px] font-bold">
                        {theme.badge}
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-xs sm:text-sm font-extrabold text-white">
                      {theme.name}
                    </div>
                    <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">
                      {theme.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
