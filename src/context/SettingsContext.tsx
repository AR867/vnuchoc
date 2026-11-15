import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppSettings } from '../types';
import { buildComfortableModeSettingsPatch } from '../utils/vnuchok10';

interface SettingsContextValue {
  settings: AppSettings;
  updateSettings: (partial: Partial<AppSettings>) => void;
  toggleComfortableMode: () => void;
  playClickSound: () => void;
  speakText: (text: string) => void;
  stopSpeaking: () => void;
  isSpeaking: boolean;
}

const DEFAULT_SETTINGS: AppSettings = {
  fontSize: 'normal',
  theme: 'light',
  contrast: false,
  reduceMotion: false,
  soundEnabled: true,
  ttsEnabled: true,
  ttsAutoRead: false,
  ttsRate: 1,
  simplifiedMode: false,
  comfortableMode: false,
  holidayTheme: true,
  weatherCityId: 'moscow',
  vinniAutoAnimations: true,
  vinniIntensity: 'normal',
  vinniExtraAnimations: true,
  vinniBehaviorMode: 'active',
  vinniSize: 'normal',
  vinniVisualIntensity: 'full',
  vinniInteractive: true,
  vinni3d: true,
  vinniLite: false,
  vinniQuality: 'auto',
  vinniEffects: true,
  vinniReduceParticles: false,
  vinniReduceMovement: false,
  vinniWelcomeAnimation: true,
};

const STORAGE_KEY = 'vnuchok_app_settings_v2';

const SettingsContext = createContext<SettingsContextValue | null>(null);

let audioContext: AudioContext | null = null;

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
    } catch (e) {}
    return DEFAULT_SETTINGS;
  });

  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {}

    // Apply attributes to html root
    const root = document.documentElement;
    root.setAttribute('data-fontsize', settings.fontSize);
    root.setAttribute('data-contrast', settings.contrast ? 'high' : 'normal');
    root.setAttribute('data-anim', settings.reduceMotion ? 'off' : 'on');
    root.setAttribute('data-simplified', settings.simplifiedMode ? 'on' : 'off');
    root.setAttribute('data-comfortable', settings.comfortableMode ? 'on' : 'off');
    root.setAttribute('data-holiday', settings.holidayTheme !== false ? 'on' : 'off');

    const applyResolvedTheme = () => {
      const isDark =
        settings.theme === 'system'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
          : settings.theme === 'dark';

      root.classList.toggle('dark', isDark);
      root.setAttribute('data-theme', isDark ? 'dark' : 'light');
    };

    applyResolvedTheme();

    if (settings.theme === 'system') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = () => applyResolvedTheme();
      mql.addEventListener('change', listener);
      return () => mql.removeEventListener('change', listener);
    }
  }, [settings]);

  const updateSettings = (partial: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...partial }));
  };

  const toggleComfortableMode = () => {
    setSettings((prev) => {
      const nextEnable = !prev.comfortableMode;
      return {
        ...prev,
        ...buildComfortableModeSettingsPatch(nextEnable),
      };
    });
  };

  const playClickSound = () => {
    if (!settings.soundEnabled) return;
    try {
      audioContext = audioContext || new (window.AudioContext || (window as any).webkitAudioContext)();
      if (audioContext.state === 'suspended') {
        audioContext.resume();
      }
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(540, audioContext.currentTime);
      gain.gain.setValueAtTime(0.04, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.12);
      osc.connect(gain);
      gain.connect(audioContext.destination);
      osc.start();
      osc.stop(audioContext.currentTime + 0.13);
    } catch (e) {}
  };

  const speakText = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'ru-RU';
      utterance.rate = settings.ttsRate || 1;
      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      setIsSpeaking(false);
    }
  };

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
  };

  return (
    <SettingsContext.Provider
      value={{
        settings,
        updateSettings,
        toggleComfortableMode,
        playClickSound,
        speakText,
        stopSpeaking,
        isSpeaking,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
};
