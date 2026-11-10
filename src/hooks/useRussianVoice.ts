/**
 * Is reading answers aloud likely to work on this device?
 * We can only look at the voices the browser lists, so the answer is honest about what it does not know:
 *  - unsupported : the browser has no speech synthesis at all
 *  - no-ru-voice : voices are listed, but none is Russian (speech may sound wrong or fail)
 *  - ready       : a Russian voice is installed
 *  - unknown     : the browser has not listed any voices (some phones still speak fine) — say nothing
 */
import { useEffect, useState } from 'react';

export type VoiceStatus = 'unsupported' | 'no-ru-voice' | 'ready' | 'unknown';

export function voiceStatusFrom(synth: { getVoices(): ReadonlyArray<{ lang: string }> } | null | undefined): VoiceStatus {
  if (!synth) return 'unsupported';
  const voices = synth.getVoices();
  if (!voices || voices.length === 0) return 'unknown';
  return voices.some((v) => /^ru\b|^ru[-_]/i.test(v.lang)) ? 'ready' : 'no-ru-voice';
}

export function useRussianVoiceStatus(): VoiceStatus {
  const read = (): VoiceStatus => voiceStatusFrom(typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);
  const [status, setStatus] = useState<VoiceStatus>(read);
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const update = () => setStatus(read());
    synth.addEventListener?.('voiceschanged', update);
    update();
    return () => synth.removeEventListener?.('voiceschanged', update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return status;
}
