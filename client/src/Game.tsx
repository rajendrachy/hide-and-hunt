import { useEffect, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import type { View } from '../../server/game';
import { CHARS, HUNTERS, SURVIVAL_CHARS, LINES_BY_LANG, THREAT_BARKS_BY_LANG, CHAT, TIPS, LineId, ThreatBark, charRoleTask, hunterSpotRoastLine, progressLine, promptLine, safeToLeaveLine, survivorRoastReplyLine } from '../../shared/chars';
import { MAPS, exitDoor, worldTreesNear } from '../../shared/map';
import { VOXEL_BLOCKS, VoxelBlock, findNearestVoxelMaterials, voxelDaylight } from '../../shared/voxel';
import MapArt from './MapArt';
import { speak } from './voice';
import { createScene, Controls } from './scene';
import { createSound, cue, unlock } from './sound';
import type { BtnId, Settings } from './settings';

type Props = { room: Room; view: View; viewRef: { current: View | null }; settings: Settings; setSettings: (s: Settings) => void; editing: boolean; doneEditing: () => void; onPause: () => void; onExit: () => void; micOn: boolean; toggleMic: () => void };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const useOrientation = () => {
  const get = () => (innerWidth > innerHeight ? 'landscape' : 'portrait') as 'landscape' | 'portrait';
  const [o, set] = useState(get);
  useEffect(() => { const f = () => set(get()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return o;
};

export default function GameScreen({ room, view, viewRef, settings, setSettings, editing, doneEditing, onPause, onExit, micOn, toggleMic }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const ctl = useRef<Controls>({ jx: 0, jy: 0, sprint: false, crouch: false, use: false, yaw: 0, pitch: 0, turn: 0 });
  const scene = useRef<ReturnType<typeof createScene>>(undefined);
  const set = useRef(settings); set.current = settings;
  const pointers = useRef(new Map<number, { kind: 'stick' | 'look'; x: number; y: number }>());
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [locked, setLocked] = useState(false);
  const [watch, setWatch] = useState(0);
  const watchRef = useRef(0); watchRef.current = watch;
  const orient = useOrientation();
  const sound = useRef(createSound(() => set.current.sound));
  useEffect(() => { sound.current(view); }, [view, settings.sound]);
  useEffect(() => () => sound.current(null), []);
  const me = view.me;
  const hunter = me.role === 'hunter';
  const survival = view.mode === 'survival';
  const voxelState = view.voxel;
  const voxelMode = !!voxelState;
  const spectator = me.status === 'out' || me.status === 'escaped';

  const [caption, setCaption] = useState('');
  const [toast, setToast] = useState('');
  const prevState = useRef<{ keys: number; gens: number; fuse: boolean; totem: boolean; evidence: boolean; open: boolean; lives: number; pct: number; item: string } | null>(null);
  const lastSpokenMilestone = useRef(0);
  const lastPrompt = useRef({ text: '', at: 0 });
  const hideDanger = useRef({ wasNear: false, notified: false });
  const lastSpotSeq = useRef(0);
  const enemyVoiceSeq = useRef(new Map<string, number>());
  const enemyCaptionTimer = useRef<number | undefined>(undefined);
  const [loading, setLoading] = useState(view.phase === 'prep' && view.time > 55);
  const [tip, setTip] = useState(() => TIPS[Math.random() * TIPS.length | 0]);
  const [voiceMode, setVoiceMode] = useState(set.current.voice);
  const [showMap, setShowMap] = useState(false);
  const [mapFloor, setMapFloor] = useState<number | 'all'>('all');
  const [confirmExit, setConfirmExit] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [voxelHudOpen, setVoxelHudOpen] = useState(false);
  const [voxelTool, setVoxelTool] = useState<'mine' | 'place'>('mine');
  const [trackedMaterial, setTrackedMaterial] = useState<VoxelBlock>('stone');
  const voxelToolRef = useRef<'mine' | 'place'>('mine'); voxelToolRef.current = voxelTool;
  const voxelHold = useRef<{ pointerId: number; startX: number; startY: number; startedAt: number; raf: number; mode: 'mine' | 'place' } | null>(null);
  const [voxelHoldPct, setVoxelHoldPct] = useState(0);
  const [voxelHoldPos, setVoxelHoldPos] = useState<{ x: number; y: number } | null>(null);
  const [campTab, setCampTab] = useState<'craft' | 'build'>('craft');
  const lastObjectiveCompletions = useRef(0);
  useEffect(() => { const t = setTimeout(() => setLoading(false), 3500); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (view.phase === 'prep') lastSpokenMilestone.current = 0;
  }, [view.phase]);
  useEffect(() => {
    if (me.status !== 'hidden') {
      hideDanger.current = { wasNear: false, notified: false };
      return;
    }
    if (view.danger > 0) {
      hideDanger.current = { wasNear: true, notified: false };
      return;
    }
    if (hideDanger.current.wasNear && !hideDanger.current.notified) {
      hideDanger.current.notified = true;
      cue('safe', set.current.sound);
      const line = safeToLeaveLine(set.current.lang);
      setToast(line);
      if (set.current.voice) speak(line, 1.08, 1.02, set.current.lang);
      const t = setTimeout(() => setToast(''), 3400);
      return () => clearTimeout(t);
    }
  }, [me.status, view.danger]);
  useEffect(() => {
    const p = me.prompt;
    if (!p) { lastPrompt.current.text = ''; return; }
    const now = performance.now();
    if (p !== lastPrompt.current.text && now - lastPrompt.current.at > 2200) {
      lastPrompt.current = { text: p, at: now };
      if (set.current.voice) speak(promptLine(p, set.current.lang), 1.05, 1.04, set.current.lang);
    }
  }, [me.prompt]);
  useEffect(() => {
    let timer = 0;
    const off = room.onMessage('craftResult', ({ message }: { ok: boolean; message: string }) => {
      setToast(message);
      clearTimeout(timer);
      timer = window.setTimeout(() => setToast(''), 3200);
    });
    return () => { off(); clearTimeout(timer); };
  }, [room]);
  useEffect(() => {
    const completed = view.survivalObjective?.completions ?? 0;
    if (completed <= lastObjectiveCompletions.current) {
      lastObjectiveCompletions.current = completed;
      return;
    }
    lastObjectiveCompletions.current = completed;
    setToast(`Survival objective complete! +${view.survivalObjective?.rewardXp ?? 5} team XP.`);
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(timer);
  }, [view.survivalObjective?.completions]);
  useEffect(() => {
    const gensDone = view.gens.filter(x => x >= 1).length;
    const fuseDone = view.fuse >= 1;
    const totemDone = view.totem >= 1;
    const p = prevState.current;
    prevState.current = { keys: view.keyCount, gens: gensDone, fuse: fuseDone, totem: totemDone, evidence: view.evidence, open: view.open, lives: view.me.lives, pct: view.workPct, item: view.me.item };
    if (!p || view.phase !== 'playing') return;

    const milestone = [100, 75, 50, 25].find(m => view.workPct >= m && lastSpokenMilestone.current < m);
    if (milestone) {
      lastSpokenMilestone.current = milestone;
      const nextList: string[] = [];
      if (view.keyCount < 3) nextList.push(`${3 - view.keyCount} keys`);
      if (gensDone < 3) nextList.push(`${3 - gensDone} generators`);
      if (!fuseDone) nextList.push('Fuse Box');
      if (!totemDone) nextList.push('Hunter Totem');
      if (!view.evidence) nextList.push('Evidence File');
      const next = view.open ? 'Go outside the house!' : (nextList[0] ?? 'Go outside!');
      const spoken = progressLine(milestone, next, set.current.lang);
      setToast(`${milestone}% Work Done!`);
      if (set.current.voice) speak(spoken, 1.05, 1.02, set.current.lang);
      const t = setTimeout(() => setToast(''), 3500);
      return () => clearTimeout(t);
    }

    let msg = '';
    if (view.me.item && !p.item) msg = view.me.item === 'stick' ? 'Picked up Wooden Stick! (Blocks 1 hit)' : 'Picked up Shield Charm! (Protects you)';
    else if (p.item && !view.me.item && view.me.invuln) msg = 'Protected! Your gear blocked the hit!';
    else if (!hunter && view.me.lives < p.lives && view.me.lives > 0) msg = `Life lost! ${view.me.lives} ${view.me.lives === 1 ? 'life' : 'lives'} left!`;
    else if (!hunter && view.me.invuln && view.me.hits > 0 && view.me.lives === p.lives) msg = `Hunter hit you! (1 more hit = lose 1 life)`;
    else if (view.open && !p.open) msg = '100% DONE! Go outside the house to win!';
    else if (fuseDone && !p.fuse) msg = 'Security Fuse Box unlocked!';
    else if (totemDone && !p.totem) msg = 'Hunter Totem destroyed!';
    else if (view.evidence && !p.evidence) msg = 'Secret Evidence grabbed!';
    else if (gensDone > p.gens) msg = `Generator powered! (${gensDone}/3)`;
    else if (view.keyCount > p.keys) msg = `Key caught! (${Math.min(view.keyCount, 3)}/3)`;
    if (!msg) return;
    setToast(msg);
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [view.keyCount, view.open, view.phase, view.gens, view.fuse, view.totem, view.evidence, view.me.lives, view.me.solo, view.workPct, view.me.item, view.me.invuln]);
  useEffect(() => {
    let timer = 0;
    const off = room.onMessage('say', ({ id, line }: { id: string; line: LineId }) => {
      const p = viewRef.current?.players.find(x => x.id === id);
      if (!p) return;
      const who = p.role === 'hunter' ? HUNTERS.find(h => h.id === p.hunter)! : [...CHARS, ...SURVIVAL_CHARS].find(c => c.id === p.char)!;
      const lang = set.current.lang;
      const text = LINES_BY_LANG[lang][line];
      setCaption(`${p.role === 'hunter' ? who.name : p.name}: ${text}`);
      clearTimeout(timer); timer = window.setTimeout(() => setCaption(''), 3000);
      scene.current?.bubble(id, line, lang);
      if (set.current.voice) speak(text, who.pitch, who.rate, lang);
    });
    return () => { off(); clearTimeout(timer); window.speechSynthesis?.cancel(); };
  }, [room]);
  useEffect(() => {
    const spotted = view.spotted;
    if (!spotted || spotted.seq === lastSpotSeq.current) return;
    lastSpotSeq.current = spotted.seq;
    if (set.current.banterMode !== 'roast') return;
    const h = view.players.find(x => x.id === spotted.hunterId);
    const who = HUNTERS.find(x => x.id === h?.hunter) ?? HUNTERS[0];
    const targetPlayer = view.players.find(x => x.id === spotted.targetId);
    const targetChar = CHARS.find(c => c.id === targetPlayer?.char) ?? CHARS[0];
    const lang = set.current.lang;
    const text = hunterSpotRoastLine(spotted.targetName, lang, spotted.seq);
    const reply = survivorRoastReplyLine(who.name, lang, spotted.seq);
    setCaption(`${who.name}: ${text}`);
    if (set.current.voice) speak(text, who.pitch, who.rate, lang);
    const replyTimer = window.setTimeout(() => {
      setCaption(`${spotted.targetName}: ${reply}`);
      if (set.current.voice) speak(reply, targetChar.pitch, targetChar.rate, lang);
    }, 1850);
    const clearTimer = window.setTimeout(() => {
      setCaption(cur => (cur === `${spotted.targetName}: ${reply}` || cur === `${who.name}: ${text}` ? '' : cur));
    }, 4500);
    return () => {
      window.clearTimeout(replyTimer);
      window.clearTimeout(clearTimer);
    };
  }, [view.spotted?.seq]);
  useEffect(() => {
    for (const enemy of view.enemies) {
      const previous = enemyVoiceSeq.current.get(enemy.id);
      enemyVoiceSeq.current.set(enemy.id, enemy.barkSeq);
      if (previous === undefined || previous === enemy.barkSeq) continue;
      const line = enemy.bark as ThreatBark;
      const lang = set.current.lang;
      const text = THREAT_BARKS_BY_LANG[lang][line];
      setCaption(`Bandit: ${text}`);
      if (enemyCaptionTimer.current !== undefined) clearTimeout(enemyCaptionTimer.current);
      enemyCaptionTimer.current = window.setTimeout(() => setCaption(''), 3000);
      scene.current?.bubbleEnemy(enemy.id, text);
      if (set.current.voice) speak(text, 0.84, 0.92, lang);
    }
  }, [view.enemies]);
  useEffect(() => () => {
    if (enemyCaptionTimer.current !== undefined) clearTimeout(enemyCaptionTimer.current);
  }, []);

  const jump = () => {
    room.send('action', 'jump');
    if (me.status === 'active' && !me.rooted && !(hunter && view.phase === 'prep')) {
      scene.current?.jump();
      cue(survival ? 'survival-jump' : 'jump', set.current.sound);
    }
  };
  const useAbility = () => {
    if (me.cooldown <= 0 && me.status === 'active' && !(hunter && view.phase === 'prep'))
      cue(survival ? 'survival-ability' : 'ability', set.current.sound);
    room.send('action', 'ability');
  };
  const setTrap = () => {
    if (hunter && me.trapCd <= 0 && me.status === 'active' && view.phase === 'playing') cue('trap', set.current.sound);
    room.send('action', 'trap');
  };
  const popFlare = () => {
    if (!hunter && me.flares > 0 && me.status === 'active' && !me.rooted) cue('flare', set.current.sound);
    room.send('action', 'flare');
  };
  const doKill = () => {
    if (hunter && !me.attackCd && view.phase === 'playing') room.send('action', 'kill');
  };
  const clientNdc = (clientX?: number, clientY?: number) => {
    if (typeof clientX !== 'number' || typeof clientY !== 'number' || !canvas.current) return undefined;
    const rect = canvas.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    return {
      x: ((clientX - rect.left) / rect.width) * 2 - 1,
      y: -((clientY - rect.top) / rect.height) * 2 + 1,
    };
  };
  const canVoxelAction = (action: 'mine' | 'place', clientX?: number, clientY?: number) => {
    const v = viewRef.current?.voxel;
    if (!v) return false;
    if (action === 'place' && (v.inventory[v.selected] ?? 0) <= 0) return false;
    return !!scene.current?.voxelTarget(action, clientNdc(clientX, clientY));
  };
  const voxelAction = (action: 'mine' | 'place', clientX?: number, clientY?: number) => {
    const v = viewRef.current?.voxel;
    if (!v) return false;
    if (action === 'place' && (v.inventory[v.selected] ?? 0) <= 0) return false;
    const target = scene.current?.voxelTarget(action, clientNdc(clientX, clientY));
    if (!target) return false;
    room.send('voxel', { action, target });
    return true;
  };
  const selectVoxel = (kind: typeof VOXEL_BLOCKS[number]) => room.send('voxelSelect', kind);
  const tap = useRef({ jump, useAbility, setTrap, popFlare, doKill, mine: (x?: number, y?: number) => voxelAction('mine', x, y), place: (x?: number, y?: number) => voxelAction('place', x, y) });
  tap.current = { jump, useAbility, setTrap, popFlare, doKill, mine: (x?: number, y?: number) => voxelAction('mine', x, y), place: (x?: number, y?: number) => voxelAction('place', x, y) };

  useEffect(() => {
    scene.current = createScene(canvas.current!, ctl.current, () => viewRef.current,
      i => room.send('input', i), () => set.current.quality,
      () => setSettings({ ...set.current, quality: 'balanced' }), () => watchRef.current);
    const block = (e: Event) => {
      if (e.type === 'touchmove' && e.target instanceof Element && e.target.closest('.hud-left.open, .city-map-panel, .workshop-panel')) return;
      e.preventDefault();
    };
    const el = root.current!;
    for (const t of ['touchmove', 'gesturestart', 'contextmenu', 'dblclick', 'selectstart']) el.addEventListener(t, block, { passive: false });

    const down = new Set<string>();
    const keys = (e: KeyboardEvent) => {
      const on = e.type === 'keydown';
      if (on && set.current.sound) unlock();
      if (on && e.code === 'Space') e.preventDefault();
      on ? down.add(e.code) : down.delete(e.code);
      const c = ctl.current;
      c.jx = +down.has('KeyD') - +down.has('KeyA'); c.jy = +down.has('KeyW') - +down.has('KeyS');
      c.turn = +down.has('ArrowLeft') - +down.has('ArrowRight');
      c.sprint = down.has('ShiftLeft') || down.has('ShiftRight'); c.crouch = down.has('KeyC'); c.use = down.has('KeyE');
      if (on && !e.repeat) {
        if (e.code === 'Space') tap.current.jump();
        const voxelSlot = /^Digit([1-5])$/.exec(e.code);
        if (voxelSlot && viewRef.current?.voxel) selectVoxel(VOXEL_BLOCKS[Number(voxelSlot[1]) - 1]);
        if (e.code === 'KeyQ') tap.current.useAbility();
        if (e.code === 'KeyT') tap.current.setTrap();
        if (e.code === 'KeyF') tap.current.popFlare();
        if (e.code === 'KeyK') tap.current.doKill();
        if (e.code === 'KeyM') {
          if (viewRef.current?.voxel) {
            const mode = voxelToolRef.current;
            const ok = mode === 'mine' ? tap.current.mine() : tap.current.place();
            if (ok) cue(mode, set.current.sound);
          } else {
            setShowMap(open => !open);
          }
        }
      }
    };
    const lockChange = () => setLocked(document.pointerLockElement === canvas.current);
    const mouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas.current) return;
      const k = 0.0024 * set.current.sens;
      ctl.current.yaw -= e.movementX * k;
      ctl.current.pitch = clamp(ctl.current.pitch - e.movementY * k, -0.9, 0.9);
    };
    const release = () => {
      down.clear(); pointers.current.clear();
      Object.assign(ctl.current, { jx: 0, jy: 0, use: false, sprint: false, crouch: false, turn: 0 });
      setKnob({ x: 0, y: 0 });
    };
    addEventListener('keydown', keys); addEventListener('keyup', keys); addEventListener('blur', release); addEventListener('resize', release);
    document.addEventListener('pointerlockchange', lockChange); document.addEventListener('mousemove', mouseMove);
    return () => {
      removeEventListener('keydown', keys); removeEventListener('keyup', keys); removeEventListener('blur', release); removeEventListener('resize', release);
      document.removeEventListener('pointerlockchange', lockChange); document.removeEventListener('mousemove', mouseMove);
      if (document.pointerLockElement === canvas.current) document.exitPointerLock?.();
      scene.current?.dispose();
    };
  }, [room]);

  const stickCentre = () => ({ x: set.current.stick / 2 + 24, y: innerHeight - set.current.stick / 2 - 28 });
  const moveStick = (x: number, y: number) => {
    const c = stickCentre(), r = set.current.stick / 2;
    let dx = (x - c.x) / r, dy = (y - c.y) / r;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    ctl.current.jx = dx; ctl.current.jy = -dy; setKnob({ x: dx * r, y: dy * r });
  };
  const cancelVoxelHold = () => {
    if (voxelHold.current) {
      cancelAnimationFrame(voxelHold.current.raf);
      voxelHold.current = null;
    }
    setVoxelHoldPct(0);
    setVoxelHoldPos(null);
  };
  useEffect(() => () => cancelVoxelHold(), []);
  const VOXEL_HOLD_MS = 500;
  const startVoxelHold = (pointerId: number, x: number, y: number) => {
    cancelVoxelHold();
    const mode = voxelToolRef.current;
    if (!canVoxelAction(mode, x, y)) return;
    const hold = { pointerId, startX: x, startY: y, startedAt: performance.now(), raf: 0, mode };
    voxelHold.current = hold;
    setVoxelHoldPos({ x, y });
    const step = () => {
      if (voxelHold.current !== hold) return;
      if (!canVoxelAction(mode, hold.startX, hold.startY)) {
        cancelVoxelHold();
        return;
      }
      const elapsed = performance.now() - hold.startedAt;
      const pct = Math.min(100, (elapsed / VOXEL_HOLD_MS) * 100);
      setVoxelHoldPct(pct);
      if (elapsed >= VOXEL_HOLD_MS) {
        voxelHold.current = null;
        setVoxelHoldPct(0);
        setVoxelHoldPos(null);
        const ok = mode === 'mine'
          ? tap.current.mine(hold.startX, hold.startY)
          : tap.current.place(hold.startX, hold.startY);
        if (ok) cue(mode, set.current.sound);
        return;
      }
      hold.raf = requestAnimationFrame(step);
    };
    hold.raf = requestAnimationFrame(step);
  };
  const pDown = (e: React.PointerEvent) => {
    if (set.current.sound) unlock();
    const isVoxel = !!viewRef.current?.voxel;
    if (e.pointerType === 'mouse' && !editing) {
      if (document.pointerLockElement === canvas.current) {
        if (e.button === 0 && !isVoxel) tap.current.doKill();
      } else if (!isVoxel) {
        try { canvas.current?.requestPointerLock?.(); } catch { /* fallback to drag */ }
      }
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const stick = e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.45;
    pointers.current.set(e.pointerId, { kind: stick ? 'stick' : 'look', x: e.clientX, y: e.clientY });
    if (stick) {
      moveStick(e.clientX, e.clientY);
    } else if (isVoxel && !editing && (e.pointerType !== 'mouse' || e.button === 0)) {
      startVoxelHold(e.pointerId, e.clientX, e.clientY);
    }
  };
  const pMove = (e: React.PointerEvent) => {
    if (document.pointerLockElement === canvas.current) return;
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    if (p.kind === 'stick') return moveStick(e.clientX, e.clientY);
    if (voxelHold.current && voxelHold.current.pointerId === e.pointerId) {
      if (Math.hypot(e.clientX - voxelHold.current.startX, e.clientY - voxelHold.current.startY) > 12) {
        cancelVoxelHold();
      }
    }
    const k = 0.006 * set.current.sens;
    ctl.current.yaw -= (e.clientX - p.x) * k;
    ctl.current.pitch = clamp(ctl.current.pitch - (e.clientY - p.y) * k, -0.9, 0.9);
    p.x = e.clientX; p.y = e.clientY;
  };
  const pUp = (e: React.PointerEvent) => {
    if (voxelHold.current?.pointerId === e.pointerId) cancelVoxelHold();
    if (pointers.current.get(e.pointerId)?.kind === 'stick') { ctl.current.jx = ctl.current.jy = 0; setKnob({ x: 0, y: 0 }); }
    pointers.current.delete(e.pointerId);
  };

  const button = (id: BtnId, label: string, press: () => void, release?: () => void, extra = '') => {
    const pos = settings.layout[orient][id];
    const drag = (e: React.PointerEvent) => {
      if (!editing || !e.buttons) return;
      const p = { r: clamp(100 - e.clientX / innerWidth * 100, 6, 70), b: clamp(100 - e.clientY / innerHeight * 100, 6, 80) };
      setSettings({ ...set.current, layout: { ...set.current.layout, [orient]: { ...set.current.layout[orient], [id]: p } } });
    };
    const accessibleLabel = id === 'ability' && abilityDetails
      ? `${abilityDetails.ability}. ${abilityDetails.info}`
      : label;
    return (
      <button key={id} className={`act ${id} ${extra}`} style={{ right: `${pos.r}%`, bottom: `${pos.b}%` }}
        aria-label={accessibleLabel} title={accessibleLabel}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); if (!editing) { if (set.current.sound) unlock(); press(); } }}
        onPointerMove={drag} onPointerUp={() => release?.()} onPointerCancel={() => release?.()}>{label}</button>
    );
  };

  const activeCharacter = view.players.find(p => p.id === me.id)?.char ?? '';
  const ability = hunter ? 'Find Players' : (survival ? SURVIVAL_CHARS : CHARS).find(c => c.id === activeCharacter)?.ability ?? 'Power';
  const abilityDetails = survival ? SURVIVAL_CHARS.find(c => c.id === activeCharacter) : undefined;
  const abilityShort = activeCharacter === 'forager' ? 'Harvest' : activeCharacter === 'tracker' ? 'Track' : activeCharacter === 'builder' ? 'Build' : activeCharacter === 'field_medic' ? 'Care' : ability;
  const abilityButtonLabel = me.ability ? `${me.abilityLeft}s` : me.cooldown ? `${me.cooldown}s` : survival ? abilityShort : ability;
  const builderBoost = survival && activeCharacter === 'builder' && me.ability;
  const clock = `${Math.floor(view.time / 60)}:${String(view.time % 60).padStart(2, '0')}`;
  const aliveWatch = view.players.filter(p => p.pos && p.status !== 'hidden');
  const watched = aliveWatch[watch % (aliveWatch.length || 1)];
  const desktop = typeof matchMedia !== 'undefined' && matchMedia('(pointer: fine)').matches && !('ontouchstart' in window);
  const compactLayout = !desktop || innerWidth < 860;
  const showTouch = !desktop || editing;

  // Live mission suggestion & nearest objective compass
  const mapDef = MAPS[view.map];
  const liveMap = mapDef.unbounded || !!mapDef.city;
  const radarX = liveMap ? me.x - 34.5 : -37;
  const radarZ = liveMap ? me.z - 25 : -25;
  const radarView = `${radarX} ${radarZ} 69 50`;
  const radarTrees = mapDef.unbounded && !voxelMode ? worldTreesNear(me.x, me.z, mapDef) : [];
  const floorOf = (y?: number) => Math.max(1, 1 + Math.round((y ?? 0) / 3.4));
  const floorLabel = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} Floor`;
  const myFloor = floorOf(me.y);
  const availableFloors = Array.from(new Set([1, ...mapDef.decks.map(deck => floorOf(deck.y))])).sort((a, b) => a - b);
  const activeFloorFilter = mapFloor === 'all' || availableFloors.includes(mapFloor) ? mapFloor : 'all';
  const onSelectedFloor = (y?: number) => activeFloorFilter === 'all' || floorOf(y) === activeFloorFilter;
  const voxelMaterials = voxelState
    ? findNearestVoxelMaterials(voxelState.seed, voxelState.edits, me.x, me.y, me.z, 30)
    : {};
  const voxelColors: Record<VoxelBlock, string> = {
    stone: '#9aa4b2',
    wood: '#b07b48',
    dirt: '#8a5d3b',
    grass: '#6fd176',
    leaves: '#44a85d',
  };
  const depthText = (depth: number) =>
    depth > 0 ? `Dig ${depth} down` : depth < 0 ? `${Math.abs(depth)} up` : 'Surface';
  const arrowForPoint = (x: number, z: number) => {
    const dx = x - me.x, dz = z - me.z;
    const len = Math.hypot(dx, dz) || 1;
    const yaw = ctl.current.yaw;
    const fwd = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / len;
    const right = (dx * Math.cos(yaw) + dz * -Math.sin(yaw)) / len;
    const ang = Math.atan2(right, fwd);
    const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
    return arrows[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
  };
  const mapVisiblePlayers = view.players
    .filter(p => p.id !== me.id && (hunter || p.role === 'survivor') && (p.pos || p.radarPos))
    .map(p => {
      const pos = p.pos ?? p.radarPos!;
      const y = pos[2] ?? 0;
      const floor = floorOf(y);
      return { p, x: pos[0], z: pos[1], y, floor };
    });
  const renderLiveMapSvg = (expanded: boolean) => {
    const showFloor = (y?: number) => !expanded || onSelectedFloor(y);
    const decksToShow = expanded && activeFloorFilter !== 'all'
      ? mapDef.decks.filter(deck => floorOf(deck.y) === activeFloorFilter)
      : mapDef.decks;
    const rampsToShow = expanded && activeFloorFilter !== 'all'
      ? mapDef.ramps.filter(r => floorOf(r.y1) === activeFloorFilter || floorOf(r.y2) === activeFloorFilter)
      : mapDef.ramps;
    return (
      <svg
        viewBox={radarView}
        className={expanded ? 'live-map-svg' : `radar${hunter && !survival ? ' hunter-radar' : ''}`}
        aria-label={expanded ? 'Interactive Live Map' : 'Tactical Radar'}
        onClick={expanded ? undefined : () => setShowMap(open => !open)}
        role={expanded ? undefined : 'button'}
        tabIndex={expanded ? undefined : 0}
        onKeyDown={expanded ? undefined : e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowMap(open => !open); } }}
      >
        <rect x={radarX} y={radarZ} width="69" height="50" fill="#0d0b16ee" />
        {!survival && <rect x="-36" y="-24" width="8" height="48" fill="#17241988" />}
        {mapDef.city?.roads.map((road, i) => <rect key={`road-${i}`} x={road.x - road.w / 2} y={road.z - road.d / 2} width={road.w} height={road.d} fill={mapDef.id === 'ghodsuwa_gaun' ? '#8b6d46' : '#515857'} />)}
        {decksToShow.map((deck, i) => (
          <rect
            key={`deck-${i}`}
            x={deck.x - deck.w / 2}
            y={deck.z - deck.d / 2}
            width={deck.w}
            height={deck.d}
            fill={expanded ? '#26304d88' : '#26304d44'}
            stroke={expanded ? '#6a7db8' : 'none'}
            strokeWidth={expanded ? '0.25' : undefined}
          />
        ))}
        {mapDef.walls.map((w, i) => <rect key={`wall-${i}`} x={w.x - w.w / 2} y={w.z - w.d / 2} width={w.w} height={w.d} fill={expanded ? '#6c6293' : '#4b4368'} />)}
        {rampsToShow.map((r, i) => (
          <line
            key={`ramp-${i}`}
            x1={r.x1}
            y1={r.z1}
            x2={r.x2}
            y2={r.z2}
            stroke="#d4a373"
            strokeWidth={Math.max(0.6, r.hw * 0.9)}
            strokeDasharray="0.9 0.45"
            opacity={expanded ? 0.9 : 0.45}
          />
        ))}
        {radarTrees.map((tree, i) => <circle key={`tree-${i}`} cx={tree.x} cy={tree.z} r="1" fill="#315c37" />)}
        {mapDef.city?.landmarks.map((landmark, i) => <circle key={`landmark-${i}`} cx={landmark.x} cy={landmark.z} r="1.7" fill={landmark.kind === 'market' ? '#ffd34d' : '#f29b62'} />)}
        {!survival && <rect x={exitDoor.x - 0.5} y="-3" width="1" height="6" fill={view.open ? '#7ddf8a' : '#ff4d5a'} />}
        {!survival && !hunter && showFloor(0) && view.keys.map((k, i) => <circle key={'k' + i} cx={k[0]} cy={k[1]} r={expanded ? '0.8' : '0.55'} fill="#ffd34d" />)}
        {mapDef.generators.map((g, i) => showFloor(g.y) && <circle key={'g' + i} cx={g.x} cy={g.z} r={expanded ? '0.95' : '0.7'} fill={view.gens[i] >= 1 ? '#7ddf8a' : '#ff9f43'} />)}
        {!survival && !hunter && view.fuse < 1 && showFloor(mapDef.fuseBox.y) && <rect x={mapDef.fuseBox.x - 0.75} y={mapDef.fuseBox.z - 0.75} width="1.5" height="1.5" fill="#ff6b76" />}
        {!survival && !hunter && view.totem < 1 && showFloor(mapDef.totem.y) && <circle cx={mapDef.totem.x} cy={mapDef.totem.z} r={expanded ? '0.95' : '0.7'} fill="#c837ff" />}
        {!survival && !hunter && !view.evidence && showFloor(mapDef.evidence.y) && <rect x={mapDef.evidence.x - 0.65} y={mapDef.evidence.z - 0.65} width="1.3" height="1.3" fill="#4de8ff" />}
        {!hunter && showFloor(mapDef.workshop.station.y) && <rect x={mapDef.workshop.station.x - 0.6} y={mapDef.workshop.station.z - 0.6} width="1.2" height="1.2" fill="#7ddf8a" />}
        {survival && view.survivalResources.map((resource, i) => <circle key={'sr' + i} cx={resource[0]} cy={resource[1]} r="0.35" fill={resource[2] === 0 ? '#a97949' : resource[2] === 1 ? '#b7c1bd' : '#e55370'} />)}
        {survival && view.wildlife.map((animal, i) => <circle key={'animal' + i} cx={animal[0]} cy={animal[1]} r="0.45" fill={animal[2] === 0 ? '#9b6b3b' : '#51483e'} />)}
        {survival && view.enemies.filter(enemy => enemy.alive).map(enemy => <circle key={enemy.id} cx={enemy.x} cy={enemy.z} r="0.8" fill="#ff4d5a" stroke="#ffe0a6" strokeWidth=".2" />)}
        {survival && view.buildSites.map((site, i) => <rect key={'site' + i} x={site[0] - 0.5} y={site[1] - 0.5} width="1" height="1" fill={site[3] ? '#7ddf8a' : '#52614f'} stroke="#bcefc5" strokeWidth=".15" />)}
        {!hunter && view.materials.map((material, i) => <circle key={'mat' + i} cx={material[0]} cy={material[1]} r="0.35" fill={material[2] === 0 ? '#b9a777' : '#55c6e8'} />)}
        {voxelMode && (Object.values(voxelMaterials) as NonNullable<typeof voxelMaterials[VoxelBlock]>[]).map(mat => {
          const isTracked = mat.kind === trackedMaterial;
          return (
            <g key={`vm-${mat.kind}`}>
              <rect
                x={mat.x - (expanded ? 0.9 : 0.65)}
                y={mat.z - (expanded ? 0.9 : 0.65)}
                width={expanded ? 1.8 : 1.3}
                height={expanded ? 1.8 : 1.3}
                rx="0.3"
                fill={voxelColors[mat.kind]}
                stroke={isTracked ? '#ffd34d' : '#0d0b16'}
                strokeWidth={isTracked ? '0.45' : '0.25'}
              />
              {expanded && (
                <text x={mat.x + 1.2} y={mat.z + 0.8} fill="#e8eef8" stroke="#0d0b16" strokeWidth=".65" paintOrder="stroke" fontSize="2.3" fontWeight="700">
                  {mat.kind} {mat.depth > 0 ? `(-${mat.depth})` : ''}
                </text>
              )}
            </g>
          );
        })}
        {mapVisiblePlayers.map(({ p, x, z, floor }) => {
          const matchesFloor = !expanded || activeFloorFilter === 'all' || floor === activeFloorFilter;
          const color = p.status === 'captured' ? '#ff4d5a' : '#7ddf8a';
          return (
            <g key={p.id} opacity={matchesFloor ? 1 : 0.35}>
              <circle cx={x} cy={z} r={expanded ? '1.1' : '0.75'} fill={color} stroke="#0d0b16" strokeWidth="0.25" />
              {(expanded || (hunter && !survival)) && (
                <text x={x + 1.2} y={z - 1} fill="#fff" stroke="#0d0b16" strokeWidth=".75" paintOrder="stroke" fontSize={expanded ? '2.8' : '3.2'} fontWeight="800">
                  {availableFloors.length > 1 ? `${p.name} (F${floor})` : p.name}
                </text>
              )}
            </g>
          );
        })}
        {hunter && view.noises.map((n, i) => <circle key={'n' + i} cx={n[0]} cy={n[1]} r="0.75" fill="#ff4d5a" opacity="0.85" />)}
        <g opacity={!expanded || activeFloorFilter === 'all' || myFloor === activeFloorFilter ? 1 : 0.45}>
          <circle cx={me.x} cy={me.z} r={expanded ? '1.25' : '0.9'} fill="#ffffff" stroke="#f0b35a" strokeWidth="0.4" />
          {expanded && (
            <text x={me.x + 1.4} y={me.z + 0.9} fill="#ffd34d" stroke="#0d0b16" strokeWidth=".75" paintOrder="stroke" fontSize="2.7" fontWeight="800">
              {availableFloors.length > 1 ? `You (F${myFloor})` : 'You'}
            </text>
          )}
        </g>
      </svg>
    );
  };
  const cityState = view.city;
  const cityDistrict = mapDef.city?.districts
    .map(district => ({ district, distance: Math.hypot(me.x - district.x, me.z - district.z) }))
    .sort((a, b) => a.distance - b.distance)[0];
  const currentDistrict = cityDistrict && cityDistrict.distance <= cityDistrict.district.radius
    ? cityDistrict.district.name : (mapDef.id === 'ghodsuwa_gaun' ? 'Ghodsuwa Gaun' : 'Backstreets');
  const keysLeft = Math.max(0, 3 - view.keyCount);
  const gensDone = view.gens.filter(x => x >= 1).length;
  const gensLeft = Math.max(0, 3 - gensDone);
  const capturedMate = !hunter ? view.players.find(p => p.role === 'survivor' && p.status === 'captured' && p.pos) : undefined;
  let mission = '';
  let targetPt: { x: number; z: number; label: string } | null = null;
  if (survival) {
    mission = mapDef.city && cityState
      ? `Neighborhood request: donate ${cityState.questResource} (${cityState.questProgress}/3)`
      : voxelMode ? 'Explore, mine blocks and build. Forage for berries to stay fed.'
        : 'Forage, hunt, eat and build your camp!';
    const candidates = [
      ...view.survivalResources.map(([x, z, kind]) => ({ x, z, label: kind === 0 ? 'Wood' : kind === 1 ? 'Stone' : 'Berries' })),
      ...view.wildlife.map(([x, z, kind]) => ({ x, z, label: kind === 0 ? 'Deer' : 'Boar' })),
      ...view.buildSites.filter(site => site[3] === 0).map(([x, z, kind]) => ({ x, z, label: kind === 0 ? 'Campfire Blueprint' : kind === 1 ? 'Shelter Blueprint' : 'Garden Blueprint' })),
    ];
    if (mapDef.city && cityState) {
      const requestResource = cityState.questResource;
      if (me.survivalInventory[requestResource] > 0) {
        candidates.push({ ...mapDef.city.communityBoard, label: 'Community Board' });
      } else {
        const resourceLabel = requestResource === 'wood' ? 'Wood' : requestResource === 'stone' ? 'Stone' : 'Berries';
        const requested = candidates.filter(candidate => candidate.label === resourceLabel);
        if (requested.length) candidates.splice(0, candidates.length, ...requested);
      }
      if (me.cityCoins >= 3 || me.survivalInventory.berries > 0 || me.survivalInventory.hide > 0)
        candidates.push({ ...mapDef.city.market, label: mapDef.id === 'ghodsuwa_gaun' ? 'Gaun Haat Bazaar' : 'Asan Bazaar' });
    }
    if (voxelMode) {
      const tracked = voxelMaterials[trackedMaterial] ?? voxelMaterials.stone ?? voxelMaterials.wood ?? voxelMaterials.dirt;
      if (tracked) {
        const labelName = tracked.kind.charAt(0).toUpperCase() + tracked.kind.slice(1);
        targetPt = { x: tracked.x, z: tracked.z, label: `Mine ${labelName} · ${depthText(tracked.depth)}` };
      }
    } else {
      let bestD = Infinity;
      for (const candidate of candidates) {
        const d = Math.hypot(candidate.x - me.x, candidate.z - me.z);
        if (d < bestD) { bestD = d; targetPt = candidate; }
      }
    }
  } else if (hunter) {
    mission = view.phase === 'prep' ? 'Wait for survivors to scatter' : view.open ? 'Guard the East Exit!' : 'Track & catch survivors';
    if (view.open) targetPt = { x: exitDoor.x, z: exitDoor.z, label: 'East Exit' };
  } else if (me.status === 'hidden') {
    mission = view.danger > 0.3 ? 'Stay hidden — Hunter is nearby!' : 'Press Leave when safe to continue';
  } else if (capturedMate?.pos) {
    mission = `Rescue ${capturedMate.name}!`;
    targetPt = { x: capturedMate.pos[0], z: capturedMate.pos[1], label: `Rescue ${capturedMate.name}` };
  } else if (view.open) {
    mission = 'Go outside the house to win!';
    const dWest = Math.hypot(-29.5 - me.x, 0 - me.z);
    const dEast = Math.hypot(exitDoor.x - me.x, exitDoor.z - me.z);
    targetPt = dWest < dEast ? { x: -29.5, z: 0, label: 'Outside Yard' } : { x: exitDoor.x, z: exitDoor.z, label: 'East Exit' };
  } else {
    const parts: string[] = [];
    if (keysLeft > 0) parts.push(`${keysLeft} key${keysLeft > 1 ? 's' : ''}`);
    if (gensLeft > 0) parts.push(`${gensLeft} gen${gensLeft > 1 ? 's' : ''}`);
    if (view.fuse < 1) parts.push('Fuse Box');
    if (view.totem < 1) parts.push('Totem');
    if (!view.evidence) parts.push('Evidence');
    mission = parts.length ? `Left: ${parts.slice(0, 2).join(', ')}${parts.length > 2 ? ` +${parts.length - 2}` : ''}` : 'Go outside the house to win!';
    const candidates: { x: number; z: number; label: string }[] = [];
    if (keysLeft > 0) view.keys.forEach(([x, z]) => candidates.push({ x, z, label: 'Key' }));
    if (gensLeft > 0) mapDef.generators.forEach((g, i) => { if (view.gens[i] < 1) candidates.push({ x: g.x, z: g.z, label: `Generator (F${1 + Math.round((g.y ?? 0) / 3.4)})` }); });
    if (view.fuse < 1) candidates.push({ x: mapDef.fuseBox.x, z: mapDef.fuseBox.z, label: `Fuse Box (F${1 + Math.round((mapDef.fuseBox.y ?? 0) / 3.4)})` });
    if (view.totem < 1) candidates.push({ x: mapDef.totem.x, z: mapDef.totem.z, label: `Totem (F${1 + Math.round((mapDef.totem.y ?? 0) / 3.4)})` });
    if (!view.evidence) candidates.push({ x: mapDef.evidence.x, z: mapDef.evidence.z, label: `Evidence (F${1 + Math.round((mapDef.evidence.y ?? 0) / 3.4)})` });
    let bestD = Infinity;
    for (const c of candidates) {
      const d = Math.hypot(c.x - me.x, c.z - me.z);
      if (d < bestD) { bestD = d; targetPt = c; }
    }
  }
  let compass = '';
  let compassArrow = '';
  let compassDistance: number | null = null;
  if (targetPt && !spectator && me.status === 'active') {
    const dx = targetPt.x - me.x, dz = targetPt.z - me.z;
    const d = Math.round(Math.hypot(dx, dz));
    const yaw = ctl.current.yaw;
    const fwd = (dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) / (Math.hypot(dx, dz) || 1);
    const right = (dx * Math.cos(yaw) + dz * -Math.sin(yaw)) / (Math.hypot(dx, dz) || 1);
    const ang = Math.atan2(right, fwd);
    const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
    compassArrow = arrows[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
    compassDistance = d;
    compass = `${compassArrow} ${targetPt.label} (${d}m)`;
  }
  const adviceArrow = me.advice.includes('left') ? '← ' : me.advice.includes('right') ? '→ ' : me.advice.includes('straight') ? '↑ ' : '';

  const openPause = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (document.pointerLockElement === canvas.current) document.exitPointerLock?.();
    onPause();
  };
  const exitGame = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (document.pointerLockElement === canvas.current) document.exitPointerLock?.();
    setConfirmExit(true);
  };

  return (
    <div className={`game${voxelMode ? ' voxel-game' : ''}`} ref={root}>
      <canvas ref={canvas} onPointerDown={pDown} onPointerMove={pMove} onPointerUp={pUp} onPointerCancel={pUp} />
      {me.status === 'hidden' && <div className="veil">You are hidden</div>}
      {view.danger > 0 && <div className="danger" style={{ opacity: view.danger }} />}
      {!spectator && desktop && <div className="reticle" />}

      <header className="hud">
        <div className="hud-pill">
          <strong className="clock">{view.phase === 'prep' ? `${voxelMode ? 'WORLD' : survival ? 'CAMP' : 'PREP'} ${view.time}s` : clock}</strong>
          <span className="sep" />
          {survival && mapDef.city && cityState && compactLayout ? (
            <span>{currentDistrict} · ❤️ {me.health} · Hunger {me.hunger}%</span>
          ) : survival && mapDef.city && cityState ? (
            <ul className="tasks city-tasks">
              <li>District <b>{currentDistrict}</b></li>
              <li>Monsoon <b>{cityState.rain ? `Rain · ${cityState.weatherSeconds}s` : `Clear · ${cityState.weatherSeconds}s`}</b></li>
              <li>Request <b>{cityState.questResource} · {cityState.questProgress}/3</b></li>
              <li>Festival <b>{cityState.festivalComplete ? 'Community celebration!' : `${cityState.festivalProgress}/6 · ${cityState.festivalSeconds}s`}</b></li>
              <li>Reputation <b>{cityState.reputation}</b></li>
              <li>Rupees <b>{me.cityCoins}</b></li>
            </ul>
          ) : survival ? (
            <span>❤️ {me.health}% · Hunger {me.hunger}%</span>
          ) : !hunter ? (
            <span>{'❤️'.repeat(me.lives)}{'🖤'.repeat(Math.max(0, 3 - me.lives))} ({me.hits}/6)</span>
          ) : (
            <span>{view.players.filter(p => p.role === 'survivor' && !['out', 'escaped'].includes(p.status)).length} alive</span>
          )}
          {desktop && !locked && !editing && <><span className="sep" /><span className="look-tip">Click view to aim</span></>}
          <div className="compass-bar">
            <span className="compass-arrow">{compassArrow || '—'}</span>
            <span className="compass-target">{targetPt?.label || ''}</span>
            <span className="compass-distance">{compassDistance === null ? '' : `(${compassDistance}m)`}</span>
            <span className="compass-floor">F{1 + Math.round(me.y / 3.4)}</span>
            {view.phase === 'prep' && <span className="compass-prep">{voxelMode ? 'WORLD' : survival ? 'CAMP' : 'PREP'}: {view.time}s</span>}
          </div>
        </div>
        <div className="hud-right">
          <button className={`small mic-btn ${micOn ? 'on' : ''}`} onClick={e => { e.currentTarget.blur(); toggleMic(); }}>
            {micOn ? '🎙️ Mic' : '🔇 Mic'}
          </button>
          <button className="small menu-btn" onClick={openPause}>Menu</button>
          <button className="small map-btn" onClick={() => setShowMap(open => !open)}>Map</button>
          <button className="small exit-btn" onClick={exitGame}>← Back</button>
        </div>
      </header>

      {showMap && (
        <section className="city-map-panel live-map-panel" aria-label="World map">
          <button className="city-map-close" onClick={() => setShowMap(false)} aria-label="Close map">×</button>
          <div className="live-map-head">
            <strong>{mapDef.name}</strong>
            <span className="live-map-you-floor">You: {floorLabel(myFloor)}</span>
          </div>
          {availableFloors.length > 1 && (
            <div className="floor-tabs" role="tablist" aria-label="Map floors">
              <button
                type="button"
                role="tab"
                aria-selected={activeFloorFilter === 'all'}
                className={activeFloorFilter === 'all' ? 'on' : ''}
                onClick={() => setMapFloor('all')}
              >
                All Floors
              </button>
              {availableFloors.map(floor => (
                <button
                  key={floor}
                  type="button"
                  role="tab"
                  aria-selected={activeFloorFilter === floor}
                  className={`${activeFloorFilter === floor ? 'on' : ''}${myFloor === floor ? ' current' : ''}`}
                  onClick={() => setMapFloor(floor)}
                >
                  {floorLabel(floor)}
                </button>
              ))}
            </div>
          )}
          <div className="live-map-frame">
            {renderLiveMapSvg(true)}
          </div>
          <div className="live-map-legend">
            <span><i style={{ background: '#ffffff', border: '1px solid #f0b35a' }} />You</span>
            <span><i style={{ background: '#7ddf8a' }} />Players</span>
            {!survival && <span><i style={{ background: '#ffd34d' }} />Keys</span>}
            {!survival && <span><i style={{ background: '#ff9f43' }} />Generators</span>}
            {!survival && <span><i style={{ background: '#ff6b76' }} />Fuse Box</span>}
            {!survival && <span><i style={{ background: '#c837ff' }} />Totem</span>}
            {!survival && <span><i style={{ background: '#4de8ff' }} />Evidence</span>}
            {availableFloors.length > 1 && <span><i style={{ background: '#d4a373' }} />Stairs</span>}
            {voxelMode && VOXEL_BLOCKS.map(kind => (
              <span key={`vleg-${kind}`}><i style={{ background: voxelColors[kind] }} />{kind}</span>
            ))}
          </div>
          {voxelMode && (
            <div className="live-map-roster">
              <strong>Nearest Materials &amp; Dig Depth (tap to point arrow)</strong>
              <div className="live-map-chips">
                {VOXEL_BLOCKS.map(kind => {
                  const mat = voxelMaterials[kind];
                  if (!mat) return null;
                  const active = trackedMaterial === kind;
                  return (
                    <button
                      key={`vchip-${kind}`}
                      type="button"
                      className={`material-guide-chip${active ? ' active' : ''}`}
                      onClick={() => setTrackedMaterial(kind)}
                    >
                      <i style={{ background: voxelColors[kind] }} />
                      <b>{arrowForPoint(mat.x, mat.z)} {kind}</b>
                      <small>{mat.dist}m · {depthText(mat.depth)}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="live-map-roster">
            <strong>Players on Map ({mapVisiblePlayers.length + 1})</strong>
            <div className="live-map-chips">
              <span className="map-player-chip me">
                You · {floorLabel(myFloor)}
              </span>
              {mapVisiblePlayers.map(({ p, floor }) => (
                <span key={p.id} className={`map-player-chip${p.status === 'captured' ? ' captured' : ''}${activeFloorFilter !== 'all' && floor !== activeFloorFilter ? ' dim' : ''}`}>
                  {p.name} · {floorLabel(floor)}{p.status === 'captured' ? ' (Caught)' : ''}
                </span>
              ))}
            </div>
          </div>
          {mapDef.city && <small>{mapDef.id === 'ghodsuwa_gaun'
            ? 'Rural village map with cottages, farms, community chautara and haat bazaar connected by village trails.'
            : 'Stylized map inspired by real Kathmandu landmarks; districts are connected by walkable streets.'}</small>}
          {mapDef.city && <ul>{mapDef.city.landmarks.map(landmark => <li key={landmark.name}>{landmark.name}</li>)}</ul>}
        </section>
      )}

      <aside
        className={`hud-left${tasksOpen ? ' open' : ''}${survival && compactLayout ? ' survival-mobile-hud' : ''}`}
        onPointerDown={e => { if (tasksOpen) e.stopPropagation(); }}
        onTouchStart={e => { if (tasksOpen) e.stopPropagation(); }}
        onTouchMove={e => { if (tasksOpen) e.stopPropagation(); }}
      >
        <button
          type="button"
          className={`tasks-toggle-btn${tasksOpen ? ' open' : ''}`}
          aria-expanded={tasksOpen}
          onPointerDown={e => e.stopPropagation()}
          onClick={e => { e.currentTarget.blur(); setTasksOpen(open => !open); }}
        >
          {tasksOpen
            ? '✕ Hide Tasks'
            : survival
              ? `📋 Tasks · ❤️ ${me.health}% · Hunger ${me.hunger}%`
              : hunter
                ? '📋 Hunter Tasks'
                : `📋 Tasks · ${view.workPct}%`}
        </button>
        {tasksOpen && <>
        <div className="mission-card">
          <span className="m-tag">{survival ? voxelMode ? 'MINECRAFT SURVIVAL' : mapDef.city ? `${currentDistrict.toUpperCase()} · ${mapDef.id === 'kathmandu' ? 'KATHMANDU' : mapDef.name.toUpperCase()}` : 'WILDWOOD · SURVIVAL' : hunter ? 'HUNTER GOAL' : `${(CHARS.find(c => c.id === view.players.find(p => p.id === me.id)?.char)?.role ?? 'SURVIVOR').toUpperCase()} · ${view.workPct}% DONE`}</span>
          <strong>{mission}</strong>
          {!hunter && !survival && <span className="m-role">{charRoleTask(view.players.find(p => p.id === me.id)?.char ?? '')}</span>}
          {survival
            ? <div className="survival-bars"><span>Health {me.health}%</span><div className="work-bar"><i style={{ width: `${me.health}%` }} /></div><span>Hunger {me.hunger}%</span><div className="work-bar"><i style={{ width: `${me.hunger}%` }} /></div></div>
            : <div className="work-bar"><i style={{ width: `${view.workPct}%` }} /></div>}
          {view.survivalObjective && (
            <div className="survival-objective">
              <div><strong>Survival Objective</strong><span>{view.survivalObjective.progress}/{view.survivalObjective.target}</span></div>
              <b>{view.survivalObjective.label}</b>
              <div className="work-bar"><i style={{ width: `${view.survivalObjective.progress / view.survivalObjective.target * 100}%` }} /></div>
              <small>Changes in {view.survivalObjective.seconds}s · +{view.survivalObjective.rewardXp} XP per player when completed</small>
            </div>
          )}
          {compass && <span className="m-compass">{compass}</span>}
          {!survival && me.item && <span className="m-item">{me.item === 'stick' ? '🪵 Stick Ready (Blocks 1 hit)' : '🛡️ Shield Ready (Blocks 1 hit)'}</span>}
          {survival && (voxelMode
            ? <span className="m-item">Food · {me.survivalInventory.berries} berries · {voxelState?.tools.pickaxe ? 'Pickaxe ' : ''}{voxelState?.tools.axe ? 'Axe ' : ''}{voxelState?.tools.shovel ? 'Shovel' : ''}</span>
            : <span className="m-item">Bag · {me.survivalInventory.wood} wood · {me.survivalInventory.stone} stone · {me.survivalInventory.berries} berries · {me.survivalInventory.meat} meat · {me.survivalInventory.hide} hide{me.spear ? ' · Spear' : me.hatchet ? ' · Hatchet' : ''}{mapDef.city ? ` · ${me.cityCoins} rupees` : ''}</span>)}
          {survival && abilityDetails && <span className="m-item">Ability · {abilityDetails.ability}: {abilityDetails.info}</span>}
          {!hunter && !survival && <span className="m-item">Workshop · {me.materials.scrap} scrap / {me.materials.cloth} cloth</span>}
          {survival && (
            <div className="food-actions">
              <button disabled={!me.survivalInventory.berries} onClick={() => room.send('action', 'eat-berries')}>Eat berries ({me.survivalInventory.berries})</button>
              {!voxelMode && <button disabled={!me.survivalInventory.meat} onClick={() => room.send('action', 'eat-meat')}>Eat meat ({me.survivalInventory.meat})</button>}
            </div>
          )}
        </div>
        {survival && compactLayout && mapDef.city && cityState && (
          <ul className="tasks survival-city-details">
            <li>Weather <b>{cityState.rain ? `Rain · ${cityState.weatherSeconds}s` : `Clear · ${cityState.weatherSeconds}s`}</b></li>
            <li>Request <b>{cityState.questResource} · {cityState.questProgress}/3</b></li>
            <li>Festival <b>{cityState.festivalComplete ? 'Complete' : `${cityState.festivalProgress}/6 · ${cityState.festivalSeconds}s`}</b></li>
            <li>Reputation <b>{cityState.reputation}</b></li>
            <li>Rupees <b>{me.cityCoins}</b></li>
          </ul>
        )}
        {survival && voxelMode ? (
          <ul className="tasks voxel-tasks">
            <li>Mine blocks <b>{desktop ? 'Left-click' : 'Mine button'}</b></li>
            <li>Place blocks <b>{desktop ? 'Right-click' : 'Place button'}</b></li>
            <li>Selected block <b>{voxelState?.selected ?? 'None'}</b></li>
            <li>Crafting table <b>Green marker on map</b></li>
          </ul>
        ) : survival ? (
          <ul className="tasks">
            <li>Tools <b>{me.hatchet ? 'Hatchet ' : ''}{me.spear ? 'Spear' : !me.hatchet ? 'None yet' : ''}</b></li>
            <li>Campfire <b>{view.structures.some(s => s[2] === 0) ? 'Built' : 'Blueprint'}</b></li>
            <li>Shelter <b>{view.structures.some(s => s[2] === 1) ? 'Built' : 'Blueprint'}</b></li>
            <li>Garden <b>{view.structures.some(s => s[2] === 2) ? 'Built' : 'Blueprint'}</b></li>
          </ul>
        ) : hunter ? (
          <ul className="tasks">
            <li>Keys found <b>{Math.min(view.keyCount, 3)}/3</b></li>
            <li>Generators on <b>{view.gens.filter(x => x >= 1).length}/3</b></li>
            <li className={view.open ? 'alert' : ''}>{view.open ? 'Exit is OPEN!' : 'Guard exit & hunt'}</li>
            <li>Traps ready <b>{me.trapsLeft}/3</b></li>
          </ul>
        ) : (
          <ul className="tasks">
            <li className={view.keyCount >= 3 ? 'done' : ''}>1. Find keys <b>{Math.min(view.keyCount, 3)}/3</b></li>
            <li className={view.gens.every(x => x >= 1) ? 'done' : ''}>2. Generators <b>{view.gens.filter(x => x >= 1).length}/3</b></li>
            <li className={view.fuse >= 1 ? 'done' : ''}>3. Fuse Box <b>{view.fuse >= 1 ? '1/1' : '0/1'}</b></li>
            <li className={view.totem >= 1 ? 'done' : ''}>4. Hunter Totem <b>{view.totem >= 1 ? '1/1' : '0/1'}</b></li>
            <li className={view.evidence ? 'done' : ''}>5. Evidence File <b>{view.evidence ? '1/1' : '0/1'}</b></li>
            <li className={view.open ? 'done' : ''}>{view.open ? 'Go outside to win!' : 'Exit locked'}</li>
          </ul>
        )}
        <ul className="team">
          {view.players.filter(p => p.role === 'survivor').map(p => (
            <li key={p.id} className={p.status}>
              <span className="pdot" />{p.name}{p.mic ? ' 🎙️' : ''}
              {p.status !== 'active' && <em>{p.status}</em>}
            </li>
          ))}
        </ul>
        </>}
      </aside>

      {caption && <p className="caption">{caption}</p>}
      {!hunter && !spectator && me.status === 'active' && (
        <details className="chat">
          <summary>Talk</summary>
          {CHAT.map(l => <button key={l} onClick={e => { room.send('chat', l); e.currentTarget.closest('details')!.open = false; e.currentTarget.blur(); }}>{LINES_BY_LANG[settings.lang][l]}</button>)}
        </details>
      )}

      <div className="centre">
        {toast && <p className="toast">{toast}</p>}
        {me.advice && <p className="advice-alert">⚠ Hunter near! {adviceArrow}{me.advice}</p>}
        {view.event && (
          <div className="round-event" role="status" aria-live="off">
            <strong>ROUND EVENT · {view.eventTime}s</strong>
            <span>
              {view.event === 'second-wind' ? 'SECOND WIND — Survivor stamina recovers faster'
                : view.event === 'hunter-rush' ? "HUNTER'S RUSH — The hunter moves faster"
                  : 'ECHOING FOOTSTEPS — Survivor locations are revealed by noise'}
            </span>
          </div>
        )}
        {survival && mapDef.city && cityState && (
          <div className={`round-event city-event ${cityState.rain ? 'rain' : ''}`} role="status">
            <strong>{cityState.rain ? `MONSOON RAIN · ${cityState.weatherSeconds}s` : `${mapDef.id === 'ghodsuwa_gaun' ? 'GHODSUWA GAUN' : 'KATHMANDU CITY'} · ${currentDistrict}`}</strong>
            <span>{cityState.festivalComplete ? 'Festival preparations complete! Your team earned a reward.' : cityState.festivalSeconds > 0 ? `Festival preparations · donate at the community board (${cityState.festivalProgress}/6)` : 'Festival event complete for this run'}</span>
          </div>
        )}
        {view.phase === 'prep' && (
          <>
            <div className="prep-countdown" role="timer" aria-label={`${survival ? 'Camp begins' : 'Preparation ends'} in ${view.time} seconds`}>
              <span>{voxelMode ? 'WORLD BEGINS IN' : survival ? 'CAMP BEGINS IN' : 'PREPARATION ENDS IN'}</span>
              <strong>{view.time}</strong>
              <span>SECONDS</span>
            </div>
            <p className="banner">{survival ? voxelMode ? 'Mine blocks, forage for berries and explore your seeded world!' : mapDef.city ? (mapDef.id === 'ghodsuwa_gaun' ? 'Explore Ghodsuwa Gaun, go inside houses and gather supplies!' : 'Explore Kathmandu, gather supplies and help your neighborhood!') : 'Plan your camp and explore the woods together!' : hunter ? 'Wait for survivors to plan outside' : 'Plan together outside! Gate opens when Prep ends'}</p>
          </>
        )}
        {me.status === 'captured' && <p className="banner alert">Captured! Teammates have {me.captureLeft}s to rescue you</p>}
        {me.rooted && <p className="banner alert">Caught in a bear trap!</p>}
        {me.ability && <span className="badge">{ability} active · {me.abilityLeft}s</span>}
        {me.invuln && <span className="badge safe">Protected!</span>}
        {view.blackout && <p className="alert">BLACKOUT!</p>}
        {!survival && view.frenzy && <p className="alert">{hunter ? 'FRENZY — Speed Boost!' : 'FINAL MINUTE — Hunter is faster!'}</p>}
        {spectator && (
          <div className="spec-box">
            <span>Spectating {watched ? `${watched.name} (${watched.role})` : 'arena'}</span>
            <button onClick={e => { e.currentTarget.blur(); setWatch(w => w + 1); }}>Next player</button>
          </div>
        )}
        {me.prompt && (
          <button
            className={`hold-btn ${ctl.current.use ? 'holding' : ''}`}
            onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); if (set.current.sound) unlock(); ctl.current.use = true; }}
            onPointerUp={e => { e.stopPropagation(); ctl.current.use = false; e.currentTarget.blur(); }}
            onPointerCancel={() => { ctl.current.use = false; }}
          >
            {me.prompt.startsWith('Hold to ')
              ? (desktop ? `HOLD [E] · ${promptLine(me.prompt, settings.lang)}` : `HOLD · ${promptLine(me.prompt, settings.lang)}`)
              : (desktop ? `[E] ${promptLine(me.prompt, settings.lang)}` : promptLine(me.prompt, settings.lang))}
          </button>
        )}
        {me.progress > 0 && <div className="pbar"><i style={{ width: `${Math.round(me.progress * 100)}%` }} /></div>}
      </div>

      {(view.me.workshopOpen || (survival && view.me.buildSite)) && (
        <section className={`workshop-panel${survival && view.me.buildSite ? ' survival-camp-panel' : ''}`} aria-label={voxelMode ? 'Minecraft Survival crafting table' : survival ? 'Camp crafting and building' : 'Salvage workshop crafting'}>
          {survival && view.me.workshopOpen && view.me.buildSite && (
            <div className="camp-tabs" role="tablist" aria-label="Camp workbench actions">
              <button className={campTab === 'craft' ? 'selected' : ''} role="tab" aria-selected={campTab === 'craft'} onClick={() => setCampTab('craft')}>Crafting</button>
              <button className={campTab === 'build' ? 'selected' : ''} role="tab" aria-selected={campTab === 'build'} onClick={() => setCampTab('build')}>Build {view.me.buildSite}</button>
            </div>
          )}
            {view.me.workshopOpen && voxelMode && (
              <>
                <strong>Minecraft Crafting Table</strong>
                <span>Wood {voxelState?.inventory.wood ?? 0} · Stone {voxelState?.inventory.stone ?? 0}</span>
                <button className="primary" disabled={!voxelState || voxelState.tools.pickaxe || voxelState.inventory.wood < 3 || voxelState.inventory.stone < 2}
                  onClick={() => room.send('craft', 'pickaxe')}>Craft Pickaxe · 3 wood + 2 stone</button>
                <button disabled={!voxelState || voxelState.tools.axe || voxelState.inventory.wood < 3 || voxelState.inventory.stone < 1}
                  onClick={() => room.send('craft', 'axe')}>Craft Axe · 3 wood + 1 stone</button>
                <button disabled={!voxelState || voxelState.tools.shovel || voxelState.inventory.wood < 2 || voxelState.inventory.stone < 1}
                  onClick={() => room.send('craft', 'shovel')}>Craft Shovel · 2 wood + 1 stone</button>
                <small>Tools provide bonus blocks when mining their matching materials.</small>
              </>
            )}
            {view.me.workshopOpen && !voxelMode && (!survival || !view.me.buildSite || campTab === 'craft') && (survival ? <>
            <strong>Camp Crafting Bench</strong>
            <span>Wood {me.survivalInventory.wood} · Stone {me.survivalInventory.stone}</span>
            <button className="primary" disabled={me.hatchet || me.survivalInventory.wood < 2 || me.survivalInventory.stone < 1}
              onClick={() => room.send('craft', 'hatchet')}>Craft Hatchet · 2 wood + 1 stone</button>
            <button disabled={me.spear || me.survivalInventory.wood < 2 || me.survivalInventory.stone < 2}
              onClick={() => room.send('craft', 'spear')}>Craft Hunting Spear · 2 wood + 2 stone</button>
            <small>Hatchets gather extra wood. Spears make hunts faster, yield more meat, and deal greater damage to bandits.</small>
          </> : <>
            <strong>Salvage Workbench</strong>
            <span>Scrap {me.materials.scrap} · Cloth {me.materials.cloth}</span>
            <button className="primary" disabled={me.materials.scrap < 2 || !!me.item}
              onClick={() => room.send('craft', 'guard')}>Scrap Guard · 2 scrap</button>
            <button disabled={me.materials.scrap < 1 || me.materials.cloth < 1 || me.flares >= 2}
              onClick={() => room.send('craft', 'flare')}>Signal Flare · 1 scrap + 1 cloth</button>
            <small>Craft during prep or a match. Guards block one hit; flares stun nearby hunters.</small>
          </>)}
          {survival && view.me.buildSite && (!view.me.workshopOpen || campTab === 'build') && <>
          <strong>{view.me.buildSite === 'campfire' ? 'Campfire' : view.me.buildSite === 'shelter' ? 'Shelter' : 'Garden'} Blueprint</strong>
          {view.me.buildSite === 'campfire' && <>
            <span>Cost: {builderBoost ? 1 : 3} wood · 2 stone</span>
            <button className="primary" disabled={me.survivalInventory.wood < 3 || me.survivalInventory.stone < 2}
              onClick={() => room.send('build', 'campfire')}>Build Campfire</button>
          </>}
          {view.me.buildSite === 'shelter' && <>
            <span>Cost: {builderBoost ? 4 : 6} wood · 1 hide</span>
            <button className="primary" disabled={me.survivalInventory.wood < 6 || me.survivalInventory.hide < 1}
              onClick={() => room.send('build', 'shelter')}>Build Shelter</button>
          </>}
          {view.me.buildSite === 'garden' && <>
            <span>Cost: {builderBoost ? 2 : 4} wood · 1 stone</span>
            <button className="primary" disabled={me.survivalInventory.wood < 4 || me.survivalInventory.stone < 1}
              onClick={() => room.send('build', 'garden')}>Plant Garden</button>
          </>}
          <small>Stay near your blueprint while the group builds.</small>
          </>}
        </section>
      )}

      {!spectator && renderLiveMapSvg(false)}

      {!spectator && !showTouch && (
        <div className="hotbar-wrap">
          <div className={`stamina pc ${me.tired ? 'tired' : ''}`}><i style={{ width: `${me.stamina}%` }} /></div>
          <div className="hotbar">
            <div className={`slot ${me.prompt ? 'on' : ''}`}><kbd>{hunter ? 'K' : 'E'}</kbd><span>{hunter ? (me.attackCd ? 'Wait' : 'Kill') : me.status === 'hidden' ? 'Leave' : survival ? me.prompt.toLowerCase().includes('bandit') ? 'Attack' : 'Interact' : me.prompt.startsWith('Hold to ') ? 'Hold' : 'Use'}</span></div>
            <div className={`slot ${ctl.current.sprint ? 'on' : ''}`}><kbd>Shift</kbd><span>Run Fast</span></div>
            {!hunter && !survival && <div className={`slot ${me.crouching ? 'on' : ''}`}><kbd>C</kbd><span>Crouch</span></div>}
            <div className="slot"><kbd>Space</kbd><span>Jump</span></div>
            <div className={`slot ${me.ability ? 'on' : me.cooldown ? 'cd' : ''}`}>
              <kbd>Q</kbd><span>{abilityButtonLabel}</span>
            </div>
            {!hunter && !survival && (
              <div className={`slot ${me.flares > 0 ? 'on' : 'cd'}`}>
                <kbd>F</kbd><span>{me.flares > 0 ? `Flash Stun (${me.flares})` : 'No Flash'}</span>
              </div>
            )}
            {hunter && (
              <div className={`slot ${me.trapCd ? 'cd' : ''}`}>
                <kbd>T</kbd><span>{me.trapCd ? `${me.trapCd}s` : `Trap (${me.trapsLeft})`}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {voxelState && !spectator && (
        <>
        <button className="voxel-panel-toggle" aria-expanded={voxelHudOpen} onClick={() => setVoxelHudOpen(open => !open)}>
          {voxelHudOpen ? 'Hide Blocks' : 'Blocks & Tools'}
        </button>
        {voxelHudOpen && (
        <section className="voxel-panel" aria-label="Voxel inventory and block selection">
          <div className="voxel-world-info">
            <strong>MINECRAFT SURVIVAL</strong>
            <span>Seed {voxelState.seed} · {voxelDaylight(voxelState.time) >= 0.5 ? 'Day' : 'Night'}</span>
            <button className="voxel-panel-close" aria-label="Close block inventory" onClick={() => setVoxelHudOpen(false)}>×</button>
          </div>
          <div className="voxel-hotbar" role="group" aria-label="Select a block to place">
            {VOXEL_BLOCKS.map((kind, index) => (
              <button key={kind} className={voxelState.selected === kind ? 'selected' : ''}
                aria-pressed={voxelState.selected === kind} disabled={voxelState.inventory[kind] <= 0}
                onClick={() => selectVoxel(kind)}>
                <kbd>{index + 1}</kbd><span>{kind}</span><b>{voxelState.inventory[kind]}</b>
              </button>
            ))}
          </div>
          <small>
            {voxelTool === 'mine' ? 'Mode: Mine' : 'Mode: Place'} · {showTouch ? 'Hold 0.5s on block' : 'Press M or hold 0.5s on block'} to {voxelTool} · {showTouch ? 'Tap a block to select' : '1–5 select'}
            {' · '}
            {[voxelState.tools.pickaxe ? 'Pickaxe' : '', voxelState.tools.axe ? 'Axe' : '', voxelState.tools.shovel ? 'Shovel' : ''].filter(Boolean).join(' · ') || 'Craft tools at the table'}
          </small>
        </section>
        )}
        </>
      )}

      {voxelMode && !spectator && (
        <button
          type="button"
          className={`voxel-mode-toggle ${voxelTool}`}
          aria-pressed={voxelTool === 'place'}
          onPointerDown={e => e.stopPropagation()}
          onClick={() => { cancelVoxelHold(); setVoxelTool(t => (t === 'mine' ? 'place' : 'mine')); }}
        >
          <span>{voxelTool === 'mine' ? '⛏️ Mine Mode' : '🧱 Place Mode'}</span>
          <small>Tap to switch</small>
        </button>
      )}
      {voxelMode && voxelHoldPct > 0 && (
        <div
          className={`voxel-hold-indicator ${voxelTool}`}
          style={voxelHoldPos ? { left: `${voxelHoldPos.x}px`, top: `${Math.max(64, voxelHoldPos.y - 34)}px` } : undefined}
          aria-live="polite"
        >
          <span>{voxelTool === 'mine' ? 'Mining…' : 'Placing…'}</span>
          <div className="voxel-hold-bar"><i style={{ width: `${Math.round(voxelHoldPct)}%` }} /></div>
        </div>
      )}

      {!spectator && showTouch && <>
        <div className={`stamina ${me.tired ? 'tired' : ''}`}><i style={{ width: `${me.stamina}%` }} /></div>
        <div className="stick" style={{ width: settings.stick, height: settings.stick }}><b style={{ transform: `translate(${knob.x}px,${knob.y}px)` }} /></div>
        {button('use', hunter ? (me.attackCd ? 'Wait' : 'KILL') : me.status === 'hidden' ? 'Leave' : survival ? me.prompt.toLowerCase().includes('bandit') ? 'Attack' : 'Interact' : me.prompt.startsWith('Hold to ') ? 'HOLD' : 'Use / Hide', () => { if (hunter) tap.current.doKill(); else ctl.current.use = true; }, () => { ctl.current.use = false; }, me.prompt ? 'ready' : '')}
        {button('sprint', 'Run Fast', () => { ctl.current.sprint = true; }, () => { ctl.current.sprint = false; })}
        {!hunter && !survival && me.status === 'active' && button('crouch', 'Crouch', () => { ctl.current.crouch = true; }, () => { ctl.current.crouch = false; }, me.crouching ? 'ready' : '')}
        {button('jump', 'Jump', () => tap.current.jump())}
        {button('ability', abilityButtonLabel, () => tap.current.useAbility(), undefined, me.ability ? 'ready' : '')}
        {!hunter && !survival && button('flare', me.flares > 0 ? 'Flash Stun' : '0', () => tap.current.popFlare(), undefined, me.flares > 0 ? 'ready' : '')}
        {hunter && button('trap', me.trapCd ? `${me.trapCd}s` : `Trap (${me.trapsLeft})`, () => tap.current.setTrap())}
      </>}

      {loading && <div className="loading"><MapArt id={view.map} /><h2>{MAPS[view.map].name}</h2><p>{tip}</p><div className="pbar"><i style={{ width: '75%' }} /></div></div>}
      {editing && <div className="editbar">Drag the buttons to move them. <button className="primary" onClick={doneEditing}>Done</button></div>}
      {confirmExit && (
        <div className="modal" style={{ zIndex: 40 }} onClick={() => setConfirmExit(false)}>
          <div onClick={e => e.stopPropagation()}>
            <h2>Leave Match?</h2>
            <p className="sub">Are you sure you want to go back to the main menu?</p>
            <div className="split-actions">
              <button type="button" onClick={() => setConfirmExit(false)}>Cancel</button>
              <button type="button" className="danger-btn" onClick={() => { setConfirmExit(false); onExit(); }}>Confirm</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
