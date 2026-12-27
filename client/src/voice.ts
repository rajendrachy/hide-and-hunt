/** Characters speak with the phone's built-in text-to-speech, each at its own pitch and speed. */
export function speak(text: string, pitch: number, rate: number) {
  const s = window.speechSynthesis;
  if (!s) return;
  if (s.pending) s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.pitch = pitch; u.rate = rate;
  s.speak(u);
}
