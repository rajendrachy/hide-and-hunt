export type Box = { x: number; z: number; w: number; d: number; h: number; low?: boolean; door?: boolean };
export type Pt = { x: number; z: number };
export type MapId = 'mansion' | 'school' | 'forest' | 'carnival';
export type MapDef = {
  id: MapId; name: string; info: string; walls: Box[]; furniture: Box[]; hideSpots: Pt[]; keySpawns: Pt[]; generators: Pt[]; lamps: Pt[]; bells: Pt[]; itemSpawns: Pt[];
  fuseBox: Pt; totem: Pt; evidence: Pt;
  theme: { sky: number; floor: [string, string]; wall: [string, string]; prop: [string, string]; hide: [string, string]; light: [number, number, number] };
};
const T = 0.4;
const H = (x1: number, x2: number, z: number, h = 3): Box => ({ x: (x1 + x2) / 2, z, w: x2 - x1, d: T, h });
const V = (z1: number, z2: number, x: number, h = 3): Box => ({ x, z: (z1 + z2) / 2, w: T, d: z2 - z1, h });
const F = (x: number, z: number, w: number, d: number): Box => ({ x, z, w, d, h: 0.8, low: true });

export const BOUNDS = { minX: -23, maxX: 18, minZ: -14, maxZ: 14 };
// Every map shares the outer wall (with a west courtyard entrance and east exit) and the outside survivor yard.
const outer = [
  H(-18.2, 18.2, -14), H(-18.2, 18.2, 14),
  V(-14, -2.5, -18), V(2.5, 14, -18),
  V(-14, -2, 18), V(2, 14, 18),
];
export const exitDoor: Box = { x: 18, z: 0, w: T, d: 4, h: 3, door: true };
// All joining survivors spawn together outside the West Entrance Gate so they can plan as a team before entering.
export const survivorSpawns: Pt[] = [-1, 0, 1, 2, -2].flatMap(i => [{ x: -20.8, z: i * 0.9 }, { x: -19.8, z: i * 0.9 }]);
export const hunterSpawns: Pt[] = [{ x: 13, z: 0 }, { x: 14.5, z: 1 }];
const P = (list: number[][]): Pt[] => list.map(([x, z]) => ({ x, z }));

const corners = P([[-17, -13], [-7, -13], [5, -13], [17, -13], [-17, 13], [-7, 13], [5, 13], [17, 13], [-17, -4], [17, 4], [-3, -4], [3, 4]]);
const keys = P([[-16, -9], [-9, -12], [3, -11], [15, -11], [-15, 11], [-3, 11], [9, 12], [16, 7], [-16, 0]]);
const gens = P([[-12, -12.5], [12, -5], [0, 12.5]]);
const lamps = P([[-12, -8], [0, -9], [12, -8], [-12, 8], [0, 9], [12, 8], [-10, 0], [4, 0], [17, 0]]);
const bells = P([[-11, -1.2], [2, 1.2], [10, -10]]);
const itemSpawns = P([[-15, -6], [-4, 6], [6, -7], [14, 10]]);
const fuseBox: Pt = { x: 15, z: -12.5 };
const totem: Pt = { x: 15, z: 11.5 };
const evidence: Pt = { x: 2, z: -12 };

export const MAPS: Record<MapId, MapDef> = {
  mansion: {
    id: 'mansion', name: 'Haunted Mansion', info: 'Candlelit rooms and tight doorways',
    walls: [...outer,
      H(-18, -13, -3), H(-10, -1.5, -3), H(1.5, 10, -3), H(13, 18, -3), H(-18, -13, 3), H(-10, -1.5, 3), H(1.5, 10, 3), H(13, 18, 3),
      V(-14, -10, -6), V(-7, -3, -6), V(-14, -10, 6), V(-7, -3, 6), V(3, 7, -6), V(10, 14, -6), V(3, 7, 6), V(10, 14, 6)],
    furniture: [F(-12, -8.5, 3, 1.4), F(0, -8, 4, 2), F(12, -8.5, 1.4, 3.5), F(-12, 8.5, 1.4, 3.5), F(0, 8, 4, 2), F(12, 8.5, 3, 1.4), F(-7, 0, 1.2, 1.2), F(7, 0, 1.2, 1.2)],
    hideSpots: corners, keySpawns: keys, generators: gens, lamps, bells, itemSpawns, fuseBox, totem, evidence,
    theme: { sky: 0x0a0710, floor: ['#6b4a35', '#2b1c14'], wall: ['#6d5a70', '#54435a'], prop: ['#7a3b32', '#3a1a16'], hide: ['#4c3322', '#1d120b'], light: [1, 0.76, 0.46] },
  },
  school: {
    id: 'school', name: 'Abandoned School', info: 'A long corridor and rows of desks',
    walls: [...outer,
      H(-18, -15, -3), H(-12, -6, -3), H(-3, 3, -3), H(6, 12, -3), H(15, 18, -3),
      H(-18, -13, 3), H(-10, -1.5, 3), H(1.5, 10, 3), H(13, 18, 3),
      V(-14, -3, -9), V(-14, -3, 0), V(-14, -3, 9), V(3, 8, 0), V(11, 14, 0)],
    furniture: [-13.5, -4.5, 4.5, 13.5].flatMap(x => [F(x - 1.5, -8, 1.2, 0.7), F(x + 1.5, -8, 1.2, 0.7), F(x - 1.5, -10.5, 1.2, 0.7), F(x + 1.5, -10.5, 1.2, 0.7)])
      .concat([F(-9, 8, 6, 1), F(9, 8, 6, 1)]),
    hideSpots: corners, keySpawns: keys, generators: gens, lamps, bells, itemSpawns, fuseBox, totem, evidence,
    theme: { sky: 0x060b0c, floor: ['#5b6660', '#353d39'], wall: ['#62756b', '#4a5a52'], prop: ['#7b6a45', '#3d3320'], hide: ['#3f5561', '#1c2a31'], light: [0.7, 0.95, 0.82] },
  },
  forest: {
    id: 'forest', name: 'Dark Forest', info: 'Open ground, trees and old cabins',
    walls: [...outer,
      // two ruined cabins
      H(-9, -4, -10), V(-10, -5, -9), H(-9, -6.5, -5), H(5, 10, 10), V(5, 10, 10), H(7.5, 10, 5),
      ...[[-15, -7], [-13, 6], [-10, 11], [-8, -1.5], [-5, 6], [-2, -5], [-1, 3], [1, -11], [3, 8], [5, -5], [7, 1.5], [9, -10], [11, 4], [13, -3.5], [14, -8], [15, 10], [-14, -11], [-3, 12], [12, 12], [-11, -6]]
        .map(([x, z]): Box => ({ x, z, w: 0.8, d: 0.8, h: 4.5 }))],
    furniture: [F(-12, 2.5, 3, 0.9), F(0, 0, 1.4, 1.4), F(6, 6.5, 0.9, 3), F(2, -8, 3, 0.9)],
    hideSpots: corners, keySpawns: keys, generators: gens, lamps, bells, itemSpawns, fuseBox, totem, evidence,
    theme: { sky: 0x08101c, floor: ['#3c4a30', '#232e1c'], wall: ['#4a3a2c', '#2b2119'], prop: ['#5b4a34', '#2e2418'], hide: ['#2f4a2c', '#152414'], light: [0.62, 0.76, 1] },
  },
  carnival: {
    id: 'carnival', name: 'Dead Carnival', info: 'Neon tents, prize booths and funhouse lanes',
    walls: [...outer,
      // north and south midway booth rows with wide openings
      H(-18, -14, -4), H(-10, -4, -4), H(0, 6, -4), H(10, 15, -4),
      H(-15, -10, 4), H(-6, 0, 4), H(4, 10, 4), H(14, 18, 4),
      // booth dividers & funhouse baffles
      V(-14, -9, -10), V(-14, -9, 2), V(-9, -4, 10),
      V(4, 9, -8), V(9, 14, 0), V(4, 9, 10),
      // big-top circus pillars along the central lane
      ...[[-6, -1.5], [-6, 1.5], [0, -1.8], [0, 1.8], [6, -1.5], [6, 1.5]]
        .map(([x, z]): Box => ({ x, z, w: 0.9, d: 0.9, h: 3.6 }))],
    furniture: [
      F(-13, -8.5, 2.8, 1.1), F(-4, -9, 3.2, 1.2), F(6, -9, 2.8, 1.1), F(14, -9, 1.4, 2.8),
      F(-13, 9, 1.4, 2.8), F(-4, 9, 3.2, 1.2), F(5, 9, 2.8, 1.1), F(14, 8.5, 2.6, 1.2),
      F(10, 0, 1.3, 1.3),
    ],
    hideSpots: corners, keySpawns: keys, generators: gens, lamps, bells, itemSpawns, fuseBox, totem, evidence,
    theme: { sky: 0x110618, floor: ['#4b2848', '#241226'], wall: ['#7a2540', '#441328'], prop: ['#8a5a24', '#3d250d'], hide: ['#2e4668', '#152036'], light: [1, 0.56, 0.85] },
  },
};
export const MAP_IDS = Object.keys(MAPS) as MapId[];
