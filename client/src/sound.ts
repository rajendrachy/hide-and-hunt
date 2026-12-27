/** All sounds are synthesised, so there are no audio files to download. */
import type { View } from '../../server/game';
let ac: AudioContext | null = null;
export function unlock() {
  try { ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume(); } catch { /* no audio */ }
}
function tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0, end = freq) {
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05);
}
export function cue(kind: 'jump' | 'ability' | 'trap' | 'flare' | 'safe', enabled: boolean) {
  if (!enabled) return;
  unlock();
  if (kind === 'jump') tone(190, 0.12, 0.14, 'sine', 0, 320);
  if (kind === 'ability') [440, 660].forEach((f, i) => tone(f, 0.16, 0.18, 'triangle', i * 0.06));
  if (kind === 'trap') tone(180, 0.09, 0.18, 'square', 0, 95);
  if (kind === 'flare') [880, 1480, 1980].forEach((f, i) => tone(f, 0.25, 0.22, 'triangle', i * 0.04, f * 0.6));
  if (kind === 'safe') [523, 659, 784].forEach((f, i) => tone(f, 0.28, 0.18, 'sine', i * 0.09));
}

export function createSound(on: () => boolean) {
  let prev: View | null = null, beat = 0, drone = 0;
  return (v: View) => {
    const p = prev; prev = v;
    if (!on() || (v.phase !== 'prep' && v.phase !== 'playing')) return;
    const now = performance.now();
    if (v.danger > 0 && now - beat > 1100 - v.danger * 700) { beat = now; tone(62, 0.14, 0.5 * v.danger + 0.15); tone(52, 0.14, 0.4 * v.danger + 0.1, 'sine', 0.18); }
    if (now - drone > 7000) { drone = now; tone(v.frenzy ? 98 : 55, 6, 0.05, 'sawtooth', 0, v.frenzy ? 92 : 49); }
    if (!p) return;
    if (v.keyCount > p.keyCount) [880, 1320].forEach((f, i) => tone(f, 0.25, 0.2, 'triangle', i * 0.1));
    if (v.gens.filter(g => g >= 1).length > p.gens.filter(g => g >= 1).length) tone(110, 0.9, 0.25, 'square', 0, 440);
    if (v.me.status === 'captured' && p.me.status !== 'captured') tone(700, 0.8, 0.4, 'sawtooth', 0, 80);
    if (v.me.invuln && !p.me.invuln) [523, 659, 784].forEach((f, i) => tone(f, 0.22, 0.2, 'triangle', i * 0.08));
    if (v.me.attackCd && !p.me.attackCd) tone(260, 0.14, 0.22, 'sawtooth', 0, 95);
    if (v.me.rooted && !p.me.rooted) tone(300, 0.2, 0.4, 'square', 0, 90);
    if (v.blackout && !p.blackout) tone(400, 1.2, 0.3, 'sawtooth', 0, 30);
    if (v.frenzy && !p.frenzy) [0, 0.3, 0.6].forEach(d => tone(220, 0.25, 0.3, 'square', d, 330));
    if (v.open && !p.open) [392, 523, 659].forEach((f, i) => tone(f, 0.5, 0.2, 'triangle', i * 0.15));
    if (v.bellRing && !p.bellRing) {
      // Resonant brass bell harmonics (fundamental + octave + twelfth + strike clank)
      tone(523.25, 1.35, 0.28, 'sine', 0, 520);
      tone(1046.5, 1.05, 0.16, 'sine', 0, 1042);
      tone(1567.98, 0.75, 0.1, 'triangle', 0);
      tone(2489.0, 0.35, 0.08, 'sine', 0);
    }
    if (v.flashes?.length > (p.flashes?.length ?? 0)) [1046, 1568].forEach((f, i) => tone(f, 0.35, 0.22, 'sine', i * 0.05, 420));
    if (v.noises.length > p.noises.length) tone(520, 0.12, 0.15, 'triangle');
  };
}
