import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Voice input through the browser's speech recognition.
 *
 * Honest states: «listening» is entered only when the browser reports that the microphone is really open (onstart),
 * never from the click. Every failure has its own state so the screen can say what happened and what to do.
 * PRIVACY: the recognition itself is done by the browser vendor's service (in Chrome and Edge, audio goes to Google or
 * Microsoft); «Внучок» receives only the recognised text and stores no audio.
 */
export type SpeechInputState = 'unsupported' | 'idle' | 'starting' | 'listening' | 'denied' | 'no_mic' | 'no_speech' | 'error';

export const SPEECH_INPUT_MESSAGES: Partial<Record<SpeechInputState, string>> = {
  denied: 'Доступ к микрофону запрещён. Разрешите его в адресной строке браузера (значок замка или микрофона) или напишите вопрос текстом.',
  no_mic: 'Микрофон не найден на этом устройстве. Можно писать вопрос текстом.',
  no_speech: 'Я ничего не услышал. Нажмите на микрофон и скажите вопрос чуть громче — или напишите его.',
  error: 'Не получилось распознать речь. Попробуйте ещё раз или напишите вопрос.',
  unsupported: 'В этом браузере нет распознавания речи. Напишите вопрос текстом — Винни ответит так же.',
};

function recognitionCtor(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function useSpeechInput(onFinal: (text: string) => void) {
  const supported = Boolean(recognitionCtor());
  const [state, setState] = useState<SpeechInputState>(supported ? 'idle' : 'unsupported');
  const [interim, setInterim] = useState('');
  const recRef = useRef<any>(null);
  const finalRef = useRef(onFinal);
  const gotFinal = useRef(false);
  const cancelled = useRef(false);
  useEffect(() => {
    finalRef.current = onFinal;
  }, [onFinal]);

  const stop = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
  }, []);
  /** stop and throw the audio away: nothing is recognised, nothing is sent */
  const cancel = useCallback(() => {
    cancelled.current = true;
    try {
      recRef.current?.abort();
    } catch {
      /* already stopped */
    }
    setInterim('');
    setState(supported ? 'idle' : 'unsupported');
  }, [supported]);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return setState('unsupported');
    cancelled.current = false;
    gotFinal.current = false;
    setInterim('');
    setState('starting');
    let rec: any;
    try {
      rec = new Ctor();
    } catch {
      return setState('error');
    }
    rec.lang = 'ru-RU';
    rec.continuous = false;
    rec.interimResults = true;
    rec.onstart = () => setState('listening');
    rec.onresult = (ev: any) => {
      let fin = '';
      let tmp = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const piece = ev.results[i][0]?.transcript ?? '';
        if (ev.results[i].isFinal) fin += piece;
        else tmp += piece;
      }
      if (tmp) setInterim(tmp.trim());
      if (fin.trim() && !cancelled.current) {
        gotFinal.current = true;
        setInterim('');
        setState('idle'); // the question is heard: the microphone is no longer needed, whatever the browser does next
        try {
          rec.stop();
        } catch {
          /* already stopped */
        }
        finalRef.current(fin.trim());
      }
    };
    rec.onerror = (ev: any) => {
      const code = String(ev?.error || '');
      if (code === 'aborted') return;
      setInterim('');
      setState(code === 'not-allowed' || code === 'service-not-allowed' ? 'denied' : code === 'audio-capture' ? 'no_mic' : code === 'no-speech' ? 'no_speech' : 'error');
    };
    rec.onend = () => {
      setInterim('');
      setState((s) => (s === 'listening' || s === 'starting' ? (gotFinal.current || cancelled.current ? 'idle' : 'no_speech') : s));
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch {
      setState('error');
    }
  }, []);

  useEffect(() => () => {
    try {
      recRef.current?.abort();
    } catch {
      /* ignore */
    }
  }, []);

  return { supported, state, interim, start, stop, cancel, listening: state === 'listening', busy: state === 'starting' || state === 'listening' };
}
