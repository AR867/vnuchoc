import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Subtitles,
  Bookmark,
  History,
  Search,
  ExternalLink,
  CheckCircle2,
  BookOpen,
  MessageSquare,
  Sparkles,
  ShieldCheck,
  Clock,
  ChevronRight,
  HelpCircle,
  Send,
} from 'lucide-react';
import {
  VIDEO_CATEGORIES,
  VIDEO_LIBRARY_ITEMS,
  VideoCategoryId,
  VideoLessonItem,
} from '../../data/videoLibraryData';
import { VINNI_EMOTION_BY_CODE } from '../../utils/vinniEmotions100';
import { VinniMascot } from '../VinniMascot';
import { useSettings } from '../../context/SettingsContext';
import { askOnce } from '../../services/aiApi';

interface VideoLibraryViewProps {
  onOpenInstructionById: (instructionId: string) => void;
  onAskVinniInChat?: (prompt: string) => void;
}

const VIDEO_FAVORITES_KEY = 'vnuchok_video_favorites_v1';
const VIDEO_HISTORY_KEY = 'vnuchok_video_history_v1';
const VIDEO_PROGRESS_KEY = 'vnuchok_video_progress_v1';

interface VideoWatchHistoryEntry {
  videoId: string;
  title: string;
  categoryLabel: string;
  watchedAt: number;
  lastSceneIdx: number;
  completed: boolean;
}

export const VideoLibraryView: React.FC<VideoLibraryViewProps> = ({
  onOpenInstructionById,
  onAskVinniInChat,
}) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking } = useSettings();

  const [selectedCategory, setSelectedCategory] = useState<VideoCategoryId | 'all' | 'favorites' | 'history'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeVideo, setActiveVideo] = useState<VideoLessonItem>(VIDEO_LIBRARY_ITEMS[0]);

  // Player states
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.75 | 1 | 1.25>(1);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [voiceNarration, setVoiceNarration] = useState(false);
  const [practiceCompleted, setPracticeCompleted] = useState(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  // Favorites & History
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(VIDEO_FAVORITES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [watchHistory, setWatchHistory] = useState<VideoWatchHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(VIDEO_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [sceneProgressMap, setSceneProgressMap] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(VIDEO_PROGRESS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  // Vinni Video Guide («Разберёмся вместе с Винни») state
  const [vinniEmotionCode, setVinniEmotionCode] = useState<number>(78); // #78 Реакция на просмотр видео
  const [vinniGuideReply, setVinniGuideReply] = useState<string>(
    VIDEO_LIBRARY_ITEMS[0].vinniIntroSpeech
  );
  const [customQuestion, setCustomQuestion] = useState('');
  const [guideLoading, setGuideLoading] = useState(false);

  const currentVinniEmotion = VINNI_EMOTION_BY_CODE[vinniEmotionCode] || VINNI_EMOTION_BY_CODE[78];
  const currentScene = activeVideo.scenes[activeSceneIdx] || activeVideo.scenes[0];

  const recordWatchProgress = (video: VideoLessonItem, sceneIdx: number, completed = false) => {
    setSceneProgressMap((prev) => {
      const next = { ...prev, [video.id]: sceneIdx };
      try {
        localStorage.setItem(VIDEO_PROGRESS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

    setWatchHistory((prev) => {
      const entry: VideoWatchHistoryEntry = {
        videoId: video.id,
        title: video.title,
        categoryLabel: video.categoryLabel,
        watchedAt: Date.now(),
        lastSceneIdx: sceneIdx,
        completed,
      };
      const filtered = prev.filter((h) => h.videoId !== video.id);
      const next = [entry, ...filtered].slice(0, 40);
      try {
        localStorage.setItem(VIDEO_HISTORY_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Select a video lesson and restore saved scene progress if available
  const handleSelectVideo = (video: VideoLessonItem) => {
    playClickSound();
    stopSpeaking();
    setIsPlaying(false);
    setActiveVideo(video);
    const savedScene = sceneProgressMap[video.id] || 0;
    setActiveSceneIdx(savedScene < video.scenes.length ? savedScene : 0);
    setPracticeCompleted(false);
    setVinniEmotionCode(78); // Реакция на просмотр видео
    setVinniGuideReply(video.vinniIntroSpeech);
    recordWatchProgress(video, savedScene < video.scenes.length ? savedScene : 0, false);
    playerContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Playback timer advancing through the walkthrough scenes
  useEffect(() => {
    if (!isPlaying) return;
    const baseMs = 6500 / playbackSpeed;
    const timer = window.setTimeout(() => {
      if (activeSceneIdx < activeVideo.scenes.length - 1) {
        const nextIdx = activeSceneIdx + 1;
        setActiveSceneIdx(nextIdx);
        recordWatchProgress(activeVideo, nextIdx, false);
        if (voiceNarration) {
          const nextSlide = activeVideo.scenes[nextIdx];
          speakText(`${nextSlide.title}. ${nextSlide.subtitleText}`);
        }
      } else {
        // Finished watching all scenes
        setIsPlaying(false);
        setVinniEmotionCode(79); // #79 Реакция на завершение урока
        setVinniGuideReply(
          `Вы досмотрели урок «${activeVideo.title}» до конца! Хотите, я объясню его ещё проще по шагам или откроем подробную текстовую инструкцию?`
        );
        recordWatchProgress(activeVideo, activeVideo.scenes.length - 1, true);
      }
    }, baseMs);
    return () => window.clearTimeout(timer);
  }, [isPlaying, activeSceneIdx, activeVideo, playbackSpeed, voiceNarration]);

  const handleTogglePlay = () => {
    playClickSound();
    const nextPlay = !isPlaying;
    setIsPlaying(nextPlay);
    if (nextPlay) {
      setVinniEmotionCode(78);
      if (voiceNarration && currentScene) {
        speakText(`${currentScene.title}. ${currentScene.subtitleText}`);
      }
    } else {
      stopSpeaking();
    }
  };

  const handleRestartVideo = () => {
    playClickSound();
    setActiveSceneIdx(0);
    setIsPlaying(true);
    setVinniEmotionCode(78);
    recordWatchProgress(activeVideo, 0, false);
    if (voiceNarration && activeVideo.scenes[0]) {
      speakText(`${activeVideo.scenes[0].title}. ${activeVideo.scenes[0].subtitleText}`);
    }
  };

  const handleToggleFullscreen = async () => {
    playClickSound();
    if (!playerContainerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await playerContainerRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  const toggleFavoriteVideo = (videoId: string) => {
    playClickSound();
    setFavoriteIds((prev) => {
      const next = prev.includes(videoId)
        ? prev.filter((id) => id !== videoId)
        : [...prev, videoId];
      try {
        localStorage.setItem(VIDEO_FAVORITES_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // VINNI VIDEO GUIDE («Разберёмся вместе с Винни») quick buttons
  const handleVinniQuickAction = (
    actionType:
      | 'explain_simpler'
      | 'repeat'
      | 'what_next'
      | 'show_instruction'
      | 'dont_understand'
      | 'help_me'
      | 'step_by_step'
  ) => {
    playClickSound();
    if (actionType === 'show_instruction') {
      onOpenInstructionById(activeVideo.relatedInstructionId);
      return;
    }

    if (actionType === 'explain_simpler') {
      setVinniEmotionCode(24); // #24 Поддержка
      const msg = `Объясню совсем просто: ${activeVideo.vinniSimpleExplanation}`;
      setVinniGuideReply(msg);
      if (voiceNarration) speakText(msg);
      return;
    }

    if (actionType === 'repeat') {
      // Never scold for repeating (#93 Реакция на повторный вопрос)
      setVinniEmotionCode(93);
      const msg = `С большим удовольствием повторю текущий шаг (${currentScene.title}): ${currentScene.subtitleText} (${currentScene.screenHighlight}).`;
      setVinniGuideReply(msg);
      if (voiceNarration) speakText(msg);
      return;
    }

    if (actionType === 'what_next') {
      setVinniEmotionCode(32); // #32 Мотивация
      const msg = `Что делать дальше: ${activeVideo.practiceTask} А если хотите держать памятку перед глазами — нажмите кнопку «Покажи инструкцию».`;
      setVinniGuideReply(msg);
      if (voiceNarration) speakText(msg);
      return;
    }

    if (actionType === 'dont_understand') {
      setVinniEmotionCode(92); // #92 Реакция на непонимание пользователя
      const msg = `Не переживайте! Совершенно нормально, если с первого раза кажется непривычным. Главное правило этого урока: ${activeVideo.summaryPoints[0]} Мы можем пройти всё не спеша по одному шагу.`;
      setVinniGuideReply(msg);
      if (voiceNarration) speakText(msg);
      return;
    }

    if (actionType === 'help_me') {
      setVinniEmotionCode(91); // #91 Реакция на просьбу о помощи
      const msg = `Я рядом и помогу! Давайте сделаем так: сначала проверим ${activeVideo.summaryPoints[0].toLowerCase()}, а если на экране телефона появится непонятное окно — вы можете прислать мне его фотографию в разделе «Помощник».`;
      setVinniGuideReply(msg);
      if (voiceNarration) speakText(msg);
      return;
    }

    if (actionType === 'step_by_step') {
      setVinniEmotionCode(15); // #15 Сосредоточенность
      const stepsText = activeVideo.summaryPoints
        .map((pt, i) => `Шаг ${i + 1}: ${pt}`)
        .join('\n');
      const msg = `Давайте разберём весь урок по трём спокойным шагам:\n${stepsText}`;
      setVinniGuideReply(msg);
      if (voiceNarration) speakText(msg);
    }
  };

  const handleAskCustomVideoQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = customQuestion.trim();
    if (!q || guideLoading) return;
    playClickSound();
    setGuideLoading(true);
    setVinniEmotionCode(76); // #76 Реакция на вопрос

    const contextualPrompt = `Пользователь смотрит обучающий урок «${activeVideo.title}» (${activeVideo.categoryLabel}, источник: ${activeVideo.officialSourceName}). Краткое содержание урока: ${activeVideo.summaryPoints.join(' ')}. Вопрос пользователя: "${q}". Ответь очень доброжелательно, терпеливо и простыми словами для пенсионера.`;
    const res = await askOnce(contextualPrompt, { mode: 'simple' });
    setGuideLoading(false);
    setCustomQuestion('');
    setVinniEmotionCode(21); // #21 Уверенность
    // When the assistant cannot answer, say so and show the lesson's own text — clearly not as the assistant's answer.
    setVinniGuideReply(
      res.ok
        ? res.answer
        : `${res.message}\n\nПока вот пояснение из самого урока (это не ответ помощника):\n${activeVideo.vinniSimpleExplanation}\n\nПошагово: ${activeVideo.summaryPoints.join(' ')}`
    );
  };

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let base = VIDEO_LIBRARY_ITEMS;
    if (selectedCategory === 'favorites') {
      base = VIDEO_LIBRARY_ITEMS.filter((v) => favoriteIds.includes(v.id));
    } else if (selectedCategory === 'history') {
      const historyMap = new Map(watchHistory.map((h) => [h.videoId, h.watchedAt]));
      base = VIDEO_LIBRARY_ITEMS.filter((v) => historyMap.has(v.id)).sort(
        (a, b) => (historyMap.get(b.id) || 0) - (historyMap.get(a.id) || 0)
      );
    } else if (selectedCategory !== 'all') {
      base = VIDEO_LIBRARY_ITEMS.filter((v) => v.categoryId === selectedCategory);
    }

    if (!q) return base;
    return base.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.categoryLabel.toLowerCase().includes(q) ||
        v.officialSourceName.toLowerCase().includes(q)
    );
  }, [selectedCategory, searchQuery, favoriteIds, watchHistory]);

  return (
    <div className="space-y-6 animate-in fade-in pb-14">
      {/* Header Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0B224E] to-[#0D3B7A] text-white border border-sky-400/30 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-sky-200">
          <span>ВНУЧОК • УРОКИ С ВИННИ</span>
          <span>{VIDEO_LIBRARY_ITEMS.length} учебных уроков • {VIDEO_CATEGORIES.length} категорий</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight">
          Пошаговые уроки с Винни
        </h1>
        <p className="text-sm sm:text-base text-sky-100/95 max-w-3xl leading-relaxed">
          Пошаговые уроки (слайды с подписями, это не видеозаписи) по мотивам материалов Госуслуг, Социального фонда России (СФР), МФЦ «Мои Документы», мессенджера MAX, Роскачества и Банка России. Это учебные памятки «Внучка», а не официальные материалы этих организаций. Смотрите по шагам в удобном темпе и разбирайтесь вместе с Винни!
        </p>
      </div>

      {/* ===================================================================== */}
      {/* 4. VIDEO LIBRARY PLAYER + 5. VINNI VIDEO GUIDE                        */}
      {/* ===================================================================== */}
      <div
        ref={playerContainerRef}
        className={`rounded-3xl bg-white dark:bg-slate-900 border-2 border-sky-200 dark:border-slate-800 shadow-xl overflow-hidden ${
          isFullscreen ? 'fixed inset-0 z-50 overflow-y-auto p-4 sm:p-8' : ''
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left 7 Cols: Interactive Video Walkthrough Player */}
          <div className="lg:col-span-7 bg-[#06132E] text-white p-5 sm:p-7 flex flex-col justify-between space-y-5">
            {/* Top Status & Official Source Verification */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/15">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{activeVideo.officialStatusLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{activeVideo.categoryLabel}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleFavoriteVideo(activeVideo.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                    favoriteIds.includes(activeVideo.id)
                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                      : 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{favoriteIds.includes(activeVideo.id) ? 'В избранном' : 'В избранное'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white cursor-pointer"
                  title={isFullscreen ? 'Выйти из полноэкранного режима' : 'Во весь экран'}
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Visual Stage Screen */}
            <div className="relative rounded-2xl bg-gradient-to-br from-[#0A224E] via-[#0F316E] to-[#081A3A] border-2 border-sky-400/35 p-6 sm:p-8 min-h-[290px] flex flex-col justify-between shadow-inner">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs sm:text-sm font-extrabold text-sky-200">
                  Сцена {activeSceneIdx + 1} из {activeVideo.scenes.length} · {activeVideo.durationLabel}
                </span>
                <span className="text-xs font-bold text-emerald-300">
                  Скорость: {playbackSpeed}x
                </span>
              </div>

              <div className="my-4 flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
                <div className="w-20 h-20 rounded-3xl bg-sky-500/20 border-2 border-sky-300/40 flex items-center justify-center text-4xl shrink-0 shadow-lg">
                  {currentScene.visualIcon}
                </div>
                <div className="space-y-2 flex-1">
                  <h2 className="text-xl sm:text-2xl font-black text-white leading-snug">
                    {currentScene.title}
                  </h2>
                  <p className="text-sm sm:text-base text-sky-100 leading-relaxed font-medium">
                    {currentScene.subtitleText}
                  </p>
                </div>
              </div>

              {/* Subtitles Box (CC) */}
              {showSubtitles && (
                <div className="p-3.5 rounded-xl bg-black/65 border border-sky-300/30 text-center">
                  <p className="text-xs sm:text-sm font-bold text-amber-200">
                    💡 Подсказка на экране: {currentScene.screenHighlight}
                  </p>
                </div>
              )}
            </div>

            {/* Scene Stepper Dots / Progress Bar */}
            <div className="space-y-2">
              <div className="grid grid-cols-4 gap-2">
                {activeVideo.scenes.map((scene, idx) => {
                  const isCurrent = idx === activeSceneIdx;
                  const isPassed = idx < activeSceneIdx;
                  return (
                    <button
                      key={scene.stepNumber}
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setActiveSceneIdx(idx);
                        recordWatchProgress(activeVideo, idx, false);
                      }}
                      className={`py-2 px-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer truncate ${
                        isCurrent
                          ? 'bg-sky-500 text-white border-sky-300 shadow-sm'
                          : isPassed
                          ? 'bg-emerald-600/40 text-emerald-100 border-emerald-400/40'
                          : 'bg-white/10 text-sky-200 border-white/15 hover:bg-white/15'
                      }`}
                    >
                      Часть {scene.stepNumber}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Large Senior-Friendly Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="py-3 px-5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-black text-sm sm:text-base flex items-center gap-2 shadow-md transition-all cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                  <span>{isPlaying ? 'Пауза' : 'Смотреть урок'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleRestartVideo}
                  className="py-3 px-4 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Повторить</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Subtitles toggle */}
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setShowSubtitles((s) => !s);
                  }}
                  className={`py-2.5 px-3.5 rounded-xl font-bold text-xs flex items-center gap-1.5 border cursor-pointer ${
                    showSubtitles
                      ? 'bg-amber-400/20 border-amber-300 text-amber-200'
                      : 'bg-white/10 border-white/20 text-slate-300'
                  }`}
                >
                  <Subtitles className="w-4 h-4" />
                  <span>Субтитры {showSubtitles ? 'ВКЛ' : 'ВЫКЛ'}</span>
                </button>

                {/* Voice narration toggle */}
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    const next = !voiceNarration;
                    setVoiceNarration(next);
                    if (next) {
                      speakText(`${currentScene.title}. ${currentScene.subtitleText}`);
                    } else {
                      stopSpeaking();
                    }
                  }}
                  className={`py-2.5 px-3.5 rounded-xl font-bold text-xs flex items-center gap-1.5 border cursor-pointer ${
                    voiceNarration || isSpeaking
                      ? 'bg-emerald-500/25 border-emerald-300 text-emerald-200'
                      : 'bg-white/10 border-white/20 text-slate-300'
                  }`}
                >
                  {voiceNarration ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  <span>Озвучка {voiceNarration ? 'ВКЛ' : 'ВЫКЛ'}</span>
                </button>

                {/* Playback speed cycle */}
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setPlaybackSpeed((s) => (s === 1 ? 0.75 : s === 0.75 ? 1.25 : 1));
                  }}
                  className="py-2.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs cursor-pointer"
                >
                  Темп: {playbackSpeed === 0.75 ? 'Медленно (0.75x)' : playbackSpeed === 1 ? 'Обычный (1x)' : 'Быстро (1.25x)'}
                </button>
              </div>
            </div>

            {/* Official Source & Linked Instruction Footer */}
            <div className="pt-3 border-t border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-sky-200">
              <div>
                <div className="font-bold text-white">{activeVideo.officialSourceName}</div>
                <div className="text-sky-300/80 mt-0.5">
                  Уроки подготовлены «Внучком» и не заменяют правила организации: откройте её сайт, чтобы сверить шаги с первоисточником.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={activeVideo.officialPortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-4 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>Сайт организации</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    onOpenInstructionById(activeVideo.relatedInstructionId);
                  }}
                  className="py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Текстовая инструкция</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: 5. VINNI VIDEO GUIDE — «Разберёмся вместе с Винни» */}
          <div className="lg:col-span-5 p-5 sm:p-7 bg-sky-50/70 dark:bg-slate-900 flex flex-col justify-between space-y-4 border-t lg:border-t-0 lg:border-l border-sky-100 dark:border-slate-800">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-20 h-20 rounded-2xl bg-[#06132E] border border-sky-400/40 flex items-center justify-center shrink-0 overflow-hidden">
                  <VinniMascot
                    size="sm"
                    animationState={currentVinniEmotion.baseState}
                    showMiniWorld={false}
                    showStatusCard={false}
                  />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-sky-700 dark:text-sky-400">
                    Разберёмся вместе с Винни · Эмоция #{currentVinniEmotion.code} ({currentVinniEmotion.nameRu})
                  </div>
                  <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white leading-snug">
                    Помощник по уроку 💙
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Нажмите на любую кнопку ниже — я спокойно объясню материал простыми словами без спешки.
                  </p>
                </div>
              </div>

              {/* Vinni Explanation Bubble */}
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border-2 border-sky-200 dark:border-slate-700 shadow-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-sky-700 dark:text-sky-300">
                    {currentVinniEmotion.particleSymbol} Ответ Винни:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      speakText(vinniGuideReply);
                    }}
                    className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Прочитать вслух</span>
                  </button>
                </div>
                <p className="text-sm sm:text-base text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed font-medium">
                  {guideLoading ? 'Винни бережно подбирает простое объяснение...' : vinniGuideReply}
                </p>
              </div>

              {/* 7 Mandatory Quick Action Buttons */}
              <div className="space-y-1.5">
                <span className="text-xs font-extrabold text-slate-500 dark:text-slate-400 block">
                  Быстрые подсказки Винни по этому уроку:
                </span>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'explain_simpler', label: 'Объясни проще' },
                    { id: 'repeat', label: 'Повтори' },
                    { id: 'step_by_step', label: 'Давай по шагам' },
                    { id: 'dont_understand', label: 'Я не понимаю' },
                    { id: 'help_me', label: 'Помоги мне' },
                    { id: 'what_next', label: 'Что мне делать дальше?' },
                    { id: 'show_instruction', label: 'Покажи инструкцию' },
                  ].map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleVinniQuickAction(btn.id as any)}
                      className="py-2 px-3.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-200 dark:border-slate-700 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Question about the Video */}
              <form onSubmit={handleAskCustomVideoQuestion} className="flex gap-2">
                <input
                  type="text"
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder="Задайте свой вопрос по этому уроку..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={guideLoading || !customQuestion.trim()}
                  className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-extrabold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>Спросить</span>
                </button>
              </form>
            </div>

            {/* Practice Completion & Celebration */}
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-3">
              <div className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200">
                <span className="font-black block">Практика:</span>
                {activeVideo.practiceTask}
              </div>
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setPracticeCompleted(true);
                  setVinniEmotionCode(34); // #34 Радость за пользователя
                  setVinniGuideReply(
                    `Поздравляю вас от всей души! 🎉 Вы разобрали урок «${activeVideo.title}» и выполнили практическое задание! Я горжусь вами!`
                  );
                }}
                className={`py-2.5 px-4 rounded-xl font-black text-xs sm:text-sm shrink-0 transition-all cursor-pointer ${
                  practiceCompleted
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-800 border border-emerald-400 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100'
                }`}
              >
                {practiceCompleted ? '✅ Выполнено!' : 'Я выполнил!'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* FILTER & SEARCH BAR FOR 42 VIDEO LESSONS                              */}
      {/* ===================================================================== */}
      <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск урока (например: пенсия, запись к врачу, Wi-Fi, MAX, СМС)..."
              className="w-full pl-11 pr-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm sm:text-base font-medium text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setSelectedCategory('favorites');
              }}
              className={`py-3 px-4 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center gap-1.5 border cursor-pointer whitespace-nowrap ${
                selectedCategory === 'favorites'
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Bookmark className="w-4 h-4" />
              <span>Избранное ({favoriteIds.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setSelectedCategory('history');
              }}
              className={`py-3 px-4 rounded-2xl text-xs sm:text-sm font-extrabold flex items-center gap-1.5 border cursor-pointer whitespace-nowrap ${
                selectedCategory === 'history'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <History className="w-4 h-4" />
              <span>История ({watchHistory.length})</span>
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              playClickSound();
              setSelectedCategory('all');
            }}
            className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-slate-900 dark:bg-sky-500 text-white dark:text-slate-950 border-slate-900 dark:border-sky-400'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
            }`}
          >
            Все категории ({VIDEO_LIBRARY_ITEMS.length})
          </button>
          {VIDEO_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSelectedCategory(cat.id);
                }}
                className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-sky-600 text-white border-sky-500'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-300'
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Video Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredVideos.map((video) => {
          const isSelected = video.id === activeVideo.id;
          const isFav = favoriteIds.includes(video.id);
          const savedStep = sceneProgressMap[video.id];
          return (
            <div
              key={video.id}
              className={`p-5 rounded-3xl bg-white dark:bg-slate-900 border-2 flex flex-col justify-between gap-4 transition-all ${
                isSelected
                  ? 'border-sky-500 shadow-lg'
                  : 'border-slate-200 dark:border-slate-800 hover:border-sky-300'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-bold text-sky-700 dark:text-sky-400">
                    {video.categoryLabel}
                  </span>
                  <span>
                    {video.durationLabel} · {video.publishedDate}
                  </span>
                </div>

                <h3 className="text-lg font-black text-slate-900 dark:text-white leading-snug">
                  {video.title}
                </h3>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {video.description}
                </p>

                <div className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                  Источник: <strong className="text-slate-700 dark:text-slate-200">{video.officialSourceName}</strong>
                </div>

                {typeof savedStep === 'number' && savedStep > 0 && (
                  <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Просмотрено: шаг {savedStep + 1} из {video.scenes.length}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleSelectVideo(video)}
                  className="flex-1 py-3 px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>{savedStep ? 'Продолжить просмотр' : 'Смотреть с Винни'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    onOpenInstructionById(video.relatedInstructionId);
                  }}
                  className="py-3 px-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-bold text-xs cursor-pointer"
                  title="Открыть связанную пошаговую инструкцию"
                >
                  <BookOpen className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavoriteVideo(video.id)}
                  className={`py-3 px-3.5 rounded-2xl border font-bold text-xs cursor-pointer ${
                    isFav
                      ? 'bg-amber-100 border-amber-300 text-amber-800'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                  title="Сохранить в избранное"
                >
                  <Bookmark className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
