/** All match rules. Pure logic, no networking, so it can be tested directly. */
import { MAPS, MAP_IDS, MapId, MapDef, survivorSpawns, hunterSpawns, Pt, CraftingMaterial, SurvivalResourceKind, WildlifeKind, StructureKind, BuildSite, WORLD_CHUNK_SIZE, worldResourcesInChunk, worldAnimalsInChunk, worldEnemiesInChunk } from '../shared/map';
import { HUNTERS, LineId, SURVIVAL_CHARS, ThreatBark } from '../shared/chars';
import { CFG, CHARS, step, Input, Move, SURVIVAL_TIME_OPTIONS } from '../shared/rules';
import { DEFAULT_LOADOUT } from '../shared/cosmetics';
import type { CosmeticLoadout } from '../shared/cosmetics';
import { VOXEL_BLOCKS, naturalVoxelBlockAt, voxelFloorAt } from '../shared/voxel';
import type { VoxelBlock, VoxelEdit } from '../shared/voxel';
import { createBrain, stepAiHunter, AiBrain } from './ai';

export type Status = 'active' | 'hidden' | 'captured' | 'out' | 'escaped';
export type Player = Move & {
  id: string; name: string; char: string; ready: boolean; connected: boolean; ai?: boolean; mic: boolean;
  role: 'survivor' | 'hunter'; status: Status; yaw: number; stamina: number; tired: boolean;
  cosmetics: CosmeticLoadout;
  materials: { scrap: number; cloth: number };
  survivalInventory: { wood: number; stone: number; berries: number; meat: number; hide: number };
  cityCoins: number;
  health: number; hunger: number; hatchet: boolean; spear: boolean; huntProgress: number;
  voxelInventory: Record<VoxelBlock, number>;
  voxelTools: { pickaxe: boolean; axe: boolean; shovel: boolean };
  voxelSelected: VoxelBlock;
  input: Input; usePressed: boolean; spot: number; captureLeft: number; captures: number;
  rescue: number; abilityLeft: number; cooldown: number; trapCd: number; attackCd: number;
  rooted: number; invuln: number; item: '' | 'stick' | 'shield'; flares: number; prompt: string; progress: number; rescued: number; repaired: number; caught: number; hunter: string; vote: MapId; rematch: boolean;
};
export type Say = { id: string; line: LineId };
export type Noise = { x: number; z: number; t: number };
export type Phase = 'lobby' | 'prep' | 'playing' | 'results';
type MatchEvent = 'second-wind' | 'hunter-rush' | 'echoing-footsteps';
type SurvivalObjectiveId = 'gather' | 'hunt' | 'craft' | 'build' | 'mine';
const SURVIVAL_OBJECTIVES: Record<SurvivalObjectiveId, { label: string; target: number }> = {
  gather: { label: 'Gather 6 supplies', target: 6 },
  hunt: { label: 'Hunt 2 animals or bandits', target: 2 },
  craft: { label: 'Craft a survival tool', target: 1 },
  build: { label: 'Build a camp structure', target: 1 },
  mine: { label: 'Mine 8 blocks', target: 8 },
};
const VOXEL_DAY_SECONDS = 600;
const VOXEL_MEAL_HUNGER = 100 / 3;
const SURVIVAL_OBJECTIVE_SECONDS = 300;
const SURVIVAL_OBJECTIVE_XP = 5;
type SurvivalResource = Pt & { kind: SurvivalResourceKind; amount: number; taken: boolean; worldChunk?: string };
type Wildlife = Pt & { kind: WildlifeKind; alive: boolean; worldChunk?: string };
type Threat = Move & {
  id: string; kind: 'bandit'; health: number; alive: boolean; attackCd: number; homeX: number; homeZ: number;
  yaw: number; targetId: string; bark: ThreatBark; barkSeq: number; barkCooldown: number; worldChunk?: string;
};
type Structure = BuildSite & { built: boolean };
type CityQuestResource = 'berries' | 'wood' | 'stone';
const CITY_QUESTS: CityQuestResource[] = ['berries', 'wood', 'stone'];

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
/** Blocks captures and interactions through walls via exact 2D segment-vs-AABB intersection. */
export function clearLine(a: Pt, b: Pt, walls = MAPS.mansion.walls) {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const w of walls) {
    let t0 = 0, t1 = 1;
    for (const [p, d, min, max] of [
      [a.x, dx, w.x - w.w / 2, w.x + w.w / 2],
      [a.z, dz, w.z - w.d / 2, w.z + w.d / 2],
    ] as const) {
      if (Math.abs(d) < 1e-8) {
        if (p < min || p > max) { t0 = 2; break; }
      } else {
        let a0 = (min - p) / d, a1 = (max - p) / d;
        if (a0 > a1) [a0, a1] = [a1, a0];
        t0 = Math.max(t0, a0);
        t1 = Math.min(t1, a1);
        if (t0 > t1) break;
      }
    }
    if (t0 <= t1) return false;
  }
  return true;
}
const idle = (): Input => ({ mx: 0, mz: 0, sprint: false, crouch: false, yaw: 0, seq: 0, use: false });

export class Game {
  players = new Map<string, Player>();
  phase: Phase = 'lobby';
  time = 0;
  survivalDuration = CFG.survivalMatch;
  keys: (Pt & { taken: boolean })[] = [];
  items: (Pt & { kind: 'stick' | 'shield'; taken: boolean })[] = [];
  materials: (Pt & { kind: CraftingMaterial; taken: boolean })[] = [];
  survivalResources: SurvivalResource[] = [];
  wildlife: Wildlife[] = [];
  enemies: Threat[] = [];
  structures: Structure[] = [];
  bellCds: number[] = [0, 0, 0];
  bellRing = 0;
  flashes: { x: number; z: number; t: number }[] = [];
  map: MapDef = MAPS.mansion;
  gens: number[] = [0, 0, 0];
  fuse = 0;
  totem = 0;
  evidence = false;
  says: Say[] = [];
  keyCount = 0;
  doorOpen = false;
  traps: (Pt & { owner: string })[] = [];
  noises: Noise[] = [];
  winner: '' | 'survivors' | 'hunters' = '';
  private noiseClock = 0;
  blackout = 0;
  private nextBlackout = 60;
  event: MatchEvent | '' = '';
  eventTime = 0;
  private nextEvent = 0;
  private eventRandom: () => number = Math.random;
  private eventNoiseClock = 0;
  private gardenClock = 45;
  private cityRain = false;
  private cityWeatherTime = 45;
  private cityQuestIndex = 0;
  private cityQuestProgress = 0;
  private cityReputation = 0;
  private festivalTime = 100;
  private festivalProgress = 0;
  private festivalComplete = false;
  private worldClock = 0;
  private survivalObjectiveIndex = 0;
  private survivalObjectiveProgress = 0;
  private survivalObjectiveTime = SURVIVAL_OBJECTIVE_SECONDS;
  private survivalObjectiveCompletions = 0;
  private voxelEdits = new Map<string, VoxelBlock | 'air'>();
  private worldChunkStates = new Map<string, { resources: SurvivalResource[]; animals: Wildlife[]; enemies: Threat[] }>();
  private activeWorldChunks = new Set<string>();
  private brains = new Map<string, AiBrain>();
  private spotCooldowns = new Map<string, number>();
  private spotSeq = 0;
  spotted: { hunterId: string; targetId: string; targetName: string; seq: number } | null = null;
  catchRoll: () => number = Math.random;
  get frenzy() { return this.phase === 'playing' && this.time <= CFG.frenzy; }

  setSurvivalDuration(seconds: unknown) {
    if (this.phase !== 'lobby' || typeof seconds !== 'number' || !SURVIVAL_TIME_OPTIONS.includes(seconds)) return false;
    this.survivalDuration = seconds;
    return true;
  }

  private survivalObjectiveIds(): SurvivalObjectiveId[] {
    return this.map.voxelSandbox ? ['gather', 'mine', 'craft', 'build'] : ['gather', 'hunt', 'craft', 'build'];
  }

  private currentSurvivalObjective() {
    const ids = this.survivalObjectiveIds();
    const id = ids[this.survivalObjectiveIndex % ids.length];
    const config = SURVIVAL_OBJECTIVES[id];
    return {
      id,
      label: id === 'build' && this.map.voxelSandbox ? 'Place 8 blocks to build' : config.label,
      target: id === 'build' && this.map.voxelSandbox ? 8 : config.target,
    };
  }

  private rotateSurvivalObjective(completed = false) {
    if (completed) this.survivalObjectiveCompletions++;
    this.survivalObjectiveIndex++;
    this.survivalObjectiveProgress = 0;
    this.survivalObjectiveTime = SURVIVAL_OBJECTIVE_SECONDS;
  }

  private progressSurvivalObjective(id: SurvivalObjectiveId, amount = 1) {
    if (this.phase !== 'playing' || this.map.mode !== 'survival' || amount <= 0) return;
    const objective = this.currentSurvivalObjective();
    if (objective.id !== id) return;
    this.survivalObjectiveProgress = Math.min(objective.target, this.survivalObjectiveProgress + amount);
    if (this.survivalObjectiveProgress >= objective.target) this.rotateSurvivalObjective(true);
  }

  private near(a: Pt, b: Pt, r: number) {
    if (this.map.voxelSandbox) return dist(a, b) < r;
    if (Math.abs((a.y ?? 0) - (b.y ?? 0)) > 2.2) return false;
    const high = (a.y ?? 0) >= 3.0 && (b.y ?? 0) >= 3.0;
    return dist(a, b) < r && (high || clearLine(a, b, this.map.walls));
  }
  private shout(enemy: Threat, bark: ThreatBark) {
    enemy.bark = bark;
    enemy.barkSeq++;
    enemy.barkCooldown = 7;
  }
  private tickEnemies(dt: number) {
    if (this.phase !== 'playing') return;
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      enemy.attackCd = Math.max(0, enemy.attackCd - dt);
      enemy.barkCooldown = Math.max(0, enemy.barkCooldown - dt);
      const target = this.list
        .filter(player => player.role === 'survivor' && player.status === 'active')
        .sort((a, b) => dist(a, enemy) - dist(b, enemy))[0];
      let mx = 0, mz = 0;
      if (target && dist(target, enemy) < 16) {
        const dx = target.x - enemy.x, dz = target.z - enemy.z;
        const distance = Math.hypot(dx, dz) || 1;
        enemy.yaw = Math.atan2(dx, dz);
        if (enemy.targetId !== target.id && enemy.barkCooldown <= 0) this.shout(enemy, 'taunt');
        enemy.targetId = target.id;
        if (distance <= 1.65) {
          if (enemy.attackCd <= 0 && target.invuln <= 0) {
            target.health = Math.max(0, target.health - 10);
            target.invuln = 0.65;
            enemy.attackCd = 1.6;
            if (enemy.barkCooldown <= 0) this.shout(enemy, 'taunt');
          }
        } else {
          mx = dx / distance; mz = dz / distance;
        }
      } else {
        enemy.targetId = '';
        const dx = enemy.homeX - enemy.x, dz = enemy.homeZ - enemy.z;
        const distance = Math.hypot(dx, dz);
        if (distance > 1.2) { mx = dx / distance; mz = dz / distance; enemy.yaw = Math.atan2(dx, dz); }
      }
      step(enemy, mx, mz, 2.8, dt, this.doorOpen, this.map);
    }
  }
  say(p: Player, line: LineId) { this.says.push({ id: p.id, line }); }
  setHunter(id: string, v: unknown) { const p = this.players.get(id); if (p && HUNTERS.some(h => h.id === v)) p.hunter = String(v); }
  vote(id: string, v: unknown) { const p = this.players.get(id); if (p && MAP_IDS.includes(v as MapId)) p.vote = v as MapId; }

  add(id: string, name: unknown, char: unknown) {
    const p: Player = {
      id, name: String(name || 'Player').slice(0, 14), char: [...CHARS, ...SURVIVAL_CHARS].some(c => c.id === char) ? String(char) : 'runner',
      ready: false, connected: true, mic: false, role: 'survivor', status: 'active', x: 0, z: 0, y: 0, vy: 0, yaw: 0,
      cosmetics: { ...DEFAULT_LOADOUT },
      materials: { scrap: 0, cloth: 0 },
      survivalInventory: { wood: 0, stone: 0, berries: 0, meat: 0, hide: 0 },
      cityCoins: 0,
      health: 100, hunger: 100, hatchet: false, spear: false, huntProgress: 0,
      voxelInventory: { grass: 0, dirt: 0, stone: 0, wood: 0, leaves: 0 },
      voxelTools: { pickaxe: false, axe: false, shovel: false }, voxelSelected: 'dirt',
      stamina: 100, tired: false, input: idle(), usePressed: false, spot: -1, captureLeft: 0, captures: 0,
      rescue: 0, abilityLeft: 0, cooldown: 0, trapCd: 0, attackCd: 0, rooted: 0, invuln: 0, item: '', flares: 1, prompt: '', progress: 0,
      rescued: 0, repaired: 0, caught: 0, hunter: 'warden', vote: 'mansion', rematch: false,
    };
    this.players.set(id, p);
    return p;
  }
  remove(id: string) {
    this.players.delete(id);
    this.brains.delete(id);
    if (!this.list.some(p => !p.ai)) {
      this.brains.clear();
    this.spotCooldowns.clear(); this.spotted = null;
      for (const p of this.list) if (p.ai) this.players.delete(p.id);
      if (this.phase !== 'lobby') this.toLobby();
      return;
    }
    if (this.phase === 'prep' || this.phase === 'playing') this.checkEnd();
  }
  get list() { return [...this.players.values()]; }

  private updateWorldChunks() {
    if (!this.map.unbounded) return;
    const needed = new Set<string>();
    for (const player of this.list.filter(p => p.role === 'survivor' && p.status === 'active')) {
      const cx = Math.floor(player.x / WORLD_CHUNK_SIZE), cz = Math.floor(player.z / WORLD_CHUNK_SIZE);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) needed.add(`${cx + dx}:${cz + dz}`);
    }
    for (const key of this.activeWorldChunks) if (!needed.has(key)) {
      this.survivalResources = this.survivalResources.filter(resource => resource.worldChunk !== key);
      this.wildlife = this.wildlife.filter(animal => animal.worldChunk !== key);
      this.enemies = this.enemies.filter(enemy => enemy.worldChunk !== key);
    }
    for (const key of needed) if (!this.activeWorldChunks.has(key)) {
      let state = this.worldChunkStates.get(key);
      if (!state) {
        const [cx, cz] = key.split(':').map(Number);
        state = {
          resources: worldResourcesInChunk(cx, cz, this.map)
            .filter(resource => !this.map.voxelSandbox || resource.kind === 'berries')
            .map(resource => ({ ...resource, taken: false, worldChunk: key })),
          animals: (this.map.voxelSandbox ? [] : worldAnimalsInChunk(cx, cz, this.map))
            .map(animal => ({ ...animal, alive: true, worldChunk: key })),
          enemies: (this.map.voxelSandbox ? [] : worldEnemiesInChunk(cx, cz, this.map)).map((enemy, i) => ({
            ...enemy, id: `${key}:bandit-${i}`, y: 0, vy: 0, health: 75, alive: true, attackCd: 0,
            homeX: enemy.x, homeZ: enemy.z, yaw: 0, targetId: '', bark: 'taunt', barkSeq: 0, barkCooldown: 0, worldChunk: key,
          })),
        };
        this.worldChunkStates.set(key, state);
      }
      this.survivalResources.push(...state.resources);
      this.wildlife.push(...state.animals);
      this.enemies.push(...state.enemies);
    }
    this.activeWorldChunks = needed;
  }

  setInput(id: string, m: any) {
    const p = this.players.get(id);
    if (!p || !m) return;
    const n = (v: unknown) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v as number)) : 0);
    const use = !!m.use;
    if (use && !p.input.use) p.usePressed = true;
    p.input = {
      mx: n(m.mx), mz: n(m.mz), sprint: !!m.sprint,
      crouch: !!m.crouch && p.role === 'survivor' && this.map.mode !== 'survival',
      use, seq: Number(m.seq) || 0, yaw: Number.isFinite(m.yaw) ? m.yaw : 0,
    };
  }

  action(id: string, kind: string) {
    const p = this.players.get(id);
    if (!p || (this.phase !== 'playing' && this.phase !== 'prep') || p.status !== 'active') return;
    if (p.role === 'hunter' && this.phase !== 'playing') return;
    if (this.map.mode === 'survival') {
      if (kind === 'eat-berries' && p.survivalInventory.berries > 0) {
        p.survivalInventory.berries--;
        p.hunger = Math.min(100, p.hunger + (this.map.voxelSandbox ? VOXEL_MEAL_HUNGER : 28));
      }
      if (kind === 'eat-meat' && p.survivalInventory.meat > 0) {
        p.survivalInventory.meat--;
        const byFire = this.structures.some(s => s.built && s.kind === 'campfire' && this.near(p, s, 3));
        p.hunger = Math.min(100, p.hunger + (byFire ? 65 : 48));
      }
    }
    if (kind === 'jump' && p.vy === 0 && p.rooted <= 0) { p.vy = 5; this.noise(p); }
    if (kind === 'ability' && p.cooldown <= 0) {
      if (this.map.mode === 'survival' && p.role === 'survivor') {
        p.cooldown = 30;
        if (p.char === 'forager') p.abilityLeft = 20;
        else if (p.char === 'tracker') p.abilityLeft = 10;
        else if (p.char === 'builder') p.abilityLeft = 20;
        else if (p.char === 'field_medic') {
          for (const teammate of this.list.filter(player => player.role === 'survivor' && player.status === 'active' && player.health < 100 && this.near(player, p, 6)))
            teammate.health = Math.min(100, teammate.health + 30);
        }
      } else {
        p.cooldown = 30;
        p.abilityLeft = p.role === 'hunter' ? 3 : p.char === 'runner' ? 4 : p.char === 'medic' ? 10 : 8;
      }
    }
    if (kind === 'trap' && p.role === 'hunter' && p.trapCd <= 0) {
      if (this.traps.filter(t => t.owner === id).length >= CFG.maxTraps) this.traps.splice(this.traps.findIndex(t => t.owner === id), 1);
      this.traps.push({ x: p.x, z: p.z, y: p.y, owner: id });
      p.trapCd = 8;
    }
    if (kind === 'kill' && p.role === 'hunter') {
      p.usePressed = true;
    }
    if (kind === 'flare' && p.role === 'survivor' && p.flares > 0 && p.rooted <= 0) {
      p.flares--;
      this.flashes.push({ x: p.x, z: p.z, t: 1.5 });
      for (const h of this.list) {
        if (h.role === 'hunter' && dist(h, p) < 6 && clearLine(h, p, this.map.walls)) {
          h.rooted = Math.max(h.rooted, 2.5);
          h.attackCd = Math.max(h.attackCd, 3);
        }
      }
    }
  }

  craft(id: string, recipe: unknown) {
    const p = this.players.get(id);
    if (!p || (this.phase !== 'playing' && this.phase !== 'prep') || p.role !== 'survivor' || p.status !== 'active')
      return { ok: false, message: 'Only active survivors can craft.' };
    if (!this.near(p, this.map.workshop.station, 3.2))
      return { ok: false, message: 'Move to the workshop bench to craft.' };
    if (this.map.voxelSandbox) {
      const tools = p.voxelTools;
      if (recipe === 'pickaxe' || recipe === 'axe' || recipe === 'shovel') {
        if (tools[recipe]) return { ok: false, message: `You already crafted a ${recipe}.` };
        const cost = recipe === 'pickaxe' ? { wood: 3, stone: 2 } : recipe === 'axe' ? { wood: 3, stone: 1 } : { wood: 2, stone: 1 };
        const bag = p.voxelInventory;
        if (bag.wood < cost.wood || bag.stone < cost.stone)
          return { ok: false, message: `A ${recipe} needs ${cost.wood} wood and ${cost.stone} stone.` };
        bag.wood -= cost.wood; bag.stone -= cost.stone;
        tools[recipe] = true;
        this.progressSurvivalObjective('craft');
        return { ok: true, message: `${recipe[0].toUpperCase()}${recipe.slice(1)} crafted at the workbench.` };
      }
      return { ok: false, message: 'That voxel recipe is not available.' };
    }
    if (this.map.mode === 'survival') {
      const bag = p.survivalInventory;
      if (recipe === 'hatchet') {
        if (p.hatchet) return { ok: false, message: 'You already made a Hatchet.' };
        if (bag.wood < 2 || bag.stone < 1) return { ok: false, message: 'A Hatchet needs 2 wood and 1 stone.' };
        bag.wood -= 2; bag.stone--;
        p.hatchet = true;
        this.progressSurvivalObjective('craft');
        return { ok: true, message: 'Hatchet crafted — gather one extra wood at each grove.' };
      }
      if (recipe === 'spear') {
        if (p.spear) return { ok: false, message: 'You already made a Hunting Spear.' };
        if (bag.wood < 2 || bag.stone < 2) return { ok: false, message: 'A Hunting Spear needs 2 wood and 2 stone.' };
        bag.wood -= 2; bag.stone -= 2;
        p.spear = true;
        this.progressSurvivalObjective('craft');
        return { ok: true, message: 'Hunting Spear crafted — hunt faster and collect extra meat.' };
      }
      return { ok: false, message: 'That Survival recipe is not available.' };
    }
    if (recipe === 'guard') {
      if (p.item) return { ok: false, message: 'Your defense slot is already occupied.' };
      if (p.materials.scrap < 2) return { ok: false, message: 'A Scrap Guard needs 2 scrap.' };
      p.materials.scrap -= 2;
      p.item = 'shield';
      return { ok: true, message: 'Scrap Guard crafted — it blocks one hunter hit.' };
    }
    if (recipe === 'flare') {
      if (p.flares >= 2) return { ok: false, message: 'You already carry the maximum of 2 flares.' };
      if (p.materials.scrap < 1 || p.materials.cloth < 1)
        return { ok: false, message: 'A Signal Flare needs 1 scrap and 1 cloth.' };
      p.materials.scrap--;
      p.materials.cloth--;
      p.flares++;
      return { ok: true, message: 'Signal Flare crafted — use F to stun a nearby hunter.' };
    }
    return { ok: false, message: 'That recipe is not available.' };
  }

  selectVoxelBlock(id: string, value: unknown) {
    const player = this.players.get(id);
    if (!player || !this.map.voxelSandbox || !VOXEL_BLOCKS.includes(value as VoxelBlock)) return false;
    const kind = value as VoxelBlock;
    if (player.voxelInventory[kind] <= 0) return false;
    player.voxelSelected = kind;
    return true;
  }

  private voxelBlockAt(x: number, y: number, z: number): VoxelBlock | null {
    const key = `${x}:${y}:${z}`;
    const edit = this.voxelEdits.get(key);
    if (edit === 'air') return null;
    if (edit) return edit;
    return naturalVoxelBlockAt(this.map.worldSeed ?? 1, x, y, z);
  }

  private voxelLineClear(player: Player, target: { x: number; y: number; z: number }, endKey: string) {
    const from = { x: player.x, y: player.y + 1.35, z: player.z };
    const dx = target.x - from.x, dy = target.y + 0.5 - from.y, dz = target.z - from.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance > 5.6 || distance < 0.1) return false;
    const steps = Math.ceil(distance / 0.2);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = Math.floor(from.x + dx * t + 0.5);
      const y = Math.floor(from.y + dy * t);
      const z = Math.floor(from.z + dz * t + 0.5);
      if (`${x}:${y}:${z}` !== endKey && this.voxelBlockAt(x, y, z)) return false;
    }
    return true;
  }

  private voxelInView(player: Player, target: { x: number; y: number; z: number }) {
    const dx = target.x - player.x, dz = target.z - player.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.1) return true;
    const forwardX = -Math.sin(player.yaw), forwardZ = -Math.cos(player.yaw);
    return (dx * forwardX + dz * forwardZ) / distance >= 0.15;
  }

  voxelAction(id: string, action: unknown, rawTarget: unknown) {
    const player = this.players.get(id);
    if (!player || !this.map.voxelSandbox || (this.phase !== 'playing' && this.phase !== 'prep') || player.status !== 'active')
      return { ok: false, message: 'Voxel actions are not available right now.' };
    if (!rawTarget || typeof rawTarget !== 'object') return { ok: false, message: 'Choose a block in range.' };
    const target = rawTarget as { x?: unknown; y?: unknown; z?: unknown; support?: { x?: unknown; y?: unknown; z?: unknown } };
    if (![target.x, target.y, target.z].every(value => Number.isInteger(value))) return { ok: false, message: 'Invalid block position.' };
    const x = target.x as number, y = target.y as number, z = target.z as number;
    if (y < 0 || y > 32 || Math.max(Math.abs(x - player.x), Math.abs(z - player.z)) > 6)
      return { ok: false, message: 'That block is out of reach.' };
    const key = `${x}:${y}:${z}`;
    if (action === 'mine') {
      const kind = this.voxelBlockAt(x, y, z);
      if (!kind || !this.voxelInView(player, { x, y, z }) || !this.voxelLineClear(player, { x, y, z }, key))
        return { ok: false, message: 'No reachable block there.' };
      this.voxelEdits.set(key, 'air');
      const bonus = (kind === 'wood' && player.voxelTools.axe)
        || (kind === 'stone' && player.voxelTools.pickaxe)
        || ((kind === 'grass' || kind === 'dirt') && player.voxelTools.shovel) ? 1 : 0;
      player.voxelInventory[kind] += 1 + bonus;
      this.progressSurvivalObjective('mine');
      return { ok: true, message: `Mined ${kind}${bonus ? ' · tool bonus' : ''}.` };
    }
    if (action !== 'place' || this.voxelBlockAt(x, y, z)) return { ok: false, message: 'That space is occupied.' };
    const support = target.support;
    if (!support || ![support.x, support.y, support.z].every(value => Number.isInteger(value))
      || Math.abs((support.x as number) - x) + Math.abs((support.y as number) - y) + Math.abs((support.z as number) - z) !== 1)
      return { ok: false, message: 'Aim at a block face to place a block.' };
    const supportX = support.x as number, supportY = support.y as number, supportZ = support.z as number;
    const supportKey = `${supportX}:${supportY}:${supportZ}`;
    if (!this.voxelBlockAt(supportX, supportY, supportZ)
      || !this.voxelInView(player, { x: supportX, y: supportY, z: supportZ })
      || !this.voxelLineClear(player, { x: supportX, y: supportY, z: supportZ }, supportKey))
      return { ok: false, message: 'That block face is not reachable.' };
    if ([...this.players.values()].some(other => other.status === 'active'
      && Math.abs(other.x - x) < 0.8 && Math.abs(other.z - z) < 0.8
      && y < other.y + 1.8 && y + 1 > other.y))
      return { ok: false, message: 'Cannot place a block inside a player.' };
    const kind = player.voxelSelected;
    if (player.voxelInventory[kind] <= 0) return { ok: false, message: `You have no ${kind} blocks.` };
    this.voxelEdits.set(key, kind);
    player.voxelInventory[kind]--;
    this.progressSurvivalObjective('build');
    return { ok: true, message: `Placed ${kind}.` };
  }

  build(id: string, kind: unknown) {
    const p = this.players.get(id);
    if (!p || this.map.mode !== 'survival' || (this.phase !== 'playing' && this.phase !== 'prep') || p.role !== 'survivor' || p.status !== 'active')
      return { ok: false, message: 'Only active Survival players can build.' };
    const site = this.structures.find(s => s.kind === kind && !s.built && this.near(p, s, 2.2));
    if (!site) return { ok: false, message: 'Move to an open blueprint site to build there.' };
    const costs: Record<StructureKind, Partial<Player['survivalInventory']>> = {
      campfire: { wood: 3, stone: 2 },
      shelter: { wood: 6, hide: 1 },
      garden: { wood: 4, stone: 1 },
    };
    const cost = { ...costs[site.kind] };
    if (p.char === 'builder' && p.abilityLeft > 0 && cost.wood)
      cost.wood = Math.max(1, cost.wood - 2);
    for (const [resource, amount] of Object.entries(cost)) {
      if (p.survivalInventory[resource as keyof Player['survivalInventory']] < amount)
        return { ok: false, message: `Not enough materials for the ${site.kind}.` };
    }
    for (const [resource, amount] of Object.entries(cost))
      p.survivalInventory[resource as keyof Player['survivalInventory']] -= amount;
    site.built = true;
    if (p.char === 'builder') p.abilityLeft = 0;
    this.progressSurvivalObjective('build');
    return { ok: true, message: `${site.kind[0].toUpperCase()}${site.kind.slice(1)} built!` };
  }

  canStart() {
    const l = this.list.filter(p => !p.ai);
    return this.phase === 'lobby' && l.length >= 1 && l.every(p => p.connected);
  }

  start(random = Math.random) {
    for (const p of this.list) if (p.ai || !p.connected) this.players.delete(p.id);
    this.brains.clear();
    this.spotCooldowns.clear(); this.spotted = null;
    const l = this.list;
    if (l.length < 1) return false;
    const tally = MAP_IDS.map(id => ({ id, n: l.filter(p => p.vote === id).length, r: random() }));
    const selectedMap = MAPS[tally.sort((a, b) => b.n - a.n || a.r - b.r)[0].id];
    this.map = selectedMap.voxelSandbox
      ? { ...selectedMap, worldSeed: (random() * 0x100000000) >>> 0 }
      : selectedMap;
    this.voxelEdits.clear();
    this.worldClock = 0;
    this.survivalObjectiveIndex = 0;
    this.survivalObjectiveProgress = 0;
    this.survivalObjectiveTime = SURVIVAL_OBJECTIVE_SECONDS;
    this.survivalObjectiveCompletions = 0;

    if (this.map.mode === 'survival') {
      const spawn = this.map.survival!.spawn;
      l.forEach((p, i) => {
        if (!SURVIVAL_CHARS.some(character => character.id === p.char))
          p.char = SURVIVAL_CHARS[i % SURVIVAL_CHARS.length].id;
        Object.assign(p, {
          role: 'survivor', status: 'active', x: spawn.x + ((i % 4) - 1.5) * 1.3,
          z: spawn.z + (Math.floor(i / 4) - 1) * 1.2, y: 0, vy: 0, stamina: 100, tired: false,
          input: idle(), usePressed: false, spot: -1, captureLeft: 0, captures: 0, rescue: 0, abilityLeft: 0,
          cooldown: 0, trapCd: 0, attackCd: 0, rooted: 0, invuln: 0, item: '', flares: 0,
          cityCoins: 0,
          materials: { scrap: 0, cloth: 0 }, survivalInventory: { wood: 0, stone: 0, berries: 0, meat: 0, hide: 0 },
          health: 100, hunger: 100, hatchet: false, spear: false, huntProgress: 0,
          prompt: '', progress: 0, rescued: 0, repaired: 0, caught: 0,
        });
      });
    } else if (l.length === 1) {
      // Solo player plays as survivor against an AI Hunter
      const human = l[0];
      const hs = survivorSpawns[0];
      Object.assign(human, {
        role: 'survivor', status: 'active', x: hs.x, z: hs.z, y: 0, vy: 0, stamina: 100, tired: false,
        input: idle(), usePressed: false, spot: -1, captureLeft: 0, captures: 0, rescue: 0, abilityLeft: 0,
        cooldown: 0, trapCd: 0, attackCd: 0, rooted: 0, invuln: 0, item: '', flares: 1, materials: { scrap: 0, cloth: 0 },
        survivalInventory: { wood: 0, stone: 0, berries: 0, meat: 0, hide: 0 }, health: 100, hunger: 100, hatchet: false, spear: false, huntProgress: 0,
        prompt: '', progress: 0, rescued: 0, repaired: 0, caught: 0,
      });
      const hDef = HUNTERS[Math.floor(random() * HUNTERS.length)];
      const ai = this.add('ai-hunter', `${hDef.name} (AI)`, 'runner');
      const sp = hunterSpawns[0];
      Object.assign(ai, {
        ai: true, role: 'hunter', hunter: hDef.id, status: 'active', x: sp.x, z: sp.z, y: 0, vy: 0,
        ready: true, connected: true, cooldown: 18,
      });
      this.brains.set(ai.id, createBrain(this.map, sp.x, sp.z));
    } else {
      const order = [...l].sort(() => random() - 0.5);
      const hunters = l.length >= 6 ? 2 : 1;
      order.forEach((p, i) => {
        const hunter = i < hunters;
        const s = hunter ? hunterSpawns[i] : survivorSpawns[i - hunters];
        Object.assign(p, {
          role: hunter ? 'hunter' : 'survivor', status: 'active', x: s.x, z: s.z, y: 0, vy: 0, stamina: 100, tired: false,
          input: idle(), usePressed: false, spot: -1, captureLeft: 0, captures: 0, rescue: 0, abilityLeft: 0,
          cooldown: 0, trapCd: 0, attackCd: 0, rooted: 0, invuln: 0, item: '', flares: 1, materials: { scrap: 0, cloth: 0 },
          survivalInventory: { wood: 0, stone: 0, berries: 0, meat: 0, hide: 0 }, health: 100, hunger: 100, hatchet: false, spear: false, huntProgress: 0,
          prompt: '', progress: 0, rescued: 0, repaired: 0, caught: 0,
        });
      });
    }
    this.says = [];
    for (const p of l) p.rematch = false;
    this.keys = [...this.map.keySpawns].sort(() => random() - 0.5).slice(0, 5).map(k => ({ ...k, taken: false }));
    this.items = this.map.itemSpawns.map((it, idx) => ({ ...it, kind: idx % 2 === 0 ? 'stick' : 'shield', taken: false }));
    this.materials = this.map.workshop.materials.map(material => ({ ...material, taken: false }));
    this.survivalResources = this.map.survival?.resources.map(resource => ({ ...resource, taken: false })) ?? [];
    this.wildlife = this.map.survival?.animals.map(animal => ({ ...animal, alive: true })) ?? [];
    this.enemies = (this.map.survival?.enemies ?? []).map((enemy, i) => ({
      ...enemy, id: `bandit-${i}`, y: 0, vy: 0, health: 75, alive: true, attackCd: 0,
      homeX: enemy.x, homeZ: enemy.z, yaw: 0, targetId: '', bark: 'taunt', barkSeq: 0, barkCooldown: 0,
    }));
    this.structures = this.map.survival?.buildSites.map(site => ({ ...site, built: false })) ?? [];
    this.worldChunkStates.clear();
    this.activeWorldChunks.clear();
    this.updateWorldChunks();
    this.gardenClock = 45;
    this.cityRain = false;
    this.cityWeatherTime = 45;
    this.cityQuestIndex = 0;
    this.cityQuestProgress = 0;
    this.cityReputation = 0;
    this.festivalTime = 100;
    this.festivalProgress = 0;
    this.festivalComplete = false;
    for (const player of l) {
      player.voxelInventory = { grass: 0, dirt: 0, stone: 0, wood: 0, leaves: 0 };
      player.voxelTools = { pickaxe: false, axe: false, shovel: false };
      player.voxelSelected = 'dirt';
    }
    this.bellCds = this.map.bells.map(() => 0);
    this.bellRing = 0;
    this.flashes = [];
    this.gens = this.map.generators.map(() => 0);
    this.fuse = 0;
    this.totem = 0;
    this.evidence = false;
    this.keyCount = 0; this.doorOpen = false; this.traps = []; this.noises = []; this.winner = '';
    this.spotCooldowns.clear(); this.spotted = null;
    this.blackout = 0; this.nextBlackout = 45 + random() * 30;
    this.event = ''; this.eventTime = 0; this.nextEvent = 35 + random() * 30;
    this.eventRandom = random; this.eventNoiseClock = 0;
    this.phase = 'prep'; this.time = this.map.mode === 'survival' ? CFG.survivalPrep : CFG.prep;
    return true;
  }

  toLobby() {
    this.phase = 'lobby'; this.time = 0; this.winner = '';
    this.event = ''; this.eventTime = 0; this.nextEvent = 0; this.eventNoiseClock = 0;
    this.brains.clear();
    this.spotCooldowns.clear(); this.spotted = null;
    for (const p of this.list) {
      if (p.ai) { this.players.delete(p.id); continue; }
      p.ready = p.rematch; p.status = 'active';
    }
  }

  private noise(p: Player) {
    if (p.role === 'survivor' && !(p.char === 'ghost' && p.abilityLeft > 0)) this.noises.push({ x: p.x, z: p.z, t: 2.5 });
  }

  tick(dt: number) {
    if (this.phase === 'lobby') return;
    if (this.map.voxelSandbox) this.worldClock = (this.worldClock + dt) % VOXEL_DAY_SECONDS;
    if (this.phase === 'playing' && this.map.mode !== 'survival') {
      for (const [k, cd] of this.spotCooldowns.entries()) {
        if (cd <= dt) this.spotCooldowns.delete(k);
        else this.spotCooldowns.set(k, cd - dt);
      }
    }
    this.time -= dt;
    if (this.phase === 'results') { if (this.time <= 0) this.toLobby(); return; }
    if (this.phase === 'prep' && this.time <= 0) {
      this.phase = 'playing'; this.time = this.map.mode === 'survival' ? this.survivalDuration : CFG.match;
      for (const p of this.list)
        this.say(p, this.map.mode === 'survival' ? 'survivalGo' : p.role === 'hunter' ? 'hunt' : 'go');
    }
    else if (this.phase === 'playing' && this.time <= 0) return this.end(this.map.mode === 'survival' ? 'survivors' : 'hunters');

    if (this.phase === 'playing' && this.map.mode === 'survival') {
      this.survivalObjectiveTime = Math.max(0, this.survivalObjectiveTime - dt);
      if (this.survivalObjectiveTime === 0) this.rotateSurvivalObjective();
    }

    if (this.phase === 'playing' && this.map.mode !== 'survival') {
      this.blackout = Math.max(0, this.blackout - dt);
      this.nextBlackout -= dt;
      if (this.nextBlackout <= 0) { this.blackout = CFG.blackout; this.nextBlackout = 60 + Math.random() * 30; }
      this.nextEvent -= dt;
      if (this.event) {
        this.eventTime = Math.max(0, this.eventTime - dt);
        if (this.eventTime === 0) this.event = '';
      }
      if (!this.event && this.nextEvent <= 0) {
        const events: MatchEvent[] = ['second-wind', 'hunter-rush', 'echoing-footsteps'];
        this.event = events[Math.floor(this.eventRandom() * events.length)];
        this.eventTime = 15;
        this.nextEvent = 65 + this.eventRandom() * 30;
      }
      if (this.event === 'echoing-footsteps') {
        this.eventNoiseClock -= dt;
        if (this.eventNoiseClock <= 0) {
          this.eventNoiseClock = 2;
          for (const p of this.players.values()) {
            if (p.role === 'survivor' && p.status === 'active' && !p.input.crouch) this.noise(p);
          }
        }
      } else {
        this.eventNoiseClock = 0;
      }
    }
    if (this.phase === 'playing' && this.map.mode === 'survival') {
      this.updateWorldChunks();
      this.tickEnemies(dt);
      this.gardenClock -= dt;
      if (this.gardenClock <= 0) {
        this.gardenClock = 45;
        for (const garden of this.structures.filter(s => s.built && s.kind === 'garden')) {
          if (!this.survivalResources.some(r => !r.taken && r.kind === 'berries' && dist(r, garden) < 0.5))
            this.survivalResources.push({ x: garden.x, z: garden.z, kind: 'berries', amount: 2, taken: false });
        }
      }
      if (this.map.city) {
        this.cityWeatherTime -= dt;
        if (this.cityWeatherTime <= 0) {
          this.cityRain = !this.cityRain;
          this.cityWeatherTime = this.cityRain ? 30 : 48;
        }
        if (!this.festivalComplete && this.festivalTime > 0) this.festivalTime = Math.max(0, this.festivalTime - dt);
      }
    }
    this.noiseClock -= dt;
    const pulse = this.noiseClock <= 0;
    if (pulse) this.noiseClock = 0.6;
    this.noises = this.noises.filter(n => (n.t -= dt) > 0);
    this.flashes = this.flashes.filter(f => (f.t -= dt) > 0);
    this.bellRing = Math.max(0, this.bellRing - dt);
    this.bellCds = this.bellCds.map(c => Math.max(0, c - dt));

    for (const p of this.players.values()) {
      if (p.ai) {
        const brain = this.brains.get(p.id);
        if (brain) {
          stepAiHunter(p, brain, dt, {
            phase: this.phase,
            doorOpen: this.doorOpen,
            blackout: this.blackout > 0,
            frenzy: this.frenzy || this.event === 'hunter-rush',
            map: this.map,
            players: this.list,
            noises: this.noises,
            clearLine: (a, b) => clearLine(a, b, this.map.walls),
            onAction: kind => this.action(p.id, kind),
          });
        }
      }
      for (const k of ['abilityLeft', 'cooldown', 'trapCd', 'attackCd', 'rooted', 'invuln'] as const) p[k] = Math.max(0, p[k] - dt);
      p.prompt = ''; p.progress = 0;
      const pressed = p.usePressed; p.usePressed = false;
      if (p.status === 'captured') {
        p.captureLeft -= dt;
        if (p.captureLeft <= 0) p.status = 'out';
        continue;
      }
      if (p.status === 'out' || p.status === 'escaped') continue;
      p.yaw = p.input.yaw;
      if (p.status === 'hidden') {
        p.stamina = Math.min(100, p.stamina + 15 * dt);
        p.prompt = 'Leave hiding place';
        if (pressed) { p.status = 'active'; p.spot = -1; }
        continue;
      }
      const hunter = p.role === 'hunter';
      const frozen = (hunter && this.phase === 'prep') || p.rooted > 0;
      const moving = !frozen && Math.hypot(p.input.mx, p.input.mz) > 0.1;
      const crouching = !hunter && this.map.mode !== 'survival' && p.input.crouch && p.status === 'active' && !frozen;
      const adrenaline = p.char === 'runner' && !hunter && p.abilityLeft > 0;
      const sprinting = moving && !crouching && p.input.sprint && (adrenaline || !p.tired);
      const drain = hunter ? 24 : 15;
      const regen = hunter ? 12 : 18;
      if (sprinting && !adrenaline) p.stamina -= drain * dt; else if (!sprinting) p.stamina += regen * dt;
      if (!sprinting && !hunter && this.event === 'second-wind') p.stamina += regen * dt;
      p.stamina = Math.max(0, Math.min(100, p.stamina));
      if (p.stamina === 0) p.tired = true;
      if (p.stamina > 30) p.tired = false;
      const rescueHaste = !hunter && p.invuln > CFG.rescueInvuln - 1.5 ? CFG.rescueHaste : 0;
      const walkSpd = p.ai ? 3.3 : hunter ? CFG.hunterWalk : CFG.walk;
      const sprintSpd = p.ai ? 4.9 : hunter ? CFG.hunterSprint : CFG.sprint;
      const speed = frozen ? 0 : crouching ? CFG.crouch : sprinting
        ? sprintSpd + (adrenaline ? 1 : 0) + rescueHaste
        : walkSpd + rescueHaste;
      const boost = hunter && (this.frenzy || this.event === 'hunter-rush') ? CFG.frenzyBoost : 0;
      step(p, p.input.mx, p.input.mz, frozen ? 0 : speed + boost, dt, this.doorOpen, this.map, this.phase === 'prep');
      if (hunter && p.x < -27.5) p.x = -27.5; // Keep hunter inside the estate; outside yard is survivor safe zone
      if (pulse && sprinting) this.noise(p);
      if (this.map.mode === 'survival') {
        if (this.phase === 'playing') this.tickSurvival(p, dt);
        if (p.health <= 0) continue;
        this.survivalUse(p, dt, moving, pressed);
      } else if (hunter) this.hunterUse(p, pressed); else this.survivorUse(p, pressed, dt, moving);
    }
    this.checkEnd();
  }

  private survivorUse(p: Player, pressed: boolean, dt: number, moving: boolean) {
    const trap = this.traps.findIndex(t => dist(t, p) < 0.8 && Math.abs(p.y - (t.y ?? 0)) < 0.4);
    if (trap >= 0) {
      this.traps.splice(trap, 1);
      if (p.item === 'shield') {
        p.item = '';
        p.invuln = 2;
      } else {
        p.rooted = 3;
        this.say(p, 'trap');
        this.noises.push({ x: p.x, z: p.z, t: 4 });
      }
    }
    // Escape either via the East Exit OR by returning outside the house (x < -29.2) once 100% work is done
    if (this.doorOpen && (p.x > 30.6 || p.x < -29.2)) { p.status = 'escaped'; this.say(p, 'escape'); return; }

    // Auto-catch keys, evidence & protective materials when walking close
    const autoKey = this.keys.find(k => !k.taken && dist(k, p) < 1.15);
    if (autoKey) { autoKey.taken = true; this.keyCount++; this.say(p, 'key'); this.checkDoor(); }
    if (!this.evidence && this.near(this.map.evidence, p, 1.35)) {
      this.evidence = true; p.repaired++; this.checkDoor();
    }
    if (!p.item) {
      const autoItem = this.items.find(it => !it.taken && dist(it, p) < 1.15);
      if (autoItem) { autoItem.taken = true; p.item = autoItem.kind; }
    }
    const material = this.materials.find(it => !it.taken && dist(it, p) < 1.15);
    if (material) {
      material.taken = true;
      p.materials[material.kind]++;
    }

    const mate = this.list.find(o => o.status === 'captured' && o !== p && this.near(o, p, 1.6));
    if (mate) {
      p.prompt = `Hold to rescue ${mate.name}`;
      if (p.input.use && !moving) {
        mate.rescue += dt * (p.char === 'medic' && p.abilityLeft > 0 ? 2 : 1);
        p.progress = mate.rescue / CFG.rescue;
        if (mate.rescue >= CFG.rescue) {
          mate.status = 'active'; mate.rescue = 0; mate.captureLeft = 0; mate.invuln = CFG.rescueInvuln;
          p.rescued++; this.say(p, 'rescue'); this.say(mate, 'thanks');
        }
      }
      return;
    }
    const key = this.keys.find(k => !k.taken && this.near(k, p, 1.6));
    if (key) {
      p.prompt = 'Take key';
      if (pressed) { key.taken = true; this.keyCount++; this.say(p, 'key'); this.checkDoor(); }
      return;
    }
    const matItem = !p.item ? this.items.find(it => !it.taken && this.near(it, p, 1.6)) : undefined;
    if (matItem) {
      p.prompt = matItem.kind === 'stick' ? 'Grab Wooden Stick (Defense)' : 'Grab Shield Charm (Defense)';
      if (pressed) { matItem.taken = true; p.item = matItem.kind; }
      return;
    }
    const bi = this.map.bells.findIndex((b, i) => (this.bellCds[i] ?? 0) <= 0 && this.near(b, p, 1.7));
    if (bi >= 0) {
      p.prompt = 'Ring bell (distract hunter)';
      if (pressed) {
        this.bellCds[bi] = 10;
        this.bellRing = 1.5;
        const b = this.map.bells[bi];
        this.noises.push({ x: b.x, z: b.z, t: 6 });
      }
      return;
    }
    const g = this.map.generators.findIndex((s, i) => this.gens[i] < 1 && this.near(s, p, 1.8));
    if (g >= 0) {
      p.prompt = 'Hold to repair';
      p.progress = this.gens[g];
      if (p.input.use && !moving) {
        this.gens[g] = Math.min(1, this.gens[g] + (dt / CFG.repair) * (p.char === 'mechanic' && p.abilityLeft > 0 ? 2 : 1));
        if (this.noises.length < 30 && Math.random() < dt * 0.5) this.noise(p);
        if (this.gens[g] >= 1) { p.repaired++; this.say(p, 'gen'); this.checkDoor(); }
      }
      return;
    }
    if (this.fuse < 1 && this.near(this.map.fuseBox, p, 1.8)) {
      p.prompt = 'Hold to unlock Fuse Box';
      p.progress = this.fuse;
      if (p.input.use && !moving) {
        this.fuse = Math.min(1, this.fuse + (dt / 6) * (p.char === 'mechanic' && p.abilityLeft > 0 ? 1.5 : 1));
        if (this.fuse >= 1) { p.repaired++; this.checkDoor(); }
      }
      return;
    }
    if (this.totem < 1 && this.near(this.map.totem, p, 1.8)) {
      p.prompt = 'Hold to destroy Hunter Totem';
      p.progress = this.totem;
      if (p.input.use && !moving) {
        this.totem = Math.min(1, this.totem + dt / 6);
        if (this.totem >= 1) { p.repaired++; this.checkDoor(); }
      }
      return;
    }
    if (!this.evidence && this.near(this.map.evidence, p, 1.6)) {
      p.prompt = 'Grab Secret Evidence';
      if (pressed) { this.evidence = true; p.repaired++; this.checkDoor(); }
      return;
    }
    if (this.near(this.map.workshop.station, p, 2.8)) {
      p.prompt = 'Use Salvage Workbench';
      return;
    }
    const spot = p.rooted > 0 ? -1 : this.map.hideSpots.findIndex(s => this.near(s, p, 1.4));
    if (spot >= 0 && !this.list.some(o => o.status === 'hidden' && o.spot === spot)) {
      p.prompt = 'Hide';
      if (pressed) { p.status = 'hidden'; p.spot = spot; p.x = this.map.hideSpots[spot].x; p.z = this.map.hideSpots[spot].z; p.y = 0; p.vy = 0; }
    }
  }

  private tickSurvival(p: Player, dt: number) {
    const city = this.map.city;
    const covered = !!city && (
      city.coveredPlaces.some(place => this.near(p, place, place.radius))
      || this.structures.some(s => s.built && s.kind === 'shelter' && this.near(p, s, 3))
    );
    const raining = !!city && this.cityRain;
    const flooded = raining && !covered && city!.floodZones.some(zone => dist(p, zone) < zone.radius)
      && !this.structures.some(s => s.built && s.kind === 'shelter' && this.near(p, s, 5));
    const hungerRate = this.map.voxelSandbox ? 100 / VOXEL_DAY_SECONDS : raining && !covered ? 0.4 : 0.25;
    p.hunger = Math.max(0, p.hunger - dt * hungerRate);
    if (flooded) p.health = Math.max(0, p.health - dt * 1.2);
    if (p.hunger <= 0) p.health = Math.max(0, p.health - dt * 4);
    else if (this.structures.some(s => s.built && s.kind === 'shelter' && this.near(p, s, 3)))
      p.health = Math.min(100, p.health + dt * 1.5);
    if (p.health <= 0) p.status = 'out';
  }

  private survivalUse(p: Player, dt: number, moving: boolean, pressed: boolean) {
    const enemy = this.enemies.find(candidate => candidate.alive && this.near(candidate, p, 2.4));
    if (enemy) {
      p.prompt = p.spear ? 'Strike bandit with spear' : p.hatchet ? 'Strike bandit with hatchet' : 'Strike bandit (craft a spear for more damage)';
      if (pressed && p.attackCd <= 0) {
        p.attackCd = 0.55;
        enemy.health = Math.max(0, enemy.health - (p.spear ? 35 : p.hatchet ? 22 : 12));
        if (enemy.health <= 0) {
          enemy.alive = false;
          p.survivalInventory.wood += 2;
          p.survivalInventory.hide++;
          this.progressSurvivalObjective('hunt');
          p.prompt = 'Bandit defeated · +2 wood, +1 hide';
          this.shout(enemy, 'defeated');
        } else {
          p.prompt = `Bandit hit · ${enemy.health} HP remaining`;
          if (enemy.barkCooldown <= 0) this.shout(enemy, 'hurt');
        }
      }
      return;
    }
    const city = this.map.city;
    if (city && this.near(city.market, p, 2.4)) {
      p.prompt = 'Bazaar: trade berries/hide or buy dal bhat · E';
      if (pressed) {
        if (p.survivalInventory.berries > 0) {
          p.survivalInventory.berries--;
          p.cityCoins += 2;
          p.prompt = 'Sold berries · +2 rupees';
        } else if (p.survivalInventory.hide > 0) {
          p.survivalInventory.hide--;
          p.cityCoins += 4;
          p.prompt = 'Sold hide · +4 rupees';
        } else if (p.cityCoins >= 3) {
          p.cityCoins -= 3;
          p.hunger = Math.min(100, p.hunger + 55);
          p.prompt = 'Bought dal bhat · hunger restored';
        } else {
          p.prompt = 'Market needs berries or hide to trade; dal bhat costs 3 rupees';
        }
      }
      return;
    }
    if (city && this.near(city.communityBoard, p, 2.4)) {
      const resource = CITY_QUESTS[this.cityQuestIndex % CITY_QUESTS.length];
      p.prompt = `Community request: donate ${resource} (${this.cityQuestProgress}/3) · E`;
      if (pressed && p.survivalInventory[resource] > 0) {
        p.survivalInventory[resource]--;
        this.cityQuestProgress++;
        if (!this.festivalComplete && this.festivalTime > 0) {
          this.festivalProgress++;
          if (this.festivalProgress >= 6) {
            this.festivalComplete = true;
            this.cityReputation++;
            for (const player of this.list.filter(player => player.role === 'survivor')) player.cityCoins += 5;
            p.prompt = 'Festival preparations complete · team earned 5 rupees!';
          }
        }
        if (this.cityQuestProgress >= 3) {
          this.cityQuestProgress = 0;
          this.cityQuestIndex = (this.cityQuestIndex + 1) % CITY_QUESTS.length;
          this.cityReputation++;
          p.cityCoins += 5;
          if (!p.prompt.startsWith('Festival preparations')) p.prompt = 'Neighborhood request complete · +1 reputation, +5 rupees';
        }
      } else if (pressed) {
        p.prompt = `Bring ${resource} to the community board`;
      }
      return;
    }
    const resource = this.survivalResources.find(r => !r.taken && this.near(r, p, 1.8));
    if (resource) {
      resource.taken = true;
      const bonus = p.char === 'forager' && p.abilityLeft > 0 ? 1 : 0;
      p.survivalInventory[resource.kind] += resource.amount + (resource.kind === 'wood' && p.hatchet ? 1 : 0) + bonus;
      if (bonus) p.abilityLeft = 0;
      this.progressSurvivalObjective('gather', resource.amount);
      p.prompt = `Collected ${resource.amount} ${resource.kind}`;
      return;
    }
    const animal = this.wildlife.find(a => a.alive && this.near(a, p, 2));
    if (animal) {
      p.prompt = `Hold to hunt ${animal.kind}`;
      if (p.input.use && !moving) {
        p.huntProgress += dt;
        const huntTime = (p.spear ? 2.2 : 4.5) * (p.char === 'tracker' && p.abilityLeft > 0 ? 0.5 : 1);
        p.progress = Math.min(1, p.huntProgress / huntTime);
        if (p.progress >= 1) {
          animal.alive = false;
          p.survivalInventory.meat += p.spear ? 2 : 1;
          p.survivalInventory.hide++;
          this.progressSurvivalObjective('hunt');
          p.huntProgress = 0;
          p.prompt = `${animal.kind} hunted · meat and hide collected`;
        }
      } else {
        p.huntProgress = Math.max(0, p.huntProgress - dt * 0.5);
      }
      return;
    }
    p.huntProgress = 0;
    const site = this.structures.find(s => !s.built && this.near(s, p, 2.2));
    if (site) p.prompt = `Build ${site.kind}`;
  }

  private hunterUse(p: Player, pressed: boolean) {
    if (this.phase !== 'playing') return;
    const seen = this.list.find(o =>
      o.role === 'survivor' && o.status === 'active'
      && Math.abs(p.y - o.y) < 2.4 && dist(p, o) <= 11.5
      && clearLine(p, o, this.map.walls),
    );
    if (seen) {
      const pair = `${p.id}:${seen.id}`;
      if (!this.spotCooldowns.has(pair)) {
        this.spotCooldowns.set(pair, 8);
        this.spotted = { hunterId: p.id, targetId: seen.id, targetName: seen.name, seq: ++this.spotSeq };
      }
    }
    const target = this.list.find(o => o.role === 'survivor' && o.status === 'active' && o.invuln <= 0 && this.near(o, p, 2.0));
    const shielded = !target && this.list.some(o => o.role === 'survivor' && o.status === 'active' && o.invuln > 0 && this.near(o, p, 2.0));
    const spot = this.map.hideSpots.findIndex(s => this.near(s, p, 1.8));
    p.prompt = target ? `Kill ${target.name}` : shielded ? 'Target protected' : spot >= 0 ? 'Search hiding place' : '';
    if (!pressed || p.attackCd > 0) return;
    if (target) {
      p.attackCd = 1.4;
      this.capture(p, target);
    } else if (spot >= 0) {
      p.attackCd = 1.4;
      this.say(p, 'search');
      const found = this.list.find(o => o.status === 'hidden' && o.spot === spot);
      if (found) this.capture(p, found);
    }
  }

  private capture(hunter: Player, s: Player) {
    if (s.item === 'stick' || s.item === 'shield') {
      // Protective item blocks the hit, stuns the hunter, and lets the survivor escape!
      s.item = '';
      s.status = 'active';
      s.spot = -1;
      s.invuln = 3;
      hunter.rooted = 3;
      hunter.attackCd = 3.5;
      return;
    }
    s.captures++; hunter.caught++;
    s.spot = -1; s.vy = 0; s.rescue = 0; s.rooted = 0;
    if (s.captures >= CFG.maxHits) {
      s.status = 'out';
      s.captureLeft = 0;
    } else {
      // 2 hits = 1 life lost; 6 hits = dead (out). Grant brief hit recovery so player can run.
      s.status = 'active';
      s.captureLeft = 0;
      s.invuln = CFG.rescueInvuln;
      if (hunter.ai) hunter.attackCd = 2.6;
    }
    this.say(hunter, 'caught');
    if (s.status === 'out') this.say(s, 'help');
  }

  private checkDoor() {
    if (this.keyCount >= CFG.keysNeeded && this.gens.every(g => g >= 1) && this.fuse >= 1 && this.totem >= 1 && this.evidence && !this.doorOpen) {
      this.doorOpen = true;
      const s = this.list.find(p => p.role === 'survivor' && p.status === 'active');
      if (s) this.say(s, 'open');
    }
  }

  private checkEnd() {
    if (this.phase !== 'prep' && this.phase !== 'playing') return;
    const s = this.list.filter(p => p.role === 'survivor');
    if (this.map.mode === 'survival') {
      if (s.length > 0 && !s.some(p => p.status === 'active')) this.end('hunters');
      return;
    }
    const free = s.some(p => p.status === 'active' || p.status === 'hidden');
    const escaped = s.some(p => p.status === 'escaped');
    if (!this.list.some(p => p.role === 'hunter')) return this.end('survivors');
    if (!free) this.end(escaped ? 'survivors' : 'hunters');
  }

  private end(w: 'survivors' | 'hunters') {
    this.winner = w; this.phase = 'results'; this.time = CFG.results;
  }

  requestRematch(id: string) {
    const p = this.players.get(id);
    if (!p || this.phase !== 'results') return;
    p.rematch = true;
    const connected = this.list.filter(o => !o.ai && o.connected);
    if (connected.length > 0 && connected.every(o => o.rematch)) this.time = Math.min(this.time, 1.5);
  }

  reward(p: Player) {
    const won = (p.role === 'hunter') === (this.winner === 'hunters');
    return 20 + (won ? 50 : 0) + p.rescued * 15 + p.repaired * 15 + p.caught * 15 + (p.status === 'escaped' ? 30 : 0)
      + (this.map.mode === 'survival' ? this.survivalObjectiveCompletions * SURVIVAL_OBJECTIVE_XP : 0);
  }

  /** What one player is allowed to see. Hunters never receive hidden survivors. */
  view(id: string) {
    const me = this.players.get(id)!;
    const playing = this.phase === 'prep' || this.phase === 'playing';
    const hunter = me.role === 'hunter' && playing;
    const spectator = me.status === 'out' || me.status === 'escaped';
    const sense = hunter && me.abilityLeft > 0;
    // How close the nearest hunter is (0 to 1) + directional escape advice when danger is active.
    const hunters = this.list.filter(p => p.role === 'hunter');
    let danger = 0;
    let advice = '';
    if (playing && me.role === 'survivor' && !spectator && hunters.length > 0) {
      let nearest = hunters[0];
      let bestDist = dist(nearest, me);
      for (const h of hunters.slice(1)) {
        const d = dist(h, me);
        if (d < bestDist) { bestDist = d; nearest = h; }
      }
      danger = Math.max(0, 1 - bestDist / 12);
      if (danger >= 0.25 && me.status === 'active') {
        const ex = me.x - nearest.x, ez = me.z - nearest.z;
        const len = Math.hypot(ex, ez) || 1;
        const ux = ex / len, uz = ez / len;
        const fwd = ux * -Math.sin(me.yaw) + uz * -Math.cos(me.yaw);
        const right = ux * Math.cos(me.yaw) + uz * -Math.sin(me.yaw);
        if (fwd > 0.65) advice = 'Run straight!';
        else if (fwd < -0.65) advice = right >= 0 ? 'Turn around (right)!' : 'Turn around (left)!';
        else advice = right >= 0 ? 'Turn right!' : 'Turn left!';
      }
    }
    const workDone = Math.min(this.keyCount, CFG.keysNeeded) + this.gens.reduce((a, b) => a + Math.min(1, b), 0) + Math.min(1, this.fuse) + Math.min(1, this.totem) + (this.evidence ? 1 : 0);
    const workTotal = CFG.keysNeeded + (this.gens.length || 3) + 3;
    const workPct = Math.min(100, Math.round((workDone / workTotal) * 100));
    const survivalObjective = this.map.mode === 'survival'
      ? {
          ...this.currentSurvivalObjective(),
          progress: this.survivalObjectiveProgress,
          seconds: Math.ceil(this.survivalObjectiveTime),
          completions: this.survivalObjectiveCompletions,
          rewardXp: SURVIVAL_OBJECTIVE_XP,
        }
      : null;
    return {
      danger: Math.round(danger * 10) / 10, blackout: this.blackout > 0, frenzy: this.frenzy, bellRing: this.bellRing > 0,
      event: this.event, eventTime: Math.ceil(this.eventTime), survivalDuration: this.survivalDuration, survivalObjective,
      map: this.map.id, mode: this.map.mode ?? 'ghost', phase: this.phase, time: Math.ceil(this.time), winner: this.winner, keyCount: this.keyCount, gens: this.gens,
      fuse: this.fuse, totem: this.totem, evidence: this.evidence, open: this.doorOpen, workPct,
      me: {
        id, role: me.role, status: me.status, x: me.x, z: me.z, y: me.y, seq: me.input.seq, stamina: Math.round(me.stamina), tired: me.tired,
        cosmetics: me.cosmetics,
        attackCd: me.attackCd > 0, prompt: me.prompt, progress: me.progress, cooldown: Math.ceil(me.cooldown), ability: me.abilityLeft > 0, abilityLeft: Math.ceil(me.abilityLeft),
        trapCd: Math.ceil(me.trapCd), trapsLeft: hunter ? Math.max(0, CFG.maxTraps - this.traps.filter(t => t.owner === id).length) : 0,
        rooted: me.rooted > 0, invuln: me.invuln > 0, haste: me.role === 'survivor' && me.invuln > CFG.rescueInvuln - 1.5,
        crouching: me.input.crouch && me.role === 'survivor' && this.map.mode !== 'survival' && me.status === 'active',
        item: me.item, flares: me.flares, materials: { ...me.materials },
        workshopOpen: playing && !hunter && me.status === 'active' && this.near(me, this.map.workshop.station, 3.2),
        health: Math.ceil(me.health), hunger: Math.ceil(me.hunger), survivalInventory: { ...me.survivalInventory }, cityCoins: me.cityCoins,
        hatchet: me.hatchet, spear: me.spear,
        buildSite: this.map.mode === 'survival' && playing && me.status === 'active'
          ? this.structures.find(s => !s.built && this.near(me, s, 2.2))?.kind ?? '' : '',
        captureLeft: Math.ceil(me.captureLeft), rematch: me.rematch, advice,
        hits: me.captures, lives: Math.ceil(Math.max(0, CFG.maxHits - me.captures) / 2), solo: this.list.some(p => p.ai),
        reward: this.phase === 'results' ? this.reward(me) : 0,
      },
      players: this.list.map(p => {
        const unseen = hunter && p.status === 'hidden';
        return {
          id: p.id, name: p.name, char: p.char, hunter: p.hunter, vote: p.vote, role: p.role, ai: !!p.ai, mic: p.mic, status: unseen ? 'active' : p.status, ready: p.ready, connected: p.connected, rematch: p.rematch, cosmetics: p.cosmetics,
          pos: playing && p.id !== id && !unseen && p.status !== 'out' && p.status !== 'escaped' ? [+p.x.toFixed(2), +p.z.toFixed(2), +p.y.toFixed(2), +p.yaw.toFixed(2)] : null,
          radarPos: hunter && this.map.mode !== 'survival' && playing && p.id !== id && p.status === 'hidden'
            ? [+p.x.toFixed(2), +p.z.toFixed(2), +p.y.toFixed(2)] : null,
          rescued: p.rescued, repaired: p.repaired, caught: p.caught, hit: p.attackCd > 1,
          crouching: p.input.crouch && p.role === 'survivor' && this.map.mode !== 'survival' && p.status === 'active',
        };
      }),
      keys: hunter ? [] : this.keys.filter(k => !k.taken).map(k => [k.x, k.z]),
      items: hunter ? [] : this.items.filter(it => !it.taken).map(it => [it.x, it.z, it.kind === 'stick' ? 0 : 1]),
      materials: !playing || hunter ? [] : this.materials.filter(it => !it.taken).map(it => [it.x, it.z, it.kind === 'scrap' ? 0 : 1]),
      survivalResources: !playing || this.map.mode !== 'survival' ? [] : this.survivalResources.filter(r => !r.taken && dist(r, me) < 100)
        .map(r => [r.x, r.z, r.kind === 'wood' ? 0 : r.kind === 'stone' ? 1 : 2, r.amount]),
      wildlife: this.map.mode !== 'survival' ? [] : this.wildlife.filter(a => a.alive && dist(a, me) < 100).map(a => [a.x, a.z, a.kind === 'deer' ? 0 : 1]),
      enemies: this.map.mode !== 'survival' ? [] : this.enemies.filter(enemy => dist(enemy, me) < 100).map(enemy => ({
        id: enemy.id, x: +enemy.x.toFixed(2), z: +enemy.z.toFixed(2), y: +enemy.y.toFixed(2), yaw: enemy.yaw,
        health: enemy.health, alive: enemy.alive, bark: enemy.bark, barkSeq: enemy.barkSeq,
      })),
      buildSites: this.map.mode !== 'survival' ? [] : this.structures.map(s => [s.x, s.z, s.kind === 'campfire' ? 0 : s.kind === 'shelter' ? 1 : 2, s.built ? 1 : 0]),
      structures: this.map.mode !== 'survival' ? [] : this.structures.filter(s => s.built)
        .map(s => [s.x, s.z, s.kind === 'campfire' ? 0 : s.kind === 'shelter' ? 1 : 2]),
      city: this.map.city ? {
        rain: this.cityRain,
        weatherSeconds: Math.ceil(this.cityWeatherTime),
        questResource: CITY_QUESTS[this.cityQuestIndex % CITY_QUESTS.length],
        questProgress: this.cityQuestProgress,
        reputation: this.cityReputation,
        festivalSeconds: Math.ceil(this.festivalTime),
        festivalProgress: this.festivalProgress,
        festivalComplete: this.festivalComplete,
      } : null,
      bells: this.map.bells.map((b, i) => [b.x, b.z, (this.bellCds[i] ?? 0) > 0 ? 1 : 0]),
      flashes: this.flashes.map(f => [f.x, f.z, +(1.5 - f.t).toFixed(2)]),
      spotted: this.spotted,
      voxel: this.map.voxelSandbox ? {
        seed: this.map.worldSeed ?? 1,
        time: (this.worldClock % 600) / 600,
        edits: [...this.voxelEdits].flatMap(([key, kind]) => {
          const [x, y, z] = key.split(':').map(Number);
          return Math.abs(x - me.x) <= 48 && Math.abs(z - me.z) <= 48
            ? [[x, y, z, kind] as VoxelEdit] : [];
        }),
        inventory: { ...me.voxelInventory },
        tools: { ...me.voxelTools },
        selected: me.voxelSelected,
      } : null,
      traps: this.traps.filter(t => hunter || spectator || dist(t, me) < 3).map(t => [t.x, t.z, t.y ?? 0]),
      noises: hunter ? [
        ...this.noises.map(n => [n.x, n.z]),
        ...(sense ? this.list.filter(p => p.role === 'survivor' && p.status === 'active').map(p => [p.x, p.z]) : []),
      ] : [],
    };
  }
}
export type View = ReturnType<Game['view']>;
