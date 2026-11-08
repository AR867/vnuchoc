export type AidKitCategoryId =
  | 'emergency'
  | 'government'
  | 'banks'
  | 'operators'
  | 'services';

export interface AidKitResourceItem {
  id: string;
  category: AidKitCategoryId;
  name: string;
  icon: string;
  phone?: string;
  shortPhoneNote?: string;
  officialUrl?: string;
  officialDomain?: string;
  description: string;
  badge?: string;
}

export const AID_KIT_CATEGORIES: Array<{
  id: AidKitCategoryId;
  title: string;
  icon: string;
  description: string;
}> = [
  {
    id: 'emergency',
    title: 'Экстренные номера',
    icon: '🚨',
    description: 'Бесплатные круглосуточные службы спасения, скорой помощи и полиции.',
  },
  {
    id: 'government',
    title: 'Государственные ресурсы',
    icon: '🏛️',
    description: 'Госуслуги, Социальный фонд России (СФР), поликлиники, ФНС и защита прав.',
  },
  {
    id: 'banks',
    title: 'Официальные сайты и номера банков',
    icon: '🏦',
    description: 'Подтверждённые короткие номера и официальные адреса российских банков.',
  },
  {
    id: 'operators',
    title: 'Мобильные операторы и интернет',
    icon: '📶',
    description: 'Поддержка МТС, Билайн, МегаФон, Т2 и Ростелеком.',
  },
  {
    id: 'services',
    title: 'Поддержка популярных сервисов',
    icon: '📮',
    description: 'Почта России, РЖД, Аэрофлот, ГИС ЖКХ и аптечные справочные.',
  },
];

export const AID_KIT_RESOURCES: AidKitResourceItem[] = [
  // 1. Emergency
  {
    id: 'aid-112',
    category: 'emergency',
    name: 'Единый номер экстренных служб',
    icon: '🆘',
    phone: '112',
    shortPhoneNote: 'Бесплатно, работает даже без сим-карты',
    description:
      'Единый номер вызова скорой помощи, пожарных, полиции и МЧС по всей России.',
    badge: 'Главный номер 24/7',
  },
  {
    id: 'aid-103',
    category: 'emergency',
    name: 'Скорая медицинская помощь',
    icon: '🚑',
    phone: '103',
    shortPhoneNote: 'С любого мобильного и городского телефона',
    description:
      'Экстренный вызов бригады скорой помощи при резком ухудшении самочувствия, высоком давлении или травме.',
    badge: 'Скорая помощь',
  },
  {
    id: 'aid-102',
    category: 'emergency',
    name: 'Полиция (МВД России)',
    icon: '🚓',
    phone: '102',
    shortPhoneNote: 'Круглосуточно с мобильного',
    officialUrl: 'https://мвд.рф',
    officialDomain: 'мвд.рф',
    description:
      'Вызов полиции при угрозе безопасности, краже или телефонном мошенничестве.',
    badge: 'Полиция',
  },
  {
    id: 'aid-101',
    category: 'emergency',
    name: 'Пожарная охрана и спасатели МЧС',
    icon: '🚒',
    phone: '101',
    shortPhoneNote: 'Круглосуточно с мобильного',
    officialUrl: 'https://mchs.gov.ru',
    officialDomain: 'mchs.gov.ru',
    description: 'При запахе дыма, возгорании, затоплении или чрезвычайных ситуациях.',
    badge: 'МЧС России',
  },
  {
    id: 'aid-104',
    category: 'emergency',
    name: 'Аварийная газовая служба',
    icon: '🔥',
    phone: '104',
    shortPhoneNote: 'Круглосуточно с мобильного',
    description:
      'При запахе газа в квартире или подъезде. Не включайте свет и электроприборы, откройте окно и позвоните 104.',
    badge: 'Аварийная газа',
  },

  // 2. Government resources
  {
    id: 'aid-gosuslugi',
    category: 'government',
    name: 'Портал Госуслуг РФ',
    icon: '🏛️',
    phone: '8 800 100-70-10',
    shortPhoneNote: 'Короткий номер с мобильного: 115',
    officialUrl: 'https://www.gosuslugi.ru',
    officialDomain: 'gosuslugi.ru',
    description:
      'Запись к врачу, электронные документы, проверка пенсии, льготы и восстановление доступа.',
    badge: 'Официальный портал',
  },
  {
    id: 'aid-sfr',
    category: 'government',
    name: 'Социальный фонд России (СФР)',
    icon: '📑',
    phone: '8 800 100-00-01',
    shortPhoneNote: 'Бесплатно по всей России',
    officialUrl: 'https://sfr.gov.ru',
    officialDomain: 'sfr.gov.ru',
    description:
      'Единый контакт-центр по вопросам пенсий, доплат, социальных выплат, стажа и санаторно-курортного лечения.',
    badge: 'Пенсии и выплаты',
  },
  {
    id: 'aid-122',
    category: 'government',
    name: 'Единая медицинская справочная служба',
    icon: '🩺',
    phone: '122',
    shortPhoneNote: 'Бесплатно с мобильных и стационарных',
    description:
      'Вызов участкового врача на дом, запись на приём в поликлинику и справочная по медицинским вопросам.',
    badge: 'Здоровье',
  },
  {
    id: 'aid-fns',
    category: 'government',
    name: 'Федеральная налоговая служба (ФНС)',
    icon: '🧾',
    phone: '8 800 222-22-22',
    shortPhoneNote: 'Бесплатный контакт-центр',
    officialUrl: 'https://www.nalog.gov.ru',
    officialDomain: 'nalog.gov.ru',
    description:
      'Консультации по налоговым льготам для пенсионеров на квартиру, дом и земельный участок.',
    badge: 'Налоги и льготы',
  },
  {
    id: 'aid-trudvsem',
    category: 'government',
    name: 'Портал «Работа России»',
    icon: '💼',
    phone: '8 800 100-00-01',
    officialUrl: 'https://trudvsem.ru',
    officialDomain: 'trudvsem.ru',
    description:
      'Государственная база вакансий, центры занятости населения и бесплатное переобучение.',
    badge: 'Труд и занятость',
  },
  {
    id: 'aid-rospotrebnadzor',
    category: 'government',
    name: 'Роспотребнадзор (защита прав потребителей)',
    icon: '⚖️',
    phone: '8 800 555-49-43',
    shortPhoneNote: 'Единый консультационный центр',
    officialUrl: 'https://rospotrebnadzor.ru',
    officialDomain: 'rospotrebnadzor.ru',
    description:
      'Помощь при отказе магазина вернуть деньги за некачественный товар или навязывании платных услуг.',
    badge: 'Защита прав',
  },

  // 3. Official Banks
  {
    id: 'aid-sber',
    category: 'banks',
    name: 'СберБанк (ПАО Сбербанк)',
    icon: '🟢',
    phone: '900',
    shortPhoneNote: 'С мобильного по РФ: 900',
    officialUrl: 'https://www.sberbank.ru',
    officialDomain: 'sberbank.ru',
    description:
      'Официальная круглосуточная линия СберБанка для проверки операций и мгновенной блокировки карты.',
    badge: 'Короткий номер 900',
  },
  {
    id: 'aid-vtb',
    category: 'banks',
    name: 'Банк ВТБ',
    icon: '🔵',
    phone: '1000',
    shortPhoneNote: 'С мобильного: 1000 или 8 800 100-24-24',
    officialUrl: 'https://www.vtb.ru',
    officialDomain: 'vtb.ru',
    description:
      'Горячая линия ВТБ по пенсионным и зарплатным картам, вкладам и безопасности счетов.',
    badge: 'Короткий номер 1000',
  },
  {
    id: 'aid-tbank',
    category: 'banks',
    name: 'Т-Банк (Тинькофф)',
    icon: '🟡',
    phone: '8 800 555-77-78',
    shortPhoneNote: 'Бесплатно по России',
    officialUrl: 'https://www.tbank.ru',
    officialDomain: 'tbank.ru',
    description:
      'Круглосуточная поддержка клиентов по дебетовым картам, вкладам и защите от мошенников.',
    badge: '8 800 555-77-78',
  },
  {
    id: 'aid-alfa',
    category: 'banks',
    name: 'Альфа-Банк',
    icon: '🔴',
    phone: '8 800 200-00-00',
    shortPhoneNote: 'Бесплатно с мобильных по РФ',
    officialUrl: 'https://alfabank.ru',
    officialDomain: 'alfabank.ru',
    description: 'Контакт-центр Альфа-Банка для физических лиц.',
    badge: '8 800 200-00-00',
  },
  {
    id: 'aid-psb',
    category: 'banks',
    name: 'Промсвязьбанк (ПСБ)',
    icon: '🟠',
    phone: '8 800 333-03-03',
    shortPhoneNote: 'Круглосуточно по России',
    officialUrl: 'https://www.psbank.ru',
    officialDomain: 'psbank.ru',
    description: 'Официальная горячая линия ПСБ по картам, пенсиям и вкладам.',
    badge: '8 800 333-03-03',
  },
  {
    id: 'aid-rshb',
    category: 'banks',
    name: 'Россельхозбанк',
    icon: '🌾',
    phone: '8 800 100-01-00',
    shortPhoneNote: 'Бесплатно по России',
    officialUrl: 'https://www.rshb.ru',
    officialDomain: 'rshb.ru',
    description: 'Поддержка держателей пенсионных и социальных карт Россельхозбанка.',
    badge: '8 800 100-01-00',
  },
  {
    id: 'aid-pochtabank',
    category: 'banks',
    name: 'Почта Банк',
    icon: '📮',
    phone: '8 800 550-07-70',
    shortPhoneNote: 'Бесплатный номер по РФ',
    officialUrl: 'https://www.pochtabank.ru',
    officialDomain: 'pochtabank.ru',
    description: 'Консультации по пенсионным счетам, вкладам и работе отделений Почта Банка.',
    badge: '8 800 550-07-70',
  },
  {
    id: 'aid-sovcombank',
    category: 'banks',
    name: 'Совкомбанк',
    icon: '🏦',
    phone: '8 800 100-00-06',
    shortPhoneNote: 'Бесплатно по России',
    officialUrl: 'https://sovcombank.ru',
    officialDomain: 'sovcombank.ru',
    description: 'Официальная справочная служба Совкомбанка и карты «Халва».',
    badge: '8 800 100-00-06',
  },

  // 4. Mobile Operators & Internet
  {
    id: 'aid-mts',
    category: 'operators',
    name: 'МТС (мобильная связь и домашний интернет)',
    icon: '📶',
    phone: '0890',
    shortPhoneNote: 'С номера МТС: 0890 или 8 800 250-08-90',
    officialUrl: 'https://mts.ru',
    officialDomain: 'mts.ru',
    description: 'Проверка тарифа, отключение платных подписок и поддержка домашнего интернета.',
    badge: 'Короткий номер 0890',
  },
  {
    id: 'aid-beeline',
    category: 'operators',
    name: 'Билайн',
    icon: '🐝',
    phone: '0611',
    shortPhoneNote: 'С номера Билайн: 0611 или 8 800 700-06-11',
    officialUrl: 'https://beeline.ru',
    officialDomain: 'beeline.ru',
    description: 'Справочная служба абонентов мобильной связи и домашнего интернета Билайн.',
    badge: 'Короткий номер 0611',
  },
  {
    id: 'aid-megafon',
    category: 'operators',
    name: 'МегаФон',
    icon: '🟢',
    phone: '0500',
    shortPhoneNote: 'С номера МегаФон: 0500 или 8 800 550-05-00',
    officialUrl: 'https://megafon.ru',
    officialDomain: 'megafon.ru',
    description: 'Консультации по балансу, услугам связи и защите от спам-звонков.',
    badge: 'Короткий номер 0500',
  },
  {
    id: 'aid-t2',
    category: 'operators',
    name: 'Т2 (Tele2)',
    icon: '⚫',
    phone: '611',
    shortPhoneNote: 'С номера Т2: 611',
    officialUrl: 'https://t2.ru',
    officialDomain: 't2.ru',
    description: 'Круглосуточная поддержка абонентов мобильного оператора Т2.',
    badge: 'Короткий номер 611',
  },
  {
    id: 'aid-rostelecom',
    category: 'operators',
    name: 'Ростелеком',
    icon: '🌐',
    phone: '8 800 100-08-00',
    shortPhoneNote: 'Бесплатно со всех телефонов РФ',
    officialUrl: 'https://rt.ru',
    officialDomain: 'rt.ru',
    description: 'Единая служба поддержки домашнего телефона, интернета и телевидения Ростелеком.',
    badge: '8 800 100-08-00',
  },

  // 5. Popular Services Support
  {
    id: 'aid-pochta',
    category: 'services',
    name: 'Почта России',
    icon: '✉️',
    phone: '8 800 100-00-00',
    shortPhoneNote: 'Бесплатная горячая линия',
    officialUrl: 'https://www.pochta.ru',
    officialDomain: 'pochta.ru',
    description: 'Отслеживание писем и посылок по трек-номеру, график работы почтовых отделений.',
    badge: '8 800 100-00-00',
  },
  {
    id: 'aid-rzd',
    category: 'services',
    name: 'РЖД (Российские железные дороги)',
    icon: '🚆',
    phone: '8 800 775-00-00',
    shortPhoneNote: 'Единый информационно-сервисный центр',
    officialUrl: 'https://www.rzd.ru',
    officialDomain: 'rzd.ru',
    description: 'Расписание поездов дальнего следования и электричек, покупка и возврат билетов.',
    badge: '8 800 775-00-00',
  },
  {
    id: 'aid-aeroflot',
    category: 'services',
    name: 'Авиакомпания «Аэрофлот»',
    icon: '✈️',
    phone: '8 800 444-55-55',
    shortPhoneNote: 'Бесплатно по России',
    officialUrl: 'https://www.aeroflot.ru',
    officialDomain: 'aeroflot.ru',
    description: 'Справочная по авиабилетам, субсидированным тарифам для пенсионеров и багажу.',
    badge: '8 800 444-55-55',
  },
  {
    id: 'aid-gis-zhkh',
    category: 'services',
    name: 'ГИС ЖКХ («Госуслуги Дом»)',
    icon: '🏠',
    phone: '8 800 100-70-10',
    officialUrl: 'https://dom.gosuslugi.ru',
    officialDomain: 'dom.gosuslugi.ru',
    description: 'Передача показаний счётчиков, проверка квитанций ЖКХ и обращения в управляющую компанию.',
    badge: 'dom.gosuslugi.ru',
  },
  {
    id: 'aid-apteka-ru',
    category: 'services',
    name: 'Справочная служба заказа лекарств Аптека.ру',
    icon: '💊',
    phone: '8 800 700-88-88',
    shortPhoneNote: 'Бесплатный звонок по РФ',
    officialUrl: 'https://apteka.ru',
    officialDomain: 'apteka.ru',
    description: 'Помощь с оформлением заказа лекарств в ближайшую к дому аптеку с оплатой при получении.',
    badge: '8 800 700-88-88',
  },
];
