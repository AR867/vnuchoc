import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Copy,
  Check,
  RotateCcw,
  Trash2,
  PlusCircle,
  History,
  ImagePlus,
  X,
  Camera,
  Sparkles,
  BookOpen,
  PhoneCall,
} from 'lucide-react';
import { ChatMessage, Conversation } from '../../types';
import { api } from '../../services/api';
import { useSettings } from '../../context/SettingsContext';
import { useAuth } from '../../context/AuthContext';
import { VinniMascot, VinniFaceIcon } from '../VinniMascot';
import { Vinnie3D } from '../../vinnie3d/Vinnie3D';
import { Button, Notice, LoadingDots } from '../ui';
import { looksLikeHealthQuestion, EMERGENCY_NUMBERS_TEXT } from '../../utils/healthSafety';
import { useRussianVoiceStatus } from '../../hooks/useRussianVoice';
import { VinniAnimationState } from '../../utils/vinniAnimationEngine';
import { buildTelHref } from '../../utils/favoriteContacts';
import {
  VINNI_DETAIL_MODES,
  VINNI_GUIDE_FLOWS,
  type VinniDetailMode,
  type VinniGuideFlow,
} from '../../utils/ecosystem6';
import {
  SCREEN_QUESTION_PRESETS,
  deriveScreenAnalysisMetadata,
} from '../../utils/vnuchok10';

interface ChatViewProps {
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onOpenInstructionById?: (instructionId: string) => void;
  autoStartVoice?: boolean;
  onClearAutoStartVoice?: () => void;
}

/**
 * Compresses & resizes an image file to a reasonable JPEG/PNG base64 data URL (max 1280px)
 * so smartphone photos and full-screen screenshots upload fast and reliably.
 */
async function compressImageFile(file: File): Promise<{ mimeType: string; dataUrl: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Некорректный формат изображения'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const base64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
          resolve({ mimeType: file.type || 'image/png', dataUrl, base64 });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime = 'image/jpeg';
        const compressedDataUrl = canvas.toDataURL(outMime, 0.84);
        const base64 = compressedDataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        resolve({ mimeType: outMime, dataUrl: compressedDataUrl, base64 });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const ChatView: React.FC<ChatViewProps> = ({
  initialPrompt,
  onClearInitialPrompt,
  onOpenInstructionById,
  autoStartVoice,
  onClearAutoStartVoice,
}) => {
  const { playClickSound, speakText, stopSpeaking, isSpeaking, settings, updateSettings } = useSettings();
  const { user } = useAuth();

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    return [
      {
        id: 'msg-welcome',
        role: 'bot',
        text: 'Здравствуйте! Я Винни, ваш заботливый цифровой помощник сервиса «Внучок — всегда рядом» 💙\n\nВ декабрьском обновлении 2026 года я знаю уже **128 пошаговых инструкций по 134 российским сервисам** (Госуслуги, СберБанк, ВТБ, Работа России, ГИС ЖКХ, DNS, М.Видео, Лемана ПРО, Перекрёсток, Почта, MAX, смартфоны Android и iPhone), умею проверять подозрительные звонки и СМС и объяснять любые термины простыми словами.\n\nНапишите свой вопрос ниже или нажмите на любую готовую подсказку!',
        timestamp: Date.now(),
        emotion: 'happy',
        followUpQuestions: [
          'Как пользоваться смартфоном?',
          'Как защититься от мошенников?',
          'Как пользоваться Госуслугами?',
        ],
      },
    ];
  });

  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<{
    mimeType: string;
    dataUrl: string;
    base64: string;
    name: string;
    sizeKb?: number;
  } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [screenConsentChecked, setScreenConsentChecked] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [voiceRecognizedText, setVoiceRecognizedText] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [detailMode, setDetailMode] = useState<VinniDetailMode>(
    settings.vinniDetailMode || 'step_by_step'
  );
  const [activeGuideFlow, setActiveGuideFlow] = useState<VinniGuideFlow | null>(null);
  const [activeGuideStepIdx, setActiveGuideStepIdx] = useState<number>(0);
  const [showGuideDifficultyHelp, setShowGuideDifficultyHelp] = useState<boolean>(false);
  const [voiceAutoSend, setVoiceAutoSend] = useState<boolean>(true);
  const [assistantVinniState, setAssistantVinniState] = useState<VinniAnimationState>('listening');

  // Upon opening the assistant, Vinni enters 'listening' state and then settles into 'idle'
  useEffect(() => {
    setAssistantVinniState('listening');
    const t = window.setTimeout(() => {
      setAssistantVinniState('idle');
    }, 3600);
    return () => window.clearTimeout(t);
  }, []);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmResetMode, setConfirmResetMode] = useState<'new' | 'clear' | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string>(() => `c_${Date.now()}`);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const chatSectionRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const lastQuestionRef = useRef<string>('');
  const [vinnieReaction, setVinnieReaction] = useState<{ type: 'success' | 'error'; nonce: number } | null>(null);
  const answeredCountRef = useRef(0);
  /** set when the server could not answer and the built-in knowledge base answered instead */
  const [serviceNotice, setServiceNotice] = useState<'server_unavailable' | 'network_error' | null>(null);
  const voiceStatus = useRussianVoiceStatus();
  const lastUserText = useMemo(() => [...messages].reverse().find((m) => m.role === 'user')?.text ?? '', [messages]);
  const healthTopic = looksLikeHealthQuestion(input) || looksLikeHealthQuestion(lastUserText);
  const processedPromptRef = useRef<string>('');
  const voiceAutoSendRef = useRef<boolean>(true);

  useEffect(() => {
    voiceAutoSendRef.current = voiceAutoSend;
  }, [voiceAutoSend]);

  // Quick prompt chips across key everyday topics (Section 2 required starter prompts)
  const quickChips = [
    'Как пользоваться смартфоном?',
    'Как защититься от мошенников?',
    'Как пользоваться Госуслугами?',
    'Как установить приложение?',
    'Как оплатить коммунальные услуги?',
    'Как отправить фотографию?',
    'Как записаться к врачу?',
    'Как проверить трудовой стаж и пенсию?',
  ];

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      setSpeechSupported(true);
      const recognition = new SpeechRecognition();
      recognition.lang = 'ru-RU';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onresult = (event: any) => {
        let finalTranscript = '';
        let interimTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += piece;
          } else {
            interimTranscript += piece;
          }
        }
        const combined = (finalTranscript || interimTranscript).trim();
        if (combined) {
          setVoiceRecognizedText(combined);
        }
        if (finalTranscript.trim()) {
          const cleanFinal = finalTranscript.trim();
          setVoiceRecognizedText(cleanFinal);
          setInput((prev) => (prev ? `${prev} ${cleanFinal}` : cleanFinal));
          setIsListening(false);
          if (voiceAutoSendRef.current) {
            setTimeout(() => {
              handleSendMessage(cleanFinal, true);
            }, 150);
          }
        }
      };

      recognition.onerror = (event: any) => {
        setIsListening(false);
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError(
            'Доступ к микрофону запрещён в настройках браузера. Разрешите использование микрофона в адресной строке или спокойно продолжайте общение текстом ниже.'
          );
        } else if (code === 'no-speech') {
          setVoiceError(
            'Речь не была услышана. Пожалуйста, нажмите кнопку микрофона и произнесите вопрос чуть громче, либо напишите его текстом.'
          );
        } else if (code === 'audio-capture') {
          setVoiceError(
            'Микрофон не обнаружен на вашем устройстве. Вы можете общаться с Винни текстом и слушать озвучивание ответов.'
          );
        } else {
          setVoiceError(
            'Не удалось распознать речь. Вы можете повторить попытку или написать вопрос текстом ниже.'
          );
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
    }
  }, []);

  // Handle incoming initial prompt
  useEffect(() => {
    if (initialPrompt && processedPromptRef.current !== initialPrompt) {
      processedPromptRef.current = initialPrompt;
      handleSendMessage(initialPrompt);
      if (onClearInitialPrompt) onClearInitialPrompt();
    }
  }, [initialPrompt]);

  // Handle autoStartVoice when user taps the central glowing Voice Vinni button in mobile bottom nav
  useEffect(() => {
    if (autoStartVoice) {
      setAssistantVinniState('listening');
      if (speechSupported && recognitionRef.current && !isListening) {
        try {
          recognitionRef.current.start();
          setIsListening(true);
        } catch {
          // ignore if already started or browser requires direct tap
        }
      }
      if (onClearAutoStartVoice) {
        onClearAutoStartVoice();
      }
    }
  }, [autoStartVoice, speechSupported]);

  // Load conversation history from backend (or local storage for guests)
  useEffect(() => {
    if (user) {
      api.getConversations().then((list) => {
        setConversations(list);
      });
    } else {
      try {
        const raw = localStorage.getItem('vnuchok_guest_conversations_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setConversations(parsed);
        }
      } catch {
        // ignore
      }
    }
  }, [user]);

  // Auto scroll inside chat container and ensure chat log is visible in viewport when new messages arrive
  useEffect(() => {
    const container = chatContainerRef.current;
    if (container) {
      if (loading) {
        container.scrollTo({
          top: container.scrollHeight,
          behavior: settings.reduceMotion ? 'auto' : 'smooth',
        });
      } else if (messages.length > 1) {
        const lastMsgEl = container.querySelector(
          `[data-msg-index="${messages.length - 1}"]`
        ) as HTMLElement | null;
        if (lastMsgEl) {
          const targetTop = Math.max(0, lastMsgEl.offsetTop - 16);
          container.scrollTo({
            top: targetTop,
            behavior: settings.reduceMotion ? 'auto' : 'smooth',
          });
        } else {
          container.scrollTo({
            top: container.scrollHeight,
            behavior: settings.reduceMotion ? 'auto' : 'smooth',
          });
        }
      }
    }
    if (messages.length > 1 || loading) {
      // Bring the chat section into the user's viewport without scrolling past it to the bottom form
      if (chatSectionRef.current) {
        const rect = chatSectionRef.current.getBoundingClientRect();
        if (rect.top < 60 || rect.top > 260) {
          chatSectionRef.current.scrollIntoView({
            behavior: settings.reduceMotion ? 'auto' : 'smooth',
            block: 'start',
          });
        }
      }
    }
  }, [messages, loading]);

  const toggleMic = () => {
    playClickSound();
    setVoiceError(null);
    if (!speechSupported || !recognitionRef.current) {
      setVoiceError(
        'Ваш браузер не поддерживает распознавание голоса. Пожалуйста, напишите вопрос текстом в окне ниже — Винни сможет озвучить свой ответ вслух.'
      );
      return;
    }

    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      stopSpeaking();
      setVoiceRecognizedText('');
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (err) {
        setIsListening(false);
        setVoiceError('Не удалось запустить микрофон. Попробуйте ещё раз или напишите вопрос текстом.');
      }
    }
  };

  const replayLastBotAnswer = () => {
    playClickSound();
    const lastBot = [...messages].reverse().find((m) => m.role === 'bot');
    if (lastBot) {
      speakText(lastBot.text);
      setSpeakingId(lastBot.id);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processSelectedImage(file);
    e.target.value = '';
  };

  const processSelectedImage = async (file: File) => {
    setImageError(null);
    if (!file.type.startsWith('image/')) {
      setImageError('Пожалуйста, выберите картинку, фотографию или скриншот (форматы JPG, PNG, WEBP).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setImageError('Файл слишком большой (максимум 15 МБ). Пожалуйста, выберите снимок меньшего размера.');
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      setAttachedImage({
        mimeType: compressed.mimeType,
        dataUrl: compressed.dataUrl,
        base64: compressed.base64,
        name: file.name || 'Снимок экрана',
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      });
    } catch (err: any) {
      setImageError(err?.message || 'Не удалось обработать снимок экрана.');
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          await processSelectedImage(file);
          break;
        }
      }
    }
  };

  const handleSendMessage = async (textToSend?: string, forceSpeakResponse = false) => {
    const raw = textToSend !== undefined ? textToSend : input;
    const defaultImagePrompt =
      'Посмотри, пожалуйста, на этот снимок экрана или фото документа. Объясни простыми словами, что здесь открыто, нет ли здесь уловки мошенников, и что мне делать дальше по шагам.';
    const text = raw.trim() || (attachedImage ? defaultImagePrompt : '');
    if ((!text && !attachedImage) || loading) return;

    const currentImage = attachedImage;
    lastQuestionRef.current = text;
    playClickSound();

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      text,
      timestamp: Date.now(),
      imagePreview: currentImage?.dataUrl,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setAttachedImage(null);
    setLoading(true);
    setServiceNotice(null);

    const apiHistory = messages.slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text,
    }));

    // Record real user interaction with Vinni for the Achievement Engine
    try {
      localStorage.setItem('vnuchok_visited_vinni_chat_v1', '1');
    } catch {}
    if (user) {
      api.syncProfile({ visitedVinniChat: true }).catch(() => {});
    }

    const response = await api.sendChat(
      text,
      apiHistory,
      currentImage ? { mimeType: currentImage.mimeType, data: currentImage.base64 } : null,
      detailMode
    );
    setLoading(false);

    if (response.answer) {
      if (response.degraded) {
        // The server did not answer: say so (the answer below comes from the built-in knowledge base).
        setServiceNotice(response.degraded);
        setVinnieReaction({ type: 'error', nonce: Date.now() });
      } else {
        // Joy only for the first answer of a visit; later answers stay calm so Vinnie never distracts.
        answeredCountRef.current += 1;
        if (answeredCountRef.current === 1) setVinnieReaction({ type: 'success', nonce: Date.now() });
      }
      const botMsg: ChatMessage = {
        id: `bot_${Date.now()}`,
        detailMode,
        role: 'bot',
        text: response.answer,
        timestamp: Date.now(),
        emotion: 'happy',
        relatedInstructions: response.relatedInstructions,
        quickPhones: response.quickPhones,
        followUpQuestions: response.followUpQuestions,
        source: response.source,
      };
      const updatedMessages = [...nextMessages, botMsg];
      setMessages(updatedMessages);

      // Show Encouraging or Happy animation after successful completion
      setAssistantVinniState(Math.random() > 0.45 ? 'encouraging' : 'happy');
      window.setTimeout(() => {
        setAssistantVinniState('idle');
      }, 4200);

      if (settings.ttsAutoRead || forceSpeakResponse) {
        speakText(response.answer);
        setSpeakingId(botMsg.id);
      }

      // Store conversation without heavy base64 images to keep storage fast
      const lightMessages = updatedMessages.map(({ imagePreview, ...rest }) => rest);
      const updatedConvo: Conversation = {
        id: activeConvoId,
        title: text.slice(0, 40),
        messages: lightMessages,
        updatedAt: Date.now(),
      };
      setConversations((prev) => {
        const filtered = prev.filter((c) => c.id !== activeConvoId);
        const nextList = [updatedConvo, ...filtered].slice(0, 30);
        if (!user) {
          try {
            localStorage.setItem('vnuchok_guest_conversations_v1', JSON.stringify(nextList));
          } catch {
            // ignore
          }
        }
        return nextList;
      });

      if (user) {
        api.saveConversation({
          id: activeConvoId,
          title: text.slice(0, 40),
          messages: lightMessages,
        });
      }
    } else {
      setVinnieReaction({ type: 'error', nonce: Date.now() });
      const errorMsg: ChatMessage = {
        id: `err_${Date.now()}`,
        role: 'bot',
        text: response.message || 'Произошла ошибка при обращении к ИИ-помощнику. Попробуйте еще раз чуть позже.',
        timestamp: Date.now(),
        emotion: 'sad',
      };
      setMessages([...nextMessages, errorMsg]);
    }
  };

  const handleCopy = (id: string, text: string) => {
    playClickSound();
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSpeak = (id: string, text: string) => {
    playClickSound();
    if (speakingId === id && isSpeaking) {
      stopSpeaking();
      setSpeakingId(null);
    } else {
      speakText(text);
      setSpeakingId(id);
    }
  };

  const executeResetChat = () => {
    playClickSound();
    stopSpeaking();
    setAttachedImage(null);
    setConfirmResetMode(null);
    setActiveConvoId(`c_${Date.now()}`);
    setAssistantVinniState('listening');
    window.setTimeout(() => setAssistantVinniState('idle'), 3200);
    setMessages([
      {
        id: 'msg-welcome',
        role: 'bot',
        text: 'Новый разговор начат 💙 Задайте любой интересующий вас вопрос голосом, текстом или прикрепите скриншот экрана!',
        timestamp: Date.now(),
        emotion: 'happy',
        followUpQuestions: [
          'Как пользоваться смартфоном?',
          'Как защититься от мошенников?',
          'Как пользоваться Госуслугами?',
        ],
      },
    ]);
  };

  const requestNewChat = () => {
    playClickSound();
    if (messages.length <= 1) {
      executeResetChat();
      return;
    }
    setConfirmResetMode('new');
  };

  const requestClearChat = () => {
    playClickSound();
    if (messages.length <= 1) {
      executeResetChat();
      return;
    }
    setConfirmResetMode('clear');
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 animate-in fade-in pb-12" onPaste={handlePaste}>
      {/* Hidden File Input for Screenshots & Camera Capture */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Выбрать скриншот или фотографию экрана"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
        aria-label="Сфотографировать документ или экран"
      />

      {/* Dedicated Spatial AI Stage for Vinni with Live Thinking / Speaking / Listening Indicators */}
      <section
        aria-label="Интерактивная сцена ИИ-помощника Винни"
        className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#06132E] via-[#0A214C] to-[#0284C7] text-white border border-sky-400/40 p-5 sm:p-6 shadow-xl"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 w-72 h-72 rounded-full bg-sky-300/20 blur-3xl"
        />
        <div className="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-5">
          <div className="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
            <div className="flex shrink-0 items-center justify-center rounded-3xl border border-sky-300/30 bg-[#040D21]/60 px-2">
              <Vinnie3D
                height={168}
                mood={isSpeaking ? 'speaking' : loading ? 'thinking' : 'idle'}
                reaction={vinnieReaction}
                listenToBus
                fallback={
                  <VinniMascot
                    size="md"
                    sectionContext="chat"
                    showMiniWorld={false}
                    showStatusCard={false}
                    isListening={isListening}
                    isThinking={loading}
                    isSpeakingOverride={isSpeaking}
                    animationState={
                      isSpeaking
                        ? 'speaking'
                        : loading
                        ? 'thinking'
                        : isListening
                        ? 'listening'
                        : assistantVinniState === 'idle'
                        ? undefined
                        : assistantVinniState
                    }
                  />
                }
              />
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-400/20 border border-sky-300/40 text-sky-100 text-xs font-extrabold">
                  <Sparkles className="w-3.5 h-3.5 text-sky-300" />
                  <span>Интеллектуальный помощник Внучка</span>
                </span>

                {/* Live State Indicator Pill */}
                {isSpeaking && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-400 text-slate-950 text-xs font-black animate-pulse">
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Озвучивает ответ вслух</span>
                  </span>
                )}
                {loading && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-300 text-slate-950 text-xs font-black animate-pulse">
                    <span>🤔 Винни размышляет над ответом…</span>
                  </span>
                )}
                {isListening && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-300 text-slate-950 text-xs font-black animate-pulse">
                    <Mic className="w-3.5 h-3.5" />
                    <span>Внимательно слушает ваш голос…</span>
                  </span>
                )}
                {!isSpeaking && !loading && !isListening && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-sky-100 text-xs font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span>Готов к диалогу</span>
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                ИИ-помощник Винни 💙
              </h1>
              <p className="text-sm sm:text-base font-medium text-sky-100 max-w-xl leading-snug">
                {isSpeaking
                  ? '🔊 Сейчас Винни произносит ответ вслух. Вы можете остановить или повторить озвучку в любой момент.'
                  : loading
                  ? '🤔 Винни анализирует ваш вопрос и подбирает понятное пошаговое решение без сложных терминов…'
                  : isListening
                  ? '🎧 Говорите спокойно в микрофон — Винни превратит вашу речь в текст и сразу ответит.'
                  : 'Задайте вопрос голосом, напишите текстом или прикрепите фотографию экрана — получите пошаговую карточку ответа.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                const el = document.getElementById('vinni-question-input');
                if (el) {
                  el.scrollIntoView({ behavior: settings.reduceMotion ? 'auto' : 'smooth', block: 'center' });
                  el.focus();
                }
              }}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white text-[#06132E] hover:bg-sky-50 text-xs sm:text-sm font-black shadow-sm transition-all cursor-pointer"
            >
              <span>✍️ Задать вопрос</span>
            </button>

            <button
              type="button"
              onClick={requestNewChat}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs sm:text-sm font-extrabold transition-colors cursor-pointer"
              title="Начать новый диалог с подтверждением"
            >
              <PlusCircle className="w-4 h-4 text-sky-200" />
              <span>Новый диалог</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                setHistoryOpen(!historyOpen);
              }}
              className="p-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white cursor-pointer"
              title="История диалогов"
              aria-label="История диалогов"
            >
              <History className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={requestClearChat}
              className="p-2.5 rounded-xl bg-white/15 hover:bg-red-500/40 border border-white/25 text-white transition-colors cursor-pointer"
              title="Очистить текущий диалог"
              aria-label="Очистить сообщения"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Confirmation Dialog Banner before clearing or starting a new conversation */}
        {confirmResetMode && (
          <div
            role="alertdialog"
            aria-label="Подтверждение очистки диалога"
            className="mt-4 p-4 rounded-2xl bg-[#040D21]/95 border-2 border-amber-300/80 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in"
          >
            <div className="space-y-0.5">
              <div className="font-black text-sm sm:text-base text-amber-200">
                {confirmResetMode === 'new'
                  ? 'Начать новый диалог с Винни?'
                  : 'Очистить текущую переписку с Винни?'}
              </div>
              <p className="text-xs sm:text-sm text-sky-100">
                Текущие сообщения на экране будут сброшены, но сохранённые беседы останутся в «Истории диалогов».
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <button
                type="button"
                onClick={executeResetChat}
                className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm cursor-pointer"
              >
                Да, подтверждаю
              </button>
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setConfirmResetMode(null);
                }}
                className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs sm:text-sm border border-white/25 cursor-pointer"
              >
                Отмена
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* СВЕРХУМНЫЙ ВИННИ: 4 РЕЖИМА ДЕТАЛИЗАЦИИ ОТВЕТА + ВИННИ-ПРОВОДНИК       */}
      {/* ===================================================================== */}
      <section
        aria-label="Режимы ответа Винни и Винни-проводник"
        className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 shadow-xs space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-300">
              Сверхумный Винни • Настройка формата ответа
            </div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              Как вам удобнее получить объяснение от Винни?
            </h2>
          </div>
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
            Выбранный режим применяется ко всем ответам ИИ
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {VINNI_DETAIL_MODES.map((mode) => {
            const active = detailMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  playClickSound();
                  setDetailMode(mode.id);
                  updateSettings({ vinniDetailMode: mode.id });
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                  active
                    ? 'bg-[#06132E] text-white border-[#06132E] dark:bg-sky-500 dark:text-slate-950 dark:border-sky-400 shadow-sm'
                    : 'bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 text-slate-900 dark:text-white border-sky-200 dark:border-sky-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg">{mode.icon}</span>
                  {active && (
                    <span className="px-2 py-0.5 rounded-md bg-white/20 dark:bg-slate-950/20 text-[10px] font-black uppercase">
                      Активен
                    </span>
                  )}
                </div>
                <div className="font-extrabold text-xs sm:text-sm">{mode.label}</div>
                <p
                  className={`text-[11px] leading-snug ${
                    active ? 'text-sky-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mode.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* ВИННИ-ПРОВОДНИК (Interactive Step-by-Step Companion Mode — Section 12) */}
        <div className="pt-3 border-t border-slate-100 dark:border-sky-900/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Режим «Винни-проводник» — интерактивное сопровождение по цели</span>
              </div>
              <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                Выберите цель, и Винни проведёт вас за руку от первого до последнего шага:
              </p>
            </div>
            {activeGuideFlow && (
              <button
                type="button"
                onClick={() => {
                  setActiveGuideFlow(null);
                  setActiveGuideStepIdx(0);
                  setShowGuideDifficultyHelp(false);
                }}
                className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 cursor-pointer"
              >
                Свернуть проводник
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {VINNI_GUIDE_FLOWS.map((flow) => {
              const isSelected = activeGuideFlow?.id === flow.id;
              return (
                <button
                  key={flow.id}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    setActiveGuideFlow(flow);
                    setActiveGuideStepIdx(0);
                    setShowGuideDifficultyHelp(false);
                  }}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-[#0D1E42] hover:bg-indigo-50/70 text-slate-900 dark:text-white border-slate-200 dark:border-sky-800/80'
                  }`}
                >
                  <span className="text-xl shrink-0">{flow.goalIcon}</span>
                  <span className="text-xs font-extrabold leading-snug">{flow.goalTitle}</span>
                </button>
              );
            })}
          </div>

          {activeGuideFlow && (
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-indigo-50 via-sky-50 to-white dark:from-[#0E224D] dark:via-[#0B1B3D] dark:to-[#091530] border-2 border-indigo-400/60 dark:border-indigo-500/50 space-y-4 animate-in fade-in">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-indigo-200/70 dark:border-indigo-800/60">
                <div>
                  <span className="inline-block px-2.5 py-0.5 rounded-md bg-indigo-600 text-white text-[11px] font-black uppercase">
                    Винни-проводник • Цель: {activeGuideFlow.goalTitle}
                  </span>
                  <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 mt-1">
                    {activeGuideFlow.clarificationQuestion}
                  </p>
                </div>
                {onOpenInstructionById && (
                  <button
                    type="button"
                    onClick={() => onOpenInstructionById(activeGuideFlow.relatedInstructionId)}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold shrink-0 hover:bg-indigo-50 cursor-pointer"
                  >
                    📘 Открыть полную инструкцию
                  </button>
                )}
              </div>

              {activeGuideStepIdx < activeGuideFlow.steps.length ? (
                (() => {
                  const currentStep = activeGuideFlow.steps[activeGuideStepIdx];
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                          {currentStep.stageLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            speakText(`${currentStep.title}. ${currentStep.simpleExplanation}`)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-xs font-bold cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          Озвучить этот шаг
                        </button>
                      </div>

                      <h3 className="text-base sm:text-xl font-black text-slate-900 dark:text-white">
                        {currentStep.title}
                      </h3>
                      <p className="text-sm sm:text-base font-medium text-slate-800 dark:text-slate-100 leading-relaxed">
                        {currentStep.simpleExplanation}
                      </p>
                      <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-indigo-200 dark:border-indigo-800 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200">
                        👀 <strong>На что смотреть на экране:</strong> {currentStep.screenHint}
                      </div>

                      {showGuideDifficultyHelp && (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200">
                          💡 <strong>Помощь Винни при затруднении:</strong>{' '}
                          {currentStep.difficultyHelp}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={activeGuideStepIdx === 0}
                            onClick={() => {
                              setActiveGuideStepIdx((i) => Math.max(0, i - 1));
                              setShowGuideDifficultyHelp(false);
                            }}
                            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                          >
                            ← Предыдущий шаг
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowGuideDifficultyHelp((v) => !v)}
                            className="px-3.5 py-2 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-xs font-extrabold cursor-pointer"
                          >
                            {showGuideDifficultyHelp
                              ? 'Скрыть подсказку'
                              : 'Не получается этот шаг?'}
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            playClickSound();
                            setActiveGuideStepIdx((i) => i + 1);
                            setShowGuideDifficultyHelp(false);
                          }}
                          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-black shadow-sm cursor-pointer"
                        >
                          {activeGuideStepIdx + 1 === activeGuideFlow.steps.length
                            ? 'Завершить и подвести итог ✓'
                            : 'Понятно, следующий шаг →'}
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 space-y-3">
                  <div className="text-base sm:text-lg font-black text-emerald-900 dark:text-emerald-200">
                    🎉 Итог выполнения с Винни-проводником
                  </div>
                  <p className="text-sm font-bold text-emerald-800 dark:text-emerald-100 leading-relaxed">
                    {activeGuideFlow.completionSummary}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveGuideStepIdx(0)}
                      className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 text-emerald-800 dark:text-emerald-200 text-xs font-extrabold cursor-pointer"
                    >
                      Пройти шаги ещё раз
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleSendMessage(
                          `Винни, мы прошли с тобой цель «${activeGuideFlow.goalTitle}». Подскажи, что ещё полезно знать по этой теме?`
                        )
                      }
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                    >
                      Задать уточняющий вопрос в чате →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Feature #1 & #3 Bar: "Винни понимает фотографии" + "Голосовой Винни" */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Card 1: Винни понимает фотографии */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 shadow-xs flex flex-col justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#0284C7] text-white flex items-center justify-center flex-shrink-0 shadow-sm">
              <Camera className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-black text-lg sm:text-xl text-slate-900 dark:text-slate-100 leading-snug">
                📸 Разбор фотографий и скриншотов
              </h2>
              <p className="text-sm sm:text-base font-medium text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                Загрузите скриншот экрана, фото письма, квитанции или СМС — Винни объяснит простыми словами и проверит на мошенничество.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                fileInputRef.current?.click();
              }}
              className="py-3 px-3 rounded-xl bg-[#06132E] hover:bg-[#0D2758] dark:bg-sky-600 dark:hover:bg-sky-500 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-transform active:scale-95 cursor-pointer min-w-0"
            >
              <ImagePlus className="w-4 h-4 shrink-0" />
              <span className="truncate">Загрузить скриншот</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                cameraInputRef.current?.click();
              }}
              className="py-3 px-3 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-[#163268] border border-sky-300 dark:border-sky-700 text-slate-900 dark:text-sky-100 font-extrabold text-sm flex items-center justify-center gap-2 shadow-xs transition-transform active:scale-95 cursor-pointer min-w-0"
            >
              <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="truncate">Сфотографировать</span>
            </button>
          </div>

          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 bg-[#F4F8FD] dark:bg-[#071229] px-3 py-2 rounded-xl border border-sky-200/70 dark:border-sky-900/60">
            🔒 <strong>Безопасность снимков:</strong> перед отправкой убедитесь, что на фото нет ПИН-кодов, CVC-кода карты и паролей из СМС.
          </p>
        </div>

        {/* Card 2: Голосовой Винни */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/70 shadow-xs flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Volume2 className="w-6 h-6 text-sky-600 dark:text-sky-400" />
              <span className="font-black text-lg sm:text-xl text-slate-900 dark:text-slate-100">
                🎙️ Голосовое управление
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                updateSettings({ ttsAutoRead: !settings.ttsAutoRead });
              }}
              className={`px-3 py-1.5 rounded-xl text-xs sm:text-sm font-extrabold border transition-colors cursor-pointer ${
                settings.ttsAutoRead
                  ? 'bg-[#0284C7] text-white border-[#0284C7]'
                  : 'bg-[#F0F7FF] dark:bg-[#10254F] text-slate-700 dark:text-slate-300 border-sky-200 dark:border-sky-800'
              }`}
            >
              {settings.ttsAutoRead ? '🔊 Автоозвучка: ВКЛ' : '🔈 Автоозвучка: ВЫКЛ'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 text-sm">
            <span className="font-bold text-slate-700 dark:text-slate-200">Темп речи Винни:</span>
            <div className="flex items-center gap-1.5">
              {[
                { val: 0.8, label: '0.8x Спокойно' },
                { val: 1.0, label: '1x Обычно' },
                { val: 1.25, label: '1.25x Быстро' },
              ].map((s) => (
                <button
                  key={s.val}
                  type="button"
                  onClick={() => {
                    playClickSound();
                    updateSettings({ ttsRate: s.val });
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                    settings.ttsRate === s.val
                      ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-2xs'
                      : 'bg-[#F0F7FF] dark:bg-[#10254F] text-slate-700 dark:text-slate-300 hover:bg-sky-100'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={voiceAutoSend}
              onChange={(e) => setVoiceAutoSend(e.target.checked)}
              className="w-4 h-4 accent-sky-600 rounded"
            />
            <span>Сразу отправлять сказанный вопрос Винни и озвучивать ответ</span>
          </label>

          {speechSupported ? (
            <button
              type="button"
              onClick={toggleMic}
              className={`w-full py-3 px-4 rounded-xl font-extrabold text-base flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer ${
                isListening
                  ? 'bg-amber-500 text-white animate-pulse'
                  : 'bg-[#0284C7] hover:bg-[#0369A1] text-white'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-5 h-5" />
                  <span>Слушаю вас... Нажмите, чтобы остановить</span>
                </>
              ) : (
                <>
                  <Mic className="w-5 h-5" />
                  <span>🎤 Начать голосовой разговор с Винни</span>
                </>
              )}
            </button>
          ) : (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-slate-800 border border-amber-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
              Микрофон недоступен в этом браузере. Напишите вопрос текстом ниже — Винни озвучит ответ вслух!
            </div>
          )}

          {/* Voice Playback Controls: Stop Speaking & Replay Last Answer */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={replayLastBotAnswer}
              className="py-2 px-3 rounded-xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-[#163268] border border-sky-200 dark:border-sky-800 text-xs sm:text-sm font-extrabold text-slate-900 dark:text-sky-100 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Повторить ответ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playClickSound();
                stopSpeaking();
                setSpeakingId(null);
              }}
              disabled={!isSpeaking}
              className={`py-2 px-3 rounded-xl border text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                isSpeaking
                  ? 'bg-red-600 hover:bg-red-700 text-white border-red-600 cursor-pointer'
                  : 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 border-slate-200 dark:border-slate-800 cursor-not-allowed'
              }`}
            >
              <VolumeX className="w-4 h-4 shrink-0" />
              <span>Остановить голос</span>
            </button>
          </div>

          {/* Live Recognized Speech Banner */}
          {voiceRecognizedText && (
            <div className="p-3 rounded-xl bg-[#F0F7FF] dark:bg-slate-900 border border-sky-400 space-y-1.5">
              <div className="text-xs font-black uppercase text-sky-700 dark:text-sky-400">
                Распознанная речь:
              </div>
              <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                «{voiceRecognizedText}»
              </p>
              {!voiceAutoSend && (
                <button
                  type="button"
                  onClick={() => handleSendMessage(voiceRecognizedText, true)}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-black cursor-pointer"
                >
                  Отправить этот вопрос Винни →
                </button>
              )}
            </div>
          )}

          {/* Microphone Error / Fallback Notice */}
          {voiceError && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-400 text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-200 space-y-2">
              <p>{voiceError}</p>
              <button
                type="button"
                onClick={() => {
                  setVoiceError(null);
                  const el = document.getElementById('vinni-question-input');
                  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  el?.focus();
                }}
                className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-black cursor-pointer"
              >
                ✍️ Продолжить общение текстом
              </button>
            </div>
          )}
        </div>
      </div>

      {/* History panel drawer if opened */}
      {historyOpen && (
        <div className="p-4 bg-white dark:bg-[#0B1936] rounded-2xl border border-sky-300 dark:border-sky-800 shadow-lg space-y-2">
          <div className="flex items-center justify-between font-bold text-base text-slate-700 dark:text-slate-300 pb-2 border-b border-slate-200 dark:border-slate-800">
            <span>Ваши сохраненные диалоги</span>
            <button onClick={() => setHistoryOpen(false)} className="text-sm text-slate-500 hover:underline">
              Закрыть
            </button>
          </div>
          {conversations.length === 0 ? (
            <p className="text-sm text-slate-500 py-2">Пока нет сохраненных бесед.</p>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1">
              {conversations.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setActiveConvoId(c.id);
                    setMessages(c.messages);
                    setHistoryOpen(false);
                  }}
                  className="w-full text-left p-2.5 rounded-lg hover:bg-sky-50 dark:hover:bg-slate-800 text-sm sm:text-base font-semibold truncate block"
                >
                  💬 {c.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Prompts Chips */}
      <div className="space-y-1.5">
        <p className="text-sm sm:text-base font-bold text-slate-600 dark:text-slate-300">
          Быстрые вопросы для старта диалога:
        </p>
        <div className="flex flex-wrap gap-2">
          {quickChips.map((chip) => (
            <button
              key={chip}
              onClick={() => handleSendMessage(chip)}
              className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B1936] hover:bg-[#F0F7FF] dark:hover:bg-[#10254F] border border-sky-200 dark:border-sky-800 hover:border-sky-400 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 shadow-2xs transition-all active:scale-95 cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages Log with Visually Distinct AI Knowledge Cards */}
      <div ref={chatSectionRef} className="scroll-mt-24 space-y-2">
        <div className="flex items-center justify-between px-1">
          <div className="text-sm sm:text-base font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
            <span>💬 Лента карточек ответов Винни</span>
            <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-md bg-[#E0F2FE] dark:bg-sky-900/80 text-[#06132E] dark:text-sky-200">
              {loading ? '🤔 Винни готовит карточку ответа...' : `Ответов и вопросов: ${messages.length}`}
            </span>
          </div>
          <a
            href="#vinni-question-input"
            onClick={(e) => {
              e.preventDefault();
              const el = document.getElementById('vinni-question-input');
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el?.focus();
            }}
            className="text-xs sm:text-sm font-extrabold text-sky-700 dark:text-sky-400 hover:underline"
          >
            ✍️ Поле ввода вопроса ↓
          </a>
        </div>

        <div
          ref={chatContainerRef}
          data-testid="vinni-chat-log"
          className={`${
            messages.length <= 1 ? 'min-h-[260px] max-h-[58vh]' : 'min-h-[420px] max-h-[70vh]'
          } relative overflow-y-auto p-4 sm:p-6 rounded-3xl bg-[#F0F7FF]/70 dark:bg-[#061126] border border-sky-200 dark:border-sky-800/80 space-y-4 shadow-inner`}
        >
        {messages.map((msg, msgIdx) => {
          const isBot = msg.role === 'bot';
          const isCurrentlySpeakingThis = speakingId === msg.id && isSpeaking;
          return (
            <div
              key={msg.id}
              data-msg-index={msgIdx}
              className={`flex items-start gap-3 ${isBot ? 'justify-start' : 'justify-end'}`}
            >
              {isBot && (
                <div className="w-10 h-10 rounded-2xl bg-[#06132E] border border-sky-400/40 flex items-center justify-center flex-shrink-0 shadow-sm mt-1">
                  <VinniFaceIcon size={26} />
                </div>
              )}

              <div
                className={`max-w-[92%] sm:max-w-[85%] rounded-3xl p-4 sm:p-6 shadow-sm text-base sm:text-lg leading-relaxed ${
                  isBot
                    ? 'bg-white dark:bg-[#0B1936] border-2 border-sky-200/90 dark:border-sky-800/80 text-slate-900 dark:text-slate-100'
                    : 'bg-gradient-to-br from-[#06132E] to-[#0B2559] text-white font-bold border border-sky-400/30'
                }`}
              >
                {/* AI Answer Card Header */}
                {isBot ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-sky-100 dark:border-sky-900/60">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-sky-700 dark:text-sky-300">
                        Винни • Пошаговый ответ ИИ
                      </span>
                      {isCurrentlySpeakingThis && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[11px] font-black animate-pulse">
                          🔊 Озвучивается
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-300 mb-1">
                    Ваш вопрос
                  </div>
                )}

                {msg.imagePreview && (
                  <div className="mb-3 space-y-2">
                    <div className="relative inline-block overflow-hidden rounded-2xl border-2 border-white/60 shadow-sm">
                      <img
                        src={msg.imagePreview}
                        alt="Прикрепленный снимок экрана"
                        className="max-h-64 w-auto object-contain rounded-xl bg-slate-950/10"
                      />
                      {(() => {
                        const meta = deriveScreenAnalysisMetadata(msg.text);
                        return meta.highlightRegions.map((reg, rIdx) => (
                          <div
                            key={rIdx}
                            style={{
                              left: `${reg.xPercent}%`,
                              top: `${reg.yPercent}%`,
                              width: `${reg.widthPercent}%`,
                              height: `${reg.heightPercent}%`,
                            }}
                            className="pointer-events-none absolute border-2 border-amber-400 bg-amber-300/20 rounded-xl flex items-start justify-start p-1"
                          >
                            <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black shadow">
                              👀 {reg.label}
                            </span>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  {msg.text.split('\n').map((line, lineIdx) => {
                    const trimmed = line.trim();
                    if (!trimmed) {
                      return <div key={lineIdx} className="h-1" />;
                    }
                    const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/);
                    const cleanLine = headingMatch
                      ? headingMatch[1]
                      : trimmed.replace(/^\*\s+/, '• ');
                    const parts = cleanLine.split(/(\*\*[^*]+\*\*)/g);
                    return (
                      <div
                        key={lineIdx}
                        className={
                          headingMatch
                            ? 'font-black text-lg sm:text-xl text-sky-900 dark:text-sky-300 pt-2'
                            : 'leading-relaxed'
                        }
                      >
                        {parts.map((part, partIdx) => {
                          if (part.startsWith('**') && part.endsWith('**')) {
                            return (
                              <strong
                                key={partIdx}
                                className={isBot ? 'font-extrabold text-slate-950 dark:text-white' : 'font-extrabold text-sky-200'}
                              >
                                {part.slice(2, -2)}
                              </strong>
                            );
                          }
                          return <React.Fragment key={partIdx}>{part}</React.Fragment>;
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Interactive Related Instructions inside Bot Message */}
                {isBot && msg.relatedInstructions && msg.relatedInstructions.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4" />
                      <span>Подробные инструкции по теме:</span>
                    </div>
                    <div className="flex flex-col gap-2">
                      {msg.relatedInstructions.map((inst) => (
                        <button
                          key={inst.id}
                          type="button"
                          onClick={() => {
                            playClickSound();
                            if (onOpenInstructionById) {
                              onOpenInstructionById(inst.id);
                            }
                          }}
                          className="w-full text-left p-3 rounded-2xl bg-[#F0F7FF] dark:bg-[#10254F] hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="text-xl shrink-0">{inst.icon}</span>
                            <div className="min-w-0">
                              <div className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">
                                {inst.title}
                              </div>
                              <div className="text-xs text-sky-700 dark:text-sky-300 font-semibold">
                                Открыть пошаговое руководство ({inst.serviceName})
                              </div>
                            </div>
                          </div>
                          <span className="px-3 py-1.5 rounded-xl bg-[#06132E] dark:bg-sky-500 text-white dark:text-slate-950 text-xs font-black shrink-0">
                            Открыть →
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interactive Quick-Dial Phones inside Bot Message */}
                {isBot && msg.quickPhones && msg.quickPhones.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-xs sm:text-sm font-black uppercase tracking-wider text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                      <PhoneCall className="w-4 h-4" />
                      <span>Быстрый вызов по теме:</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {msg.quickPhones.map((ph, idx) => (
                        <a
                          key={`${ph.number}_${idx}`}
                          href={buildTelHref(ph.number)}
                          onClick={playClickSound}
                          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-lime-400 hover:bg-lime-500 text-slate-950 font-black text-xs sm:text-sm shadow-2xs transition-transform active:scale-95"
                        >
                          <PhoneCall className="w-4 h-4" />
                          <span>
                            {ph.name}: {ph.number}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Clickable Follow-Up Questions */}
                {isBot && msg.followUpQuestions && msg.followUpQuestions.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                      💡 Нажмите, чтобы спросить Винни дальше:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.followUpQuestions.map((fq) => (
                        <button
                          key={fq}
                          type="button"
                          onClick={() => handleSendMessage(fq)}
                          className="text-left px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-slate-700/80 hover:bg-sky-100 dark:hover:bg-slate-700 border border-sky-200 dark:border-slate-600 text-xs sm:text-sm font-bold text-sky-900 dark:text-sky-200 transition-colors cursor-pointer"
                        >
                          💬 {fq}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {isBot && (
                  <div className="flex flex-wrap items-center gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700/80">
                    {msg.source === 'knowledge_base' && (
                      <p className="w-full text-sm font-semibold text-slate-700 dark:text-slate-200">
                        Ответ из встроенной базы знаний Винни: ИИ при этом не использовался.
                      </p>
                    )}
                    {msg.source === 'safety' && (
                      <p className="w-full text-sm font-semibold text-slate-700 dark:text-slate-200" data-testid="safety-source">
                        Это готовый ответ по правилам безопасности «Внучка», а не рекомендация врача. ИИ при этом не использовался.
                      </p>
                    )}
                    <button
                      onClick={() => handleSpeak(msg.id, msg.text)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                        speakingId === msg.id && isSpeaking
                          ? 'bg-sky-500 text-white'
                          : 'bg-sky-50 dark:bg-slate-700 hover:bg-sky-100 text-sky-800 dark:text-slate-200'
                      }`}
                      aria-label="Озвучить ответ голосом"
                    >
                      {speakingId === msg.id && isSpeaking ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" /> Остановить озвучку
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" /> Озвучить голосом ({settings.ttsRate}x)
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer"
                      aria-label="Скопировать ответ"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" /> Скопировано
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Копировать
                        </>
                      )}
                    </button>

                    {msg.id !== 'msg-welcome' && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSendMessage(
                            'Винни, объясни, пожалуйста, твой предыдущий ответ ещё проще — самыми простыми словами и короткими шагами!'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-lime-100 dark:bg-lime-950/60 hover:bg-lime-200 dark:hover:bg-lime-900/70 text-slate-900 dark:text-lime-200 text-xs font-extrabold transition-colors cursor-pointer"
                        aria-label="Попросить Винни объяснить ещё проще"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-lime-700 dark:text-lime-400" />
                        <span>Объясни проще</span>
                      </button>
                    )}

                    {msg.id.startsWith('err_') && lastQuestionRef.current && (
                      <button
                        onClick={() => handleSendMessage(lastQuestionRef.current)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold transition-colors ml-auto cursor-pointer"
                        aria-label="Повторить вопрос"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Повторить
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Loading Indicator */}
        {loading && (
          <div className="flex items-center gap-3 animate-in fade-in">
            <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-800 flex items-center justify-center flex-shrink-0">
              <VinniFaceIcon size={24} />
            </div>
            <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-3xl px-5 py-4 shadow-sm flex items-center gap-2 text-slate-600 dark:text-slate-300 text-sm font-semibold">
              <LoadingDots label="Винни внимательно изучает вопрос и готовит понятный ответ..." />
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Image Error Banner if any */}
      {imageError && (
        <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-300 text-red-700 dark:text-red-200 text-xs sm:text-sm font-bold flex items-center justify-between">
          <span>{imageError}</span>
          <button onClick={() => setImageError(null)} className="p-1">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Attached Screenshot Preview Card with VINNI READER & «Винни видит экран» */}
      {attachedImage && (
        <div className="p-4 sm:p-5 rounded-2xl bg-sky-50 dark:bg-sky-950/60 border-2 border-sky-400 space-y-3.5 animate-in fade-in">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="relative">
                <img
                  src={attachedImage.dataUrl}
                  alt="Предпросмотр скриншота"
                  className="w-24 h-24 object-cover rounded-xl border-2 border-white shadow-md bg-slate-900"
                />
                <span className="absolute -bottom-1.5 -right-1.5 px-2 py-0.5 rounded-full bg-sky-600 text-white text-[10px] font-black">
                  Экран / Документ
                </span>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-black uppercase text-sky-700 dark:text-sky-300">
                  <Sparkles className="w-3.5 h-3.5" /> «Винни видит экран» и «Винни прочитает и объяснит» ({attachedImage.name}
                  {attachedImage.sizeKb ? `, ${attachedImage.sizeKb} КБ` : ''})
                </div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                  Выберите быстрый вопрос ниже или нажмите «Прочитать и объяснить»
                </p>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="text-xs font-bold text-red-600 hover:underline mt-1 inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" /> Удалить изображение перед отправкой
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <button
                type="button"
                disabled={loading || !screenConsentChecked}
                onClick={() =>
                  handleSendMessage(
                    'Винни, прочитай вслух весь текст на этом снимке или документе, объясни простыми словами его суть и скажи по шагам, что мне нужно сделать.'
                  )
                }
                className="flex-1 sm:flex-initial px-4 py-3 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-black text-xs sm:text-sm shadow-md transition-transform active:scale-95 cursor-pointer"
              >
                📖 Прочитать и объяснить документ
              </button>
              <button
                type="button"
                disabled={loading || !screenConsentChecked}
                onClick={() => handleSendMessage()}
                className="flex-1 sm:flex-initial px-5 py-3 rounded-xl bg-lime-400 hover:bg-lime-500 disabled:opacity-50 text-slate-950 font-black text-xs sm:text-sm shadow-md transition-transform active:scale-95 cursor-pointer"
              >
                🔍 Объяснить, что на экране →
              </button>
            </div>
          </div>

          {/* 5 Quick Presets for «Винни видит экран» */}
          <div className="space-y-1.5">
            <div className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              Быстрые вопросы по экрану (нажмите, чтобы сразу спросить Винни):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SCREEN_QUESTION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={loading || !screenConsentChecked}
                  onClick={() => handleSendMessage(preset.prompt)}
                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-sky-100 border border-sky-300 dark:border-slate-700 text-xs font-extrabold text-slate-900 dark:text-white disabled:opacity-50 cursor-pointer"
                >
                  {preset.icon} {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Explicit User Consent Checkbox */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-sky-200 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={screenConsentChecked}
              onChange={(e) => setScreenConsentChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-sky-600 rounded"
            />
            <span>
              Я даю согласие на разовый анализ этого изображения помощником Винни и подтверждаю, что на снимке нет ПИН-кодов, CVC-кода карты и одноразовых паролей из СМС.
            </span>
          </label>
        </div>
      )}

      {/* Safety reminders: Vinnie is not a doctor; honest note about reading aloud */}
      <div className="space-y-3" data-testid="assistant-notices">
        {healthTopic ? (
          <Notice kind="warning" title="Вопрос о здоровье: Винни не врач">
            Винни даёт только общие сведения: он не ставит диагнозы и не назначает лечение. Если вам плохо (боль в груди, трудно дышать, сильная слабость, потеря сознания),
            сразу звоните {EMERGENCY_NUMBERS_TEXT}. По лекарствам и давлению спросите врача.
          </Notice>
        ) : (
          <Notice kind="info" title="Винни не врач">
            Винни помогает разобраться с телефоном и сервисами. Он не ставит диагнозы и не заменяет врача. При плохом самочувствии звоните 112 или 103.
          </Notice>
        )}
        {serviceNotice && (
          <Notice
            kind="error"
            title="Нет связи с сервером Винни"
            action={
              <Button size="md" onClick={() => handleSendMessage(lastQuestionRef.current)} disabled={loading || !lastQuestionRef.current}>
                Повторить вопрос
              </Button>
            }
          >
            {serviceNotice === 'network_error' ? 'Не удалось связаться с сервером: проверьте интернет.' : 'Сервер Винни сейчас не отвечает.'} Ответ ниже получен из встроенной
            базы знаний, он может быть менее точным. Попробуйте ещё раз чуть позже.
          </Notice>
        )}
        {(voiceStatus === 'unsupported' || voiceStatus === 'no-ru-voice') && (
          <Notice kind="info" title="Озвучивание ответов">
            {voiceStatus === 'unsupported'
              ? 'Этот браузер не умеет читать текст вслух. Ответы можно читать на экране.'
              : 'На этом устройстве не найден русский голос, поэтому чтение вслух может не работать или звучать неправильно. Ответы можно читать на экране.'}
          </Notice>
        )}
      </div>

      {/* Large Senior-Friendly Question Input Window */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim() && !attachedImage) {
            const el = document.getElementById('vinni-question-input');
            el?.focus();
            return;
          }
          handleSendMessage();
        }}
        className="p-5 sm:p-7 rounded-3xl bg-sky-50/80 dark:bg-slate-900 border-4 border-sky-500 dark:border-sky-500 shadow-xl space-y-4"
      >
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label
              htmlFor="vinni-question-input"
              className="block text-2xl sm:text-3xl font-black text-slate-950 dark:text-white tracking-tight cursor-pointer"
            >
              ✍️ Окно для написания вопроса Винни
            </label>

            {input.trim().length > 0 && (
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setInput('');
                }}
                className="self-start sm:self-center px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/50 border-2 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:text-red-700 text-base sm:text-lg font-extrabold transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer shadow-2xs"
              >
                <X className="w-5 h-5" />
                <span>Стереть текст</span>
              </button>
            )}
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50/95 dark:bg-slate-800/90 border-2 border-amber-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-lg sm:text-xl font-bold leading-snug">
            Как написать Винни: нажмите на большое белое окно ниже, напишите свой вопрос простыми словами и нажмите синюю кнопку «Отправить вопрос Винни».
          </div>
        </div>

        <div className="relative">
          <textarea
            id="vinni-question-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!input.trim() && !attachedImage) return;
                handleSendMessage();
              }
            }}
            placeholder={
              isListening
                ? '🎤 Слушаю вас внимательно... Говорите ваш вопрос вслух'
                : attachedImage
                  ? 'Напишите здесь ваш вопрос к снимку экрана или сразу нажмите синюю кнопку «Отправить вопрос Винни» ниже...'
                  : 'Нажмите сюда и напишите ваш вопрос крупными буквами...\nНапример: «Как записаться к врачу?» или «Пришло странное СМС, что делать?»'
            }
            rows={5}
            className={`w-full min-h-[176px] sm:min-h-[196px] p-4 sm:p-6 text-xl sm:text-2xl font-bold leading-relaxed bg-white dark:bg-slate-950 border-3 rounded-2xl focus:outline-none focus:border-sky-600 focus:ring-4 focus:ring-sky-300 dark:focus:ring-sky-900/60 shadow-md text-slate-950 dark:text-white placeholder:text-slate-600 dark:placeholder:text-slate-300 placeholder:font-bold resize-y ${
              isListening
                ? 'border-amber-500 ring-4 ring-amber-300 dark:ring-amber-900'
                : 'border-sky-500 dark:border-sky-600'
            }`}
          />
        </div>

        {/* Large Action Buttons Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={loading}
            className="min-h-[62px] sm:min-h-[68px] px-6 py-4 bg-sky-600 hover:bg-sky-700 text-white font-black rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-3 text-xl sm:text-2xl flex-1 cursor-pointer"
          >
            <span>Отправить вопрос Винни</span>
            <Send className="w-6 h-6 shrink-0" />
          </button>

          <div className="flex items-stretch gap-2.5 sm:shrink-0">
            <button
              type="button"
              onClick={() => {
                playClickSound();
                fileInputRef.current?.click();
              }}
              className="min-h-[62px] sm:min-h-[68px] flex-1 sm:flex-initial px-4 sm:px-5 py-3 bg-white dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border-2 border-sky-400 dark:border-slate-700 text-sky-950 dark:text-sky-300 rounded-2xl font-extrabold text-base sm:text-lg flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm"
              title="Прикрепить скриншот или фото экрана"
              aria-label="Прикрепить скриншот или фото экрана"
            >
              <ImagePlus className="w-6 h-6 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>Снимок экрана</span>
            </button>

            {speechSupported && (
              <button
                type="button"
                onClick={toggleMic}
                className={`min-h-[62px] sm:min-h-[68px] flex-1 sm:flex-initial px-4 sm:px-5 py-3 rounded-2xl font-extrabold text-base sm:text-lg flex items-center justify-center gap-2 border-2 transition-all cursor-pointer shadow-sm ${
                  isListening
                    ? 'bg-amber-500 border-amber-600 text-white animate-pulse'
                    : 'bg-white dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-slate-700 border-emerald-400 dark:border-slate-700 text-emerald-950 dark:text-emerald-300'
                }`}
                title={isListening ? 'Остановить запись' : 'Продиктовать вопрос голосом'}
                aria-label="Голосовой ввод вопроса"
              >
                {isListening ? (
                  <>
                    <MicOff className="w-6 h-6 shrink-0" />
                    <span>Стоп</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Голосом</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};
