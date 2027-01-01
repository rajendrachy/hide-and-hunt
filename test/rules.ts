import assert from 'node:assert/strict';
import { Game, Player, clearLine } from '../server/game';
import { MAPS, MAP_IDS, survivorSpawns, hunterSpawns, BOUNDS, Pt } from '../shared/map';
import { step } from '../shared/rules';
import { generateVoxelChunk, naturalVoxelBlockAt, voxelDaylight, voxelFloorAt, voxelHeightAt } from '../shared/voxel';
const { generators, hideSpots } = MAPS.mansion;
import { CFG, SURVIVAL_TIME_OPTIONS } from '../shared/rules';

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
// Hide from the hunter's 3D view, search, and the 6-hit kill system (2 hits = 1 life, 6 hits = dead)
{
  const { g, hunters: [h], survivors: [a, b] } = match(3);
  put(h, { x: 0, z: 0 }); put(a, hideSpots[0]); put(b, { x: 10, z: 10 });
  press(g, a); assert.equal(a.status, 'hidden');
  const hiddenInHunterView = g.view(h.id).players.find(p => p.id === a.id)!;
  assert.equal(hiddenInHunterView.pos, null, 'hidden survivor remains invisible in the 3D view');
  assert.ok(hiddenInHunterView.radarPos, 'hidden survivor position is sent to the hunter radar');
  assert.equal(hiddenInHunterView.name, a.name, 'hunter radar can label the hidden survivor');
  assert.equal(g.view(b.id).players.find(p => p.id === a.id)!.radarPos, null, 'hunter radar coordinates are not sent to survivors');
  put(h, { x: hideSpots[0].x + 1, z: hideSpots[0].z }); press(g, h);
  assert.equal(a.captures, 1, '1st hit counted');
  assert.equal(g.view(a.id).me.lives, 3, 'still 3 lives after 1 hit');
  assert.ok(g.view(a.id).me.invuln, 'brief protection after hit');
  // Hunter cannot immediately hit again during protection
  put(h, { x: a.x + 1, z: a.z }); g.action(h.id, 'kill'); run(g, 0.1);
  assert.equal(a.captures, 1, 'protection blocks instant 2nd hit');
  // 2nd hit removes 1st life (3 -> 2 lives)
  run(g, CFG.rescueInvuln + 0.2);
  put(h, { x: a.x + 1, z: a.z }); g.action(h.id, 'kill'); run(g, 0.1);
  assert.equal(a.captures, 2, '2nd hit counted');
  assert.equal(g.view(a.id).me.lives, 2, '2 hits removes 1 life');
  // Hits 3..6 eliminate survivor (0 lives, status out)
  for (let hit = 3; hit <= 6; hit++) {
    run(g, CFG.rescueInvuln + 0.2);
    put(h, { x: a.x + 1, z: a.z }); g.action(h.id, 'kill'); run(g, 0.1);
    assert.equal(a.captures, hit);
  }
  assert.equal(a.status, 'out', '6 hits kills player');
  assert.equal(g.view(a.id).me.lives, 0);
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
// random match events activate on schedule, update stamina, and are included in each player's view
{
  const g = new Game();
  g.add('event-a', 'Event A', 'runner');
  g.add('event-b', 'Event B', 'medic');
  g.start(() => 0);
  run(g, CFG.prep);
  const survivor = g.list.find(p => p.role === 'survivor')!;
  survivor.stamina = 40;
  run(g, 35.1);
  assert.equal(g.event, 'second-wind');
  assert.equal(g.view(survivor.id).event, 'second-wind');
  run(g, 1);
  assert.ok(survivor.stamina >= 75, 'Second Wind doubles survivor stamina recovery');
  run(g, 14.2);
  assert.equal(g.event, '', 'event ends after its duration');
  console.log('random events: passed');
}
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
  const map = MAPS[id], S = 0.75, seen = new Set<string>(), start = map.survival?.spawn ?? survivorSpawns[0], todo: { x: number; z: number; y: number }[] = [{ x: start.x, z: start.z, y: start.y ?? 0 }], reached: { x: number; z: number; y: number }[] = [];
  const reachBounds = map.city ? { minX: -45, maxX: 45, minZ: -45, maxZ: 45 } : BOUNDS;
  while (todo.length) {
    const c = todo.pop()!;
    for (const [dx, dz] of [[S, 0], [-S, 0], [0, S], [0, -S]]) {
      const m = { x: c.x, z: c.z, y: c.y, vy: 0 };
      step(m, dx / S, dz / S, S / 0.1, 0.1, false, map);
      const k = `${Math.round(m.x / S)},${Math.round(m.z / S)},${Math.round(m.y / 1.5)}`;
      if (seen.has(k) || m.x < reachBounds.minX || m.x > reachBounds.maxX || m.z < reachBounds.minZ || m.z > reachBounds.maxZ) continue;
      if (Math.hypot(m.x - c.x, m.z - c.z) < S * 0.5) continue;
      seen.add(k); todo.push({ x: m.x, z: m.z, y: m.y }); reached.push({ x: m.x, z: m.z, y: m.y });
    }
  }
  const localCityTargets = map.city ? [
    ...map.city.districts.filter(({ x, z }) => Math.abs(x) <= 36 && Math.abs(z) <= 24).map(({ x, z }) => ({ x, z })),
    ...map.city.landmarks.filter(({ x, z }) => Math.abs(x) <= 36 && Math.abs(z) <= 24).map(({ x, z }) => ({ x, z })),
    map.city.market, map.city.communityBoard,
  ] : [];
  const targets = map.voxelSandbox
    ? [map.survival!.spawn, map.workshop.station]
    : map.city
    ? [...map.survival!.resources.filter(({ x, z }) => Math.abs(x) <= 36 && Math.abs(z) <= 24), ...map.survival!.buildSites, map.workshop.station, ...localCityTargets]
    : [...map.hideSpots, ...map.keySpawns, ...map.generators, map.fuseBox, map.totem, map.evidence, map.workshop.station, ...map.workshop.materials, ...(map.survival ? [map.survival.spawn, ...map.survival.resources, ...map.survival.animals, ...map.survival.buildSites] : []), ...hunterSpawns, ...survivorSpawns, { x: 29, z: 0 }];
  for (const t of targets) {
    const targetY = map.voxelSandbox
      ? voxelFloorAt(map.worldSeed ?? 1, t.x, t.z)
      : 'y' in t && typeof t.y === 'number' ? t.y : 0;
    assert.ok(reached.some(r => Math.hypot(r.x - t.x, r.z - t.z) < 1.6 && Math.abs(r.y - targetY) < 1.5), `${id}: unreachable ${t.x},${t.z}`);
  }
  if (map.city) for (const point of [...map.city.districts, ...map.city.landmarks, ...map.city.floodZones, map.city.market, map.city.communityBoard]) {
    assert.ok(point.x >= map.bounds!.minX && point.x <= map.bounds!.maxX && point.z >= map.bounds!.minZ && point.z <= map.bounds!.maxZ, `${id}: out-of-bounds city point`);
    assert.ok(map.city.roads.some(road => Math.abs(point.x - road.x) <= road.w / 2 && Math.abs(point.z - road.z) <= road.d / 2), `${id}: point outside walkable city streets`);
  }
  const g = new Game(); g.add('a', 'A', 'runner'); g.add('b', 'B', 'medic'); g.vote('a', id); g.vote('b', id); g.start();
  assert.equal(g.map.id, id);
}
console.log('maps: passed');
{
  const traveler = { x: BOUNDS.maxX - 1, z: 0, y: 10, vy: 0 };
  step(traveler, 1, 0, 6.6, 0.5, false, MAPS.wildwood);
  assert.ok(traveler.x > BOUNDS.maxX, 'unbounded Wildwood lets players explore beyond the old arena edge');
}
// Survival is cooperative even when started solo; gathering, crafting, hunting, eating and building are authoritative.
{
  const g = new Game();
  const solo = g.add('wildwood-solo', 'Wildwood Solo', 'runner');
  g.vote(solo.id, 'wildwood');
  assert.ok(g.start());
  assert.equal(g.map.mode, 'survival');
  assert.equal(g.time, CFG.survivalPrep, 'Survival uses a ten-second preparation period');
  assert.equal(solo.role, 'survivor');
  assert.equal(solo.char, 'forager', 'Survival defaults non-Survival characters to a Survival specialist');
  assert.equal(g.list.some(p => p.ai), false, 'Survival has no AI hunter');
  run(g, CFG.survivalPrep + 0.1);
  assert.equal(g.phase, 'playing');

  g.action(solo.id, 'ability');
  const wood = g.map.survival!.resources.find(resource => resource.kind === 'wood')!;
  put(solo, wood); run(g, 0.1);
  assert.equal(solo.survivalInventory.wood, wood.amount + 1, 'Forager ability adds one unit to the next pickup');
  assert.equal(solo.abilityLeft, 0, 'Forager ability is consumed by one resource pickup');
  const stone = g.map.survival!.resources.find(resource => resource.kind === 'stone')!;
  put(solo, stone); run(g, 0.1);
  assert.equal(solo.survivalInventory.stone, stone.amount, 'nearby stone is gathered');

  put(solo, g.map.workshop.station);
  solo.survivalInventory.wood = 3; solo.survivalInventory.stone = 2;
  assert.equal(g.craft(solo.id, 'hatchet').ok, true, 'hatchet can be crafted at the camp bench');
  assert.equal(solo.hatchet, true);
  solo.survivalInventory.wood = 2; solo.survivalInventory.stone = 2;
  assert.equal(g.craft(solo.id, 'spear').ok, true, 'hunting spear can be crafted at the camp bench');
  assert.equal(solo.spear, true);

  solo.char = 'tracker'; solo.cooldown = 0;
  g.action(solo.id, 'ability');
  const deer = g.map.survival!.animals.find(animal => animal.kind === 'deer')!;
  put(solo, deer); g.setInput(solo.id, { use: true }); run(g, 1.2); g.setInput(solo.id, { use: false });
  assert.equal(solo.survivalInventory.meat, 2, 'spear improves the meat yield');
  assert.equal(solo.survivalInventory.hide, 1, 'hunting yields hide for shelter building');

  put(solo, g.map.survival!.buildSites.find(site => site.kind === 'campfire')!);
  solo.survivalInventory.wood = 3; solo.survivalInventory.stone = 2;
  assert.equal(g.build(solo.id, 'campfire').ok, true, 'campfire can be built at its blueprint');
  solo.hunger = 10;
  g.action(solo.id, 'eat-meat');
  assert.equal(solo.hunger, 75, 'meat cooked near a campfire restores extra hunger');
  assert.equal(g.build(solo.id, 'shelter').ok, false, 'building requires proximity to the matching blueprint');

  const group = new Game();
  const a = group.add('wildwood-a', 'A', 'runner'), b = group.add('wildwood-b', 'B', 'medic');
  a.char = 'field_medic';
  group.vote(a.id, 'wildwood'); group.vote(b.id, 'wildwood'); group.start();
  assert.ok(group.list.every(player => player.role === 'survivor'), 'group Survival assigns every player the cooperative role');
  a.health = 60; b.health = 50;
  group.action(a.id, 'ability');
  assert.equal(a.health, 90, 'Field Medic heals themself');
  assert.equal(b.health, 80, 'Field Medic heals a nearby teammate');

  solo.char = 'builder'; solo.cooldown = 0;
  g.action(solo.id, 'ability');
  solo.survivalInventory.wood = 2; solo.survivalInventory.stone = 1;
  put(solo, g.map.survival!.buildSites.find(site => site.kind === 'garden')!);
  assert.equal(g.build(solo.id, 'garden').ok, true, 'Builder ability discounts wood for the next structure');
  assert.equal(solo.survivalInventory.wood, 0);
  console.log('survival: passed');
}
{
  const g = new Game();
  const player = g.add('bandit-test', 'Bandit Test', 'tracker');
  g.vote(player.id, 'wildwood');
  assert.ok(g.start());
  const enemy = g.enemies.find(candidate => candidate.alive)!;
  assert.ok(enemy, 'Wildwood spawns a bandit in its starting area');
  assert.equal(g.view(player.id).enemies.length > 0, true, 'nearby enemies are sent to the client');
  run(g, CFG.survivalPrep + 0.1);
  assert.equal(g.phase, 'playing');
  put(player, { x: enemy.x + 1.5, z: enemy.z });
  const health = player.health;
  run(g, 0.1);
  assert.equal(player.health, health - 10, 'a nearby bandit damages survivors during the match');
  player.spear = true;
  enemy.health = 35;
  player.invuln = 0;
  put(player, { x: enemy.x + 2, z: enemy.z });
  press(g, player);
  assert.equal(enemy.alive, false, 'a spear can defeat a bandit');
  assert.equal(player.survivalInventory.wood, 2, 'defeating a bandit awards wood');
  assert.equal(player.survivalInventory.hide, 1, 'defeating a bandit awards hide');
  assert.equal(enemy.bark, 'defeated', 'defeated bandits emit a localized voice event');
}
// Kathmandu Survival adds walkable named districts, market barter, community requests, a festival goal and monsoon shelter.
{
  const g = new Game();
  const player = g.add('kathmandu-solo', 'Kathmandu Solo', 'forager');
  g.vote(player.id, 'kathmandu');
  assert.ok(g.start());
  assert.equal(g.map.id, 'kathmandu');
  assert.equal(g.time, CFG.survivalPrep, 'Kathmandu uses the Survival preparation period');
  assert.equal(g.list.some(p => p.ai), false, 'Kathmandu Survival stays cooperative in solo');
  assert.ok(g.map.bounds!.maxX >= 180, 'Kathmandu city has a broad playable footprint');
  assert.ok(g.map.walls.length >= 90, 'Kathmandu is filled with dense city blocks');
  const jumper = { x: 3, z: 18, y: 10, vy: 0 };
  step(jumper, 1, 0, 6.6, 0.5, false, g.map);
  assert.ok(jumper.x < 6, 'city blocks remain solid while jumping');
  assert.ok(g.map.city!.landmarks.some(landmark => landmark.name === 'Kathmandu Durbar Square'));
  run(g, CFG.survivalPrep + 0.1);

  player.survivalInventory.berries = 1;
  put(player, g.map.city!.market);
  press(g, player);
  assert.equal(player.cityCoins, 2, 'market sells gathered berries for rupees');
  assert.equal(player.survivalInventory.berries, 0);
  player.cityCoins = 3; player.hunger = 20;
  press(g, player);
  assert.equal(player.cityCoins, 0);
  assert.ok(player.hunger > 74 && player.hunger <= 75, 'market meal restores hunger');

  player.survivalInventory.berries = 3;
  put(player, g.map.city!.communityBoard);
  for (let i = 0; i < 3; i++) press(g, player);
  assert.equal(g.view(player.id).city!.reputation, 1, 'community request rewards reputation');
  assert.equal(g.view(player.id).city!.questResource, 'wood');
  for (const resource of ['wood', 'wood', 'wood'] as const) {
    player.survivalInventory[resource]++;
    press(g, player);
  }
  assert.equal(g.view(player.id).city!.festivalProgress, 6);
  assert.equal(g.view(player.id).city!.festivalComplete, true, 'group donations complete the festival goal');

  run(g, 45.2);
  assert.equal(g.view(player.id).city!.rain, true, 'monsoon cycle switches to rain');
  const floodZone = g.map.city!.floodZones[0];
  put(player, floodZone);
  const beforeFlood = player.health;
  run(g, 1);
  assert.ok(player.health < beforeFlood, 'unprotected flood zone damages players during monsoon');
  player.survivalInventory.wood = 6; player.survivalInventory.hide = 1;
  const shelter = g.map.survival!.buildSites.find(site => site.kind === 'shelter')!;
  put(player, shelter);
  assert.equal(g.build(player.id, 'shelter').ok, true);
  put(player, floodZone);
  const afterBuilding = player.health;
  run(g, 1);
  assert.equal(player.health, afterBuilding, 'built flood-safe shelter protects its nearby area');
  // Verify player can walk inside a house and climb side stairs to 2nd floor on all Survival maps
  const kmVisitor = { x: -18, z: -11, y: 0, vy: 0 };
  step(kmVisitor, 0, -1, 6, 1.0, false, g.map);
  assert.ok(kmVisitor.z < -15 && kmVisitor.z > -22, 'Player can walk inside Kathmandu house');
  const kmClimber = { x: -10.7, z: -14.8, y: 0, vy: 0 };
  for (let i = 0; i < 10; i++) step(kmClimber, 0, -1, 5, 0.1, false, g.map);
  assert.ok(kmClimber.y >= 3.0, `Player climbs Kathmandu stairs to 2nd floor (y=${kmClimber.y})`);
  console.log('Kathmandu Survival: passed');
}

// Rural village Survival map: Ghodsuwa Gaun
{
  const g = new Game();
  const player = g.add('ghodsuwa-solo', 'Villager', 'forager');
  g.vote(player.id, 'ghodsuwa_gaun');
  assert.equal(g.start(), true);
  assert.equal(g.map.id, 'ghodsuwa_gaun');
  assert.equal(g.map.mode, 'survival');
  assert.equal(g.list.some(p => p.ai), false, 'Ghodsuwa Gaun Survival does not spawn a ghost hunter');
  assert.ok(g.map.city!.landmarks.some(l => l.name === 'Ghodsuwa Chautara'));
  assert.ok(g.map.city!.landmarks.some(l => l.name === 'Gaun Haat Bazaar'));
  assert.ok(g.map.survival!.resources.length >= 10, 'Ghodsuwa Gaun has rural resources');
  assert.ok(g.map.survival!.animals.length >= 3, 'Ghodsuwa Gaun has rural wildlife');
  // Verify player can walk inside a rural village house through its doorway and climb to 2nd floor
  const visitor = { x: -22, z: -10.5, y: 0, vy: 0 };
  step(visitor, 0, -1, 6, 0.9, false, g.map);
  assert.ok(visitor.z < -13 && visitor.z > -19 && Math.abs(visitor.x - -22) < 1, 'Player can walk inside Ghodsuwa Gaun house');
  const climber = { x: -15.7, z: -13.2, y: 0, vy: 0 };
  for (let i = 0; i < 10; i++) step(climber, 0, -1, 5, 0.1, false, g.map);
  assert.ok(climber.y >= 3.0, `Player climbs Ghodsuwa Gaun stairs to 2nd floor (y=${climber.y})`);
  console.log('Ghodsuwa Gaun Survival: passed');
}
for (const mapId of ['wildwood', 'kathmandu'] as const) {
  const game = new Game();
  const player = game.add(`timer-${mapId}`, 'Timer Test', 'runner');
  game.vote(player.id, mapId);
  assert.equal(game.setSurvivalDuration(15 * 60), true);
  assert.ok(game.start(() => 0.25));
  run(game, CFG.survivalPrep + 0.2);
  assert.equal(game.phase, 'playing', `${mapId} starts its Survival match after prep`);
  assert.ok(Math.abs(game.time - (15 * 60 - 0.2)) < 0.1, `${mapId} uses the selected Survival duration`);
}
// The block-survival map stays separate from standard Wildwood and validates edits on the server.
{
  assert.equal(voxelDaylight(0), 1, 'voxel worlds start in daylight');
  assert.equal(voxelDaylight(0.5), 0, 'voxel worlds reach night halfway through the day cycle');
  const seed = 0x40000000;
  const terrain = generateVoxelChunk(3, -2, seed);
  assert.deepEqual(generateVoxelChunk(3, -2, seed), terrain, 'a seed generates stable chunk contents');
  assert.notDeepEqual(generateVoxelChunk(3, -2, seed + 1), terrain, 'different seeds generate different terrain');
  const startingArea = generateVoxelChunk(0, 0, seed);
  assert.equal(startingArea.some(([x, , z, kind]) => (kind === 'wood' || kind === 'leaves') && Math.hypot(x, z - 10) < 4), false,
    'forest trees leave the player spawn clear');
  assert.equal(startingArea.some(([x, , z, kind]) => (kind === 'wood' || kind === 'leaves') && Math.hypot(x - 6, z - 10) < 3), false,
    'forest trees leave the workbench clear');

  const g = new Game();
  const player = g.add('voxel-solo', 'Voxel Solo', 'runner');
  g.vote(player.id, 'wildwood_voxel');
  assert.equal(g.survivalDuration, 30 * 60, 'survival matches default to 30 minutes');
  assert.equal(g.setSurvivalDuration(45 * 60), true, 'the host can select a supported match duration in the lobby');
  assert.equal(g.setSurvivalDuration(13 * 60), false, 'unsupported survival durations are rejected');
  assert.deepEqual(SURVIVAL_TIME_OPTIONS, [15, 30, 45, 60].map(minutes => minutes * 60));
  assert.ok(g.start(() => 0.25));
  assert.equal(g.map.id, 'wildwood_voxel');
  assert.equal(g.map.voxelSandbox, true);
  assert.equal(g.map.name, 'Minecraft Survival');
  assert.equal(g.time, CFG.survivalPrep);
  assert.equal(g.list.some(p => p.ai), false, 'voxel survival is cooperative');
  assert.equal(g.view(player.id).voxel?.seed, seed, 'each match receives a world seed');
  assert.ok(g.survivalResources.some(resource => resource.kind === 'berries'), 'procedural food spawns support hunger management');
  player.survivalInventory.berries = 1; player.hunger = 20;
  g.action(player.id, 'eat-berries');
  assert.ok(Math.abs(player.hunger - (20 + 100 / 3)) < 0.001, 'one meal restores one third of the hunger bar');
  player.hunger = 100;
  g.tick(200);
  assert.equal(g.time, 45 * 60, 'the selected duration starts after survival preparation');
  assert.ok(Math.abs(player.hunger - (100 - 100 / 3)) < 0.001,
    'hunger drops by one meal per eight in-game hours, or three meals per day');
  assert.equal(g.view(player.id).survivalObjective?.id, 'gather', 'voxel survival starts with a gathering objective');

  const berry = g.survivalResources.find(resource => resource.kind === 'berries' && !resource.taken);
  assert.ok(berry, 'voxel survival has berries for its starting objective');
  put(player, { x: berry.x, z: berry.z, y: voxelFloorAt(seed, berry.x, berry.z) });
  berry.amount = 6;
  press(g, player);
  assert.equal(g.view(player.id).survivalObjective?.id, 'mine', 'completing an objective rotates to the next task');
  assert.equal(g.view(player.id).survivalObjective?.completions, 1, 'gathering completes and records the shared objective');

  let target: { x: number; y: number; z: number } | undefined;
  for (let x = -6; x <= 6 && !target; x++) for (let z = 2; z <= 18; z++) {
    const y = voxelHeightAt(seed, x, z);
    if (naturalVoxelBlockAt(seed, x, y, z) === 'grass'
      && naturalVoxelBlockAt(seed, x, y, z + 1) === 'grass'
      && voxelHeightAt(seed, x, z + 1) === y
      && voxelHeightAt(seed, x, z + 2) === y) {
      target = { x, y, z };
      break;
    }
  }
  assert.ok(target, 'test seed has a flat pair of adjacent grass blocks');
  put(player, { x: target!.x, z: target!.z + 2, y: voxelFloorAt(seed, target!.x, target!.z + 2) });
  player.yaw = 0;
  const mined = g.voxelAction(player.id, 'mine', target);
  assert.equal(mined.ok, true, 'a reachable block can be mined');
  assert.equal(player.voxelInventory.grass, 1, 'mining adds the block to inventory');
  assert.equal(g.view(player.id).survivalObjective?.progress, 1, 'mining advances the next co-op objective');
  assert.equal(g.voxelAction(player.id, 'mine', target).ok, false, 'an already-mined block cannot be mined twice');
  assert.equal(g.selectVoxelBlock(player.id, 'grass'), true, 'an available block can be selected');
  assert.equal(g.voxelAction(player.id, 'place', {
    ...target!, support: { x: target!.x, y: target!.y, z: target!.z + 1 },
  }).ok, true, 'a block can be placed against a reachable face');
  assert.equal(player.voxelInventory.grass, 0, 'placing consumes a block');
  assert.equal(g.voxelAction(player.id, 'place', {
    ...target!, support: { x: target!.x, y: target!.y, z: target!.z + 1 },
  }).ok, false, 'placing into an occupied cell is rejected');

  put(player, g.map.workshop.station);
  player.voxelInventory.wood = 3; player.voxelInventory.stone = 2;
  assert.equal(g.craft(player.id, 'pickaxe').ok, true, 'a pickaxe can be crafted at the workbench');
  assert.equal(player.voxelTools.pickaxe, true);
  assert.equal(player.voxelInventory.wood, 0);
  g.phase = 'results'; g.winner = 'survivors';
  assert.equal(g.view(player.id).me.reward, 75, 'completed objectives add bonus XP to survival results');
  assert.equal(g.voxelAction(player.id, 'mine', { x: 0.5, y: 1, z: 1 }).ok, false, 'fractional block coordinates are rejected');
  assert.equal(MAPS.wildwood.voxelSandbox, false, 'the original Wildwood mode is unchanged');
  assert.deepEqual(MAPS.wildwood.workshop.station, { x: 0, z: 9 }, 'the original Wildwood crafting station stays in place');
  console.log('voxel survival: passed');
}
// workshop materials are shared pickups; crafting is survivor-only, nearby, and consumes ingredients once
{
  const g = new Game();
  g.add('workshop-a', 'Workshop A', 'runner');
  g.add('workshop-b', 'Workshop B', 'medic');
  g.start(() => 0.5);
  const survivor = g.list.find(p => p.role === 'survivor')!;
  const hunter = g.list.find(p => p.role === 'hunter')!;
  put(survivor, g.map.workshop.materials[0]);
  run(g, 0.1);
  assert.equal(survivor.materials.scrap, 1, 'survivor collects scrap in the workshop');
  assert.equal(g.view(hunter.id).materials.length, 0, 'hunters do not see workshop materials');
  put(survivor, g.map.workshop.station);
  survivor.materials.scrap = 3;
  assert.equal(g.craft(survivor.id, 'guard').ok, true, 'survivor crafts a guard during prep');
  assert.equal(survivor.item, 'shield');
  assert.equal(survivor.materials.scrap, 1, 'guard consumes two scrap');
  assert.equal(g.craft(survivor.id, 'guard').ok, false, 'occupied defense slot rejects another guard');
  survivor.item = '';
  survivor.materials.cloth = 1;
  assert.equal(g.craft(survivor.id, 'flare').ok, true, 'survivor crafts a signal flare');
  assert.equal(survivor.flares, 2);
  assert.equal(survivor.materials.scrap, 0);
  assert.equal(survivor.materials.cloth, 0);
  put(hunter, g.map.workshop.station);
  assert.equal(g.craft(hunter.id, 'guard').ok, false, 'hunters cannot craft');
  console.log('workshop: passed');
}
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
// 100% hunter Kill button & survivor higher running capacity
{
  assert.ok(CFG.sprint > CFG.hunterSprint, 'survivor sprints faster than hunter');
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(h, { x: 0, z: 0 }); put(s, { x: 1, z: 0 });
  g.action(h.id, 'kill'); run(g, 0.1);
  assert.equal(s.captures, 1, 'hunter Kill button hits survivor');
  assert.equal(g.view(s.id).me.lives, 3, 'still 3 lives after 1 hit');
}
// crouching trades speed for concealment during echoing footsteps
{
  const { g, hunters: [h], survivors: [s] } = match(2);
  put(s, { x: -30, z: 10 });
  g.event = 'echoing-footsteps';
  g.noises = [];
  const startX = s.x;
  g.setInput(h.id, { crouch: true });
  assert.equal(h.input.crouch, false, 'hunters cannot crouch');
  g.setInput(s.id, { mx: 1, sprint: true, crouch: true });
  run(g, 0.2);
  const moved = s.x - startX;
  assert.ok(moved > 0, 'crouched survivors can move');
  assert.ok(moved <= CFG.crouch * 0.2 + 0.05, 'crouching is slower and prevents sprinting');
  assert.ok(!g.noises.some(n => Math.hypot(n.x - s.x, n.z - s.z) < 1), 'crouching avoids echoing-footstep reveals');
  console.log('crouch: passed');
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
  assert.equal(s.status, 'active', 'stick blocks hunter hit');
  assert.equal(s.item, '', 'stick consumed on block');
  assert.ok(h.rooted > 0, 'hunter stunned when blocked by stick');
  // Without stick, hunter hits survivor (after 3.5s stun/cooldown)
  run(g, 3.6);
  put(h, { x: s.x + 1, z: s.z }); g.action(h.id, 'kill'); run(g, 0.1);
  assert.equal(s.captures, 1);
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
  // AI hunter climbs stairs to reach upper floors
  put(ai, { x: -26, z: -15, y: 0 });
  put(solo, { x: -12, z: -15, y: 3.4 });
  ai.abilityLeft = 3; // trigger Sense snapshot of upper-floor survivor
  run(g, 4);
  assert.ok(ai.y >= 3.0, `AI hunter climbs stairs to upper floor (y=${ai.y})`);
  put(ai, { x: 22, z: 0, y: 0 }); put(solo, { x: -32, z: 0, y: 0 });
  solo.captures = 0; solo.invuln = 0; ai.attackCd = 0;
  // 2 hits = 1 life lost; 6 hits = dead
  for (let hit = 1; hit <= 5; hit++) {
    run(g, 3);
    put(ai, { x: 0, z: 0 }); put(solo, { x: 1, z: 0 });
    run(g, 0.2);
    assert.equal(g.phase, 'playing', `hit ${hit} does not end solo match`);
    assert.equal(g.view(solo.id).me.lives, Math.ceil((6 - hit) / 2));
  }
  run(g, 3);
  put(ai, { x: 0, z: 0 }); put(solo, { x: 1, z: 0 });
  run(g, 0.2);
  assert.equal(g.phase, 'results', '6th hit ends solo match');
  assert.equal(g.winner, 'hunters');
  g.requestRematch(solo.id);
  assert.ok(g.time <= 1.5, 'solo rematch immediately speeds up return');
  run(g, 2);
  assert.equal(g.phase, 'lobby');
  assert.equal(g.list.length, 1, 'AI hunter removed in lobby');
  console.log('solo ai: passed');
}
