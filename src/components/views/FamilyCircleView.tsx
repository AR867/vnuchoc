import React, { useState, useEffect } from 'react';
import {
  Users,
  Link2,
  Copy,
  Check,
  ShieldCheck,
  UserPlus,
  BookOpen,
  Trash2,
  Settings2,
  Lock,
  Sparkles,
  ArrowRight,
  Bell,
  GraduationCap,
  MessageCircleHeart,
  ExternalLink,
  X,
  Video,
  Camera,
  Mic,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { api } from '../../services/api';
import { VinniSectionCompanion } from '../VinniMascot';
import { ALL_INSTRUCTIONS as INSTRUCTIONS } from '../../data/instructions';
import { ACADEMY_LESSONS } from '../../data/academyData';
import {
  FamilyRole,
  FAMILY_ROLE_LABELS,
  FAMILY_PRIVACY_GUARANTEES,
  normalizeInviteCode,
  isValidInviteCode,
  buildFamilyInviteLink,
  FamilyLinkRecord,
  SharedFamilyItemType,
  SharedFamilyItem,
} from '../../utils/familyCircle';

interface FamilyCircleViewProps {
  onOpenInstructionById: (id: string) => void;
  onNavigateProfile: () => void;
  onNavigate?: (view: any) => void;
}

const LOCAL_FAMILY_STORAGE_KEY = 'vnuchok_local_family_links_v1';

export const FamilyCircleView: React.FC<FamilyCircleViewProps> = ({
  onOpenInstructionById,
  onNavigateProfile,
  onNavigate,
}) => {
  const { user } = useAuth();
  const { playClickSound, settings, updateSettings } = useSettings();

  const [selectedRole, setSelectedRole] = useState<FamilyRole>('primary');
  const [links, setLinks] = useState<FamilyLinkRecord[]>([]);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [familyAction, setFamilyAction] = useState<
    'idle' | 'invite_created' | 'invite_accepted' | 'item_shared'
  >('idle');
  const [eventTriggerKey, setEventTriggerKey] = useState(0);

  const triggerFamilyReaction = (
    act: 'invite_created' | 'invite_accepted' | 'item_shared'
  ) => {
    setFamilyAction(act);
    setEventTriggerKey((k) => k + 1);
  };

  // Relative Help Mode ("Режим помощи родственников") state
  const [shareType, setShareType] = useState<SharedFamilyItemType>('instruction');
  const [selectedInstructionId, setSelectedInstructionId] = useState<string>(
    INSTRUCTIONS[0]?.id || 'gosuslugi-doctor'
  );
  const [selectedLessonId, setSelectedLessonId] = useState<string>(
    ACADEMY_LESSONS[0]?.id || 'les-smartphone-1'
  );
  const [customTitle, setCustomTitle] = useState('');
  const [customUrl, setCustomUrl] = useState('https://www.gosuslugi.ru');
  const [reminderDate, setReminderDate] = useState('20 число месяца');
  const [reminderTime, setReminderTime] = useState('11:00');
  const [shareNote, setShareNote] = useState('');

  // Family Video Meetings state (Stage 8 — December 2026)
  const [videoRooms, setVideoRooms] = useState<any[]>([]);
  const [newRoomTitle, setNewRoomTitle] = useState('Вечерний созвон с семьёй');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [mediaCheckStatus, setMediaCheckStatus] = useState<'idle' | 'checking' | 'ready' | 'error'>('idle');
  const [mediaCheckMessage, setMediaCheckMessage] = useState<string>('');

  const loadVideoRooms = async () => {
    const rooms = await api.getFamilyVideoRooms();
    setVideoRooms(rooms);
  };

  useEffect(() => {
    loadVideoRooms();
  }, []);

  const handleCheckCameraAndMic = async () => {
    playClickSound();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaCheckStatus('error');
      setMediaCheckMessage('В этом браузере проверка камеры недоступна, но вы можете войти в комнату видеовстречи по ссылке.');
      return;
    }
    setMediaCheckStatus('checking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMediaCheckStatus('ready');
      setMediaCheckMessage('✓ Камера и микрофон работают отлично! Вы готовы к семейному видеозвонку.');
    } catch {
      setMediaCheckStatus('error');
      setMediaCheckMessage('Не удалось получить доступ к камере или микрофону. Проверьте разрешения браузера в верхней строке.');
    }
  };

  const handleCreateVideoRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setCreatingRoom(true);
    const res = await api.createFamilyVideoRoom(
      newRoomTitle.trim() || 'Семейная видеовстреча Внучок',
      user?.username || 'Родной человек'
    );
    setCreatingRoom(false);
    if (res.room) {
      await loadVideoRooms();
      setStatusMsg({
        type: 'ok',
        text: `Создана комната видеовстречи «${res.room.title}» (код: ${res.room.roomCode}). Скопируйте ссылку для родных!`,
      });
    } else {
      setStatusMsg({
        type: 'err',
        text:
          res.error === 'unauthorized'
            ? 'Войдите в аккаунт, чтобы создать семейную видеовстречу. Комнаты видят только участники вашей семьи.'
            : res.message || 'Не удалось создать комнату видеовстречи. Попробуйте ещё раз чуть позже.',
      });
    }
  };

  // Auto-read ?invite=FAM-... from URL if present
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const inv = params.get('invite');
      if (inv) {
        setInviteCodeInput(normalizeInviteCode(inv));
        setSelectedRole('helper');
      }
    } catch {
      // ignore
    }
  }, []);

  const loadLinks = async () => {
    if (user) {
      const serverLinks = await api.getFamilyLinks();
      setLinks(serverLinks);
    } else {
      try {
        const raw = localStorage.getItem(LOCAL_FAMILY_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setLinks(parsed);
        }
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    loadLinks();
  }, [user]);

  const saveLocalLinks = (next: FamilyLinkRecord[]) => {
    setLinks(next);
    try {
      localStorage.setItem(LOCAL_FAMILY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleCreateInvite = async () => {
    playClickSound();
    setStatusMsg(null);
    if (user) {
      const res = await api.createFamilyInvite();
      if (res.link) {
        await loadLinks();
        triggerFamilyReaction('invite_created');
        setStatusMsg({
          type: 'ok',
          text: `Создан код приглашения ${res.link.inviteCode}. Отправьте ссылку родственнику!`,
        });
      } else {
        setStatusMsg({ type: 'err', text: res.message || 'Не удалось создать приглашение.' });
      }
    } else {
      const existing = links.find((l) => l.status === 'pending');
      if (existing) {
        triggerFamilyReaction('invite_created');
        setStatusMsg({
          type: 'ok',
          text: `У вас уже создан код приглашения: ${existing.inviteCode}`,
        });
        return;
      }
      const randomHex = Math.random().toString(16).substring(2, 8).toUpperCase();
      const newLink: FamilyLinkRecord = {
        id: `local_fam_${Date.now()}`,
        inviteCode: `FAM-${randomHex}`,
        primaryUserId: 'guest_primary',
        primaryUsername: 'Основной пользователь (Гость)',
        relationLabel: 'Родственник',
        helperRole: 'helper',
        status: 'pending',
        permissions: {
          allowSettingsHelp: true,
          allowShareInstructions: true,
          allowSharedReminders: true,
          allowSendTips: true,
        },
        sharedItems: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      saveLocalLinks([newLink, ...links]);
      triggerFamilyReaction('invite_created');
      setStatusMsg({
        type: 'ok',
        text: `Создан код приглашения ${newLink.inviteCode}. Скопируйте ссылку и отправьте близкому человеку!`,
      });
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    playClickSound();
    setStatusMsg(null);
    const clean = normalizeInviteCode(inviteCodeInput);
    if (!isValidInviteCode(clean)) {
      setStatusMsg({
        type: 'err',
        text: 'Укажите корректный код приглашения в формате FAM-1A2B3C.',
      });
      return;
    }

    if (user) {
      const res = await api.acceptFamilyInvite(clean);
      if (res.link) {
        setInviteCodeInput('');
        await loadLinks();
        triggerFamilyReaction('invite_accepted');
        setStatusMsg({
          type: 'ok',
          text: 'Семейная связь успешно установлена! Теперь вы можете делиться полезными инструкциями, подсказками и напоминаниями.',
        });
      } else {
        setStatusMsg({
          type: 'err',
          text: res.message || 'Приглашение не найдено или уже использовано.',
        });
      }
    } else {
      const matching = links.find((l) => normalizeInviteCode(l.inviteCode) === clean);
      if (matching) {
        const updated = links.map((l) =>
          l.id === matching.id
            ? {
                ...l,
                status: 'active' as const,
                helperUserId: 'guest_helper',
                helperUsername:
                  selectedRole === 'coordinator' ? 'Координатор семьи' : 'Родственник-помощник',
                helperRole: selectedRole === 'coordinator' ? ('coordinator' as const) : ('helper' as const),
                updatedAt: Date.now(),
              }
            : l
        );
        saveLocalLinks(updated);
      } else {
        const createdActive: FamilyLinkRecord = {
          id: `local_fam_${Date.now()}`,
          inviteCode: clean,
          primaryUserId: 'relative_primary',
          primaryUsername: 'Родной человек',
          helperUserId: 'guest_helper',
          helperUsername:
            selectedRole === 'coordinator' ? 'Координатор семьи' : 'Родственник-помощник',
          helperRole: selectedRole === 'coordinator' ? 'coordinator' : 'helper',
          relationLabel: 'Родственник',
          status: 'active',
          permissions: {
            allowSettingsHelp: true,
            allowShareInstructions: true,
            allowSharedReminders: true,
            allowSendTips: true,
          },
          sharedItems: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        saveLocalLinks([createdActive, ...links]);
      }
      setInviteCodeInput('');
      triggerFamilyReaction('invite_accepted');
      setStatusMsg({
        type: 'ok',
        text: `Код ${clean} подтверждён! Семейная связь активна.`,
      });
    }
  };

  const handleTogglePermission = async (
    link: FamilyLinkRecord,
    field: 'allowSettingsHelp' | 'allowShareInstructions' | 'allowSharedReminders' | 'allowSendTips'
  ) => {
    playClickSound();
    const currentVal = link.permissions[field] ?? true;
    const nextVal = !currentVal;
    if (user && !link.id.startsWith('local_')) {
      const res = await api.updateFamilyPermissions(link.id, { [field]: nextVal });
      if (res.link) {
        await loadLinks();
      } else if (res.message) {
        setStatusMsg({ type: 'err', text: res.message });
      }
    } else {
      const updated = links.map((l) =>
        l.id === link.id
          ? {
              ...l,
              permissions: { ...l.permissions, [field]: nextVal },
              updatedAt: Date.now(),
            }
          : l
      );
      saveLocalLinks(updated);
    }
  };

  const handleSendFamilyHelpItem = async (link: FamilyLinkRecord) => {
    playClickSound();

    // Check granular permission
    if (shareType === 'instruction' || shareType === 'lesson') {
      if (!link.permissions.allowShareInstructions) {
        setStatusMsg({
          type: 'err',
          text: 'Разрешение на отправку инструкций и уроков отключено основным пользователем.',
        });
        return;
      }
    } else if (shareType === 'reminder') {
      if (link.permissions.allowSharedReminders === false) {
        setStatusMsg({
          type: 'err',
          text: 'Разрешение на общие семейные напоминания отключено основным пользователем.',
        });
        return;
      }
    } else if (shareType === 'tip' || shareType === 'link') {
      if (link.permissions.allowSendTips === false) {
        setStatusMsg({
          type: 'err',
          text: 'Разрешение на отправку подсказок и ссылок отключено основным пользователем.',
        });
        return;
      }
    }

    let payloadTitle = '';
    let payloadInstId = '';
    let payloadLessonId: string | undefined;
    let payloadUrl: string | undefined;
    let payloadRemDate: string | undefined;
    let payloadRemTime: string | undefined;

    if (shareType === 'instruction') {
      const inst = INSTRUCTIONS.find((i) => i.id === selectedInstructionId);
      if (!inst) return;
      payloadTitle = inst.title;
      payloadInstId = inst.id;
    } else if (shareType === 'lesson') {
      const les = ACADEMY_LESSONS.find((l) => l.id === selectedLessonId);
      if (!les) return;
      payloadTitle = `Урок Академии: ${les.title}`;
      payloadLessonId = les.id;
    } else if (shareType === 'tip') {
      if (!customTitle.trim() && !shareNote.trim()) {
        setStatusMsg({ type: 'err', text: 'Напишите текст подсказки или объяснения для близкого.' });
        return;
      }
      payloadTitle = customTitle.trim() || 'Простая подсказка от близкого человека';
    } else if (shareType === 'link') {
      if (!customUrl.trim()) {
        setStatusMsg({ type: 'err', text: 'Укажите адрес проверенного сайта.' });
        return;
      }
      payloadTitle = customTitle.trim() || `Проверенная ссылка: ${customUrl.trim()}`;
      payloadUrl = customUrl.trim();
    } else if (shareType === 'reminder') {
      if (!customTitle.trim()) {
        setStatusMsg({ type: 'err', text: 'Напишите, о каком деле напомнить родственнику.' });
        return;
      }
      payloadTitle = customTitle.trim();
      payloadRemDate = reminderDate.trim() || 'По расписанию';
      payloadRemTime = reminderTime || '11:00';
    }

    if (user && !link.id.startsWith('local_')) {
      const res = await api.shareFamilyInstruction(link.id, {
        type: shareType,
        instructionId: payloadInstId || '',
        title: payloadTitle,
        note: shareNote.trim() || undefined,
        externalUrl: payloadUrl,
        lessonId: payloadLessonId,
        reminderDate: payloadRemDate,
        reminderTime: payloadRemTime,
      });
      if (res.link) {
        setShareNote('');
        setCustomTitle('');
        await loadLinks();
        triggerFamilyReaction('item_shared');
        setStatusMsg({
          type: 'ok',
          text: `Отправлено в Семейный круг: «${payloadTitle}». Получатель сможет принять или отклонить помощь.`,
        });
      }
    } else {
      const newShared: SharedFamilyItem = {
        id: `sh_${Date.now()}`,
        type: shareType,
        instructionId: payloadInstId,
        instructionTitle: payloadTitle,
        fromUsername:
          user?.username ||
          (selectedRole === 'helper'
            ? 'Родственник-помощник'
            : selectedRole === 'coordinator'
              ? 'Координатор семьи'
              : 'Основной пользователь'),
        note: shareNote.trim() || '',
        externalUrl: payloadUrl,
        lessonId: payloadLessonId,
        reminderDate: payloadRemDate,
        reminderTime: payloadRemTime,
        status: 'pending',
        createdAt: Date.now(),
      };
      const updated = links.map((l) => {
        if (l.id !== link.id) return l;
        const currentItems = (l as any).sharedInstructions || l.sharedItems || [];
        return {
          ...l,
          sharedItems: [newShared, ...currentItems],
          updatedAt: Date.now(),
        };
      });
      saveLocalLinks(updated);
      setShareNote('');
      setCustomTitle('');
      triggerFamilyReaction('item_shared');
      setStatusMsg({
        type: 'ok',
        text: `Добавлено в Семейный круг: «${payloadTitle}». Получатель сам решает, принять ли помощь.`,
      });
    }
  };

  const handleRespondSharedItem = async (
    link: FamilyLinkRecord,
    item: SharedFamilyItem,
    decision: 'accepted' | 'declined'
  ) => {
    playClickSound();
    // If accepted and it's a reminder, also add it to local reminders so it appears in Smart Planner
    if (decision === 'accepted' && item.type === 'reminder') {
      try {
        const raw = localStorage.getItem('vnuchok_reminders_v1');
        const currentRems = raw ? JSON.parse(raw) : [];
        const newRem = {
          id: `rem_fam_${Date.now()}`,
          title: `👨‍👩‍👧 ${item.instructionTitle}`,
          dateOrDay: item.reminderDate || 'Семейное напоминание',
          time: item.reminderTime || '11:00',
          repeat: 'once' as const,
          priority: 'high' as const,
          sharedWithFamily: true,
          completed: false,
          createdAt: Date.now(),
        };
        localStorage.setItem('vnuchok_reminders_v1', JSON.stringify([newRem, ...currentRems]));
      } catch {}
    }

    if (user && !link.id.startsWith('local_') && item.id) {
      const res = await api.respondToFamilyItem(link.id, item.id, decision);
      if (res.link) {
        await loadLinks();
      }
    } else {
      const updated = links.map((l) => {
        if (l.id !== link.id) return l;
        const currentItems: SharedFamilyItem[] =
          (l as any).sharedInstructions || l.sharedItems || [];
        const nextItems = currentItems.map((sh) =>
          (sh.id && sh.id === item.id) || sh.createdAt === item.createdAt
            ? { ...sh, status: decision }
            : sh
        );
        return {
          ...l,
          sharedItems: nextItems,
          updatedAt: Date.now(),
        };
      });
      saveLocalLinks(updated);
    }

    if (decision === 'accepted') {
      triggerFamilyReaction('invite_accepted');
    }

    setStatusMsg({
      type: 'ok',
      text:
        decision === 'accepted'
          ? `Вы приняли помощь: «${item.instructionTitle}»!`
          : `Предложение «${item.instructionTitle}» отклонено.`,
    });
  };

  const handleRevokeLink = async (linkId: string) => {
    playClickSound();
    if (user && !linkId.startsWith('local_')) {
      await api.revokeFamilyLink(linkId);
      await loadLinks();
    } else {
      const filtered = links.filter((l) => l.id !== linkId);
      saveLocalLinks(filtered);
    }
    setStatusMsg({
      type: 'ok',
      text: 'Семейная связь отключена. Все выданные разрешения немедленно отозваны.',
    });
  };

  const handleCopyInviteLink = (inviteCode: string) => {
    playClickSound();
    const fullUrl = buildFamilyInviteLink(window.location.origin, inviteCode);
    navigator.clipboard.writeText(fullUrl);
    setCopiedCode(inviteCode);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-in fade-in pb-12">
      {/* Header Banner */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-r from-[#06132E] via-[#0A214C] to-[#0284C7] text-white shadow-xl border border-sky-400/30 space-y-4">
        <div className="flex items-start sm:items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <Users className="w-9 h-9 text-white" />
          </div>
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider bg-sky-400/20 border border-sky-300/30 px-3 py-1 rounded-full mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-sky-300" /> Внучок 6.0 • Семейная экосистема и режим помощи
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight">
              Семейный круг «Внучок»
            </h1>
            <p className="text-sm sm:text-base text-sky-100 font-medium mt-1 max-w-2xl">
              Безопасное цифровое пространство для семьи: делитесь инструкциями, простыми объяснениями, проверенными ссылками, уроками Академии и семейными напоминаниями — строго с добровольного согласия.
            </p>
          </div>
        </div>
      </div>

      {/* Contextual Vinni 8.0 Companion in Family Circle */}
      <VinniSectionCompanion
        section="family"
        familyAction={familyAction}
        familyLinksCount={links.length}
        eventTriggerKey={eventTriggerKey}
      />

      {/* Role Selector: Основной пользователь / Родственник-помощник / Координатор семьи */}
      <section className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
            1. Выберите вашу роль в Семейном круге
          </h2>
          {!user && (
            <button
              type="button"
              onClick={() => {
                playClickSound();
                onNavigateProfile();
              }}
              className="text-xs sm:text-sm font-extrabold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Войти в аккаунт для синхронизации между устройствами →
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {(['primary', 'helper', 'coordinator'] as FamilyRole[]).map((roleKey) => {
            const info = FAMILY_ROLE_LABELS[roleKey];
            const active = selectedRole === roleKey;
            return (
              <button
                key={roleKey}
                type="button"
                onClick={() => {
                  playClickSound();
                  setSelectedRole(roleKey);
                }}
                className={`p-4 sm:p-5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
                  active
                    ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 ring-2 ring-sky-200 dark:ring-sky-900'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-sky-300'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="font-black text-base sm:text-lg text-slate-900 dark:text-slate-100">
                      {roleKey === 'primary' ? '👵👴 ' : roleKey === 'helper' ? '🤝 ' : '🧭 '}
                      {info.title}
                    </span>
                    {active && (
                      <span className="px-2 py-0.5 rounded-lg bg-sky-600 text-white text-[11px] font-black shrink-0">
                        Выбрано
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
                    {info.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Status Alert */}
      {statusMsg && (
        <div
          className={`p-4 rounded-2xl border-2 font-bold text-sm sm:text-base flex items-center justify-between gap-3 ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-950 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/50 border-red-400 text-red-950 dark:text-red-200'
          }`}
        >
          <span>{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-xs underline font-extrabold cursor-pointer"
          >
            Скрыть
          </button>
        </div>
      )}

      {/* Invite & Link Accounts Panel */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Create Invite Link */}
        <div className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-sky-200 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase text-sky-700 dark:text-sky-400">
              <UserPlus className="w-4 h-4" /> Создание семейной группы
            </div>
            <h3 className="text-xl font-black text-slate-900 dark:text-slate-100">
              Пригласить родственника по коду
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Нажмите кнопку ниже, чтобы получить персональный код и ссылку-приглашение. Отправьте её внуку, дочери или сыну в MAX, Telegram или СМС.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCreateInvite}
            className="w-full py-3.5 px-5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-black text-base flex items-center justify-center gap-2 shadow-md transition-transform active:scale-95 cursor-pointer"
          >
            <Link2 className="w-5 h-5" />
            <span>Создать ссылку-приглашение</span>
          </button>
        </div>

        {/* Accept Invite Code */}
        <form
          onSubmit={handleAcceptInvite}
          className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-emerald-200 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4"
        >
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4" /> Принятие приглашения
            </div>
            <h3 className="text-xl font-black text-slate-900 dark:text-slate-100">
              У меня есть код приглашения
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Введите код, который прислал ваш родственник (например, <strong>FAM-8A4B2C</strong>), чтобы вступить в Семейный круг.
            </p>
            <input
              type="text"
              value={inviteCodeInput}
              onChange={(e) => setInviteCodeInput(e.target.value)}
              placeholder="Например: FAM-1A2B3C"
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 font-black text-base uppercase tracking-wider text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base flex items-center justify-center gap-2 shadow-md transition-transform active:scale-95 cursor-pointer"
          >
            <Check className="w-5 h-5" />
            <span>Принять приглашение и связать аккаунты</span>
          </button>
        </form>
      </div>

      {/* SECTION 1.5: СЕМЕЙНЫЕ ВИДЕОВСТРЕЧИ (FAMILY VIDEO MEETINGS) */}
      <section className="p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-indigo-950 via-[#0B1E44] to-[#06132E] text-white border-2 border-indigo-400/40 shadow-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/30 border border-indigo-300/40 flex items-center justify-center shrink-0">
              <Video className="w-6 h-6 text-indigo-200" />
            </div>
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-indigo-300">
                Внучок 10.0 • Живое общение с близкими
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                Семейные видеовстречи в один клик
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCheckCameraAndMic}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
          >
            <Camera className="w-4 h-4 text-sky-300" />
            <Mic className="w-4 h-4 text-emerald-300" />
            <span>Проверить камеру и микрофон перед звонком</span>
          </button>
        </div>

        {mediaCheckStatus !== 'idle' && (
          <div
            className={`p-3.5 rounded-2xl text-xs sm:text-sm font-bold ${
              mediaCheckStatus === 'ready'
                ? 'bg-emerald-500/20 border border-emerald-300 text-emerald-100'
                : mediaCheckStatus === 'error'
                ? 'bg-amber-500/20 border border-amber-300 text-amber-100'
                : 'bg-white/10 text-sky-100'
            }`}
          >
            {mediaCheckStatus === 'checking' ? 'Проверяем доступ к камере и микрофону...' : mediaCheckMessage}
          </div>
        )}

        <form onSubmit={handleCreateVideoRoom} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={newRoomTitle}
            onChange={(e) => setNewRoomTitle(e.target.value)}
            placeholder="Название семейного созвона (например: Поговорить с внуками)"
            className="flex-1 px-4 py-3 rounded-xl bg-white/10 border border-white/25 text-white placeholder:text-indigo-200/70 font-bold text-sm"
          />
          <button
            type="submit"
            disabled={creatingRoom}
            className="px-5 py-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-black text-sm shrink-0 cursor-pointer"
          >
            {creatingRoom ? 'Создаём комнату...' : '📹 Создать комнату видеовстречи'}
          </button>
        </form>

        {videoRooms.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {videoRooms.slice(0, 4).map((room) => (
              <div
                key={room.id}
                className="p-4 rounded-2xl bg-white/10 border border-white/20 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-extrabold text-indigo-200">
                    Код комнаты: {room.roomCode} • Создал(а): {room.hostName}
                  </div>
                  <div className="font-black text-base text-white mt-0.5">{room.title}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={room.joinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs inline-flex items-center gap-1.5"
                  >
                    <Video className="w-4 h-4" />
                    Войти в видеовстречу
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(room.joinUrl);
                      setStatusMsg({
                        type: 'ok',
                        text: `Ссылка на видеовстречу «${room.title}» скопирована! Отправьте её родным.`,
                      });
                    }}
                    className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs cursor-pointer"
                  >
                    Скопировать ссылку
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Active & Pending Family Connections */}
      <section className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
        <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100">
          2. Участники Семейного круга и Режим помощи родственников
        </h2>

        {links.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
            <p className="text-base font-extrabold text-slate-700 dark:text-slate-200">
              У вас пока нет активных семейных подключений
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
              Нажмите «Создать ссылку-приглашение» выше или введите код от родственника, чтобы настроить совместную помощь.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {links.map((link) => {
              const inviteUrl = buildFamilyInviteLink(window.location.origin, link.inviteCode);
              const sharedList: SharedFamilyItem[] =
                (link as any).sharedInstructions || link.sharedItems || [];

              return (
                <div
                  key={link.id}
                  className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border-2 border-slate-200 dark:border-slate-700 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-black uppercase ${
                            link.status === 'active'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-500 text-slate-950'
                          }`}
                        >
                          {link.status === 'active' ? '✓ Связь активна' : '⏳ Ожидает подтверждения'}
                        </span>
                        <span className="font-black text-sm text-slate-500 dark:text-slate-400">
                          Код: {link.inviteCode}
                        </span>
                        {link.helperRole && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200 text-xs font-extrabold">
                            Роль: {FAMILY_ROLE_LABELS[link.helperRole]?.title || 'Помощник'}
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 mt-1">
                        {link.primaryUsername}{' '}
                        {link.helperUsername
                          ? `↔ ${link.helperUsername}`
                          : '(отправьте ссылку родственнику)'}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyInviteLink(link.inviteCode)}
                        className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 hover:border-sky-500 cursor-pointer"
                      >
                        {copiedCode === link.inviteCode ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-600" />
                            <span>Ссылка скопирована!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4 text-sky-600" />
                            <span>Скопировать ссылку приглашения</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRevokeLink(link.id)}
                        className="px-3.5 py-2 rounded-xl bg-red-50 dark:bg-red-950/50 hover:bg-red-100 border border-red-300 dark:border-red-800 text-xs sm:text-sm font-extrabold text-red-700 dark:text-red-300 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Отключить семейную связь</span>
                      </button>
                    </div>
                  </div>

                  {/* Invite Link Box */}
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-mono break-all text-slate-700 dark:text-slate-300">
                    Ссылка для отправки родственнику: <strong>{inviteUrl}</strong>
                  </div>

                  {/* 4 Granular Consent Permissions */}
                  <div className="space-y-2 pt-1">
                    <div className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Добровольные разрешения (можно отключить в любой момент):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={link.permissions.allowSettingsHelp}
                          onChange={() => handleTogglePermission(link, 'allowSettingsHelp')}
                          className="mt-1 w-5 h-5 accent-sky-600 rounded"
                        />
                        <div>
                          <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                            Помогать с настройками доступности
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Рекомендовать размер шрифта, контраст и простой интерфейс.
                          </p>
                        </div>
                      </label>

                      <label className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={link.permissions.allowShareInstructions}
                          onChange={() => handleTogglePermission(link, 'allowShareInstructions')}
                          className="mt-1 w-5 h-5 accent-sky-600 rounded"
                        />
                        <div>
                          <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                            Делиться инструкциями и уроками Академии
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Присылать пошаговые памятки и помогать проходить учебные курсы.
                          </p>
                        </div>
                      </label>

                      <label className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={link.permissions.allowSharedReminders ?? true}
                          onChange={() => handleTogglePermission(link, 'allowSharedReminders')}
                          className="mt-1 w-5 h-5 accent-sky-600 rounded"
                        />
                        <div>
                          <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                            Общие семейные напоминания
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Создавать добровольные напоминания (оплата ЖКХ, запись к врачу).
                          </p>
                        </div>
                      </label>

                      <label className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-start gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={link.permissions.allowSendTips ?? true}
                          onChange={() => handleTogglePermission(link, 'allowSendTips')}
                          className="mt-1 w-5 h-5 accent-sky-600 rounded"
                        />
                        <div>
                          <div className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                            Подсказки, объяснения и проверенные ссылки
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Отправлять понятные советы и ссылки на официальные сайты.
                          </p>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Helper Quick Accessibility Assist */}
                  {link.permissions.allowSettingsHelp && (
                    <div className="p-3.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-sky-950 dark:text-sky-200">
                        <Settings2 className="w-4 h-4 text-sky-600" />
                        <span>Быстрая семейная настройка комфортного чтения:</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            playClickSound();
                            updateSettings({ fontSize: 'xl' });
                            setStatusMsg({
                              type: 'ok',
                              text: 'Включён крупный шрифт для удобного чтения.',
                            });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-sky-300 text-xs font-black text-sky-900 dark:text-sky-200 cursor-pointer"
                        >
                          А+ Сделать шрифт крупным
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playClickSound();
                            updateSettings({ simplifiedMode: !settings.simplifiedMode });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-lime-400 text-slate-950 text-xs font-black cursor-pointer"
                        >
                          {settings.simplifiedMode
                            ? 'Стандартный интерфейс'
                            : 'Включить простой интерфейс'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* SECTION 13: РЕЖИМ ПОМОЩИ РОДСТВЕННИКОВ (5 Action Modes) */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border-2 border-sky-200 dark:border-slate-700 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-xs font-black uppercase text-sky-700 dark:text-sky-400">
                          <MessageCircleHeart className="w-4 h-4" /> Режим помощи родственников
                        </div>
                        <h4 className="font-black text-base sm:text-lg text-slate-900 dark:text-slate-100">
                          Выберите, чем помочь близкому человеку:
                        </h4>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        Получатель сам решает, принять ли помощь
                      </span>
                    </div>

                    {/* 5 Mode Tabs */}
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { id: 'instruction', label: '📘 Инструкция', icon: BookOpen },
                          { id: 'tip', label: '💡 Простое объяснение', icon: MessageCircleHeart },
                          { id: 'link', label: '🔗 Полезная ссылка', icon: ExternalLink },
                          { id: 'lesson', label: '🎓 Урок Академии', icon: GraduationCap },
                          { id: 'reminder', label: '⏰ Семейное напоминание', icon: Bell },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            playClickSound();
                            setShareType(tab.id);
                          }}
                          className={`px-3 py-2 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                            shareType === tab.id
                              ? 'bg-[#06132E] dark:bg-sky-500 text-white dark:text-slate-950 border-[#06132E] dark:border-sky-400 shadow-2xs'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* Dynamic Form Inputs by Share Type */}
                    {shareType === 'instruction' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <select
                          value={selectedInstructionId}
                          onChange={(e) => setSelectedInstructionId(e.target.value)}
                          aria-label="Выберите инструкцию для отправки родственнику"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                        >
                          {INSTRUCTIONS.slice(0, 60).map((inst) => (
                            <option key={inst.id} value={inst.id}>
                              {inst.icon} {inst.title}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={shareNote}
                          onChange={(e) => setShareNote(e.target.value)}
                          placeholder="Заметка (например: Мама, вот памятка по записи к врачу)"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    {shareType === 'tip' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={customTitle}
                          onChange={(e) => setCustomTitle(e.target.value)}
                          placeholder="Тема подсказки (например: Как не перепутать СМС от банка)"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={shareNote}
                          onChange={(e) => setShareNote(e.target.value)}
                          placeholder="Понятное объяснение своими словами..."
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    {shareType === 'link' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={customTitle}
                          onChange={(e) => setCustomTitle(e.target.value)}
                          placeholder="Название (например: Официальный сайт Госуслуг)"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="url"
                          value={customUrl}
                          onChange={(e) => setCustomUrl(e.target.value)}
                          placeholder="https://www.gosuslugi.ru"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={shareNote}
                          onChange={(e) => setShareNote(e.target.value)}
                          placeholder="Пояснение для близкого"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    {shareType === 'lesson' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <select
                          value={selectedLessonId}
                          onChange={(e) => setSelectedLessonId(e.target.value)}
                          aria-label="Выберите урок Академии"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                        >
                          {ACADEMY_LESSONS.map((les) => (
                            <option key={les.id} value={les.id}>
                              🎓 {les.title}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={shareNote}
                          onChange={(e) => setShareNote(e.target.value)}
                          placeholder="Совет к уроку (например: Давай вечером вместе разберём этот урок)"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    {shareType === 'reminder' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={customTitle}
                          onChange={(e) => setCustomTitle(e.target.value)}
                          placeholder="О чём напомнить (например: Передать показания воды)"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="text"
                          value={reminderDate}
                          onChange={(e) => setReminderDate(e.target.value)}
                          placeholder="Дата / день (20 число)"
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
                        />
                        <input
                          type="time"
                          value={reminderTime}
                          onChange={(e) => setReminderTime(e.target.value)}
                          className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleSendFamilyHelpItem(link)}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <span>Отправить помощь в Семейный круг</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    {/* Shared Items List with Accept / Decline Consent */}
                    {sharedList.length > 0 && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div className="text-xs font-black uppercase text-slate-500">
                          Переданные материалы и семейная помощь ({sharedList.length}):
                        </div>
                        {sharedList.map((sh, i) => {
                          const itemType = sh.type || (sh as any).itemType || 'instruction';
                          const status = sh.status || 'pending';
                          const extUrl = sh.externalUrl || (sh as any).url;
                          return (
                            <div
                              key={`${sh.id || sh.instructionId}_${i}`}
                              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                status === 'declined'
                                  ? 'bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 opacity-60'
                                  : status === 'accepted'
                                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                                    : 'bg-sky-50/70 dark:bg-sky-950/30 border-sky-200 dark:border-sky-900'
                              }`}
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                                    {itemType === 'instruction'
                                      ? '📘 '
                                      : itemType === 'tip'
                                        ? '💡 '
                                        : itemType === 'link'
                                          ? '🔗 '
                                          : itemType === 'lesson'
                                            ? '🎓 '
                                            : '⏰ '}
                                    {sh.instructionTitle}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                      status === 'accepted'
                                        ? 'bg-emerald-600 text-white'
                                        : status === 'declined'
                                          ? 'bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                                          : 'bg-amber-400 text-slate-950'
                                    }`}
                                  >
                                    {status === 'accepted'
                                      ? '✓ Принято'
                                      : status === 'declined'
                                        ? 'Отклонено'
                                        : 'Ожидает решения'}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-600 dark:text-slate-400">
                                  Отправил(а): <strong>{sh.fromUsername}</strong>
                                  {sh.note ? ` — «${sh.note}»` : ''}
                                  {sh.reminderDate
                                    ? ` • Когда: ${sh.reminderDate} в ${sh.reminderTime || '11:00'}`
                                    : ''}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {status === 'pending' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleRespondSharedItem(link, sh, 'accepted')}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" /> Принять помощь
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRespondSharedItem(link, sh, 'declined')}
                                      className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-red-100 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" /> Отклонить
                                    </button>
                                  </>
                                )}

                                {sh.instructionId && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playClickSound();
                                      if (sh.instructionId) {
                                        onOpenInstructionById(sh.instructionId);
                                      }
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-black cursor-pointer"
                                  >
                                    Открыть инструкцию →
                                  </button>
                                )}

                                {sh.lessonId && onNavigate && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playClickSound();
                                      onNavigate('scenarios');
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-black cursor-pointer"
                                  >
                                    К уроку →
                                  </button>
                                )}

                                {extUrl && (
                                  <a
                                    href={extUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-black inline-flex items-center gap-1"
                                  >
                                    <span>Открыть сайт</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Strict Privacy Guarantees Card */}
      <section className="p-5 sm:p-6 rounded-3xl bg-amber-50/90 dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-900/60 space-y-3">
        <div className="flex items-center gap-2.5 text-amber-950 dark:text-amber-300 font-black text-lg">
          <Lock className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0" />
          <span>Защита вашей личной тайны в «Семейном круге»</span>
        </div>
        <ul className="space-y-2 text-sm text-slate-800 dark:text-slate-200 font-medium">
          {FAMILY_PRIVACY_GUARANTEES.map((rule, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="text-emerald-600 font-black">✓</span>
              <span>{rule}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};
