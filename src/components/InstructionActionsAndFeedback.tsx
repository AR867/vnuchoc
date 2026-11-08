import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Share2,
  Printer,
  ThumbsUp,
  ThumbsDown,
  MessageSquarePlus,
  Check,
  Send,
} from 'lucide-react';
import { Instruction } from '../types';
import { useSettings } from '../context/SettingsContext';
import { api } from '../services/api';

interface InstructionToolbarProps {
  instruction: Instruction;
}

export const InstructionFamilyAndVoiceBar: React.FC<InstructionToolbarProps> = ({ instruction }) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking, settings, updateSettings } = useSettings();
  const [sharedCopied, setSharedCopied] = useState(false);

  const handleReadAloud = () => {
    playClickSound();
    if (isSpeaking) {
      stopSpeaking();
      return;
    }
    const stepsText = instruction.steps
      .map((s, idx) =>
        typeof s === 'string'
          ? `Шаг ${idx + 1}: ${s}.`
          : `Шаг ${idx + 1}. ${s.title}. ${s.description}${s.screenVisual ? ` Что вы увидите на экране: ${s.screenVisual}` : ''}`
      )
      .join(' ');
    const fullText = `${instruction.title}. ${instruction.description}. Пошаговый порядок действий: ${stepsText}`;
    speakText(fullText);
  };

  const handleFamilyShare = async () => {
    playClickSound();
    const stepsFormatted = instruction.steps
      .map((s, idx) =>
        typeof s === 'string' ? `${idx + 1}. ${s}` : `${idx + 1}. ${s.title}: ${s.description}`
      )
      .join('\n');
    const shareText = `💙 Памятка от сервиса «Внучок — всегда рядом»:\n📌 ${instruction.title}\n\n${instruction.description}\n\nПошаговая инструкция:\n${stepsFormatted}\n\n⚠️ Важно: ${instruction.commonMistakes}`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Внучок: ${instruction.title}`,
          text: shareText,
          url: window.location.origin,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user cancels or share fails
      }
    }

    try {
      await navigator.clipboard.writeText(shareText);
      setSharedCopied(true);
      setTimeout(() => setSharedCopied(false), 3000);
    } catch {}
  };

  const handlePrint = () => {
    playClickSound();
    window.print();
  };

  return (
    <div className="p-4 rounded-2xl bg-sky-50/80 dark:bg-slate-800/80 border border-sky-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 print:hidden">
      {/* Voice Read Aloud + Speed */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleReadAloud}
          className={`px-4 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-2xs transition-all cursor-pointer ${
            isSpeaking
              ? 'bg-amber-500 text-white'
              : 'bg-sky-500 hover:bg-sky-600 text-white'
          }`}
        >
          {isSpeaking ? (
            <>
              <VolumeX className="w-4 h-4" />
              <span>Остановить озвучку</span>
            </>
          ) : (
            <>
              <Volume2 className="w-4 h-4" />
              <span>Озвучить инструкцию вслух</span>
            </>
          )}
        </button>

        <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-2 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
          {[0.8, 1.0, 1.25].map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => {
                playClickSound();
                updateSettings({ ttsRate: rate });
              }}
              className={`px-2 py-1 rounded-lg font-extrabold cursor-pointer ${
                settings.ttsRate === rate
                  ? 'bg-lime-400 text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {rate}x
            </button>
          ))}
        </div>
      </div>

      {/* Family Share & Print */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleFamilyShare}
          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm flex items-center gap-2 shadow-2xs transition-all cursor-pointer"
        >
          {sharedCopied ? (
            <>
              <Check className="w-4 h-4" />
              <span>Памятка скопирована для отправки!</span>
            </>
          ) : (
            <>
              <Share2 className="w-4 h-4" />
              <span>👨‍👩‍👧 Отправить родственнику</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handlePrint}
          className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer"
          title="Распечатать памятку крупным шрифтом"
        >
          <Printer className="w-4 h-4 text-slate-500" />
          <span>Распечатать</span>
        </button>
      </div>
    </div>
  );
};

export const InstructionFeedbackCard: React.FC<InstructionToolbarProps> = ({ instruction }) => {
  const { playClickSound } = useSettings();
  const [voted, setVoted] = useState<'yes' | 'no' | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleVote = async (helpful: boolean) => {
    playClickSound();
    setVoted(helpful ? 'yes' : 'no');
    if (!helpful) {
      setShowForm(true);
    }
    await api.submitFeedback({
      targetType: 'instruction',
      targetId: instruction.id,
      targetTitle: instruction.title,
      helpful,
      category: 'helpful',
    });
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    playClickSound();
    await api.submitFeedback({
      targetType: 'instruction',
      targetId: instruction.id,
      targetTitle: instruction.title,
      helpful: voted === 'yes',
      category: 'error_report',
      comment: comment.trim(),
    });
    setSubmitted(true);
    setComment('');
  };

  return (
    <div className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3 print:hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-base text-slate-900 dark:text-slate-100">
            Была ли эта инструкция понятной и полезной?
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ваш отзыв помогает нам делать подсказки ещё проще и удобнее.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleVote(true)}
            className={`px-4 py-2 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-1.5 border transition-all cursor-pointer ${
              voted === 'yes'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
            }`}
          >
            <ThumbsUp className="w-4 h-4" />
            <span>Да, всё понятно</span>
          </button>

          <button
            type="button"
            onClick={() => handleVote(false)}
            className={`px-4 py-2 rounded-xl font-extrabold text-xs sm:text-sm flex items-center gap-1.5 border transition-all cursor-pointer ${
              voted === 'no'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-amber-400'
            }`}
          >
            <ThumbsDown className="w-4 h-4" />
            <span>Было сложно</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playClickSound();
              setShowForm(!showForm);
            }}
            className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
          >
            Заметили неточность?
          </button>
        </div>
      </div>

      {voted === 'yes' && !showForm && (
        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
          Спасибо за добрую оценку! Рады, что инструкция помогла 💙
        </p>
      )}

      {showForm && !submitted && (
        <form onSubmit={handleCommentSubmit} className="pt-2 space-y-2">
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Напишите, какой шаг вызвал затруднение или какую тему стоит добавить..."
            rows={2}
            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            disabled={!comment.trim()}
            className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-40 text-white font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Отправить замечание</span>
          </button>
        </form>
      )}

      {submitted && (
        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
          Спасибо! Ваше сообщение сохранено и поможет улучшить инструкцию 💙
        </p>
      )}
    </div>
  );
};

export const ProposeTopicBanner: React.FC = () => {
  const { playClickSound } = useSettings();
  const [open, setOpen] = useState(false);
  const [topicText, setTopicText] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicText.trim()) return;
    playClickSound();
    await api.submitFeedback({
      targetType: 'general',
      targetId: 'catalog_proposal',
      category: 'new_topic',
      comment: topicText.trim(),
    });
    setSent(true);
    setTopicText('');
  };

  return (
    <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center flex-shrink-0">
            <MessageSquarePlus className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">
              Не нашли нужную инструкцию или заметили ошибку?
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Предложите новую тему — мы подготовим подробный разбор по шагам.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playClickSound();
            setOpen(!open);
            setSent(false);
          }}
          className="px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-xs sm:text-sm transition-colors w-fit cursor-pointer"
        >
          {open ? 'Скрыть форму' : 'Предложить тему / Сообщить об ошибке'}
        </button>
      </div>

      {open && !sent && (
        <form onSubmit={handleSubmit} className="pt-2 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={topicText}
            onChange={(e) => setTopicText(e.target.value)}
            placeholder="Например: Как записаться в МФЦ или как очистить память в WhatsApp..."
            className="flex-1 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-sky-500"
          />
          <button
            type="submit"
            disabled={!topicText.trim()}
            className="px-5 py-3 rounded-xl bg-lime-400 hover:bg-lime-500 disabled:opacity-40 text-slate-950 font-black text-sm cursor-pointer"
          >
            Отправить предложение
          </button>
        </form>
      )}

      {sent && (
        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
          Спасибо! Ваше предложение передано команде «Внучка» 💙
        </p>
      )}
    </div>
  );
};
