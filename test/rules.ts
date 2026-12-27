import assert from 'node:assert/strict';
import { Game, Player, clearLine } from '../server/game';
import { MAPS, MAP_IDS, survivorSpawns, hunterSpawns, BOUNDS, Pt } from '../shared/map';
import { step } from '../shared/rules';
const { generators, hideSpots } = MAPS.mansion;
import { CFG } from '../shared/rules';

const run = (g: Game, s: number) => { for (let i = 0; i < s * 30; i++) g.tick(1 / 30); };
const put = (p: Player, at: { x: number; z: number; y?: number }) => Object.assign(p, { x: at.x, z: at.z, y: at.y ?? 0, vy: 0 });
const press = (g: Game, p: Player, hold = 0.1) => { g.setInput(p.id, { use: true }); run(g, hold); g.setInput(p.id, { use: false }); run(g, 0.05); };
function match(n: number) {
  const g = new Game();
  g.catchRoll = () => 0; // deterministic catches for rule tests unless overridden
  for (let i = 0; i < n; i++) g.add('p' + i, 'P' + i, 'runner');
  g.start(() => 0.5); g.map = MAPS.mansion; run(g, CFG.prep + 0.2);
  assert.equal(g.phase, 'playing');
  const hunters = g.list.filter(p => p.role === 'hunter'), survivors = g.list.filter(p => p.role === 'survivor');
  return { g, hunters, survivors };
}

// full survivor win: 5 missions (keys, generators, fuse box, totem, evidence) & escape
{
  const { g, hunters, survivors: [s] } = match(2);
  put(hunters[0], { x: 0, z: -12 });
  for (const k of g.keys.slice(0, 3)) { put(s, k); press(g, s); }
  assert.equal(g.keyCount, 3);
  for (const gen of g.map.generators) { put(s, gen); press(g, s, CFG.repair + 0.5); }
  put(s, g.map.fuseBox); press(g, s, 6.5);
  put(s, g.map.totem); press(g, s, 6.5);
  put(s, g.map.evidence); run(g, 0.1);
  assert.ok(g.doorOpen, 'door opens after all 5 missions');
  put(s, { x: 29.5, z: 0 }); g.setInput(s.id, { mx: 1 }); run(g, 1);
  assert.equal(s.status, 'escaped'); assert.equal(g.winner, 'survivors');
  run(g, CFG.results + 1); assert.equal(g.phase, 'lobby');
}
// hide, hunter cannot see, search, capture, rescue, anti-camp invuln, timer
{
  const { g, hunters: [h], survivors: [a, b] } = match(3);
  put(h, { x: 0, z: 0 }); put(a, hideSpots[0]); put(b, { x: 10, z: 10 });
  press(g, a); assert.equal(a.status, 'hidden');
  assert.equal(g.view(h.id).players.find(p => p.id === a.id)!.pos, null, 'hidden survivor not sent to hunter');
  put(h, { x: hideSpots[0].x + 1, z: hideSpots[0].z }); press(g, h);
  assert.equal(a.status, 'captured');
  put(h, { x: 0, z: 0 }); put(b, { x: a.x + 1, z: a.z }); press(g, b, CFG.rescue + 0.3);
  assert.equal(a.status, 'active', 'rescued');
  assert.ok(g.view(a.id).me.invuln, 'rescued survivor gets brief protection');
  assert.equal(g.view(a.id).me.captureLeft, 0, 'capture timer cleared on rescue');
  // Hunter cannot immediately tunnel/re-capture during post-rescue protection
  put(b, { x: 10, z: 10 }); put(h, { x: a.x + 1, z: a.z }); press(g, h);
  assert.equal(a.status, 'active', 'post-rescue protection blocks instant re-capture');
  run(g, CFG.rescueInvuln + 0.2);
  put(a, { x: 1, z: 0 }); put(b, { x: 10, z: 10 }); put(h, { x: 1.5, z: 0 }); press(g, h);
  assert.equal(a.status, 'captured');
  run(g, CFG.capture + 1); assert.equal(a.status, 'out');
}
// thin-wall clearLine, trapped cannot hide, fast rematch
{
  assert.equal(clearLine({ x: -8, z: -4.65 }, { x: -8, z: -5.35 }, MAPS.mansion.walls), false, 'thin wall blocks short ray');
  assert.equal(clearLine({ x: -12, z: -1 }, { x: -11, z: 1 }, MAPS.mansion.walls), true, 'open hallway has clear line');
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(h, { x: hideSpots[0].x + 2, z: hideSpots[0].z });
  g.action(h.id, 'trap');
  put(s, { x: hideSpots[0].x + 2, z: hideSpots[0].z }); run(g, 0.1);
  assert.ok(s.rooted > 0, 'trap roots survivor');
  put(s, hideSpots[0]); press(g, s);
  assert.equal(s.status, 'active', 'rooted survivor cannot teleport into wardrobe');
  run(g, CFG.match);
  assert.equal(g.phase, 'results');
  g.requestRematch(h.id);
  assert.ok(g.time > 5, 'partial rematch waits');
  g.requestRematch(s.id);
  assert.ok(g.time <= 1.5, 'all-connected rematch speeds up lobby return');
  run(g, 2);
  assert.equal(g.phase, 'lobby');
  assert.ok(h.ready && s.ready, 'rematchers stay ready in lobby');
}
// no catching through walls, time-out, two hunters for big lobbies, movement limits
{
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(h, { x: -8, z: -4.4 }); put(s, { x: -8, z: -5.6 }); press(g, h);
  assert.equal(s.status, 'active');
  put(s, { x: -15, z: 0 }); const x = s.x;
  g.setInput(s.id, { mx: 999 }); run(g, 1); assert.ok(s.x - x <= CFG.walk + 0.2, 'speed hack clamped');
  run(g, CFG.match); assert.equal(g.winner, 'hunters');
  assert.equal(match(10).hunters.length, 2);
}
console.log('rules: all passed');
// blackout, frenzy, danger warning and tactical escape advice
{
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(h, { x: 0, z: 0 }); put(s, { x: 2, z: 0 }); s.yaw = 0; // facing -Z, escape (+X) is to the right
  const nearView = g.view(s.id);
  assert.ok(nearView.danger > 0.7); assert.equal(g.view(h.id).danger, 0);
  assert.equal(nearView.me.advice, 'Turn right!');
  s.yaw = Math.PI; // facing +Z, escape (+X) is to the left
  assert.equal(g.view(s.id).me.advice, 'Turn left!');
  put(s, { x: -15, z: 10 }); assert.equal(g.view(s.id).danger, 0); assert.equal(g.view(s.id).me.advice, '');
  run(g, 80); assert.ok(g.view(s.id).blackout || g.blackout === 0);
  g.time = CFG.frenzy - 1; assert.ok(g.view(s.id).frenzy);
  console.log('events: passed');
}
// every map: all objectives (including upper floors via stairs) reachable from the start, and voting picks the winner
for (const id of MAP_IDS) {
  const map = MAPS[id], S = 0.75, seen = new Set<string>(), todo: { x: number; z: number; y: number }[] = [{ x: survivorSpawns[0].x, z: survivorSpawns[0].z, y: 0 }], reached: { x: number; z: number; y: number }[] = [];
  while (todo.length) {
    const c = todo.pop()!;
    for (const [dx, dz] of [[S, 0], [-S, 0], [0, S], [0, -S]]) {
      const m = { x: c.x, z: c.z, y: c.y, vy: 0 };
      step(m, dx / S, dz / S, S / 0.1, 0.1, false, map);
      const k = `${Math.round(m.x / S)},${Math.round(m.z / S)},${Math.round(m.y / 1.5)}`;
      if (seen.has(k) || m.x < BOUNDS.minX || m.x > BOUNDS.maxX || m.z < BOUNDS.minZ || m.z > BOUNDS.maxZ) continue;
      if (Math.hypot(m.x - c.x, m.z - c.z) < S * 0.5) continue;
      seen.add(k); todo.push({ x: m.x, z: m.z, y: m.y }); reached.push({ x: m.x, z: m.z, y: m.y });
    }
  }
  for (const t of [...map.hideSpots, ...map.keySpawns, ...map.generators, map.fuseBox, map.totem, map.evidence, ...hunterSpawns, ...survivorSpawns, { x: 29, z: 0 }])
    assert.ok(reached.some(r => Math.hypot(r.x - t.x, r.z - t.z) < 1.6 && Math.abs(r.y - (t.y ?? 0)) < 1.5), `${id}: unreachable ${t.x},${t.z},${t.y ?? 0}`);
  const g = new Game(); g.add('a', 'A', 'runner'); g.add('b', 'B', 'medic'); g.vote('a', id); g.vote('b', id); g.start();
  assert.equal(g.map.id, id);
}
console.log('maps: passed');
// prep gate: survivors cannot enter the house during prep, can enter once playing starts
{
  const g = new Game();
  const s = g.add('s1', 'S1', 'runner');
  g.add('s2', 'S2', 'medic');
  g.start(() => 0.5);
  const surv = g.list.find(p => p.role === 'survivor') ?? s;
  surv.x = -29; surv.z = 0;
  g.setInput(surv.id, { mx: 1, sprint: true });
  run(g, 2);
  assert.ok(surv.x <= -28.3, 'survivor blocked outside house during prep');
  run(g, CFG.prep);
  assert.equal(g.phase, 'playing');
  g.setInput(surv.id, { mx: 1, sprint: true });
  run(g, 1);
  assert.ok(surv.x > -27, 'survivor enters house once prep ends');
  // Multi-floor climb: walk up stairs from Floor 1 (y=0) onto Floor 2 (y=3.4)
  surv.x = -25; surv.z = -15; surv.y = 0; surv.vy = 0;
  g.setInput(surv.id, { mx: 1, mz: 0, sprint: true });
  run(g, 1.5);
  assert.ok(surv.y >= 3.2, 'survivor climbs staircase onto 2nd floor');
}
// 35% hunter catching capacity & survivor higher running capacity
{
  assert.ok(CFG.sprint > CFG.hunterSprint, 'survivor sprints faster than hunter');
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(h, { x: 0, z: 0 }); put(s, { x: 1, z: 0 });
  g.catchRoll = () => 0.36; // >= 0.35 -> miss / survivor slips away
  press(g, h);
  assert.equal(s.status, 'active', '65% slip-away keeps survivor active');
  assert.ok(s.invuln > 0, 'slip-away grants brief protection');
  run(g, 2.7);
  g.catchRoll = () => 0.34; // < 0.35 -> 35% catch succeeds
  put(h, { x: 0, z: 0 }); put(s, { x: 1, z: 0 });
  press(g, h);
  assert.equal(s.status, 'captured', '35% catch succeeds when roll < 0.35');
}
// auto-catch key, stick defense, bell distraction, workPct, and escape outside
{
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(h, { x: 0, z: -12 });
  // Auto-pickup key by walking near without pressing E
  put(s, g.keys[0]); run(g, 0.1);
  assert.equal(g.keyCount, 1, 'auto-catches key on proximity');
  // Auto-pickup stick and block a hunter catch
  const stickSpawn = g.items.find(it => it.kind === 'stick')!;
  put(s, stickSpawn); run(g, 0.1);
  assert.equal(s.item, 'stick', 'auto-grabs wooden stick');
  put(h, { x: s.x + 1, z: s.z }); press(g, h);
  assert.equal(s.status, 'active', 'stick blocks hunter capture');
  assert.equal(s.item, '', 'stick consumed on block');
  assert.ok(h.rooted > 0, 'hunter stunned when blocked by stick');
  // Ring distraction bell
  put(h, { x: 0, z: -12 });
  put(s, g.map.bells[0]); press(g, s);
  assert.ok(g.bellRing > 0, 'bell rings');
  assert.ok(g.noises.some(n => Math.hypot(n.x - g.map.bells[0].x, n.z - g.map.bells[0].z) < 0.5), 'bell creates distraction noise');
  // Pop Flash Flare to blind/stun nearby hunter
  put(h, { x: 1, z: 0 }); put(s, { x: 3, z: 0 });
  g.action(s.id, 'flare');
  assert.equal(s.flares, 0, 'flare consumed');
  assert.ok(h.rooted >= 2 && g.flashes.length === 1, 'flare stuns nearby hunter and spawns flash ring');
  // Complete remaining keys, gens, fuse box, totem, evidence -> 100% -> escape outside west yard
  for (const k of g.keys.slice(1, 3)) { put(s, k); run(g, 0.1); }
  for (const gen of g.map.generators) { put(s, gen); press(g, s, CFG.repair + 0.5); }
  put(s, g.map.fuseBox); press(g, s, 6.5);
  put(s, g.map.totem); press(g, s, 6.5);
  put(s, g.map.evidence); run(g, 0.1);
  assert.equal(g.view(s.id).workPct, 100, '100% work completed');
  assert.ok(g.doorOpen);
  put(s, { x: -29.5, z: 0 }); run(g, 0.1);
  assert.equal(s.status, 'escaped', 'returning outside after 100% wins');
  assert.equal(g.winner, 'survivors');
  console.log('items & bells: passed');
}
// solo mode: 1 human survivor vs AI hunter
{
  const g = new Game();
  g.catchRoll = () => 0;
  const solo = g.add('solo', 'Solo', 'runner');
  assert.ok(g.canStart(), '1 player can start solo vs AI');
  assert.ok(g.start(() => 0.5));
  assert.equal(g.phase, 'prep');
  assert.equal(solo.role, 'survivor');
  const ai = g.list.find(p => p.ai);
  assert.ok(ai && ai.role === 'hunter', 'AI hunter spawned');
  const aiStart = { x: ai.x, z: ai.z };
  run(g, 2);
  assert.equal(ai.x, aiStart.x, 'AI hunter frozen during prep');
  run(g, CFG.prep);
  assert.equal(g.phase, 'playing');
  run(g, 2);
  assert.ok(Math.hypot(ai.x - aiStart.x, ai.z - aiStart.z) > 1, 'AI hunter patrols/moves during match');
  // 1st hit in solo triggers Second Wind (5s invuln, AI pauses, 2 lives left)
  put(ai, { x: 0, z: 0 }); put(solo, { x: 1, z: 0 });
  run(g, 0.2);
  assert.equal(g.phase, 'playing', '1st hit does not instant-end solo match');
  assert.equal(g.view(solo.id).me.lives, 2, '2 lives remaining after 1st hit');
  assert.ok(g.view(solo.id).me.invuln, 'solo survivor gets protection after 1st hit');
  // 2nd and 3rd hits eliminate solo survivor
  run(g, 5.2);
  put(ai, { x: 0, z: 0 }); put(solo, { x: 1, z: 0 });
  run(g, 0.2);
  assert.equal(g.view(solo.id).me.lives, 1, '1 life remaining after 2nd hit');
  run(g, 5.2);
  put(ai, { x: 0, z: 0 }); put(solo, { x: 1, z: 0 });
  run(g, 0.2);
  assert.equal(g.phase, 'results', '3rd capture ends solo match');
  assert.equal(g.winner, 'hunters');
  g.requestRematch(solo.id);
  assert.ok(g.time <= 1.5, 'solo rematch immediately speeds up return');
  run(g, 2);
  assert.equal(g.phase, 'lobby');
  assert.equal(g.list.length, 1, 'AI hunter removed in lobby');
  console.log('solo ai: passed');
}
