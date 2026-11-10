import React from 'react';
import { HeartHandshake, ExternalLink, ShieldCheck, AlertCircle, PhoneCall, MessageSquare } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';
import { AnimatedHeartIcon } from '../AnimatedSectionIcons';

interface SvoViewProps {
  onAskVinni: (prompt: string) => void;
}

export const SvoView: React.FC<SvoViewProps> = ({ onAskVinni }) => {
  const { playClickSound } = useSettings();

  return (
    <div className="space-y-6 animate-in fade-in pb-12">
      <div className="flex items-start sm:items-center gap-4 p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center flex-shrink-0">
          <AnimatedHeartIcon size={50} />
        </div>
        <div>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
            Помощь участникам СВО и их семьям
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 mt-1">
            Справочная информация о государственных мерах поддержки, документах и выплатах. Условия меняются — сверяйтесь с официальными порталами.
          </p>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs sm:text-sm text-amber-950 dark:text-amber-200 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5 text-amber-600" />
        <span>
          ⚠️ Точные размеры региональных выплат, льготы и порядок оформления периодически дополняются.
          Всегда сверяйтесь с официальными порталами фонда «Защитники Отечества» (fzo.gov.ru) и Социального фонда России (sfr.gov.ru).
        </span>
      </div>

      <div className="space-y-4">
        {/* Foundation Card */}
        <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          <div className="flex items-center gap-2.5 text-teal-600 dark:text-teal-400 font-extrabold text-sm uppercase tracking-wider">
            <ShieldCheck className="w-5 h-5" /> Главное государственное окно поддержки
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
            Государственный фонд «Защитники Отечества»
          </h2>
          <p className="text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
            Создан для персонального сопровождения ветеранов специальной военной операции и членов семей погибших бойцов.
            Помогает с медицинской реабилитацией, получением технических средств реабилитации, лекарств, санаторно-курортного лечения, психологической и юридической помощью, а также в переобучении и трудоустройстве.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <a
              href="https://fzo.gov.ru"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl text-sm transition-colors"
            >
              <span>Официальный сайт fzo.gov.ru</span>
              <ExternalLink className="w-4 h-4" />
            </a>
            <a
              href="tel:88001000001"
              onClick={playClickSound}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-slate-200 font-bold rounded-xl text-sm transition-colors"
            >
              <PhoneCall className="w-4 h-4 text-teal-600" />
              <span>Единый телефон: 8 800 100 00 01</span>
            </a>
          </div>
          <div className="text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
            Источник: fzo.gov.ru • Проверено: 16.10.2026
          </div>
        </div>

        {/* Categories of assistance */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
              🩺 Медицинская реабилитация
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Лечение по полису ОМС оказывается бесплатно. Для ветеранов боевых действий предусмотрена внеочередная медицинская помощь в военных госпиталях и гражданских учреждениях.
            </p>
          </div>

          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
              ⚖️ Бесплатная юридическая помощь
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Консультации юристов, составление заявлений и защита интересов в суде по вопросам выплат, кредитных каникул и льгот проводятся бесплатно через филиалы фонда «Защитники Отечества».
            </p>
          </div>

          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
              📄 Справка участника СВО на Госуслугах
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Справку об участии в специальной военной операции можно оформить в электронном виде на портале Госуслуг как самому военнослужащему, так и членам его семьи (супруге, родителям).
            </p>
          </div>

          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
            <h3 className="font-extrabold text-lg text-slate-900 dark:text-slate-100 flex items-center gap-2">
              💰 Выплаты и пенсионный стаж
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Период участия в СВО засчитывается в страховой пенсионный стаж в двойном размере, также начисляются повышенные пенсионные коэффициенты.
            </p>
          </div>
        </div>

        {/* Ask Vinni CTA */}
        <button
          onClick={() => {
            playClickSound();
            onAskVinni(
              'Расскажи простыми словами, какие меры поддержки и льготы положены участникам СВО и их семьям?'
            );
          }}
          className="w-full p-5 rounded-3xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-lg sm:text-xl flex items-center justify-center gap-3 shadow-lg transition-transform active:scale-95 cursor-pointer"
        >
          <MessageSquare className="w-6 h-6 text-slate-950" />
          <span>Написать Винни — спросить о мерах поддержки СВО</span>
        </button>
      </div>
    </div>
  );
};
