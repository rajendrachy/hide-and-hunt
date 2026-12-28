/** Characters speak with the device's built-in text-to-speech in English, Hindi, or Nepali. */
import { LANGS, Lang } from '../../shared/chars';

let voiceUnlocked = false;

export function unlockVoice() {
  const s = window.speechSynthesis;
  if (!s || voiceUnlocked) return;
  voiceUnlocked = true;
  s.resume();
  const unlock = new SpeechSynthesisUtterance(' ');
  unlock.volume = 0;
  s.speak(unlock);
}

export function speak(text: string, pitch: number, rate: number, lang: Lang = 'en') {
  const s = window.speechSynthesis;
  if (!s || !text) return;
  if (s.pending) s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const locale = LANGS.find(l => l.id === lang)?.locale ?? 'en-US';
  const voices = s.getVoices();
  const prefix = locale.split('-')[0];
  // Match exact language voice, or fall back to Hindi for Nepali if the device lacks a Nepali voice (both use Devanagari).
  const match = voices.find(v => v.lang.toLowerCase().startsWith(prefix))
    ?? (lang === 'ne' ? voices.find(v => v.lang.toLowerCase().startsWith('hi')) : undefined);
  if (match) u.voice = match;
  u.lang = match?.lang ?? locale;
  u.pitch = pitch;
  u.rate = rate;
  s.speak(u);
}
