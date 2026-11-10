import React from 'react';
import { ShieldCheck, Smartphone, Trash2, HeartPulse } from 'lucide-react';

export const PrivacyView: React.FC = () => {
  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-in fade-in pb-12">
      <div>
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300 text-xs font-extrabold mb-2">
          Официальная политика для Google Play и Apple App Store (ru.vnuchok.app)
        </div>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
          Политика конфиденциальности и защита данных
        </h1>
        <p className="text-base text-slate-600 dark:text-slate-400 mt-1">
          Как сервис «Внучок» бережно защищает ваши данные на сайте, Android и iPhone/iPad.
        </p>
      </div>

      <div className="p-6 sm:p-8 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm space-y-6 text-slate-800 dark:text-slate-200 text-base leading-relaxed">
        <div className="flex items-start gap-3 p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200">
          <ShieldCheck className="w-6 h-6 flex-shrink-0 text-emerald-600 mt-0.5" />
          <span className="font-bold">
            Главный принцип «Внучка»: мы никогда не запрашиваем и не храним ваши паспортные данные, номера банковских карт, СМС-коды, СНИЛС или точную геолокацию. В приложении нет рекламы и скрытых рекламных трекеров (IDFA / GAID).
          </span>
        </div>

        <div className="space-y-2.5">
          <h2 className="font-extrabold text-xl text-slate-900 dark:text-slate-100">
            1. Работа без регистрации и добровольный профиль
          </h2>
          <p>
            Все основные функции — инструкции, сценарии «Что делать, если…», проверка на мошенников, дневник здоровья и вопросы помощнику Винни — доступны <strong>без регистрации</strong>. Настройки размера шрифта, контрастности и записи дневника здоровья хранятся локально на вашем устройстве.
          </p>
          <p>
            При добровольном создании личного кабинета сохраняется только произвольное имя пользователя (логин), зашифрованный хеш пароля, избранные инструкции и сохранённые диалоги с Винни.
          </p>
        </div>

        <div className="space-y-2.5">
          <h2 className="font-extrabold text-xl text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-sky-600" />
            <span>2. Разрешения на телефоне (Микрофон и Фото)</span>
          </h2>
          <ul className="list-disc list-inside space-y-1.5">
            <li>
              <strong>Микрофон:</strong> запрашивается только в момент, когда вы сами нажимаете кнопку «Голосом», чтобы продиктовать вопрос Винни. В фоновом режиме запись никогда не ведётся.
            </li>
            <li>
              <strong>Фотографии / Снимки экрана:</strong> используются только когда вы сами выбираете картинку или скриншот кнопкой «Снимок экрана», чтобы Винни объяснил, что изображено на экране.
            </li>
          </ul>
        </div>

        <div className="space-y-2.5">
          <h2 className="font-extrabold text-xl text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Trash2 className="w-5 h-5 text-red-500" />
            <span>3. Полное удаление аккаунта и данных (Data Deletion)</span>
          </h2>
          <p>
            В соответствии с правилами Google Play и Apple App Store (Guideline 5.1.1(v)), вы можете в любой момент самостоятельно и безвозвратно удалить свой аккаунт прямо в приложении: откройте <strong>«Профиль» → «Удалить аккаунт и стереть все данные»</strong> и подтвердите удаление паролем (а при включённой двухфакторной защите — ещё и кодом). Так никто не сможет стереть ваш аккаунт с оставленного открытым телефона.
          </p>
          <p>
            <strong>Что удаляется сразу:</strong> учётная запись, избранное, сохранённые диалоги, семейные связи, видеокомнаты, копия дневника здоровья с согласием, ваши личные обращения в поддержку. Публичные предложения остаются без вашего имени и без снимка экрана (слова, которые вы сами написали в тексте, автоматически не убираются).
          </p>
          <p>
            <strong>Что остаётся и почему:</strong> необратимый «отпечаток» номера аккаунта (по нему нельзя узнать вас, он нужен, чтобы удалённый аккаунт не вернулся из старой копии) и запись об удалении в отдельном зашифрованном журнале. Зашифрованные резервные копии сервиса хранятся ограниченное время и затем удаляются автоматически; если копию когда-либо восстановят, удаление применяется к ней заново. Данные на вашем устройстве удаляет приложение при выходе из удалённого аккаунта.
          </p>
        </div>

        <div className="space-y-2.5">
          <h2 className="font-extrabold text-xl text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <HeartPulse className="w-5 h-5 text-teal-600" />
            <span>4. Медицинское уведомление (Дневник здоровья)</span>
          </h2>
          <p>
            Раздел «Дневник здоровья» предназначен исключительно для личного бытового самоконтроля (запись показаний домашнего тонометра и напоминаний о лекарствах). Приложение не является медицинским прибором и не ставит диагнозов. При плохом самочувствии всегда обращайтесь к лечащему врачу или по номеру <strong>103 / 112</strong>.
          </p>
        </div>

        <div className="text-xs text-slate-500 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span>Редакция от 18 октября 2026 года • Сервис «Внучок» (ru.vnuchok.app)</span>
          <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-sky-600 dark:text-sky-400 underline font-bold">
            Открыть прямую ссылку /privacy для магазинов приложений
          </a>
        </div>
      </div>
    </div>
  );
};
