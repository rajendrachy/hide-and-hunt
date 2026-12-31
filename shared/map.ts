export type Box = { x: number; z: number; w: number; d: number; h: number; low?: boolean; door?: boolean };
export type Pt = { x: number; z: number; y?: number };
export type Deck = { x: number; z: number; w: number; d: number; y: number };
export type Ramp = { x1: number; z1: number; y1: number; x2: number; z2: number; y2: number; hw: number };
export type CraftingMaterial = 'scrap' | 'cloth';
export type MaterialSpawn = Pt & { kind: CraftingMaterial };
export type SurvivalResourceKind = 'wood' | 'stone' | 'berries';
export type SurvivalResourceSpawn = Pt & { kind: SurvivalResourceKind; amount: number };
export type WildlifeKind = 'deer' | 'boar';
export type WildlifeSpawn = Pt & { kind: WildlifeKind };
export type EnemySpawn = Pt & { kind: 'bandit' };
export type StructureKind = 'campfire' | 'shelter' | 'garden';
export type BuildSite = Pt & { kind: StructureKind };
export type SurvivalDef = { spawn: Pt; resources: SurvivalResourceSpawn[]; animals: WildlifeSpawn[]; enemies: EnemySpawn[]; buildSites: BuildSite[] };
export type CityDistrict = { name: string; x: number; z: number; radius: number };
export type CityLandmark = { name: string; x: number; z: number; kind: 'temple' | 'stupa' | 'market' | 'heritage' };
export type MapBounds = { minX: number; maxX: number; minZ: number; maxZ: number };
export type CityDef = {
  districts: CityDistrict[];
  landmarks: CityLandmark[];
  roads: Box[];
  traffic: (Pt & { yaw: number; kind: 'bus' | 'scooter' | 'rickshaw' })[];
  market: Pt;
  communityBoard: Pt;
  floodZones: (Pt & { radius: number })[];
  coveredPlaces: (Pt & { radius: number })[];
};
export type GameMode = 'ghost' | 'survival';
export type MapId = 'mansion' | 'school' | 'forest' | 'carnival' | 'wildwood' | 'wildwood_voxel' | 'kathmandu' | 'ghodsuwa_gaun';
export type MapDef = {
  id: MapId; name: string; info: string; walls: Box[]; furniture: Box[]; decks: Deck[]; ramps: Ramp[];
  hideSpots: Pt[]; keySpawns: Pt[]; generators: Pt[]; lamps: Pt[]; bells: Pt[]; itemSpawns: Pt[];
  fuseBox: Pt; totem: Pt; evidence: Pt; workshop: { station: Pt; materials: MaterialSpawn[] };
  mode?: GameMode; survival?: SurvivalDef; city?: CityDef;
  bounds?: MapBounds; unbounded?: boolean; worldSeed?: number; voxelSandbox?: boolean;
  theme: { sky: number; floor: [string, string]; wall: [string, string]; prop: [string, string]; hide: [string, string]; light: [number, number, number] };
};
const T = 0.5;
const H = (x1: number, x2: number, z: number, h = 4): Box => ({ x: (x1 + x2) / 2, z, w: x2 - x1, d: T, h });
const V = (z1: number, z2: number, x: number, h = 4): Box => ({ x, z: (z1 + z2) / 2, w: T, d: z2 - z1, h });
const F = (x: number, z: number, w: number, d: number): Box => ({ x, z, w, d, h: 0.8, low: true });
const workshopWalls = [
  H(-35, -33, 8), H(-31, -29, 8), H(-35, -29, 16),
  V(8, 16, -35), V(8, 10, -29), V(14, 16, -29),
];
const workshopFurniture = [F(-33.8, 14.8, 1.4, 0.9), F(-30.2, 14.8, 1.4, 0.9)];
const workshop = {
  station: { x: -32, z: 12 },
  materials: [
    { x: -33.5, z: 9.6, kind: 'scrap' as const },
    { x: -30.5, z: 9.6, kind: 'scrap' as const },
    { x: -33.5, z: 10.8, kind: 'scrap' as const },
    { x: -30.5, z: 10.8, kind: 'scrap' as const },
    { x: -33.5, z: 15.4, kind: 'cloth' as const },
    { x: -30.5, z: 15.4, kind: 'cloth' as const },
  ],
};

export const BOUNDS = { minX: -36, maxX: 30, minZ: -24, maxZ: 24 };
// Every map shares the outer wall (west courtyard entrance at x=-28, east exit at x=30) and the outside planning yard.
const outer = [
  H(-28.25, 30.25, -24), H(-28.25, 30.25, 24),
  V(-24, -3, -28), V(3, 24, -28),
  V(-24, -3, 30), V(3, 24, 30),
];
export const exitDoor: Box = { x: 30, z: 0, w: T, d: 6, h: 4, door: true };
// All joining survivors spawn together outside the West Entrance Gate so they can plan as a team before entering.
export const survivorSpawns: Pt[] = [-1, 0, 1, 2, -2].flatMap(i => [{ x: -32.2, z: i * 1.1 }, { x: -30.8, z: i * 1.1 }]);
export const hunterSpawns: Pt[] = [{ x: 22, z: 0 }, { x: 24, z: 2 }];
const P = (list: number[][]): Pt[] => list.map(([x, z]) => ({ x, z }));
export const WORLD_CHUNK_SIZE = 64;

const chunkRandom = (cx: number, cz: number, seed: number, salt: number) => {
  let state = (Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263) ^ Math.imul(seed, 1442695041) ^ salt) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 13), 1274126177) + 0x6d2b79f5) >>> 0;
    return state / 0x100000000;
  };
};
const clearOfStaticSites = (x: number, z: number, map: MapDef, radius: number) =>
  ![...(map.survival?.resources ?? []), ...(map.survival?.animals ?? []), ...(map.survival?.buildSites ?? []), ...(map.survival ? [map.survival.spawn] : [])]
    .some(site => Math.hypot(x - site.x, z - site.z) < radius);
const treeCache = new Map<string, Box[]>();
function worldTreeChunk(cx: number, cz: number, map: MapDef) {
  const key = `${map.worldSeed ?? 1}:${cx}:${cz}`;
  const cached = treeCache.get(key);
  if (cached) return cached;
  const random = chunkRandom(cx, cz, map.worldSeed ?? 1, 0x51f15e);
  const trees: Box[] = [];
  for (let i = 0; i < 72; i++) {
    const x = cx * WORLD_CHUNK_SIZE + 5 + random() * (WORLD_CHUNK_SIZE - 10);
    const z = cz * WORLD_CHUNK_SIZE + 5 + random() * (WORLD_CHUNK_SIZE - 10);
    if (!clearOfStaticSites(x, z, map, 6)) continue;
    if (map.walls.some(w => x > w.x - w.w / 2 - 3 && x < w.x + w.w / 2 + 3 && z > w.z - w.d / 2 - 3 && z < w.z + w.d / 2 + 3)) continue;
    const width = 0.55 + random() * 0.25;
    trees.push({ x, z, w: width, d: width, h: 5 + random() * 5 });
  }
  treeCache.set(key, trees);
  if (treeCache.size > 256) treeCache.delete(treeCache.keys().next().value!);
  return trees;
}
export function worldTreesNear(x: number, z: number, map: MapDef, chunkRadius = 1): Box[] {
  if (!map.unbounded) return [];
  const cx = Math.floor(x / WORLD_CHUNK_SIZE), cz = Math.floor(z / WORLD_CHUNK_SIZE);
  const trees: Box[] = [];
  for (let dx = -chunkRadius; dx <= chunkRadius; dx++) for (let dz = -chunkRadius; dz <= chunkRadius; dz++)
    trees.push(...worldTreeChunk(cx + dx, cz + dz, map));
  return trees;
}
export function worldResourcesInChunk(cx: number, cz: number, map: MapDef): SurvivalResourceSpawn[] {
  const random = chunkRandom(cx, cz, map.worldSeed ?? 1, 0x2c9277b5);
  const kinds: SurvivalResourceKind[] = ['wood', 'stone', 'berries', 'wood', 'berries'];
  return kinds.map((kind, i) => {
    let x = cx * WORLD_CHUNK_SIZE + 8 + random() * (WORLD_CHUNK_SIZE - 16);
    let z = cz * WORLD_CHUNK_SIZE + 8 + random() * (WORLD_CHUNK_SIZE - 16);
    for (let tries = 0; tries < 5 && !clearOfStaticSites(x, z, map, 6); tries++) {
      x = cx * WORLD_CHUNK_SIZE + 8 + random() * (WORLD_CHUNK_SIZE - 16);
      z = cz * WORLD_CHUNK_SIZE + 8 + random() * (WORLD_CHUNK_SIZE - 16);
    }
    return { x, z, kind: kinds[i], amount: kind === 'berries' ? 2 : 1 + Math.floor(random() * 2) };
  });
}
export function worldAnimalsInChunk(cx: number, cz: number, map: MapDef): WildlifeSpawn[] {
  const random = chunkRandom(cx, cz, map.worldSeed ?? 1, 0x74e5d6a1);
  const x = cx * WORLD_CHUNK_SIZE + 12 + random() * (WORLD_CHUNK_SIZE - 24);
  const z = cz * WORLD_CHUNK_SIZE + 12 + random() * (WORLD_CHUNK_SIZE - 24);
  if (!clearOfStaticSites(x, z, map, 8)) return [];
  return [{ x, z, kind: random() > 0.65 ? 'boar' : 'deer' }];
}
export function worldEnemiesInChunk(cx: number, cz: number, map: MapDef): EnemySpawn[] {
  const random = chunkRandom(cx, cz, map.worldSeed ?? 1, 0x31a7f00d);
  if ((cx !== 0 || cz !== 0) && random() > 0.38) return [];
  let x = cx * WORLD_CHUNK_SIZE + 12 + random() * (WORLD_CHUNK_SIZE - 24);
  let z = cz * WORLD_CHUNK_SIZE + 12 + random() * (WORLD_CHUNK_SIZE - 24);
  for (let tries = 0; tries < 8 && !clearOfStaticSites(x, z, map, 18); tries++) {
    x = cx * WORLD_CHUNK_SIZE + 12 + random() * (WORLD_CHUNK_SIZE - 24);
    z = cz * WORLD_CHUNK_SIZE + 12 + random() * (WORLD_CHUNK_SIZE - 24);
  }
  if (!clearOfStaticSites(x, z, map, 18)) return [];
  return [{ x, z, kind: 'bandit' }];
}

const corners = P([
  [-26.5, -22.5], [-14, -22.5], [2, -22.5], [16, -22.5], [28.5, -22.5],
  [-26.5, 22.5], [-14, 22.5], [2, 22.5], [16, 22.5], [28.5, 22.5],
  [-26.5, -7], [28.5, 7], [-6, -7], [6, 7], [-16, 8], [16, -8],
]);
const keys = P([
  [-24, -17], [-14, -20], [-2, -19], [12, -20], [25, -18],
  [-24, 17], [-10, 20], [4, 19], [18, 20], [26, 15],
  [-20, 0], [8, -1],
]);
const gens = P([[-19, -20], [20, -11], [2, 20]]);
const lamps = P([
  [-20, -14], [0, -15], [20, -14],
  [-20, 14], [0, 15], [20, 14],
  [-18, 0], [0, 0], [18, 0], [28, 0],
]);
const bells = P([[-18, -2], [2, 2.5], [16, -15], [16, 15]]);
const itemSpawns = P([[-22, -10], [-8, 12], [8, -12], [22, 16], [-12, -12], [22, -16]]);
const fuseBox: Pt = { x: 14, z: 0, y: 6.8 };
const totem: Pt = { x: 2, z: 0, y: 13.6 };
const evidence: Pt = { x: 8, z: -6, y: 10.2 };
const multiGens: Pt[] = [
  { x: -19, z: -20, y: 0 },
  { x: 20, z: -15, y: 3.4 },
  { x: -6, z: 6, y: 10.2 },
];

// Full 5-Floor House: Ground (0) -> Floor 2 (3.4) -> Floor 3 (6.8) -> Floor 4 (10.2) -> Floor 5 (13.6)
const multiFloorDecks: Deck[] = [
  // Floor 2 (y = 3.4): huge north, south & east wings
  { x: 1, z: -15, w: 50, d: 14, y: 3.4 },
  { x: 1, z: 15, w: 50, d: 14, y: 3.4 },
  { x: 20, z: 0, w: 12, d: 16, y: 3.4 },
  // Floor 3 (y = 6.8): north, south & central bridge
  { x: 1, z: -12, w: 40, d: 12, y: 6.8 },
  { x: 1, z: 12, w: 40, d: 12, y: 6.8 },
  { x: 14, z: 0, w: 14, d: 14, y: 6.8 },
  // Floor 4 (y = 10.2): large upper gallery
  { x: 2, z: 0, w: 30, d: 28, y: 10.2 },
  // Floor 5 (y = 13.6): top penthouse / rooftop lookout
  { x: 2, z: 0, w: 18, d: 18, y: 13.6 },
];
const multiFloorRamps: Ramp[] = [
  // Stairs: Ground (0) -> Floor 2 (3.4)
  { x1: -25, z1: -15, y1: 0, x2: -19, z2: -15, y2: 3.4, hw: 2.0 },
  { x1: -25, z1: 15, y1: 0, x2: -19, z2: 15, y2: 3.4, hw: 2.0 },
  // Stairs: Floor 2 (3.4) -> Floor 3 (6.8)
  { x1: -12, z1: -13, y1: 3.4, x2: -6, z2: -13, y2: 6.8, hw: 2.0 },
  { x1: -12, z1: 13, y1: 3.4, x2: -6, z2: 13, y2: 6.8, hw: 2.0 },
  // Stairs: Floor 3 (6.8) -> Floor 4 (10.2)
  { x1: 14, z1: -10, y1: 6.8, x2: 14, z2: -5, y2: 10.2, hw: 2.0 },
  { x1: 14, z1: 10, y1: 6.8, x2: 14, z2: 5, y2: 10.2, hw: 2.0 },
  // Stairs: Floor 4 (10.2) -> Floor 5 (13.6)
  { x1: -11, z1: 0, y1: 10.2, x2: -5.5, z2: 0, y2: 13.6, hw: 1.9 },
];

const ghostMaps: Record<Exclude<MapId, 'wildwood' | 'wildwood_voxel' | 'kathmandu' | 'ghodsuwa_gaun'>, MapDef> = {
  mansion: {
    id: 'mansion', name: 'Grand 5-Floor Mansion', info: 'Huge 5-story estate with staircases & halls',
    walls: [...outer, ...workshopWalls,
      // Grand central corridor walls with wide archways
      H(-28, -20, -5), H(-15, -3, -5), H(3, 15, -5), H(21, 30, -5),
      H(-28, -20, 5), H(-15, -3, 5), H(3, 15, 5), H(21, 30, 5),
      // North & South wing room dividers
      V(-24, -17, -12), V(-11, -5, -12),
      V(-24, -17, 0), V(-11, -5, 0),
      V(-24, -17, 12), V(-11, -5, 12),
      V(5, 11, -12), V(17, 24, -12),
      V(5, 11, 0), V(17, 24, 0),
      V(5, 11, 12), V(17, 24, 12),
      // Interior grand pillars
      ...[[-8, 0], [8, 0], [-20, -14], [20, -14], [-20, 14], [20, 14]].map(([x, z]): Box => ({ x, z, w: 1.2, d: 1.2, h: 4 })),
    ],
    furniture: [...workshopFurniture,
      F(-19, -14, 4, 1.8), F(-6, -15, 4.5, 2), F(6, -15, 4.5, 2), F(20, -15, 3, 4),
      F(-19, 14, 3, 4), F(-6, 15, 4.5, 2), F(6, 15, 4.5, 2), F(20, 14, 4, 1.8),
      F(-14, 0, 1.6, 1.6), F(14, 0, 1.6, 1.6),
    ],
    hideSpots: corners, keySpawns: keys, generators: multiGens, lamps, bells, itemSpawns, fuseBox, totem, evidence, workshop,
    decks: multiFloorDecks, ramps: multiFloorRamps,
    theme: { sky: 0x0a0710, floor: ['#6b4a35', '#2b1c14'], wall: ['#6d5a70', '#54435a'], prop: ['#7a3b32', '#3a1a16'], hide: ['#4c3322', '#1d120b'], light: [1, 0.76, 0.46] },
  },
  school: {
    id: 'school', name: 'Giant Academy', info: 'Multi-wing school with classrooms & gym',
    walls: [...outer, ...workshopWalls,
      H(-28, -22, -5), H(-17, -7, -5), H(-2, 8, -5), H(13, 23, -5), H(26, 30, -5),
      H(-28, -20, 5), H(-15, -3, 5), H(3, 15, 5), H(21, 30, 5),
      V(-24, -5, -14), V(-24, -5, 0), V(-24, -5, 14),
      V(5, 14, -10), V(18, 24, -10),
      V(5, 14, 8), V(18, 24, 8),
    ],
    furniture: [...workshopFurniture, ...[-21, -7, 7, 21].flatMap(x => [
      F(x - 2, -13, 1.6, 0.8), F(x + 2, -13, 1.6, 0.8),
      F(x - 2, -17, 1.6, 0.8), F(x + 2, -17, 1.6, 0.8),
    ]), F(-18, 14, 7, 1.2), F(0, 14, 7, 1.2), F(18, 14, 7, 1.2)],
    hideSpots: corners, keySpawns: keys, generators: multiGens, lamps, bells, itemSpawns, fuseBox, totem, evidence, workshop,
    decks: multiFloorDecks, ramps: multiFloorRamps,
    theme: { sky: 0x060b0c, floor: ['#5b6660', '#353d39'], wall: ['#62756b', '#4a5a52'], prop: ['#7b6a45', '#3d3320'], hide: ['#3f5561', '#1c2a31'], light: [0.7, 0.95, 0.82] },
  },
  forest: {
    id: 'forest', name: 'Deep Forest & 4 Cabins', info: 'Huge woods with 4 multi-room houses',
    walls: [...outer, ...workshopWalls,
      // House 1 (North-West Manor Cabin)
      H(-22, -12, -19), V(-19, -11, -22), H(-22, -17, -11), V(-19, -14, -12),
      // House 2 (North-East Ranger House)
      H(8, 20, -19), V(-19, -10, 20), H(13, 20, -10), V(-19, -13, 8),
      // House 3 (South-West Old Barn)
      H(-22, -11, 19), V(10, 19, -22), H(-17, -11, 10), V(13, 19, -11),
      // House 4 (South-East Lodge)
      H(9, 21, 19), V(10, 19, 21), H(9, 15, 10), V(13, 19, 9),
      // Tall pine trees scattered across the forest
      ...[
        [-24, -4], [-20, 4], [-15, -2], [-10, -8], [-8, 8], [-4, -16], [-3, 15],
        [-2, -2], [3, -9], [4, 5], [7, -15], [12, 0], [15, 6], [19, -4],
        [24, -12], [25, 9], [-25, 15], [-25, -21], [26, -21], [26, 20],
        [-6, -21], [5, 21], [-14, 17], [14, -17],
      ].map(([x, z]): Box => ({ x, z, w: 1.0, d: 1.0, h: 5.5 })),
    ],
    furniture: [...workshopFurniture, F(-17, -15, 3.2, 1.1), F(14, -14, 3.2, 1.1), F(-16, 14, 3.2, 1.1), F(15, 14, 3.2, 1.1), F(0, 0, 1.8, 1.8)],
    hideSpots: corners, keySpawns: keys, generators: gens, lamps, bells, itemSpawns, fuseBox: { x: 25, z: -21, y: 0 }, totem: { x: 14, z: -14.5, y: 6.4 }, evidence: { x: 14, z: -14.5, y: 3.2 }, workshop,
    decks: [
      { x: 14, z: -14.5, w: 10, d: 8, y: 3.2 },
      { x: 14, z: -14.5, w: 6, d: 6, y: 6.4 },
    ],
    ramps: [
      { x1: 6, z1: -14.5, y1: 0, x2: 10.5, z2: -14.5, y2: 3.2, hw: 1.6 },
      { x1: 14, z1: -11, y1: 3.2, x2: 14, z2: -14.5, y2: 6.4, hw: 1.6 },
    ],
    theme: { sky: 0x08101c, floor: ['#3c4a30', '#232e1c'], wall: ['#4a3a2c', '#2b2119'], prop: ['#5b4a34', '#2e2418'], hide: ['#2f4a2c', '#152414'], light: [0.62, 0.76, 1] },
  },
  carnival: {
    id: 'carnival', name: 'Mega Dead Carnival', info: 'Huge neon fairground, booths & big-top',
    walls: [...outer, ...workshopWalls,
      H(-28, -20, -6), H(-14, -4, -6), H(2, 12, -6), H(18, 26, -6),
      H(-24, -14, 6), H(-8, 2, 6), H(8, 18, 6), H(22, 30, 6),
      V(-24, -15, -16), V(-24, -15, 0), V(-15, -6, 14),
      V(6, 15, -12), V(15, 24, 2), V(6, 15, 16),
      ...[[-10, -2], [-10, 2], [0, -2.5], [0, 2.5], [10, -2], [10, 2], [20, -2], [20, 2]]
        .map(([x, z]): Box => ({ x, z, w: 1.0, d: 1.0, h: 4.2 })),
    ],
    furniture: [...workshopFurniture,
      F(-21, -14, 3.5, 1.3), F(-7, -15, 4, 1.4), F(7, -15, 3.5, 1.3), F(22, -15, 1.6, 3.5),
      F(-21, 15, 1.6, 3.5), F(-7, 15, 4, 1.4), F(9, 15, 3.5, 1.3), F(22, 14, 3.2, 1.3),
      F(15, 0, 1.5, 1.5),
    ],
    hideSpots: corners, keySpawns: keys, generators: multiGens, lamps, bells, itemSpawns, fuseBox, totem, evidence, workshop,
    decks: multiFloorDecks, ramps: multiFloorRamps,
    theme: { sky: 0x110618, floor: ['#4b2848', '#241226'], wall: ['#7a2540', '#441328'], prop: ['#8a5a24', '#3d250d'], hide: ['#2e4668', '#152036'], light: [1, 0.56, 0.85] },
  },
};
const kathmanduLandmarks: CityLandmark[] = [
  { name: 'Thamel', x: -72, z: -36, kind: 'heritage' },
  { name: 'Asan Bazaar', x: -36, z: -36, kind: 'market' },
  { name: 'Kathmandu Durbar Square', x: 0, z: 0, kind: 'heritage' },
  { name: 'Swayambhunath', x: -108, z: 72, kind: 'stupa' },
  { name: 'Pashupatinath', x: 72, z: -72, kind: 'temple' },
  { name: 'Boudhanath Stupa', x: 108, z: 72, kind: 'stupa' },
  { name: 'Patan Durbar Square', x: 36, z: 108, kind: 'heritage' },
  { name: 'New Baneshwor', x: 72, z: 0, kind: 'heritage' },
];
const kathmanduBlocks: Box[] = [];
const kathmanduWalkInCenters: [number, number, number, number, 'n' | 's' | 'e' | 'w'][] = [
  [-18, -18, 12, 10, 's'],
  [18, -18, 12, 10, 's'],
  [-18, 18, 12, 10, 'n'],
  [-54, 18, 12, 10, 'n'],
  [-54, -18, 12, 10, 'e'],
  [54, -18, 12, 10, 'w'],
  [-18, -54, 12, 10, 's'],
  [18, 54, 12, 10, 'n'],
];
const kathmanduDecks: Deck[] = [];
const kathmanduRamps: Ramp[] = [];
const kathmanduIndoorProps: Box[] = [];
for (const [cx, cz, w, d, doorSide] of kathmanduWalkInCenters) {
  const x1 = cx - w / 2, x2 = cx + w / 2;
  const z1 = cz - d / 2, z2 = cz + d / 2;
  const h = 3.6;
  const doorHalf = 1.5;
  kathmanduBlocks.push(
    ...(doorSide === 'n' ? [H(x1, cx - doorHalf, z1, h), H(cx + doorHalf, x2, z1, h)] : [H(x1, x2, z1, h)]),
    ...(doorSide === 's' ? [H(x1, cx - doorHalf, z2, h), H(cx + doorHalf, x2, z2, h)] : [H(x1, x2, z2, h)]),
    ...(doorSide === 'w' ? [V(z1, cz - doorHalf, x1, h), V(cz + doorHalf, z2, x1, h)] : [V(z1, z2, x1, h)]),
    ...(doorSide === 'e' ? [V(z1, cz - doorHalf, x2, h), V(cz + doorHalf, z2, x2, h)] : [V(z1, z2, x2, h)]),
  );
  kathmanduDecks.push({ x: cx, z: cz, w: w - 0.6, d: d - 0.6, y: 3.4 });
  // Side staircase outside the east or west wall leading up to the 2nd floor
  const sx = doorSide === 'e' ? x1 - 1.3 : x2 + 1.3;
  kathmanduRamps.push({ x1: sx, z1: cz + 3.2, y1: 0, x2: sx, z2: cz - 1.8, y2: 3.4, hw: 1.5 });
  kathmanduDecks.push({ x: sx, z: cz - 2.3, w: 3.0, d: 2.2, y: 3.4 });
  kathmanduIndoorProps.push(F(cx - w * 0.25, cz - d * 0.2, 2.0, 1.0));
}
for (let x = -162; x <= 162; x += 36) for (let z = -162; z <= 162; z += 36) {
  if (kathmanduWalkInCenters.some(([wx, wz]) => wx === x && wz === z)) continue;
  const random = chunkRandom(Math.round(x / 36), Math.round(z / 36), 8848, 0x4b544d);
  const width = 25 + random() * 2.5, depth = 25 + random() * 2.5;
  const floors = 2 + Math.floor(random() * 4);
  kathmanduBlocks.push({ x, z, w: width, d: depth, h: 3 + floors * 2.5 });
}
const kathmanduRoads: Box[] = [];
for (let lane = -5; lane <= 5; lane++) {
  const offset = lane * 36;
  kathmanduRoads.push({ x: offset, z: 0, w: 8, d: 368, h: 0.04 });
  kathmanduRoads.push({ x: 0, z: offset, w: 368, d: 8, h: 0.04 });
}
const ghodsuwaLandmarks: CityLandmark[] = [
  { name: 'Ghodsuwa Chautara', x: 0, z: 0, kind: 'heritage' },
  { name: 'Gaun Haat Bazaar', x: -36, z: -36, kind: 'market' },
  { name: 'Shiva Mandir', x: 42, z: -36, kind: 'temple' },
  { name: 'Khet Bari', x: -48, z: 42, kind: 'heritage' },
  { name: 'Nadi Kinara', x: 54, z: 48, kind: 'heritage' },
];
const ghodsuwaHouseCenters: [number, number, number, number, 'n' | 's' | 'e' | 'w', boolean][] = [
  [-22, -16, 10, 8, 's', true],
  [-52, -20, 10, 8, 'e', true],
  [-20, -48, 10, 8, 'e', false],
  [22, -18, 10, 8, 's', true],
  [54, -18, 10, 8, 'w', true],
  [-22, 22, 10, 8, 'n', true],
  [-54, 24, 10, 8, 'n', false],
  [22, 22, 10, 8, 'n', true],
  [54, 24, 10, 8, 'w', false],
  [-84, -22, 10, 8, 'e', false],
  [-84, 22, 10, 8, 'e', false],
  [84, -22, 10, 8, 'w', false],
  [84, 22, 10, 8, 'w', false],
  [-22, -84, 10, 8, 's', false],
  [22, -84, 10, 8, 's', false],
];
const ghodsuwaCottages: Box[] = [];
const ghodsuwaIndoorProps: Box[] = [];
const ghodsuwaDecks: Deck[] = [];
const ghodsuwaRamps: Ramp[] = [];
const ghodsuwaCovered: { x: number; z: number; radius: number }[] = [
  { x: 0, z: 0, radius: 9 },
  { x: -36, z: -36, radius: 11 },
  { x: 42, z: -36, radius: 8 },
];
for (const [cx, cz, w, d, doorSide, twoStory] of ghodsuwaHouseCenters) {
  const x1 = cx - w / 2, x2 = cx + w / 2;
  const z1 = cz - d / 2, z2 = cz + d / 2;
  const h = 3.5;
  const doorHalf = 1.4;
  // North wall (z = z1)
  if (doorSide === 'n') {
    ghodsuwaCottages.push(H(x1, cx - doorHalf, z1, h), H(cx + doorHalf, x2, z1, h));
  } else {
    ghodsuwaCottages.push(H(x1, x2, z1, h));
  }
  // South wall (z = z2)
  if (doorSide === 's') {
    ghodsuwaCottages.push(H(x1, cx - doorHalf, z2, h), H(cx + doorHalf, x2, z2, h));
  } else {
    ghodsuwaCottages.push(H(x1, x2, z2, h));
  }
  // West wall (x = x1)
  if (doorSide === 'w') {
    ghodsuwaCottages.push(V(z1, cz - doorHalf, x1, h), V(cz + doorHalf, z2, x1, h));
  } else {
    ghodsuwaCottages.push(V(z1, z2, x1, h));
  }
  // East wall (x = x2)
  if (doorSide === 'e') {
    ghodsuwaCottages.push(V(z1, cz - doorHalf, x2, h), V(cz + doorHalf, z2, x2, h));
  } else {
    ghodsuwaCottages.push(V(z1, z2, x2, h));
  }
  // Simple rural bed/table inside a corner of each house
  ghodsuwaIndoorProps.push(F(cx - w * 0.25, cz - d * 0.2, 2.0, 1.0));
  ghodsuwaCovered.push({ x: cx, z: cz, radius: Math.max(w, d) * 0.55 });
  if (twoStory) {
    ghodsuwaDecks.push({ x: cx, z: cz, w: w - 0.5, d: d - 0.5, y: 3.4 });
    // Side staircase outside the house climbing to the 2nd floor
    const sx = doorSide === 'e' ? x1 - 1.3 : x2 + 1.3;
    ghodsuwaRamps.push({ x1: sx, z1: cz + 2.8, y1: 0, x2: sx, z2: cz - 1.8, y2: 3.4, hw: 1.5 });
    ghodsuwaDecks.push({ x: sx, z: cz - 2.2, w: 3.0, d: 2.0, y: 3.4 });
  }
}
const ghodsuwaRoads: Box[] = [
  { x: 0, z: 0, w: 4.5, d: 240, h: 0.03 },
  { x: 0, z: 0, w: 240, d: 4.5, h: 0.03 },
  { x: -36, z: -18, w: 4, d: 86, h: 0.03 },
  { x: 42, z: -18, w: 4, d: 86, h: 0.03 },
  { x: 0, z: -36, w: 112, d: 4, h: 0.03 },
  { x: 0, z: 42, w: 116, d: 4, h: 0.03 },
  { x: 54, z: 42, w: 4.5, d: 34, h: 0.03 },
  { x: -96, z: 0, w: 4.5, d: 170, h: 0.03 },
  { x: 0, z: -72, w: 210, d: 4.5, h: 0.03 },
];
const wildwoodSurvival: SurvivalDef = {
  spawn: { x: 0, z: 10 },
  enemies: [],
  resources: [
    { x: -24, z: 3, kind: 'wood', amount: 3 },
    { x: -8, z: -11, kind: 'wood', amount: 2 },
    { x: 16, z: 3, kind: 'wood', amount: 3 },
    { x: 23, z: -15, kind: 'wood', amount: 2 },
    { x: 10, z: -20, kind: 'stone', amount: 2 },
    { x: -15, z: 20, kind: 'stone', amount: 2 },
    { x: 22, z: 10, kind: 'stone', amount: 2 },
    { x: -8, z: 6, kind: 'berries', amount: 2 },
    { x: 8, z: -8, kind: 'berries', amount: 2 },
    { x: 25, z: 18, kind: 'berries', amount: 2 },
  ],
  animals: [
    { x: -12, z: 2, kind: 'deer' },
    { x: 16, z: -4, kind: 'boar' },
    { x: 12, z: 17, kind: 'deer' },
  ],
  buildSites: [
    { x: 0, z: 13, kind: 'campfire' },
    { x: 5, z: 12, kind: 'shelter' },
    { x: -5, z: 12, kind: 'garden' },
  ],
};
const makeWildwood = (id: 'wildwood' | 'wildwood_voxel'): MapDef => {
  const voxelSandbox = id === 'wildwood_voxel';
  return {
    ...ghostMaps.forest,
    id,
    name: voxelSandbox ? 'Minecraft Survival' : 'Wildwood Survival',
    info: voxelSandbox
      ? 'A seeded, endless voxel wilderness. Mine, craft and build in Minecraft Survival.'
      : 'An endless, procedurally generated forest with distant cabins, wildlife, resources and a shared camp.',
    mode: 'survival',
    walls: voxelSandbox ? [] : ghostMaps.forest.walls.filter(wall => !outer.includes(wall) && !workshopWalls.includes(wall) && wall.h <= 4),
    furniture: voxelSandbox ? [] : ghostMaps.forest.furniture.filter(item => !workshopFurniture.includes(item)),
    hideSpots: [],
    keySpawns: [],
    generators: [],
    bells: [],
    itemSpawns: [],
    fuseBox: { x: 25, z: -21 },
    totem: { x: 14, z: -14.5 },
    evidence: { x: 14, z: -14.5 },
    workshop: { station: voxelSandbox ? { x: 6, z: 10 } : { x: 0, z: 9 }, materials: [] },
    unbounded: true,
    worldSeed: 8848,
    voxelSandbox,
    decks: voxelSandbox ? [] : [
      ...ghostMaps.forest.decks,
      { x: -17, z: -15, w: 10, d: 8, y: 3.2 },
      { x: -16.5, z: 14.5, w: 11, d: 9, y: 3.2 },
    ],
    ramps: voxelSandbox ? [] : [
      ...ghostMaps.forest.ramps,
      { x1: -9.5, z1: -15, y1: 0, x2: -13, z2: -15, y2: 3.2, hw: 1.6 },
      { x1: -8.5, z1: 14.5, y1: 0, x2: -12, z2: 14.5, y2: 3.2, hw: 1.6 },
    ],
    survival: voxelSandbox
      ? { ...wildwoodSurvival, resources: wildwoodSurvival.resources.filter(resource => resource.kind === 'berries'), animals: [], enemies: [], buildSites: [] }
      : wildwoodSurvival,
    theme: { sky: 0x91b6c5, floor: ['#526246', '#293d29'], wall: ['#644a36', '#382a20'], prop: ['#72593b', '#3e3322'], hide: ['#2f4a2c', '#152414'], light: [0.92, 1, 0.78] },
  };
};
export const MAPS: Record<MapId, MapDef> = {
  ...ghostMaps,
  kathmandu: {
    id: 'kathmandu',
    name: 'Kathmandu · Valley City',
    info: 'A broad, stylized Kathmandu-inspired city with dense streets, local markets, temples and valley neighborhoods.',
    mode: 'survival',
    bounds: { minX: -184, maxX: 184, minZ: -184, maxZ: 184 },
    walls: kathmanduBlocks,
    furniture: [
      ...kathmanduIndoorProps,
      ...[-43, -39, -33, -29].flatMap(x => [F(x, -42, 1.4, 1.1), F(x, -30, 1.4, 1.1)]),
      ...[-44, -38, -32, -26].map(z => F(-42, z, 1.2, 1.4)),
      F(-4, -8, 2.5, 1), F(4, 8, 2.5, 1), F(7, 2, 1, 2.5),
      F(-75, -34, 3, 1.1), F(-69, -34, 3, 1.1), F(-72, -40, 3, 1.1),
    ],
    hideSpots: [], keySpawns: [], generators: [], lamps: P([[-72, -40], [-36, -36], [0, 0], [72, -72], [-108, 72], [108, 72], [36, 108], [72, 0]]),
    bells: [], itemSpawns: [], fuseBox: { x: 25, z: -21 }, totem: { x: 14, z: -14.5 }, evidence: { x: 14, z: -14.5 },
    workshop: { station: { x: 0, z: 9 }, materials: [] },
    decks: kathmanduDecks, ramps: kathmanduRamps,
    city: {
      districts: [
        { name: 'Thamel', x: -72, z: -36, radius: 26 },
        { name: 'Asan Bazaar', x: -36, z: -36, radius: 26 },
        { name: 'Durbar Square', x: 0, z: 0, radius: 26 },
        { name: 'Swayambhu', x: -108, z: 72, radius: 26 },
        { name: 'Pashupatinath', x: 72, z: -72, radius: 26 },
        { name: 'Boudhanath', x: 108, z: 72, radius: 26 },
        { name: 'Patan', x: 36, z: 108, radius: 26 },
        { name: 'New Baneshwor', x: 72, z: 0, radius: 26 },
      ],
      landmarks: kathmanduLandmarks,
      roads: kathmanduRoads,
      traffic: [
        { x: -120, z: 0, yaw: Math.PI / 2, kind: 'bus' }, { x: 80, z: 0, yaw: -Math.PI / 2, kind: 'bus' },
        { x: 0, z: -72, yaw: 0, kind: 'scooter' }, { x: 0, z: 108, yaw: Math.PI, kind: 'scooter' },
        { x: -72, z: 36, yaw: Math.PI / 2, kind: 'scooter' },
        { x: 108, z: 0, yaw: -Math.PI / 2, kind: 'rickshaw' }, { x: -36, z: 72, yaw: Math.PI / 2, kind: 'rickshaw' },
      ],
      market: { x: -36, z: -36 },
      communityBoard: { x: 0, z: 0 },
      floodZones: [{ x: 0, z: 18, radius: 10 }, { x: 108, z: -108, radius: 14 }],
      coveredPlaces: [{ x: -36, z: -36, radius: 12 }, { x: 0, z: 0, radius: 9 }, { x: -108, z: 72, radius: 8 }],
    },
    survival: {
      spawn: { x: 0, z: 9 },
      enemies: [
        { x: -108, z: 0, kind: 'bandit' },
        { x: 108, z: 0, kind: 'bandit' },
        { x: 0, z: -108, kind: 'bandit' },
      ],
      resources: [
        { x: -72, z: -27, kind: 'wood', amount: 2 }, { x: -108, z: 81, kind: 'wood', amount: 2 },
        { x: 108, z: 81, kind: 'wood', amount: 2 }, { x: 72, z: -90, kind: 'wood', amount: 2 },
        { x: -36, z: 72, kind: 'stone', amount: 2 }, { x: 108, z: -36, kind: 'stone', amount: 2 },
        { x: 36, z: 108, kind: 'stone', amount: 2 }, { x: -144, z: 108, kind: 'stone', amount: 2 },
        { x: -36, z: -27, kind: 'berries', amount: 2 }, { x: 0, z: 36, kind: 'berries', amount: 2 },
        { x: -108, z: 108, kind: 'berries', amount: 3 }, { x: 72, z: 36, kind: 'berries', amount: 2 },
      ],
      animals: [{ x: -144, z: 72, kind: 'deer' }, { x: 144, z: 108, kind: 'deer' }],
      buildSites: [
        { x: -5, z: 9, kind: 'campfire' },
        { x: 0, z: 14, kind: 'shelter' },
        { x: 5, z: 9, kind: 'garden' },
      ],
    },
    theme: { sky: 0x91b4ca, floor: ['#817e73', '#4b4b45'], wall: ['#ab654b', '#694633'], prop: ['#aa8154', '#654a32'], hide: ['#4d3929', '#241b15'], light: [1, 0.96, 0.84] },
  },
  ghodsuwa_gaun: {
    id: 'ghodsuwa_gaun',
    name: 'Ghodsuwa Gaun',
    info: 'A rural village with grassy fields, simple village trails, walk-in mud cottages, haat bazaar and chautara.',
    mode: 'survival',
    bounds: { minX: -140, maxX: 140, minZ: -140, maxZ: 140 },
    walls: ghodsuwaCottages,
    furniture: [
      ...ghodsuwaIndoorProps,
      F(-36, -32, 2.2, 1.0), F(-32, -36, 1.0, 2.2),
      F(-4, -3, 2.6, 1.0), F(4, 3, 2.6, 1.0),
      F(42, -31, 2.4, 1.2), F(-46, 42, 3.0, 1.2),
    ],
    hideSpots: [], keySpawns: [], generators: [],
    lamps: P([[0, 0], [-36, -36], [42, -36], [-48, 42], [54, 48], [-88, 0], [88, 0]]),
    bells: [], itemSpawns: [], fuseBox: { x: 25, z: -21 }, totem: { x: 14, z: -14.5 }, evidence: { x: 14, z: -14.5 },
    workshop: { station: { x: 0, z: 9 }, materials: [] },
    decks: ghodsuwaDecks, ramps: ghodsuwaRamps,
    city: {
      districts: [
        { name: 'Chautara Chowk', x: 0, z: 0, radius: 24 },
        { name: 'Haat Bazaar', x: -36, z: -36, radius: 24 },
        { name: 'Shiva Mandir', x: 42, z: -36, radius: 24 },
        { name: 'Khet Bari', x: -48, z: 42, radius: 28 },
        { name: 'Nadi Kinara', x: 54, z: 48, radius: 26 },
        { name: 'Jungle Edge', x: -96, z: -72, radius: 28 },
      ],
      landmarks: ghodsuwaLandmarks,
      roads: ghodsuwaRoads,
      traffic: [],
      market: { x: -36, z: -36 },
      communityBoard: { x: 0, z: 0 },
      floodZones: [{ x: 54, z: 48, radius: 14 }, { x: -48, z: 42, radius: 10 }],
      coveredPlaces: ghodsuwaCovered,
    },
    survival: {
      spawn: { x: 0, z: 9 },
      enemies: [
        { x: -102, z: -76, kind: 'bandit' },
        { x: 106, z: -80, kind: 'bandit' },
      ],
      resources: [
        { x: -21, z: -15, kind: 'wood', amount: 3 }, { x: 23, z: -17, kind: 'wood', amount: 3 },
        { x: -21, z: 23, kind: 'berries', amount: 3 }, { x: 23, z: 23, kind: 'stone', amount: 2 },
        { x: -51, z: -19, kind: 'wood', amount: 3 }, { x: 55, z: -17, kind: 'wood', amount: 3 },
        { x: -14, z: 32, kind: 'stone', amount: 2 }, { x: 56, z: 44, kind: 'stone', amount: 3 },
        { x: -72, z: 62, kind: 'stone', amount: 2 }, { x: 82, z: -56, kind: 'stone', amount: 2 },
        { x: -34, z: -26, kind: 'berries', amount: 3 }, { x: -46, z: 48, kind: 'berries', amount: 3 },
        { x: 14, z: 22, kind: 'berries', amount: 2 }, { x: 46, z: -28, kind: 'berries', amount: 2 },
      ],
      animals: [
        { x: -32, z: 26, kind: 'deer' },
        { x: 38, z: 20, kind: 'deer' },
        { x: -78, z: 40, kind: 'boar' },
        { x: 80, z: -36, kind: 'boar' },
      ],
      buildSites: [
        { x: -5, z: 9, kind: 'campfire' },
        { x: 0, z: 14, kind: 'shelter' },
        { x: 5, z: 9, kind: 'garden' },
      ],
    },
    theme: { sky: 0x8fc0d6, floor: ['#6a7b47', '#43542d'], wall: ['#b87d52', '#754c2e'], prop: ['#9e7648', '#5e4326'], hide: ['#3d4f28', '#1f2b14'], light: [1, 0.96, 0.82] },
  },
  wildwood: makeWildwood('wildwood'),
  wildwood_voxel: makeWildwood('wildwood_voxel'),
};
export const MAP_IDS = Object.keys(MAPS) as MapId[];
