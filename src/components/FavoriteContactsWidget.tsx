import React, { useState, useEffect } from 'react';
import {
  PhoneCall,
  Plus,
  Pencil,
  Trash2,
  Copy,
  Check,
  Star,
  RotateCcw,
  X,
  HeartHandshake,
} from 'lucide-react';
import {
  FavoriteContact,
  FavoriteContactCategory,
  FAVORITE_CONTACTS_STORAGE_KEY,
  DEFAULT_FAVORITE_CONTACTS,
  buildTelHref,
  validateFavoriteContactInput,
  filterFavoriteContacts,
  parseFavoriteContactsStorage,
  getCategoryMeta,
} from '../utils/favoriteContacts';
import { useSettings } from '../context/SettingsContext';

interface FavoriteContactsWidgetProps {
  onOpenAllPhones?: () => void;
}

export const FavoriteContactsWidget: React.FC<FavoriteContactsWidgetProps> = ({
  onOpenAllPhones,
}) => {
  const { playClickSound } = useSettings();

  const [contacts, setContacts] = useState<FavoriteContact[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITE_CONTACTS_STORAGE_KEY);
      return parseFavoriteContactsStorage(raw);
    } catch {
      return [...DEFAULT_FAVORITE_CONTACTS];
    }
  });

  const [activeCategory, setActiveCategory] = useState<'all' | FavoriteContactCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dialToast, setDialToast] = useState<string | null>(null);

  // Add / Edit modal form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formRole, setFormRole] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formCategory, setFormCategory] = useState<FavoriteContactCategory>('relatives');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITE_CONTACTS_STORAGE_KEY, JSON.stringify(contacts));
    } catch {
      // ignore storage quota errors
    }
  }, [contacts]);

  const visibleContacts = filterFavoriteContacts(contacts, activeCategory);

  const openAddForm = (defaultCat: FavoriteContactCategory = 'relatives') => {
    playClickSound();
    setEditingId(null);
    setFormName('');
    setFormRole('');
    setFormPhone('');
    setFormCategory(defaultCat);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (contact: FavoriteContact) => {
    playClickSound();
    setEditingId(contact.id);
    setFormName(contact.name);
    setFormRole(contact.role);
    setFormPhone(contact.phone);
    setFormCategory(contact.category);
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSaveContact = (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();

    const validation = validateFavoriteContactInput({
      name: formName,
      phone: formPhone,
      role: formRole,
      category: formCategory,
    });

    if (!validation.valid) {
      setFormError(validation.error || 'Проверьте правильность заполнения полей.');
      return;
    }

    const meta = getCategoryMeta(formCategory);
    const cleanedPhone = validation.cleanedPhone || formPhone.trim();

    if (editingId) {
      setContacts((prev) =>
        prev.map((c) =>
          c.id === editingId
            ? {
                ...c,
                name: formName.trim(),
                role: formRole.trim() || meta.label,
                phone: cleanedPhone,
                category: formCategory,
                icon: formCategory === 'emergency' ? '🚑' : formCategory === 'social' ? '🏛️' : '❤️',
                badge:
                  formCategory === 'emergency'
                    ? 'Экстренно'
                    : formCategory === 'social'
                      ? 'Соцзащита и врачи'
                      : 'Родственники',
              }
            : c
        )
      );
    } else {
      const newContact: FavoriteContact = {
        id: `fav_custom_${Date.now()}`,
        name: formName.trim(),
        role: formRole.trim() || meta.label,
        phone: cleanedPhone,
        category: formCategory,
        icon: meta.defaultIcon,
        badge:
          formCategory === 'emergency'
            ? 'Экстренно'
            : formCategory === 'social'
              ? 'Соцзащита и врачи'
              : 'Родственники',
        isPinned: true,
        isDefault: false,
      };
      setContacts((prev) => [newContact, ...prev]);
    }

    setIsFormOpen(false);
    setEditingId(null);
    setFormError(null);
  };

  const handleDeleteContact = (id: string) => {
    playClickSound();
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const handleTogglePin = (id: string) => {
    playClickSound();
    setContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, isPinned: !c.isPinned } : c))
    );
  };

  const handleCopyPhone = (id: string, phone: string) => {
    playClickSound();
    try {
      navigator.clipboard.writeText(phone);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDialClick = (contact: FavoriteContact) => {
    playClickSound();
    setDialToast(`Вызов: ${contact.name} (${contact.phone})`);
    setTimeout(() => setDialToast(null), 3500);
  };

  const handleRestoreDefaults = () => {
    playClickSound();
    setContacts([...DEFAULT_FAVORITE_CONTACTS]);
    setActiveCategory('all');
  };

  const categoryTabs: Array<{
    id: 'all' | FavoriteContactCategory;
    label: string;
    emoji: string;
  }> = [
    { id: 'all', label: 'Все контакты', emoji: '⭐' },
    { id: 'emergency', label: 'Скорая и 112', emoji: '🚑' },
    { id: 'social', label: 'Соцзащита и врачи', emoji: '🏛️' },
    { id: 'relatives', label: 'Родственники', emoji: '❤️' },
  ];

  return (
    <section
      aria-label="Виджет быстрого набора избранных контактов"
      data-testid="favorite-contacts-widget"
      className="scroll-mt-24 p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border-2 border-emerald-300 dark:border-emerald-800/80 shadow-lg space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-14 h-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-700 flex items-center justify-center text-3xl flex-shrink-0 shadow-2xs">
            📞
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300 text-xs font-black uppercase tracking-wider mb-1">
              <HeartHandshake className="w-3.5 h-3.5" /> Быстрый набор в одно нажатие
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight">
              Избранные контакты: скорая, соцзащита, родные
            </h2>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 font-medium mt-1">
              Нажмите зелёную кнопку «Позвонить», чтобы сразу набрать номер, или добавьте телефоны своих близких.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openAddForm('relatives')}
            className="w-full sm:w-auto px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="w-5 h-5" />
            <span>Добавить контакт</span>
          </button>

          {onOpenAllPhones && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onOpenAllPhones();
              }}
              className="w-full sm:w-auto px-4 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-sm sm:text-base transition-colors cursor-pointer"
            >
              Все горячие линии →
            </button>
          )}
        </div>
      </div>

      {/* Dial feedback banner */}
      {dialToast && (
        <div
          role="status"
          className="p-3.5 rounded-2xl bg-emerald-600 text-white font-extrabold text-base flex items-center justify-between shadow-md animate-in fade-in"
        >
          <div className="flex items-center gap-2.5">
            <PhoneCall className="w-5 h-5 animate-bounce" />
            <span>{dialToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setDialToast(null)}
            className="text-xs bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-lg font-bold cursor-pointer"
          >
            Закрыть
          </button>
        </div>
      )}

      {/* Category Filter Tabs */}
      <div
        role="tablist"
        aria-label="Категории избранных контактов"
        className="flex flex-wrap items-center gap-2 pt-1"
      >
        {categoryTabs.map((tab) => {
          const isActive = activeCategory === tab.id;
          const count =
            tab.id === 'all'
              ? contacts.length
              : contacts.filter((c) => c.category === tab.id).length;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                playClickSound();
                setActiveCategory(tab.id);
              }}
              className={`px-4 py-2.5 rounded-2xl font-extrabold text-sm sm:text-base flex items-center gap-2 border-2 transition-all cursor-pointer ${
                isActive
                  ? 'bg-slate-900 dark:bg-lime-400 text-white dark:text-slate-950 border-slate-900 dark:border-lime-400 shadow-sm'
                  : 'bg-slate-50 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
              }`}
            >
              <span>{tab.emoji}</span>
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-md text-xs font-black ${
                  isActive
                    ? 'bg-white/20 dark:bg-slate-950/20 text-white dark:text-slate-950'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Add / Edit Contact Form Panel */}
      {isFormOpen && (
        <form
          onSubmit={handleSaveContact}
          className="p-5 sm:p-6 rounded-2xl bg-sky-50/90 dark:bg-slate-800/90 border-2 border-sky-400 dark:border-sky-600 space-y-4 animate-in fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
              {editingId ? '✏️ Изменить избранный контакт' : '➕ Добавить новый контакт в Быстрый набор'}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              aria-label="Закрыть форму контакта"
              className="p-2 rounded-xl bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-100 dark:bg-red-950/70 border border-red-300 text-red-800 dark:text-red-200 text-sm font-bold"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="fav-contact-name"
                className="block text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Имя или название службы *
              </label>
              <input
                id="fav-contact-name"
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Например: Дочь Елена или Соцработник"
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:border-sky-600"
              />
            </div>

            <div>
              <label
                htmlFor="fav-contact-phone"
                className="block text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Номер телефона *
              </label>
              <input
                id="fav-contact-phone"
                type="tel"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="Например: +7 999 123-45-67 или 103"
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:border-sky-600"
              />
            </div>

            <div>
              <label
                htmlFor="fav-contact-category"
                className="block text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Группа контакта
              </label>
              <select
                id="fav-contact-category"
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value as FavoriteContactCategory)}
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:border-sky-600"
              >
                <option value="relatives">❤️ Родственники и близкие</option>
                <option value="social">🏛️ Соцзащита, поликлиника и врачи</option>
                <option value="emergency">🚑 Скорая и экстренные службы</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="fav-contact-role"
                className="block text-sm font-extrabold text-slate-800 dark:text-slate-200 mb-1"
              >
                Подсказка (кем приходится / по каким вопросам)
              </label>
              <input
                id="fav-contact-role"
                type="text"
                value={formRole}
                onChange={(e) => setFormRole(e.target.value)}
                placeholder="Например: Звонить в любое время"
                className="w-full px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:border-sky-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold text-sm sm:text-base cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-sm sm:text-base shadow-md cursor-pointer"
            >
              Сохранить контакт
            </button>
          </div>
        </form>
      )}

      {/* Contacts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleContacts.map((contact) => {
          const telHref = buildTelHref(contact.phone);
          const meta = getCategoryMeta(contact.category);
          const isEmergency = contact.category === 'emergency';

          return (
            <div
              key={contact.id}
              className={`p-4 sm:p-5 rounded-2xl border-2 flex flex-col justify-between gap-3.5 transition-all shadow-xs ${
                isEmergency
                  ? 'bg-red-50/60 dark:bg-red-950/25 border-red-200 dark:border-red-900/70'
                  : contact.category === 'social'
                    ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60'
                    : 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-extrabold border ${meta.badgeBg}`}
                  >
                    <span>{contact.icon}</span>
                    <span>{contact.badge || meta.label}</span>
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleTogglePin(contact.id)}
                      title={contact.isPinned ? 'Закреплен в начале списка' : 'Закрепить в начале списка'}
                      aria-label={`Закрепить ${contact.name}`}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                        contact.isPinned
                          ? 'text-amber-500 bg-amber-100/80 dark:bg-amber-950/60'
                          : 'text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Star className="w-4 h-4 fill-current" />
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditForm(contact)}
                      title="Изменить имя или номер телефона"
                      aria-label={`Изменить ${contact.name}`}
                      className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    {!contact.isDefault && (
                      <button
                        type="button"
                        onClick={() => handleDeleteContact(contact.id)}
                        title="Удалить контакт"
                        aria-label={`Удалить ${contact.name}`}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="font-black text-lg sm:text-xl text-slate-900 dark:text-slate-100 leading-snug">
                    {contact.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium mt-0.5 line-clamp-2">
                    {contact.role}
                  </p>
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-xl sm:text-2xl text-slate-950 dark:text-white tracking-tight whitespace-nowrap">
                    {contact.phone}
                  </span>

                  <button
                    type="button"
                    onClick={() => handleCopyPhone(contact.id, contact.phone)}
                    aria-label={`Скопировать номер ${contact.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    {copiedId === contact.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Скопировано</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Копировать</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <a
                  href={telHref}
                  onClick={() => handleDialClick(contact)}
                  className={`flex-1 min-w-0 py-3.5 px-3 sm:px-4 rounded-xl font-black text-sm sm:text-base flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-95 text-center ${
                    isEmergency
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-lime-400 hover:bg-lime-500 text-slate-950'
                  }`}
                >
                  <PhoneCall className="w-5 h-5 shrink-0" />
                  <span className="truncate">Позвонить {contact.phone}</span>
                </a>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer helper bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
        <span>
          💡 Совет: нажмите на значок карандаша ✏️ в карточке «Дочь / Сын» или «Внук / Внучка», чтобы вписать личные номера ваших родных.
        </span>
        <button
          type="button"
          onClick={handleRestoreDefaults}
          className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-sky-600 font-bold self-start sm:self-auto shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Сбросить к стандартным номерам</span>
        </button>
      </div>
    </section>
  );
};
