/** All sounds are synthesised, so there are no audio files to download. */
import type { View } from '../../server/game';
let ac: AudioContext | null = null;
type AmbienceKind = 'forest' | 'city';
let ambienceWanted: AmbienceKind | null = null;
let activeAmbience: AmbienceKind | null = null;
let stopAmbience: (() => void) | null = null;

function syncAmbience() {
  if (!ac || ac.state !== 'running') return;
  if (ambienceWanted === activeAmbience) return;
  stopAmbience?.();
  stopAmbience = null;
  activeAmbience = ambienceWanted;
  if (activeAmbience) stopAmbience = activeAmbience === 'city' ? startCityAmbience() : startForestAmbience();
}

function noiseBuffer() {
  if (!ac) return null;
  const buffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

function startForestAmbience() {
  if (!ac) return () => {};
  const buffer = noiseBuffer();
  if (!buffer) return () => {};

  const wind = ac.createBufferSource();
  wind.buffer = buffer;
  wind.loop = true;
  const windFilter = ac.createBiquadFilter();
  windFilter.type = 'lowpass';
  windFilter.frequency.value = 520;
  const windGain = ac.createGain();
  windGain.gain.value = 0.024;
  const swell = ac.createOscillator();
  swell.frequency.value = 0.08;
  const swellDepth = ac.createGain();
  swellDepth.gain.value = 0.01;
  wind.connect(windFilter).connect(windGain).connect(ac.destination);
  swell.connect(swellDepth).connect(windGain.gain);

  const insects = ac.createBufferSource();
  insects.buffer = buffer;
  insects.loop = true;
  const insectFilter = ac.createBiquadFilter();
  insectFilter.type = 'highpass';
  insectFilter.frequency.value = 2600;
  const insectGain = ac.createGain();
  insectGain.gain.value = 0.0025;
  insects.connect(insectFilter).connect(insectGain).connect(ac.destination);

  wind.start();
  insects.start();
  swell.start();
  let chirpTimer = 0;
  const chirp = () => {
    if (!ac || ac.state !== 'running' || ambienceWanted !== 'forest') return;
    [0, 0.18, 0.38].forEach((delay, i) => {
      const start = [1500, 2050, 1750][i];
      tone(start, 0.16, 0.025, 'sine', delay, start * (i === 1 ? 0.78 : 1.28));
    });
    chirpTimer = window.setTimeout(chirp, 8500 + Math.random() * 8000);
  };
  chirpTimer = window.setTimeout(chirp, 2600);

  return () => {
    window.clearTimeout(chirpTimer);
    wind.stop();
    insects.stop();
    swell.stop();
    wind.disconnect();
    windFilter.disconnect();
    windGain.disconnect();
    swell.disconnect();
    swellDepth.disconnect();
    insects.disconnect();
    insectFilter.disconnect();
    insectGain.disconnect();
  };
}

function startCityAmbience() {
  if (!ac) return () => {};
  const buffer = noiseBuffer();
  if (!buffer) return () => {};

  const traffic = ac.createBufferSource();
  traffic.buffer = buffer;
  traffic.loop = true;
  const trafficFilter = ac.createBiquadFilter();
  trafficFilter.type = 'lowpass';
  trafficFilter.frequency.value = 240;
  const trafficGain = ac.createGain();
  trafficGain.gain.value = 0.008;
  const trafficSwell = ac.createOscillator();
  trafficSwell.frequency.value = 0.035;
  const swellDepth = ac.createGain();
  swellDepth.gain.value = 0.005;
  traffic.connect(trafficFilter).connect(trafficGain).connect(ac.destination);
  trafficSwell.connect(swellDepth).connect(trafficGain.gain);

  const crowd = ac.createBufferSource();
  crowd.buffer = buffer;
  crowd.loop = true;
  const crowdFilter = ac.createBiquadFilter();
  crowdFilter.type = 'bandpass';
  crowdFilter.frequency.value = 760;
  crowdFilter.Q.value = 0.55;
  const crowdGain = ac.createGain();
  crowdGain.gain.value = 0.002;
  crowd.connect(crowdFilter).connect(crowdGain).connect(ac.destination);

  traffic.start();
  trafficSwell.start();
  crowd.start();
  const timers: number[] = [];
  const horn = () => {
    if (!ac || ac.state !== 'running' || ambienceWanted !== 'city') return;
    const root = [330, 370, 415, 440][Math.floor(Math.random() * 4)];
    tone(root, 0.24, 0.025, 'triangle', 0, root * 0.82);
    tone(root * 1.25, 0.2, 0.014, 'sawtooth', 0.12, root);
    timers.push(window.setTimeout(horn, 10000 + Math.random() * 13000));
  };
  const bell = () => {
    if (!ac || ac.state !== 'running' || ambienceWanted !== 'city') return;
    const root = [784, 880, 988][Math.floor(Math.random() * 3)];
    tone(root, 0.72, 0.022, 'sine', 0, root * 0.995);
    tone(root * 2, 0.48, 0.01, 'sine');
    timers.push(window.setTimeout(bell, 24000 + Math.random() * 18000));
  };
  timers.push(window.setTimeout(horn, 4200 + Math.random() * 4000));
  timers.push(window.setTimeout(bell, 9000 + Math.random() * 9000));

  return () => {
    timers.forEach(window.clearTimeout);
    traffic.stop();
    trafficSwell.stop();
    crowd.stop();
    traffic.disconnect();
    trafficFilter.disconnect();
    trafficGain.disconnect();
    trafficSwell.disconnect();
    swellDepth.disconnect();
    crowd.disconnect();
    crowdFilter.disconnect();
    crowdGain.disconnect();
  };
}

export function unlock() {
  try {
    ac ||= new AudioContext();
    if (ac.state === 'suspended') void ac.resume().then(syncAmbience).catch(() => {});
    else syncAmbience();
  } catch { /* no audio */ }
}
function tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0, end = freq) {
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05);
}
export function cue(kind: 'jump' | 'ability' | 'survival-jump' | 'survival-ability' | 'trap' | 'flare' | 'safe' | 'mine' | 'place', enabled: boolean) {
  if (!enabled) return;
  unlock();
  if (kind === 'jump') tone(190, 0.12, 0.14, 'sine', 0, 320);
  if (kind === 'ability') [440, 660].forEach((f, i) => tone(f, 0.16, 0.18, 'triangle', i * 0.06));
  if (kind === 'survival-jump') tone(250, 0.16, 0.11, 'triangle', 0, 380);
  if (kind === 'survival-ability') [392, 523, 659].forEach((f, i) => tone(f, 0.24, 0.14, 'sine', i * 0.08));
  if (kind === 'trap') tone(180, 0.09, 0.18, 'square', 0, 95);
  if (kind === 'flare') [880, 1480, 1980].forEach((f, i) => tone(f, 0.25, 0.22, 'triangle', i * 0.04, f * 0.6));
  if (kind === 'safe') [523, 659, 784].forEach((f, i) => tone(f, 0.28, 0.18, 'sine', i * 0.09));
  if (kind === 'mine') {
    tone(190, 0.07, 0.18, 'square', 0, 82);
    tone(320, 0.08, 0.12, 'triangle', 0.04, 140);
    tone(110, 0.11, 0.16, 'sine', 0.06, 58);
  }
  if (kind === 'place') {
    tone(150, 0.08, 0.2, 'triangle', 0, 96);
    tone(290, 0.09, 0.14, 'sine', 0.025, 220);
  }
}

export function createSound(on: () => boolean) {
  let prev: View | null = null, beat = 0, drone = 0;
  return (v: View | null) => {
    if (!v) {
      prev = null;
      ambienceWanted = null;
      syncAmbience();
      return;
    }
    const p = prev; prev = v;
    if (!on() || (v.phase !== 'prep' && v.phase !== 'playing')) {
      ambienceWanted = null;
      syncAmbience();
      return;
    }
    const survival = v.mode === 'survival';
    ambienceWanted = survival ? v.map === 'kathmandu' ? 'city' : 'forest' : null;
    syncAmbience();
    const now = performance.now();
    if (!survival) {
      if (v.danger > 0 && now - beat > 1100 - v.danger * 700) { beat = now; tone(62, 0.14, 0.5 * v.danger + 0.15); tone(52, 0.14, 0.4 * v.danger + 0.1, 'sine', 0.18); }
      if (now - drone > 7000) { drone = now; tone(v.frenzy ? 98 : 55, 6, 0.05, 'sawtooth', 0, v.frenzy ? 92 : 49); }
    }
    if (!p) return;
    if (survival) {
      const bag = v.me.survivalInventory, before = p.me.survivalInventory;
      if (bag.wood > before.wood || bag.stone > before.stone || bag.berries > before.berries)
        tone(440, 0.2, 0.12, 'triangle', 0, 740);
      if (bag.meat > before.meat || bag.hide > before.hide)
        [392, 587, 784].forEach((f, i) => tone(f, 0.3, 0.12, 'sine', i * 0.055));
      if (v.structures.length > p.structures.length)
        [392, 494, 587, 784].forEach((f, i) => tone(f, 0.45, 0.13, 'triangle', i * 0.06));
    }
    if (v.keyCount > p.keyCount) [880, 1320].forEach((f, i) => tone(f, 0.25, 0.2, 'triangle', i * 0.1));
    if (v.gens.filter(g => g >= 1).length > p.gens.filter(g => g >= 1).length) tone(110, 0.9, 0.25, 'square', 0, 440);
    if (v.me.status === 'captured' && p.me.status !== 'captured') tone(700, 0.8, 0.4, 'sawtooth', 0, 80);
    if (v.me.invuln && !p.me.invuln) {
      if (survival) [392, 523, 659].forEach((f, i) => tone(f, 0.2, 0.13, 'sine', i * 0.07));
      else [523, 659, 784].forEach((f, i) => tone(f, 0.22, 0.2, 'triangle', i * 0.08));
    }
    if (v.me.attackCd && !p.me.attackCd) {
      if (survival) [330, 440].forEach((f, i) => tone(f, 0.12, 0.12, 'triangle', i * 0.05, f * 0.75));
      else tone(260, 0.14, 0.22, 'sawtooth', 0, 95);
    }
    if (survival && v.me.health < p.me.health) tone(145, 0.18, 0.2, 'triangle', 0, 95);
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
