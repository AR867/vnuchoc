import React, { useState, useMemo, useRef } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  PhoneCall,
  CheckCircle2,
  XCircle,
  Search,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  X,
  Globe,
  KeyRound,
  ShieldCheck,
  ExternalLink,
  Mail,
  PhoneIncoming,
  Volume2,
} from 'lucide-react';
import { SCAM_TOPICS } from '../../data/scamData';
import { useSettings } from '../../context/SettingsContext';
import { AnimatedShieldIcon } from '../AnimatedSectionIcons';
import { VinniFaceIcon, VinniSectionCompanion } from '../VinniMascot';
import { api } from '../../services/api';
import {
  analyzeSuspiciousSituation,
  SUSPICIOUS_SITUATION_PRESETS,
  ANTISCAM_CATEGORIES,
  AntiScamCategoryId,
} from '../../utils/scamAnalyzer';
import {
  analyzeSuspiciousUrl,
  ACCOUNT_RECOVERY_GUIDES,
} from '../../utils/ecosystem6';
import {
  analyzeSuspiciousEmail,
  SUSPICIOUS_CALL_RULES,
  POST_SCAM_STEP_BY_STEP_PLAN,
} from '../../utils/vnuchok10';

const SCAM_CALL_SIMULATOR_SCENARIOS = [
  {
    id: 'sim-family-message',
    callerTitle: 'Голосовое сообщение от имени близкого',
    callerSpeech: '«Это я. Срочно переведи деньги на новую карту, объясню позже». Что вы сделаете?',
    options: [
      { label: 'Перезвоню близкому по сохранённому номеру', isSafe: true, feedback: 'Верно. Так вы проверите просьбу независимо от полученного сообщения.' },
      { label: 'Переведу деньги, ведь голос знакомый', isSafe: false, feedback: 'Знакомый голос сам по себе не подтверждает личность. Позвоните близкому по номеру, который знали раньше.' },
    ],
  },
  {
    id: 'sim-screen-share',
    callerTitle: 'Звонок в MAX',
    callerSpeech: '«Мы поможем защитить ваш счёт. Включите демонстрацию экрана и откройте приложение банка». Как поступить?',
    options: [
      { label: 'Завершить звонок и самостоятельно связаться с банком', isSafe: true, feedback: 'Верно. Откройте приложение банка сами или наберите номер с карты.' },
      { label: 'Включить показ экрана', isSafe: false, feedback: 'При показе экрана собеседник может увидеть сообщения и данные счёта. Завершите звонок.' },
    ],
  },
  {
    id: 'sim-bank-code',
    callerTitle: 'Неизвестный номер • «Служба безопасности банка»',
    callerSpeech:
      '«Алло! Срочно! Прямо сейчас мошенники оформляют кредит на ваше имя в Воронеже. Чтобы отменить операцию, продиктуйте 4 цифры из СМС, которое вам только что пришло!»',
    options: [
      {
        label: 'Назвать 4 цифры из СМС, чтобы отменить кредит',
        isSafe: false,
        feedback:
          'Опасно! Настоящий сотрудник банка НИКОГДА не спрашивает коды из СМС. Назвав код, вы сами подтвердите вход или перевод денег мошенникам.',
      },
      {
        label: 'Немедленно положить трубку и самому перезвонить в банк по номеру с оборота карты',
        isSafe: true,
        feedback:
          'Абсолютно верно! Вы спокойно положили трубку и прервали разговор с мошенниками. Если вы уже сообщили данные, свяжитесь с банком через его приложение.',
      },
    ],
  },
  {
    id: 'sim-gosuslugi-contract',
    callerTitle: 'Звонок в мессенджере • «Оператор связи / Госуслуги»',
    callerSpeech:
      '«Здравствуйте! Срок действия вашей сим-карты истекает сегодня вечером. Чтобы номер не отключили, назовите код подтверждения от Госуслуг для продления договора!»',
    options: [
      {
        label: 'Положить трубку: договоры сим-карт бессрочные, а код от Госуслуг нельзя никому называть',
        isSafe: true,
        feedback:
          'Отлично! Договор на сим-карту не требует продления по телефону, а код из СМС даёт мошенникам доступ к вашему кабинету Госуслуг.',
      },
      {
        label: 'Продиктовать код, чтобы не остаться без связи',
        isSafe: false,
        feedback:
          'Это ловушка! Мошенники пугают отключением связи, чтобы выхватить код входа в ваш аккаунт Госуслуг.',
      },
    ],
  },
];

interface ScamProtectionViewProps {
  onOpenEmergencyModal: () => void;
  onAskVinni: (prompt: string) => void;
}

const SCAM_CHECKS_STORAGE_KEY = 'vnuchok_scam_checks_count_v1';

const SAMPLE_URLS_FOR_CHECK = [
  { label: '✅ Настоящие Госуслуги', url: 'https://www.gosuslugi.ru' },
  { label: '⚠️ Подделка под выплаты', url: 'https://gosuslugi-vyplaty-bonus.xyz/login' },
  { label: '✅ Официальный СберБанк', url: 'https://www.sberbank.ru' },
  { label: '⚠️ Сокращённая ссылка из СМС', url: 'https://bit.ly/poluchit-kompensaciyu' },
];

export const ScamProtectionView: React.FC<ScamProtectionViewProps> = ({
  onOpenEmergencyModal,
  onAskVinni,
}) => {
  const { playClickSound, speakText } = useSettings();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<AntiScamCategoryId | 'all'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(SCAM_TOPICS[0].id);
  const [situationText, setSituationText] = useState<string>(
    SUSPICIOUS_SITUATION_PRESETS[0].sampleText
  );

  // URL Checker state (Module 2)
  const [urlInput, setUrlInput] = useState<string>('https://gosuslugi-vyplaty-bonus.xyz/login');
  const urlAnalysis = useMemo(() => analyzeSuspiciousUrl(urlInput), [urlInput]);

  // Email Checker state (Module 2.5 — December 2026)
  const [senderEmail, setSenderEmail] = useState<string>('gosuslugi.security.alert@gmail.com');
  const [emailSubject, setEmailSubject] = useState<string>('Срочно подтвердите ваш аккаунт до 18:00');
  const [emailBody, setEmailBody] = useState<string>(
    'Ваш личный кабинет будет заблокирован. Перейдите по ссылке и введите пароль и код из СМС для получения выплаты.'
  );
  const emailAnalysis = useMemo(
    () => analyzeSuspiciousEmail(senderEmail, emailSubject, emailBody),
    [senderEmail, emailSubject, emailBody]
  );

  // Interactive Scam Call Simulator state (Module 2.6 — December 2026)
  const [simIndex, setSimIndex] = useState<number>(0);
  const [simChoiceIdx, setSimChoiceIdx] = useState<number | null>(null);
  const currentCallSim = SCAM_CALL_SIMULATOR_SCENARIOS[simIndex] || SCAM_CALL_SIMULATOR_SCENARIOS[0];

  // Account Recovery Guides state (Module 3)
  const [selectedRecoveryId, setSelectedRecoveryId] = useState<string>(
    ACCOUNT_RECOVERY_GUIDES[0].id
  );
  const activeRecoveryGuide =
    ACCOUNT_RECOVERY_GUIDES.find((g) => g.id === selectedRecoveryId) || ACCOUNT_RECOVERY_GUIDES[0];

  // Screenshot inspection inside Anti-Scam
  const screenshotInputRef = useRef<HTMLInputElement>(null);
  const [scamImage, setScamImage] = useState<{
    name: string;
    mimeType: string;
    dataUrl: string;
    base64: string;
  } | null>(null);
  const [scamImageLoading, setScamImageLoading] = useState(false);
  const [scamImageReply, setScamImageReply] = useState<string | null>(null);
  const [isAnalyzingText, setIsAnalyzingText] = useState(false);
  const resultBoxRef = useRef<HTMLDivElement>(null);

  const incrementScamChecksCounter = () => {
    try {
      const current = Number(localStorage.getItem(SCAM_CHECKS_STORAGE_KEY) || '0');
      localStorage.setItem(SCAM_CHECKS_STORAGE_KEY, String(current + 1));
    } catch {}
  };

  const situationResult = useMemo(
    () => analyzeSuspiciousSituation(situationText),
    [situationText]
  );

  const handleRunTextCheck = () => {
    playClickSound();
    incrementScamChecksCounter();
    setIsAnalyzingText(true);
    setTimeout(() => {
      setIsAnalyzingText(false);
      resultBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 360);
  };

  const visiblePresets = useMemo(() => {
    if (selectedCategory === 'all') return SUSPICIOUS_SITUATION_PRESETS;
    return SUSPICIOUS_SITUATION_PRESETS.filter((p) => p.categoryId === selectedCategory);
  }, [selectedCategory]);

  const filteredTopics = SCAM_TOPICS.filter((t) => {
    const q = search.toLowerCase().trim();
    return (
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.summary.toLowerCase().includes(q) ||
      t.dangerSigns.some((s) => s.toLowerCase().includes(q))
    );
  });

  const toggleExpand = (id: string) => {
    playClickSound();
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const handleScamScreenshotSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      setScamImage({
        name: file.name || 'Скриншот сообщения',
        mimeType: file.type || 'image/jpeg',
        dataUrl,
        base64,
      });
      setScamImageReply(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAnalyzeScamImage = async () => {
    if (!scamImage || scamImageLoading) return;
    playClickSound();
    incrementScamChecksCounter();
    setScamImageLoading(true);
    const prompt =
      situationText.trim() ||
      'Проверь, пожалуйста, этот скриншот на признаки мошенничества, фишинга или обмана. Объясни простыми словами, какие есть риски и как безопасно поступить.';
    const res = await api.sendChat(prompt, [], {
      mimeType: scamImage.mimeType,
      data: scamImage.base64,
    });
    setScamImageLoading(false);
    setScamImageReply(
      res.answer ||
        'Внимание: никогда не вводите коды из СМС и данные банковской карты по ссылкам из сообщений. Перезвоните в организацию самостоятельно по официальному номеру.'
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in pb-12">
      <input
        ref={screenshotInputRef}
        type="file"
        accept="image/*"
        onChange={handleScamScreenshotSelect}
        className="hidden"
        aria-label="Загрузить скриншот подозрительного сообщения"
      />

      {/* Calm Authoritative Security Command Center Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0B224E] to-[#0D2E69] text-white shadow-xl border border-sky-400/20 space-y-4">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-sky-500/15 backdrop-blur-xs border border-sky-300/30 flex items-center justify-center flex-shrink-0">
            <AnimatedShieldIcon size={50} />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider bg-sky-500/20 text-sky-200 border border-sky-400/30 w-fit px-3 py-1 rounded-full">
              <ShieldAlert className="w-4 h-4 text-amber-300" /> Безопасность 2.0
            </div>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
              Антимошенник: проверка сообщений, ссылок и защита аккаунтов
            </h1>
          </div>
        </div>

        <p className="text-sm sm:text-lg text-sky-100/90 max-w-2xl font-medium leading-relaxed">
          Мошенники всегда торопят и пытаются напугать. Главное правило безопасности — остановиться, положить трубку и спокойно проверить сообщение, сайт или аккаунт вместе с Винни.
        </p>

        {/* Emergency Action Button */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            onClick={() => {
              playClickSound();
              onOpenEmergencyModal();
            }}
            className="inline-flex items-center gap-3 px-6 py-4 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-base sm:text-lg rounded-2xl shadow-lg transition-transform active:scale-95 cursor-pointer"
          >
            <AlertTriangle className="w-5 h-5 text-slate-950" />
            <span>Мне кажется, меня прямо сейчас обманывают!</span>
          </button>
        </div>
      </div>

      {/* Contextual Vinni 3.0 Security Scanner Companion */}
      <VinniSectionCompanion
        section="scam"
        scamRiskLevel={situationResult.riskLevel}
        onAskVinni={onAskVinni}
      />

      {/* MODULE 1: ПРОВЕРКА СООБЩЕНИЙ И СКРИНШОТОВ */}
      <section
        aria-label="Проверка подозрительной ситуации"
        className="vn-spatial-card p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60 flex items-center justify-center flex-shrink-0 font-black text-2xl">
              🛡️
            </div>
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 text-xs font-black uppercase tracking-wider mb-1">
                Модуль 1 • Проверка сообщений и скриншотов
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100">
                Проверка подозрительного сообщения или звонка
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-0.5">
                Вставьте текст СМС, опишите звонок или прикрепите скриншот и нажмите «Проверить сообщение» — система разберёт признаки обмана и подскажет безопасные шаги.
              </p>
            </div>
          </div>
        </div>

        {/* 7 Required Anti-Scam Categories Filter */}
        <div className="space-y-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            7 основных категорий мошенничества:
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                setSelectedCategory('all');
              }}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold border transition-all cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#0A214C] dark:bg-sky-600 text-white border-[#0A214C] dark:border-sky-500 shadow-xs'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
              }`}
            >
              🛡️ Все 7 категорий
            </button>
            {ANTISCAM_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSelectedCategory(cat.id);
                    const matchingPreset = SUSPICIOUS_SITUATION_PRESETS.find(
                      (p) => p.categoryId === cat.id
                    );
                    if (matchingPreset) {
                      setSituationText(matchingPreset.sampleText);
                    }
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold border transition-all cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#0A214C] dark:bg-sky-600 text-white border-[#0A214C] dark:border-sky-500 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                  }`}
                >
                  <span>{cat.icon}</span>
                  <span>{cat.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Preset Scenario Buttons */}
        <div className="space-y-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Частые примеры подозрительных ситуаций (нажмите, чтобы подставить в поле):
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {visiblePresets.map((preset) => {
              const isSelected = situationText === preset.sampleText;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSituationText(preset.sampleText);
                  }}
                  className={`p-3 rounded-2xl border text-left text-xs sm:text-sm font-bold flex items-start gap-2.5 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-400 dark:border-sky-600 text-slate-900 dark:text-sky-100 ring-2 ring-sky-200 dark:ring-sky-800 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-sky-300'
                  }`}
                >
                  <span className="text-lg flex-shrink-0">{preset.icon}</span>
                  <span className="leading-snug">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Large Text Input + Screenshot Upload + Explicit "Проверить сообщение" Button */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label
              htmlFor="scam-situation-input"
              className="block text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-200"
            >
              Поле для вставки подозрительного сообщения или описания звонка:
            </label>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                screenshotInputRef.current?.click();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 text-xs sm:text-sm font-extrabold shadow-2xs cursor-pointer"
            >
              <ImagePlus className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>📸 Загрузить скриншот</span>
            </button>
          </div>

          <textarea
            id="scam-situation-input"
            rows={4}
            value={situationText}
            onChange={(e) => setSituationText(e.target.value)}
            placeholder="Вставьте сюда подозрительное СМС, сообщение из мессенджера или опишите своими словами, кто вам звонил и что просил сделать..."
            className="w-full p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/90 border-2 border-slate-200 dark:border-slate-700 focus:outline-none focus:border-sky-500 text-base sm:text-lg text-slate-900 dark:text-slate-100 leading-relaxed"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleRunTextCheck}
                disabled={isAnalyzingText}
                className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#0284C7] to-[#0369A1] hover:from-[#0369A1] hover:to-[#075985] text-white font-black text-sm sm:text-base shadow-md flex items-center gap-2.5 cursor-pointer transition-transform active:scale-95 disabled:opacity-75"
              >
                <Search className="w-4 h-4" />
                <span>{isAnalyzingText ? 'Проверяем признаки...' : 'Проверить сообщение'}</span>
              </button>

              {isAnalyzingText && (
                <span
                  role="status"
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-xs sm:text-sm font-extrabold text-sky-800 dark:text-sky-200 animate-pulse"
                >
                  ⏳ Индикатор анализа: сверяем текст с базой мошеннических уловок...
                </span>
              )}
            </div>

            {situationText && (
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setSituationText('');
                }}
                className="text-xs sm:text-sm font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
              >
                Очистить поле
              </button>
            )}
          </div>

          {/* Screenshot Inspection Card inside Anti-Scam */}
          {scamImage && (
            <div className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border-2 border-sky-400 space-y-3">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src={scamImage.dataUrl}
                    alt="Скриншот для проверки"
                    className="w-16 h-16 rounded-xl object-cover border border-white shadow-sm"
                  />
                  <div>
                    <div className="text-xs font-black uppercase text-sky-700 dark:text-sky-300">
                      Скриншот прикреплён: {scamImage.name}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Не отправляйте на снимках ПИН-коды и CVC-код карты.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={scamImageLoading}
                    onClick={handleAnalyzeScamImage}
                    className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-black cursor-pointer"
                  >
                    {scamImageLoading ? '⏳ Винни проверяет снимок...' : '🔍 Проверить скриншот у Винни'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScamImage(null);
                      setScamImageReply(null);
                    }}
                    className="p-2 rounded-xl bg-white dark:bg-slate-800 text-slate-600 hover:text-red-600 cursor-pointer"
                    aria-label="Удалить скриншот"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {scamImageReply && (
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700 text-sm sm:text-base text-slate-900 dark:text-slate-100 whitespace-pre-line leading-relaxed">
                  <div className="font-black text-sky-800 dark:text-sky-300 mb-1">
                    🤖 Заключение Винни по вашему скриншоту:
                  </div>
                  {scamImageReply}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Structured Result Card (Calm & Clear) */}
        <div
          ref={resultBoxRef}
          className={`p-5 sm:p-6 rounded-3xl border-2 space-y-4 transition-all ${
            situationResult.riskLevel === 'critical'
              ? 'bg-amber-50/85 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/80'
              : situationResult.riskLevel === 'high'
                ? 'bg-sky-50/85 dark:bg-sky-950/25 border-sky-300 dark:border-sky-800/80'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-block px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider ${
                  situationResult.riskLevel === 'critical'
                    ? 'bg-amber-500 text-slate-950'
                    : situationResult.riskLevel === 'high'
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200'
                }`}
              >
                {situationResult.riskBadge}
              </span>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                Карточка результата анализа
              </span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              {situationResult.headline}
            </h3>
            <p className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
              {situationResult.explanation}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Safe Actions */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 space-y-2">
              <span className="font-black text-sm text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" /> Рекомендации по безопасности:
              </span>
              <ul className="space-y-1.5 text-sm text-slate-800 dark:text-slate-200 font-medium">
                {situationResult.safeActions.map((act, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-emerald-600 font-black">•</span>
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* What Not To Do */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 space-y-2">
              <span className="font-black text-sm text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                <XCircle className="w-4 h-4 text-amber-600 flex-shrink-0" /> Чего делать не следует:
              </span>
              <ul className="space-y-1.5 text-sm text-slate-800 dark:text-slate-200 font-medium">
                {situationResult.whatNotToDo.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-amber-600 font-black">✕</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Official Verification Numbers */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Официальные телефоны для проверки:
            </span>
            {situationResult.officialNumbers.map((num, idx) => (
              <a
                key={idx}
                href={`tel:${num.number}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 hover:border-sky-500 shadow-2xs"
              >
                <PhoneCall className="w-3.5 h-3.5 text-sky-600" />
                <span>{num.name}:</span>
                <span className="text-sky-700 dark:text-sky-400">{num.number}</span>
              </a>
            ))}
          </div>

          {/* Honest Non-100% Disclaimer + Discuss with Vinni CTA */}
          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-slate-200/80 dark:border-slate-700/80">
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug max-w-xl font-semibold">
              ℹ️ {situationResult.disclaimer} Автоматическая проверка оценивает типичные признаки обмана и не заменяет обращение в банк или полицию по официальному номеру.
            </p>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onAskVinni(
                  `Винни, помоги проверить подозрительную ситуацию: «${
                    situationText || 'Мне позвонили незнакомцы и просят код из СМС'
                  }». Это мошенники? Что мне сейчас делать по шагам?`
                );
              }}
              className="py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#0284C7] to-[#0369A1] hover:from-[#0369A1] hover:to-[#075985] text-white font-black text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-md transition-transform active:scale-95 flex-shrink-0 cursor-pointer"
            >
              <VinniFaceIcon size={24} />
              <span>Разобрать ситуацию с Винни</span>
            </button>
          </div>
        </div>
      </section>

      {/* MODULE 2: ПРОВЕРКА ССЫЛОК (URL CHECKER) */}
      <section className="vn-spatial-card p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
            <Globe className="w-6 h-6" />
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs font-black uppercase tracking-wider mb-1">
              Модуль 2 • Проверка ссылок и сайтов
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              Проверка адреса сайта на подделку и фишинг
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              Вставьте ссылку из СМС или мессенджера — анализатор проверит домен, лишние слова, подозрительные зоны (.xyz, .top) и подскажет, можно ли переходить.
            </p>
          </div>
        </div>

        {/* Sample URLs */}
        <div className="flex flex-wrap gap-2">
          {SAMPLE_URLS_FOR_CHECK.map((sample, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                playClickSound();
                incrementScamChecksCounter();
                setUrlInput(sample.url);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition-all ${
                urlInput === sample.url
                  ? 'bg-[#06132E] dark:bg-sky-500 text-white dark:text-slate-950 border-[#06132E]'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
              }`}
            >
              {sample.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              incrementScamChecksCounter();
            }}
            placeholder="Например: https://gosuslugi-vyplaty.xyz"
            aria-label="Адрес ссылки для проверки"
            className="flex-1 px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 font-mono text-sm sm:text-base text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
          />
        </div>

        {/* URL Analysis Result Card */}
        <div
          className={`p-4 sm:p-5 rounded-2xl border-2 space-y-3 ${
            urlAnalysis.riskLevel === 'critical' || urlAnalysis.riskLevel === 'high'
              ? 'bg-red-50/90 dark:bg-red-950/30 border-red-300 dark:border-red-800'
              : urlAnalysis.riskLevel === 'medium'
                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
                : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`px-3 py-1 rounded-full text-xs font-black uppercase ${
                urlAnalysis.riskLevel === 'critical' || urlAnalysis.riskLevel === 'high'
                  ? 'bg-red-600 text-white'
                  : urlAnalysis.riskLevel === 'medium'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-emerald-600 text-white'
              }`}
            >
              {urlAnalysis.riskTitle}
            </span>
            {urlAnalysis.normalizedDomain && (
              <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300">
                Домен: {urlAnalysis.normalizedDomain}
              </span>
            )}
          </div>

          <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100">
            {urlAnalysis.summary}
          </h3>

          {urlAnalysis.warningSigns.length > 0 && (
            <ul className="space-y-1.5 text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium">
              {urlAnalysis.warningSigns.map((r: string, i: number) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="font-black">•</span>
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200">
            🛡️ Рекомендация: {urlAnalysis.safeActions[0] || urlAnalysis.disclaimer}
          </div>
        </div>
      </section>

      {/* MODULE 2.5: ПРОВЕРКА ЭЛЕКТРОННЫХ ПИСЕМ (EMAIL PHISHING ANALYZER) */}
      <section className="vn-spatial-card p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-center shrink-0">
            <Mail className="w-6 h-6" />
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 text-xs font-black uppercase tracking-wider mb-1">
              Модуль 2.5 • Проверка подозрительных писем (Email)
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              Проверка электронного письма на подделку отправителя и опасные вложения
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              Укажите адрес отправителя, тему и текст письма — Винни проверит, не маскируются ли мошенники под Госуслуги или банк с бесплатной почты.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300 mb-1">
              Адрес отправителя (От кого):
            </label>
            <input
              type="text"
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              placeholder="Например: gosuslugi.help@gmail.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs sm:text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300 mb-1">
              Тема письма:
            </label>
            <input
              type="text"
              value={emailSubject}
              onChange={(e) => setEmailSubject(e.target.value)}
              placeholder="Тема письма"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300 mb-1">
            Текст письма или название вложенного файла:
          </label>
          <textarea
            rows={2}
            value={emailBody}
            onChange={(e) => setEmailBody(e.target.value)}
            className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white"
          />
        </div>

        <div
          className={`p-4 rounded-2xl border-2 space-y-2 ${
            emailAnalysis.riskLevel === 'critical' || emailAnalysis.riskLevel === 'high'
              ? 'bg-red-50/90 dark:bg-red-950/30 border-red-300 dark:border-red-800'
              : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-black">
              {emailAnalysis.riskTitle}
            </span>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {emailAnalysis.confidenceNote}
            </span>
          </div>
          <p className="text-sm font-black text-slate-900 dark:text-white">{emailAnalysis.summary}</p>
          <ul className="space-y-1 text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium">
            {emailAnalysis.warningSigns.map((w, idx) => (
              <li key={idx}>• {w}</li>
            ))}
          </ul>
          <p className="text-[11px] font-semibold text-slate-500 pt-1">ℹ️ {emailAnalysis.disclaimer}</p>
        </div>
      </section>

      {/* MODULE 2.6: ИНТЕРАКТИВНЫЙ СИМУЛЯТОР МОШЕННИЧЕСКОГО ЗВОНКА */}
      <section className="vn-spatial-card p-5 sm:p-7 rounded-3xl bg-gradient-to-br from-slate-900 via-[#0A214C] to-[#06132E] text-white border border-sky-400/40 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <PhoneIncoming className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-amber-300">
                Тренажёр безопасности • Симулятор мошеннического звонка
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                Потренируйтесь распознавать обман по телефону
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {SCAM_CALL_SIMULATOR_SCENARIOS.map((sc, idx) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSimIndex(idx);
                  setSimChoiceIdx(null);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                  simIndex === idx
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                Звонок #{idx + 1}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 sm:p-5 rounded-2xl bg-white/10 border border-white/20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black uppercase text-sky-300">
              📞 Входящий звонок: {currentCallSim.callerTitle}
            </span>
            <button
              type="button"
              onClick={() => speakText(currentCallSim.callerSpeech)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Прослушать голос звонящего
            </button>
          </div>

          <p className="text-base sm:text-lg font-extrabold text-amber-100 leading-relaxed">
            {currentCallSim.callerSpeech}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            {currentCallSim.options.map((opt, idx) => {
              const selected = simChoiceIdx === idx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setSimChoiceIdx(idx);
                  }}
                  className={`p-4 rounded-2xl border-2 text-left text-xs sm:text-sm font-black transition-all cursor-pointer ${
                    selected
                      ? opt.isSafe
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                        : 'bg-rose-600 text-white border-rose-300'
                      : 'bg-white/10 hover:bg-white/20 text-white border-white/25'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {simChoiceIdx !== null && (
            <div
              className={`p-4 rounded-2xl font-bold text-sm sm:text-base ${
                currentCallSim.options[simChoiceIdx].isSafe
                  ? 'bg-emerald-500/20 border border-emerald-300 text-emerald-100'
                  : 'bg-rose-500/25 border border-rose-300 text-rose-100'
              }`}
            >
              {currentCallSim.options[simChoiceIdx].feedback}
            </div>
          )}
        </div>

        {/* 5 Golden Call Rules & Post-Scam Plan */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-2xl bg-white/5 border border-white/15 space-y-2">
            <h3 className="text-sm font-black text-sky-200 uppercase">
              5 золотых правил при подозрительном звонке:
            </h3>
            <ul className="space-y-1.5 text-xs text-sky-100">
              {SUSPICIOUS_CALL_RULES.map((rule) => (
                <li key={rule.id}>
                  <strong>{rule.title}:</strong> {rule.description}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-2xl bg-amber-400/15 border border-amber-300/40 space-y-2">
            <h3 className="text-sm font-black text-amber-300 uppercase">
              🚨 Что делать, если вы УЖЕ назвали код или перевели деньги:
            </h3>
            <ol className="space-y-1.5 text-xs text-amber-50">
              {POST_SCAM_STEP_BY_STEP_PLAN.map((st) => (
                <li key={st.step}>
                  <strong>Шаг {st.step}. {st.title}:</strong> {st.action}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* MODULE 3: ПОМОЩЬ ПРИ ВЗЛОМЕ (ACCOUNT RECOVERY GUIDES) */}
      <section className="vn-spatial-card p-5 sm:p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center shrink-0">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 text-xs font-black uppercase tracking-wider mb-1">
              Модуль 3 • Экстренная помощь при взломе аккаунтов
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
              Что делать, если взломали мессенджер, Госуслуги, почту или соцсети
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              Выберите сервис — откроется спокойный пошаговый план восстановления доступа и отключения чужих устройств.
            </p>
          </div>
        </div>

        {/* 5 Recovery Guide Tabs */}
        <div className="flex flex-wrap gap-2">
          {ACCOUNT_RECOVERY_GUIDES.map((guide) => {
            const active = guide.id === activeRecoveryGuide.id;
            return (
              <button
                key={guide.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSelectedRecoveryId(guide.id);
                }}
                className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold border transition-all cursor-pointer flex items-center gap-2 ${
                  active
                    ? 'bg-[#06132E] dark:bg-sky-500 text-white dark:text-slate-950 border-[#06132E] shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                }`}
              >
                <span>{guide.icon}</span>
                <span>{guide.shortTitle}</span>
              </button>
            );
          })}
        </div>

        {/* Active Recovery Guide Card */}
        <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
              {activeRecoveryGuide.icon} {activeRecoveryGuide.title}
            </h3>
            {activeRecoveryGuide.officialSupportContact && (
              <span className="px-3.5 py-1.5 rounded-xl bg-sky-100 dark:bg-sky-900/60 text-sky-900 dark:text-sky-200 text-xs font-black inline-flex items-center gap-1.5">
                <PhoneCall className="w-3.5 h-3.5" />
                <span>
                  {activeRecoveryGuide.officialSupportContact.label}:{' '}
                  {activeRecoveryGuide.officialSupportContact.phoneOrUrl}
                </span>
              </span>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-200">
            ⚡ Первое действие прямо сейчас: {activeRecoveryGuide.immediateSteps[0]}
          </div>

          <ol className="space-y-2 text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium">
            {activeRecoveryGuide.immediateSteps.map((step: string, idx: number) => (
              <li
                key={idx}
                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5"
              >
                <span className="w-6 h-6 rounded-lg bg-sky-600 text-white font-black text-xs flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Как завершить чужие сеансы и включить 2FA:{' '}
              {activeRecoveryGuide.howToTerminateSessions[0]} • {activeRecoveryGuide.howToEnable2FA[0]}
            </span>
          </div>
        </div>
      </section>

      {/* MODULE 4: ПОЛЕЗНЫЕ ПРОВЕРЕННЫЕ КОНТАКТЫ И ОФИЦИАЛЬНЫЕ САЙТЫ */}
      <section className="vn-spatial-card p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100">
            Модуль 4 • Официальные проверенные сайты и телефоны помощи
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs sm:text-sm">
          <a
            href="https://www.gosuslugi.ru"
            target="_blank"
            rel="noopener noreferrer"
            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-sky-400 flex items-center justify-between font-extrabold text-slate-900 dark:text-slate-100"
          >
            <span>🏛️ Госуслуги (gosuslugi.ru)</span>
            <ExternalLink className="w-4 h-4 text-sky-600" />
          </a>
          <a
            href="tel:112"
            className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-between font-extrabold text-red-900 dark:text-red-200"
          >
            <span>🚨 Экстренная служба 112</span>
            <PhoneCall className="w-4 h-4 text-red-600" />
          </a>
          <a
            href="tel:900"
            className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between font-extrabold text-emerald-900 dark:text-emerald-200"
          >
            <span>🏦 СберБанк (номер 900)</span>
            <PhoneCall className="w-4 h-4 text-emerald-600" />
          </a>
          <a
            href="tel:88001000001"
            className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between font-extrabold text-sky-900 dark:text-sky-200"
          >
            <span>🏛️ Социальный фонд РФ</span>
            <PhoneCall className="w-4 h-4 text-sky-600" />
          </a>
        </div>
      </section>

      {/* Quick Search */}
      <div className="relative">
        <Search className="absolute left-4 top-3.5 w-5 h-5 text-slate-400 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по 13 схемам обмана (например: поддельное приложение банка, код из смс, Авито, безопасный счет)..."
          className="w-full pl-12 pr-4 py-3 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl focus:outline-none focus:border-red-500 text-base"
        />
      </div>

      {/* Topics Accordion List */}
      <div className="space-y-4">
        {filteredTopics.map((topic) => {
          const isExpanded = expandedId === topic.id;

          return (
            <div
              key={topic.id}
              className={`rounded-3xl border transition-all ${
                isExpanded
                  ? 'bg-white dark:bg-slate-900 border-red-400 dark:border-red-800 shadow-md'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
              }`}
            >
              <button
                onClick={() => toggleExpand(topic.id)}
                className="w-full p-5 sm:p-6 text-left flex items-start justify-between gap-4 focus:outline-none"
              >
                <div className="flex items-start gap-3.5">
                  <span className="text-2xl flex-shrink-0">{topic.icon || '🛡️'}</span>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                        {topic.title}
                      </h2>
                      {topic.urgency === 'critical' && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-black">
                          Опасно!
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{topic.summary}</p>
                  </div>
                </div>

                <div className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex-shrink-0">
                  {isExpanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
                </div>
              </button>

              {isExpanded && (
                <div className="px-5 sm:px-6 pb-6 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-4 animate-in fade-in">
                  {/* Danger Signs */}
                  <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50">
                    <span className="font-extrabold text-sm text-red-900 dark:text-red-200 flex items-center gap-1.5 mb-2">
                      <AlertTriangle className="w-4 h-4 text-red-600" /> Признаки опасности:
                    </span>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-red-950 dark:text-red-100">
                      {topic.dangerSigns.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Immediate Action */}
                  <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50">
                    <span className="font-extrabold text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 mb-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Что делать немедленно:
                    </span>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-emerald-950 dark:text-emerald-100 font-medium">
                      {topic.immediateAction.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  {/* What NOT to do */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <span className="font-extrabold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5 mb-2">
                      <XCircle className="w-4 h-4 text-slate-500" /> Чего категорически НЕ делать:
                    </span>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                      {topic.whatNotToDo.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Where to report & Evidence to save */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                    <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      <span className="font-bold block text-slate-900 dark:text-slate-100 mb-1">
                        Куда обращаться:
                      </span>
                      <p className="text-slate-600 dark:text-slate-400">{topic.whereToReport.join(', ')}</p>
                    </div>
                    <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      <span className="font-bold block text-slate-900 dark:text-slate-100 mb-1">
                        Что сохранить:
                      </span>
                      <p className="text-slate-600 dark:text-slate-400">{topic.evidenceToSave.join(', ')}</p>
                    </div>
                  </div>

                  {/* Ask Vinni about this scam */}
                  <button
                    onClick={() => {
                      playClickSound();
                      onAskVinni(
                        `Мне кажется, столкнулся со схемой: «${topic.title}». Подскажи, пожалуйста, как безопасно поступить?`
                      );
                    }}
                    className="w-full py-4 px-5 rounded-2xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-base sm:text-lg flex items-center justify-center gap-2 shadow-md transition-transform active:scale-95 cursor-pointer"
                  >
                    <span>Написать Винни — как поступить в этой ситуации</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
