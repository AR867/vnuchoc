import React from 'react';
import { MessageCircle, Smartphone, FileText, ShieldAlert, Search, GraduationCap, PenLine, Lightbulb, Users } from 'lucide-react';
import type { Scenario } from '../../services/aiApi';

export interface StartChoice {
  id: string;
  title: string;
  hint: string;
  icon: React.ReactNode;
  scenario?: Scenario;
  prefill?: string;
  placeholder: string;
  action?: 'document' | 'lessons';
}

export const START_CHOICES: StartChoice[] = [
  { id: 'any', title: 'Спросить о чём угодно', hint: 'Любой вопрос — как у знающего собеседника', icon: <MessageCircle className="h-7 w-7" aria-hidden="true" />, placeholder: 'Напишите свой вопрос простыми словами…' },
  { id: 'phone', title: 'Помочь со смартфоном', hint: 'Настройки, приложения, фото, связь', icon: <Smartphone className="h-7 w-7" aria-hidden="true" />, scenario: 'explain', prefill: 'Помоги разобраться со смартфоном: ', placeholder: 'Например: как увеличить шрифт на моём телефоне?' },
  { id: 'doc', title: 'Объяснить документ', hint: 'Письмо, квитанция, договор — по фото или файлу', icon: <FileText className="h-7 w-7" aria-hidden="true" />, scenario: 'document', placeholder: 'Что вас интересует в документе? Можно оставить пустым.', action: 'document' },
  { id: 'scam', title: 'Проверить подозрительное', hint: 'Звонок, СМС, ссылка, сообщение', icon: <ShieldAlert className="h-7 w-7" aria-hidden="true" />, scenario: 'scam_check', placeholder: 'Опишите, что вам написали или о чём просили по телефону…' },
  { id: 'find', title: 'Найти информацию', hint: 'Свежие сведения из интернета со ссылками', icon: <Search className="h-7 w-7" aria-hidden="true" />, prefill: 'Найди в интернете: ', placeholder: 'Что нужно найти?' },
  { id: 'learn', title: 'Учиться шаг за шагом', hint: 'Уроки: один шаг — одно действие', icon: <GraduationCap className="h-7 w-7" aria-hidden="true" />, action: 'lessons', placeholder: 'Выберите урок или спросите, чему хотите научиться' },
  { id: 'write', title: 'Составить текст', hint: 'Письмо, заявление, поздравление', icon: <PenLine className="h-7 w-7" aria-hidden="true" />, scenario: 'compose', prefill: 'Помоги составить текст: ', placeholder: 'Для кого и о чём нужен текст?' },
  { id: 'family', title: 'Помочь близкому', hint: 'Памятка, инструкция или план занятия для мамы, папы, бабушки', icon: <Users className="h-7 w-7" aria-hidden="true" />, scenario: 'family_helper', prefill: 'Помоги мне научить близкого человека: ', placeholder: 'Кому и чему нужно научиться? Например: маме — отправлять фото' },
  { id: 'simple', title: 'Объяснить сложное просто', hint: 'Незнакомые слова и непонятные темы', icon: <Lightbulb className="h-7 w-7" aria-hidden="true" />, scenario: 'explain', prefill: 'Объясни простыми словами: ', placeholder: 'Что нужно объяснить?' },
];

export const SCENARIO_LABEL: Record<Scenario, string> = {
  learning: 'Урок',
  scam_check: 'Проверка подозрительного',
  document: 'Разбор документа',
  family_helper: 'Помощь близкому',
  compose: 'Составление текста',
  explain: 'Объяснение',
};

export const StartScreen: React.FC<{ onPick(c: StartChoice): void; resume?: { title: string; onResume(): void } | null }> = ({ onPick, resume }) => (
  <section aria-label="С чего начать" className="space-y-4">
    {resume && (
      <button type="button" onClick={resume.onResume} className="flex min-h-[64px] w-full items-center gap-3 rounded-2xl border-2 border-emerald-700 bg-emerald-50 p-4 text-left text-lg font-extrabold text-emerald-950 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-50">
        <GraduationCap className="h-7 w-7 shrink-0" aria-hidden="true" />
        <span>Продолжить урок: {resume.title}</span>
      </button>
    )}
    <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">С чего начнём?</h2>
    <ul className="grid gap-3 sm:grid-cols-2">
      {START_CHOICES.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onPick(c)}
            className="flex min-h-[84px] w-full items-center gap-4 rounded-2xl border-2 border-sky-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-sky-500 hover:bg-sky-50 motion-reduce:transition-none dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-800 dark:bg-slate-700 dark:text-sky-200">{c.icon}</span>
            <span>
              <span className="block text-lg font-extrabold text-slate-900 dark:text-white">{c.title}</span>
              <span className="block text-base text-slate-700 dark:text-slate-300">{c.hint}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  </section>
);
