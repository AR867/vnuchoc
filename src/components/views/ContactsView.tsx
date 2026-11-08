import React from 'react';
import { ExternalLink, MessageCircle, Mail, Heart, ShieldCheck } from 'lucide-react';
import { VinniFaceIcon } from '../VinniMascot';

export const ContactsView: React.FC = () => {
  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in fade-in pb-12">
      <div>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
          Контакты и канал «Внучок»
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-400 mt-1">
          Мы всегда на связи и рады помочь вам и вашим близким.
        </p>
      </div>

      <div className="p-6 sm:p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm space-y-6">
        {/* Official MAX Channel */}
        <div className="p-5 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-3">
          <div className="flex items-center gap-2 text-sky-800 dark:text-sky-300 font-extrabold text-xs uppercase tracking-wider">
            <MessageCircle className="w-4 h-4 text-sky-500" /> Официальный канал мессенджера MAX
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-slate-100">
            Канал «Внучок» в MAX
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Читайте короткие полезные советы по безопасности, разборы новых схем мошенников и пошаговые подсказки к обновлениям Госуслуг прямо в вашем мессенджере.
          </p>
          <a
            href="https://max.ru/channel_vnuchokru"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-sm shadow transition-transform active:scale-95"
          >
            <span>Перейти в канал @channel_vnuchokru</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        {/* Mission statement */}
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <VinniFaceIcon size={36} />
            <div>
              <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100">
                О проекте «Внучок»
              </h3>
              <p className="text-xs text-slate-500">Слоган: «Внучок — всегда рядом 💙»</p>
            </div>
          </div>
          <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
            «Внучок» создан с заботой о людях старшего поколения, родителях, бабушках и дедушках, которым трудно ориентироваться в бесконечных интерфейсах смартфонов, Госуслуг и банков. Мы говорим на простом и уважительном русском языке, без стыда и лишней спешки.
          </p>
        </div>

        {/* Support email */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-sm text-slate-900 dark:text-slate-100 block">
                Электронная почта поддержки
              </span>
              <span className="text-xs text-slate-500">pomosch@vnuchok.ru</span>
            </div>
          </div>
          <a
            href="mailto:pomosch@vnuchok.ru"
            className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-800 dark:text-slate-200 text-xs font-bold"
          >
            Написать
          </a>
        </div>
      </div>
    </div>
  );
};
