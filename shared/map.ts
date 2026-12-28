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
export type StructureKind = 'campfire' | 'shelter' | 'garden';
export type BuildSite = Pt & { kind: StructureKind };
export type SurvivalDef = { spawn: Pt; resources: SurvivalResourceSpawn[]; animals: WildlifeSpawn[]; buildSites: BuildSite[] };
export type GameMode = 'ghost' | 'survival';
export type MapId = 'mansion' | 'school' | 'forest' | 'carnival' | 'wildwood';
export type MapDef = {
  id: MapId; name: string; info: string; walls: Box[]; furniture: Box[]; decks: Deck[]; ramps: Ramp[];
  hideSpots: Pt[]; keySpawns: Pt[]; generators: Pt[]; lamps: Pt[]; bells: Pt[]; itemSpawns: Pt[];
  fuseBox: Pt; totem: Pt; evidence: Pt; workshop: { station: Pt; materials: MaterialSpawn[] };
  mode?: GameMode; survival?: SurvivalDef;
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

const ghostMaps: Record<Exclude<MapId, 'wildwood'>, MapDef> = {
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
export const MAPS: Record<MapId, MapDef> = {
  ...ghostMaps,
  wildwood: {
    ...ghostMaps.forest,
    id: 'wildwood',
    name: 'Wildwood Survival',
    info: 'A deep forest to forage, hunt, craft and build a camp together',
    mode: 'survival',
    walls: ghostMaps.forest.walls.filter(wall => !workshopWalls.includes(wall)),
    furniture: ghostMaps.forest.furniture.filter(item => !workshopFurniture.includes(item)),
    hideSpots: [],
    keySpawns: [],
    generators: [],
    bells: [],
    itemSpawns: [],
    fuseBox: { x: 25, z: -21 },
    totem: { x: 14, z: -14.5 },
    evidence: { x: 14, z: -14.5 },
    workshop: { station: { x: 0, z: 9 }, materials: [] },
    survival: {
      spawn: { x: 0, z: 10 },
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
    },
  },
};
export const MAP_IDS = Object.keys(MAPS) as MapId[];
