import React, { useState, useMemo } from 'react';
import {
  PhoneCall,
  ExternalLink,
  Search,
  ShieldAlert,
  Info,
  HeartHandshake,
} from 'lucide-react';
import { PHONES_DATA } from '../../data/phonesData';
import {
  AID_KIT_CATEGORIES,
  AID_KIT_RESOURCES,
  AidKitCategoryId,
} from '../../data/digitalAidKitData';
import { useSettings } from '../../context/SettingsContext';
import { AnimatedPhoneIcon } from '../AnimatedSectionIcons';
import { FavoriteContactsWidget } from '../FavoriteContactsWidget';

export const PhonesView: React.FC = () => {
  const { playClickSound } = useSettings();
  const [selectedCategory, setSelectedCategory] = useState<AidKitCategoryId | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredResources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return AID_KIT_RESOURCES.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.phone && item.phone.toLowerCase().includes(q)) ||
        (item.officialUrl && item.officialUrl.toLowerCase().includes(q))
      );
    });
  }, [selectedCategory, searchQuery]);

  return (
    <div className="space-y-6 animate-in fade-in pb-12">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 flex items-center justify-center flex-shrink-0">
            <AnimatedPhoneIcon size={50} />
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-black uppercase tracking-wider mb-1">
              Контакты и адреса служб
            </span>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              Моя цифровая аптечка и телефоны
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 mt-1">
              Экстренный вызов 112, государственные ресурсы, официальные сайты банков, мобильных операторов и ваши контакты родственников.
            </p>
          </div>
        </div>
      </div>

      {/* Prominent 112 Emergency Banner */}
      <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider bg-black/20 px-3 py-1 rounded-full">
            <ShieldAlert className="w-4 h-4" /> Главный экстренный номер России
          </div>
          <h2 className="text-2xl sm:text-3xl font-black">
            Единый номер экстренных служб — 112
          </h2>
          <p className="text-sm sm:text-base text-red-50 font-medium max-w-xl">
            Круглосуточный бесплатный вызов скорой помощи (103), полиции (102), пожарных (101) и газовой службы (104). Работает даже без сим-карты и при нулевом балансе.
          </p>
        </div>
        <a
          href="tel:112"
          onClick={playClickSound}
          className="w-full sm:w-auto px-7 py-4 rounded-2xl bg-white hover:bg-slate-100 text-red-700 font-black text-xl flex items-center justify-center gap-2.5 shadow-xl transition-transform active:scale-95 shrink-0"
        >
          <PhoneCall className="w-6 h-6" />
          <span>Позвонить 112</span>
        </a>
      </div>

      {/* Personal & Relatives' Contacts Section */}
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <HeartHandshake className="w-5 h-5 text-emerald-600" />
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
            Мои контакты и телефоны родственников
          </h2>
        </div>
        <FavoriteContactsWidget />
      </section>

      {/* Search & Category Filter for Official Digital Aid Kit */}
      <section className="space-y-4 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
            Справочник «Цифровой аптечки»
          </h2>
          <span className="text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
            Номера и адреса могли измениться: перед важным звонком сверьте их на сайте службы
          </span>
        </div>

        <div className="relative">
          <Search className="absolute left-4 top-3.5 w-5 h-5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск по названию банка, оператора, ведомства или номеру телефона..."
            className="w-full pl-12 pr-4 py-3 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl focus:outline-none focus:border-sky-500 text-base font-medium"
          />
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              playClickSound();
              setSelectedCategory('all');
            }}
            className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold border transition-all cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-sky-400'
            }`}
          >
            🧰 Все разделы ({AID_KIT_RESOURCES.length})
          </button>
          {AID_KIT_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSelectedCategory(cat.id);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold border transition-all cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-sky-400'
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.title}</span>
              </button>
            );
          })}
        </div>

        {/* Aid Kit Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredResources.map((item) => {
            const telHref = item.phone ? `tel:${item.phone.replace(/[^\d+]/g, '')}` : null;
            return (
              <div
                key={item.id}
                className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="font-black text-xl sm:text-2xl text-slate-900 dark:text-slate-100 tracking-tight">
                      {item.phone || 'Официальный сайт'}
                    </span>
                    {item.badge && (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-black">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100">
                    {item.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                  {telHref && (
                    <a
                      href={telHref}
                      onClick={playClickSound}
                      className="flex-1 py-3 px-4 rounded-2xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-xs transition-transform active:scale-95 text-center"
                    >
                      <PhoneCall className="w-4 h-4 shrink-0" />
                      <span>Позвонить {item.phone}</span>
                    </a>
                  )}
                  {item.officialUrl && (
                    <a
                      href={item.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={playClickSound}
                      className="flex-1 py-3 px-4 rounded-2xl bg-sky-50 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-300 dark:border-slate-700 text-sky-900 dark:text-sky-200 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors text-center"
                    >
                      <span>Сайт</span>
                      <ExternalLink className="w-4 h-4 shrink-0" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Additional Regional & Social Hotlines from PHONES_DATA */}
      <section className="space-y-6 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 text-xs sm:text-sm text-sky-900 dark:text-sky-200 flex items-start gap-2.5">
          <Info className="w-5 h-5 flex-shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
          <span>
            Все представленные государственные горячие линии бесплатны со стационарных и мобильных телефонов на территории всей России.
          </span>
        </div>

        {PHONES_DATA.map((group, gIdx) => (
          <div key={gIdx} className="space-y-3">
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <span>{gIdx === 0 ? '🚨' : gIdx === 1 ? '🩺' : gIdx === 2 ? '🏛️' : '🤝'}</span>
              <span>{group.category}</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {group.items.map((phone, pIdx) => {
                const telLink = `tel:${phone.number.replace(/[^\d+]/g, '')}`;

                return (
                  <div
                    key={pIdx}
                    className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between space-y-4"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-slate-100 tracking-tight">
                          {phone.number}
                        </span>
                        {phone.badge && (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-black">
                            {phone.badge}
                          </span>
                        )}
                      </div>

                      <h3 className="font-bold text-base sm:text-lg text-slate-800 dark:text-slate-200">
                        {phone.name}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
                        {phone.description}
                      </p>
                    </div>

                    <a
                      href={telLink}
                      onClick={playClickSound}
                      className="inline-flex items-center justify-center gap-2 w-full py-3.5 px-4 rounded-2xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-base shadow transition-transform active:scale-95 text-center"
                    >
                      <PhoneCall className="w-5 h-5" />
                      <span>Позвонить {phone.number}</span>
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
};
