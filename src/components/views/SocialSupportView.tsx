import React, { useState } from 'react';
import {
  MapPin,
  Landmark,
  ExternalLink,
  PhoneCall,
  Info,
  ShieldCheck,
  Building2,
  MessageSquare,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext';

interface SocialSupportViewProps {
  onAskVinni: (prompt: string) => void;
}

interface RegionResource {
  id: string;
  name: string;
  portalName: string;
  portalUrl: string;
  mfcName: string;
  mfcUrl: string;
  hotlineNumber: string;
  hotlineDesc: string;
  verifiedDate: string;
}

const REGIONS: RegionResource[] = [
  {
    id: 'federal',
    name: 'Вся Россия (Федеральные сервисы)',
    portalName: 'Единый портал Госуслуг РФ',
    portalUrl: 'https://www.gosuslugi.ru',
    mfcName: 'Социальный фонд России (СФР — пенсии, выплаты, льготы)',
    mfcUrl: 'https://sfr.gov.ru',
    hotlineNumber: '8 800 100 00 01',
    hotlineDesc: 'Единый контакт-центр взаимодействия с гражданами (СФР, труд и социальная защита — звонок бесплатный)',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'moscow',
    name: 'Москва',
    portalName: 'Официальный портал Мэра и Правительства Москвы (mos.ru)',
    portalUrl: 'https://www.mos.ru',
    mfcName: 'Центры госуслуг «Мои Документы» г. Москвы и проект «Московское долголетие»',
    mfcUrl: 'https://md.mos.ru',
    hotlineNumber: '+7 495 777 77 77',
    hotlineDesc: 'Единая справочная служба Правительства Москвы (круглосуточно)',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'spb',
    name: 'Санкт-Петербург',
    portalName: 'Государственные и муниципальные услуги Санкт-Петербурга',
    portalUrl: 'https://gu.spb.ru',
    mfcName: 'МФЦ Санкт-Петербурга «Мои Документы»',
    mfcUrl: 'https://gu.spb.ru/mfc/',
    hotlineNumber: '122',
    hotlineDesc: 'Единая региональная информационно-справочная служба Санкт-Петербурга',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'mosreg',
    name: 'Московская область',
    portalName: 'Портал государственных и муниципальных услуг Московской области',
    portalUrl: 'https://uslugi.mosreg.ru',
    mfcName: 'Министерство социального развития Московской области и проект «Активное долголетие»',
    mfcUrl: 'https://msr.mosreg.ru',
    hotlineNumber: '122',
    hotlineDesc: 'Единая горячая линия Московской области по социальным вопросам и записи к врачу',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'ekb',
    name: 'Свердловская область',
    portalName: 'Министерство социальной политики Свердловской области',
    portalUrl: 'https://msp.midural.ru',
    mfcName: 'ГБУ СО «Многофункциональный центр предоставления государственных и муниципальных услуг»',
    mfcUrl: 'https://mfc66.ru',
    hotlineNumber: '8 800 100 00 01',
    hotlineDesc: 'Единый контакт-центр СФР и социальной поддержки по Свердловской области',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'nsk',
    name: 'Новосибирская область',
    portalName: 'Министерство труда и социального развития Новосибирской области',
    portalUrl: 'https://mtsr.nso.ru',
    mfcName: 'ГАУ НСО «МФЦ» Новосибирской области («Мои Документы»)',
    mfcUrl: 'https://mfc-nso.ru',
    hotlineNumber: '8 800 100 00 82',
    hotlineDesc: 'Горячая линия Министерства труда и социального развития Новосибирской области',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'krasnodar',
    name: 'Краснодарский край',
    portalName: 'Портал государственных и муниципальных услуг Краснодарского края',
    portalUrl: 'https://pgu.krasnodar.ru',
    mfcName: 'Единый портал МФЦ Краснодарского края',
    mfcUrl: 'https://e-mfc.ru',
    hotlineNumber: '8 800 302 22 27',
    hotlineDesc: 'Горячая линия МФЦ Краснодарского края',
    verifiedDate: '17.10.2026',
  },
  {
    id: 'tatarstan',
    name: 'Республика Татарстан',
    portalName: 'Портал государственных и муниципальных услуг Республики Татарстан',
    portalUrl: 'https://uslugi.tatarstan.ru',
    mfcName: 'Министерство труда, занятости и социальной защиты Республики Татарстан',
    mfcUrl: 'https://mtsz.tatarstan.ru',
    hotlineNumber: '8 800 100 00 01',
    hotlineDesc: 'Единый контакт-центр по пенсионным и социальным вопросам',
    verifiedDate: '17.10.2026',
  },
];

const FEDERAL_BENEFITS = [
  {
    title: 'Назначение, перерасчёт и доставка пенсии',
    authority: 'Социальный фонд России (СФР)',
    url: 'https://sfr.gov.ru/grazhdanam/pensionres/',
    verifiedDate: '17.10.2026',
    desc: 'Заказ справки о размере пенсии, выбор способа доставки (на карту «Мир» или через Почту России), проверка стажа и пенсионных коэффициентов.',
  },
  {
    title: 'Субсидии и компенсации расходов на оплату ЖКХ',
    authority: 'Госуслуги / Органы соцзащиты региона',
    url: 'https://www.gosuslugi.ru/600177/1',
    verifiedDate: '17.10.2026',
    desc: 'Если расходы на оплату жилого помещения и коммунальных услуг превышают установленную в регионе долю дохода семьи, можно оформить государственную субсидию.',
  },
  {
    title: 'Ежемесячная денежная выплата (ЕДВ) и набор социальных услуг (НСУ)',
    authority: 'Социальный фонд России (СФР)',
    url: 'https://sfr.gov.ru/grazhdanam/social_support/',
    verifiedDate: '17.10.2026',
    desc: 'Оформление льготных лекарств по рецепту, путёвок на санаторно-курортное лечение и бесплатного проезда к месту лечения для федеральных льготников.',
  },
  {
    title: 'Электронное удостоверение пенсионера и социальная карта',
    authority: 'Госуслуги / МФЦ «Мои Документы»',
    url: 'https://www.gosuslugi.ru',
    verifiedDate: '17.10.2026',
    desc: 'Подтверждение льготного статуса для скидок в аптеках, магазинах и бесплатного или льготного проезда в транспорте.',
  },
];

export const SocialSupportView: React.FC<SocialSupportViewProps> = ({ onAskVinni }) => {
  const { playClickSound } = useSettings();
  const [selectedRegionId, setSelectedRegionId] = useState<string>('federal');

  const activeRegion = REGIONS.find((r) => r.id === selectedRegionId) || REGIONS[0];

  return (
    <div className="space-y-8 animate-in fade-in pb-14">
      {/* Header */}
      <div className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-start sm:items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 flex items-center justify-center text-3xl flex-shrink-0">
          🏛️
        </div>
        <div>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
            Пенсии, льготы и «Помощь рядом»
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-1">
            Проверенные официальные порталы Социального фонда России (СФР), центров «Мои Документы» (МФЦ) и социальной поддержки по вашему региону.
          </p>
        </div>
      </div>

      {/* Security Reminder */}
      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-xs sm:text-sm text-emerald-950 dark:text-emerald-200 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
        <span>
          <strong>Правило безопасности:</strong> Оформление всех государственных пенсий, субсидий и льгот в РФ производится <strong>бесплатно</strong> через официальный портал Госуслуг, отделения СФР или МФЦ «Мои Документы». Никогда не платите посредникам за «проверку перерасчёта пенсии».
        </span>
      </div>

      {/* REGION SELECTOR ("ПОМОЩЬ РЯДОМ ПО РЕГИОНУ") */}
      <section className="p-6 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border-2 border-sky-200 dark:border-sky-900 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MapPin className="w-6 h-6 text-sky-500" />
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              «Помощь рядом» — выберите ваш регион:
            </h2>
          </div>

          <select
            value={selectedRegionId}
            onChange={(e) => {
              playClickSound();
              setSelectedRegionId(e.target.value);
            }}
            aria-label="Выбор региона"
            className="px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 cursor-pointer"
          >
            {REGIONS.map((reg) => (
              <option key={reg.id} value={reg.id}>
                📍 {reg.name}
              </option>
            ))}
          </select>
        </div>

        {/* Selected Region Official Portals & Hotline Card */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-sky-600 dark:text-sky-400">
                <Landmark className="w-4 h-4" /> Официальный портал госуслуг региона
              </div>
              <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 mt-1">
                {activeRegion.portalName}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Дата проверки ссылки: {activeRegion.verifiedDate}
              </p>
            </div>
            <a
              href={activeRegion.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={playClickSound}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-bold text-sm transition-colors"
            >
              <span>Перейти на {activeRegion.portalUrl.replace('https://', '')}</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>

          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-teal-600 dark:text-teal-400">
                <Building2 className="w-4 h-4" /> МФЦ «Мои Документы» и соцзащита
              </div>
              <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 mt-1">
                {activeRegion.mfcName}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Адреса отделений, график работы и предварительная запись • Проверено: {activeRegion.verifiedDate}
              </p>
            </div>
            <a
              href={activeRegion.mfcUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={playClickSound}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm transition-colors"
            >
              <span>Открыть официальный сайт МФЦ / СФР</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>

        {/* Regional / Federal Hotline */}
        <div className="p-5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <div className="text-xs font-black uppercase text-amber-800 dark:text-amber-300">
              Справочная линия ({activeRegion.name})
            </div>
            <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 mt-0.5">
              {activeRegion.hotlineNumber}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              {activeRegion.hotlineDesc}
            </p>
          </div>
          <a
            href={`tel:${activeRegion.hotlineNumber.replace(/[^\d+]/g, '')}`}
            onClick={playClickSound}
            className="w-full sm:w-auto px-6 py-3 rounded-xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-sm flex-shrink-0"
          >
            <PhoneCall className="w-4 h-4" />
            <span>Позвонить {activeRegion.hotlineNumber}</span>
          </a>
        </div>
      </section>

      {/* FEDERAL PENSIONS & BENEFITS DIRECTORY */}
      <section className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
          Справочник: пенсии, субсидии ЖКХ и льготы
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FEDERAL_BENEFITS.map((item, idx) => (
            <div
              key={idx}
              className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-500">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {item.authority}
                  </span>
                  <span>Проверено: {item.verifiedDate}</span>
                </div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {item.desc}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  <span>Официальный раздел портала</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>

                <button
                  type="button"
                  onClick={() => {
                    playClickSound();
                    onAskVinni(`Расскажи по шагам, как оформить: «${item.title}» через Госуслуги или МФЦ?`);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-lime-100 dark:bg-lime-950/60 hover:bg-lime-200 text-slate-900 dark:text-lime-200 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Спросить Винни</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2.5">
          <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-sky-500" />
          <span>
            Если вашего региона ещё нет в быстром списке, позвоните по единому федеральному бесплатному номеру Социального фонда России <strong>8 800 100 00 01</strong> или по короткому номеру <strong>122</strong> — оператор соединит вас с клиентской службой именно вашего города или района.
          </span>
        </div>
      </section>
    </div>
  );
};
