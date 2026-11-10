import React, { useEffect, useRef, useState } from 'react';
import { Send, Mic, X, Paperclip, Camera, Square, FileText, Loader2, ShieldCheck } from 'lucide-react';
import { SPEECH_INPUT_MESSAGES, type useSpeechInput } from '../../hooks/useSpeechInput';
import { aiApi, type ExtractedDoc } from '../../services/aiApi';
import { compressImageFile, fileToBase64, MAX_DOC_BYTES } from './files';

export interface PendingImage {
  mimeType: string;
  data: string;
  preview: string;
}

const VOICE_NOTE_KEY = 'vnuchok_voice_note_seen_v1';
const readSeen = () => {
  try {
    return localStorage.getItem(VOICE_NOTE_KEY) === '1';
  } catch {
    return false;
  }
};

interface Props {
  value: string;
  onChange(v: string): void;
  onSend(): void;
  onStop(): void;
  loading: boolean;
  placeholder: string;
  scenarioLabel: string | null;
  onClearScenario(): void;
  image: PendingImage | null;
  onImage(i: PendingImage | null): void;
  docs: ExtractedDoc[];
  onDocAdded(d: ExtractedDoc): void;
  onDocRemoved(name: string): void;
  speech: ReturnType<typeof useSpeechInput>;
  micVisible: boolean;
  voiceMode: boolean;
  openDocPickerSignal: number;
  /** sending is not allowed yet (for example, the person has not agreed to the screenshot being analysed) */
  sendBlocked?: boolean;
}

export const Composer: React.FC<Props> = ({ value, onChange, onSend, onStop, loading, placeholder, scenarioLabel, onClearScenario, image, onImage, docs, onDocAdded, onDocRemoved, speech, micVisible, voiceMode, openDocPickerSignal, sendBlocked }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [askConsent, setAskConsent] = useState(false);

  useEffect(() => {
    if (openDocPickerSignal > 0) fileRef.current?.click();
  }, [openDocPickerSignal]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    try {
      if (file.type.startsWith('image/')) {
        const c = await compressImageFile(file);
        onImage({ mimeType: c.mimeType, data: c.base64, preview: c.dataUrl });
        return;
      }
      if (file.size > MAX_DOC_BYTES) return setFileError(`Файл слишком большой (максимум ${MAX_DOC_BYTES / 1024 / 1024} МБ). Сфотографируйте нужные страницы или выберите файл поменьше.`);
      setUploading(true);
      const r = await aiApi.extractDocument(file.name, await fileToBase64(file));
      if (r.ok) onDocAdded(r.data);
      else setFileError(r.message);
    } catch (e: any) {
      setFileError(e?.message || 'Не удалось прочитать файл.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
      if (cameraRef.current) cameraRef.current.value = '';
    }
  };

  const startMic = () => {
    if (!readSeen()) return setAskConsent(true);
    speech.start();
  };
  const acceptMic = () => {
    try {
      localStorage.setItem(VOICE_NOTE_KEY, '1');
    } catch {
      /* ignore */
    }
    setAskConsent(false);
    speech.start();
  };
  const canSend = (value.trim().length > 0 || image || docs.length > 0) && !uploading && !sendBlocked;
  const micProblem = SPEECH_INPUT_MESSAGES[speech.state];

  return (
    <div className="space-y-3 rounded-3xl border-2 border-sky-200 bg-white p-3 shadow-lg sm:p-4 dark:border-slate-600 dark:bg-slate-800">
      {scenarioLabel && (
        <p className="flex flex-wrap items-center gap-2 text-base font-bold text-sky-950 dark:text-sky-100">
          <span className="rounded-full bg-sky-100 px-3 py-1 dark:bg-slate-700">Режим: {scenarioLabel}</span>
          <button type="button" onClick={onClearScenario} className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 underline underline-offset-2">
            <X className="h-4 w-4" aria-hidden="true" /> Обычный разговор
          </button>
        </p>
      )}

      {(image || docs.length > 0 || uploading) && (
        <div className="flex flex-wrap gap-2" aria-label="Приложено к вопросу">
          {image && (
            <span className="inline-flex items-center gap-2 rounded-2xl border-2 border-sky-200 bg-sky-50 p-1.5 pr-3 text-base font-bold text-sky-950 dark:bg-slate-700 dark:text-sky-50">
              <img src={image.preview} alt="Приложенный снимок" className="h-12 w-12 rounded-xl object-cover" />
              Снимок
              <button type="button" onClick={() => onImage(null)} className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-sky-100" aria-label="Убрать снимок">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </span>
          )}
          {docs.map((d) => (
            <span key={d.name} className="inline-flex max-w-full items-center gap-2 rounded-2xl border-2 border-sky-200 bg-sky-50 py-1 pl-3 pr-1 text-base font-bold text-sky-950 dark:bg-slate-700 dark:text-sky-50">
              <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span className="truncate">{d.name}</span>
              <span className="text-sm font-semibold">({d.chars.toLocaleString('ru-RU')} зн.)</span>
              <button type="button" onClick={() => onDocRemoved(d.name)} className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-sky-100" aria-label={`Убрать документ ${d.name}`}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </span>
          ))}
          {uploading && (
            <span className="inline-flex items-center gap-2 text-base font-bold text-sky-950 dark:text-sky-100" role="status">
              <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Читаю документ…
            </span>
          )}
        </div>
      )}
      {docs.some((d) => d.warnings.length > 0) && (
        <ul className="space-y-1 rounded-2xl bg-amber-50 p-3 text-base text-amber-950 dark:bg-amber-950/50 dark:text-amber-50">
          {[...new Set(docs.flatMap((d) => d.warnings))].map((w) => (
            <li key={w}>• {w}</li>
          ))}
          <li>• Документ остаётся в разговоре, пока вы его не уберёте.</li>
        </ul>
      )}
      {fileError && (
        <p role="alert" className="rounded-2xl border-2 border-red-700 bg-red-50 p-3 text-base font-bold text-red-950 dark:bg-red-950/60 dark:text-red-50">
          {fileError}
        </p>
      )}

      {askConsent && (
        <div role="group" aria-label="Разрешить микрофон" className="space-y-3 rounded-2xl border-2 border-sky-300 bg-sky-50 p-4 text-base text-sky-950 dark:bg-slate-700 dark:text-sky-50">
          <p className="flex items-start gap-2 font-bold"><ShieldCheck className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" /> Как работает голосовой ввод</p>
          <p>Вопрос произносите вслух, а слова превращает в текст ваш браузер: в Chrome и Edge для этого звук отправляется в сервис Google или Microsoft. «Внучок» получает только готовый текст и ничего не записывает и не хранит. Браузер сам спросит разрешение на микрофон.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={acceptMic} className="min-h-[48px] rounded-xl bg-sky-700 px-5 text-lg font-extrabold text-white hover:bg-sky-800">Включить микрофон</button>
            <button type="button" onClick={() => setAskConsent(false)} className="min-h-[48px] rounded-xl border-2 border-sky-700 bg-white px-5 text-lg font-bold text-sky-950">Буду писать текстом</button>
          </div>
        </div>
      )}

      <label htmlFor="vinni-question-input" className="block text-lg font-extrabold text-slate-900 dark:text-white">
        Ваш вопрос Винни
      </label>
      <textarea
        id="vinni-question-input"
        value={speech.busy && speech.interim ? `${value}${value ? ' ' : ''}${speech.interim}` : value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend && !loading) onSend();
          }
        }}
        rows={3}
        maxLength={2500}
        placeholder={placeholder}
        readOnly={speech.busy}
        className="min-h-[96px] w-full resize-y rounded-2xl border-2 border-slate-400 bg-white p-4 text-lg text-slate-900 placeholder:text-slate-600 focus:border-sky-700 dark:border-slate-500 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-300"
      />

      {speech.state === 'listening' && (
        <p className="flex items-center gap-2 text-lg font-extrabold text-sky-900 dark:text-sky-100" role="status">
          <span className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-600 opacity-75 motion-reduce:animate-none" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-red-700" />
          </span>
          Микрофон включён — говорите. Когда закончите, нажмите «Готово».
        </p>
      )}
      {speech.state === 'starting' && <p className="text-lg font-bold text-sky-900 dark:text-sky-100" role="status">Включаю микрофон… разрешите его, если браузер спросит.</p>}
      {micProblem && speech.state !== 'unsupported' && (
        <p role="alert" className="rounded-2xl border-2 border-amber-600 bg-amber-50 p-3 text-base font-bold text-amber-950 dark:bg-amber-950/50 dark:text-amber-50">
          {micProblem}
        </p>
      )}
      {micProblem && speech.state === 'unsupported' && micVisible && <p className="text-base text-slate-800 dark:text-slate-200">{micProblem}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {loading ? (
          <button type="button" onClick={onStop} className="inline-flex min-h-[60px] flex-1 items-center justify-center gap-3 rounded-2xl bg-red-700 px-6 text-xl font-extrabold text-white hover:bg-red-800 sm:flex-none">
            <Square className="h-6 w-6" aria-hidden="true" /> Остановить ответ
          </button>
        ) : (
          <button
            type="button"
            onClick={onSend}
            disabled={!canSend}
            className="inline-flex min-h-[60px] flex-1 items-center justify-center gap-3 rounded-2xl bg-sky-700 px-6 text-xl font-extrabold text-white shadow-md hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none"
          >
            <Send className="h-6 w-6" aria-hidden="true" />
            <span>Отправить вопрос Винни</span>
          </button>
        )}

        {micVisible && speech.supported && !loading &&
          (speech.busy ? (
            <>
              <button type="button" onClick={speech.stop} disabled={speech.state === 'starting'} className="inline-flex min-h-[60px] items-center gap-2 rounded-2xl bg-emerald-700 px-5 text-xl font-extrabold text-white hover:bg-emerald-800 disabled:opacity-60">
                <Mic className="h-6 w-6" aria-hidden="true" /> Готово
              </button>
              <button type="button" onClick={speech.cancel} className="inline-flex min-h-[60px] items-center gap-2 rounded-2xl border-2 border-slate-500 bg-white px-5 text-lg font-bold text-slate-900 dark:bg-slate-800 dark:text-white">
                Отмена
              </button>
            </>
          ) : (
            <button type="button" onClick={startMic} className="inline-flex min-h-[60px] items-center gap-2 rounded-2xl border-2 border-sky-700 bg-white px-5 text-lg font-extrabold text-sky-950 hover:bg-sky-50 dark:bg-slate-800 dark:text-white" aria-label={voiceMode ? 'Сказать вопрос голосом (ответ будет прочитан вслух)' : 'Сказать вопрос голосом'}>
              <Mic className="h-6 w-6" aria-hidden="true" /> Сказать голосом
            </button>
          ))}

        {!loading && (
          <>
            <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex min-h-[60px] items-center gap-2 rounded-2xl border-2 border-slate-400 bg-white px-4 text-lg font-bold text-slate-900 hover:bg-slate-50 dark:bg-slate-800 dark:text-white" aria-label="Приложить документ или фото">
              <Paperclip className="h-6 w-6" aria-hidden="true" /> <span className="hidden sm:inline">Приложить</span>
            </button>
            <button type="button" onClick={() => cameraRef.current?.click()} className="inline-flex min-h-[60px] items-center gap-2 rounded-2xl border-2 border-slate-400 bg-white px-4 text-lg font-bold text-slate-900 hover:bg-slate-50 dark:bg-slate-800 dark:text-white" aria-label="Сфотографировать документ или экран">
              <Camera className="h-6 w-6" aria-hidden="true" /> <span className="hidden sm:inline">Сфотографировать</span>
            </button>
          </>
        )}
        <input ref={fileRef} data-testid="assistant-file-input" type="file" accept=".pdf,.docx,.txt,image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void handleFile(e.target.files?.[0])} />
        <input ref={cameraRef} data-testid="assistant-camera-input" type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void handleFile(e.target.files?.[0])} />
      </div>
      <p className="text-sm text-slate-700 dark:text-slate-300">Не пишите сюда пароли, коды из СМС и номера карт — Винни они не нужны. Документы: PDF, DOCX, TXT и фото, до 5 МБ.</p>
    </div>
  );
};
