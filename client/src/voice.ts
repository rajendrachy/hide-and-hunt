/** Characters speak with the device's built-in text-to-speech in English, Hindi, or Nepali. */
import { LANGS, Lang } from '../../shared/chars';

let voiceUnlocked = false;
let waitingSpeech: (() => void) | null = null;

export function unlockVoice() {
  const s = window.speechSynthesis;
  if (!s || voiceUnlocked) return;
  voiceUnlocked = true;
  s.resume();
  const unlock = new SpeechSynthesisUtterance(' ');
  unlock.volume = 0;
  s.speak(unlock);
}

function speakWithVoices(s: SpeechSynthesis, text: string, pitch: number, rate: number, lang: Lang) {
  const u = new SpeechSynthesisUtterance(text);
  const locale = LANGS.find(l => l.id === lang)?.locale ?? 'en-US';
  const voices = s.getVoices();
  const prefix = locale.split('-')[0];
  // Match the requested language, with Hindi as a Devanagari fallback for Nepali.
  const match = voices.find(v => v.lang.toLowerCase().startsWith(prefix))
    ?? (lang === 'ne' ? voices.find(v => v.lang.toLowerCase().startsWith('hi')) : undefined);
  if (match) u.voice = match;
  u.lang = match?.lang ?? locale;
  u.pitch = pitch;
  u.rate = rate;
  s.speak(u);
}

export function speak(text: string, pitch: number, rate: number, lang: Lang = 'en') {
  const s = window.speechSynthesis;
  if (!s || !text) return;
  if (s.pending) s.cancel();
  waitingSpeech?.();
  waitingSpeech = null;

  if (s.getVoices().length) {
    speakWithVoices(s, text, pitch, rate, lang);
    return;
  }

  let finished = false;
  let timer = 0;
  const cleanup = () => {
    s.removeEventListener('voiceschanged', onVoicesChanged);
    window.clearTimeout(timer);
    if (waitingSpeech === cleanup) waitingSpeech = null;
  };
  const speakOnce = () => {
    if (finished) return;
    finished = true;
    cleanup();
    speakWithVoices(s, text, pitch, rate, lang);
  };
  const onVoicesChanged = () => {
    if (s.getVoices().length) speakOnce();
  };
  waitingSpeech = cleanup;
  s.addEventListener('voiceschanged', onVoicesChanged);
  timer = window.setTimeout(speakOnce, 1500);
}
