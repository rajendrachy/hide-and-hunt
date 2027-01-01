import { MapDef, Box, exitDoor, BOUNDS, worldTreesNear } from './map';
import { voxelFloorAt } from './voxel';

export const R = 0.4;
export const CFG = {
  prep: 60, survivalPrep: 10, match: 480, survivalMatch: 1800, results: 20, capture: 45, rescue: 4, repair: 14,
  keysNeeded: 3, walk: 3.9, crouch: 1.75, sprint: 6.6, hunterWalk: 3.8, hunterSprint: 5.4,
  maxPlayers: 10, reconnect: 300, maxTraps: 3,
  blackout: 8, frenzy: 60, frenzyBoost: 0.5,
  rescueInvuln: 2.0, rescueHaste: 0.8, catchChance: 1.0, maxHits: 6,
};
export const SURVIVAL_TIME_OPTIONS = [15, 30, 45, 60].map(minutes => minutes * 60) as readonly number[];
export { CHARS } from './chars';
export type Move = { x: number; z: number; y: number; vy: number };
export type Input = { mx: number; mz: number; sprint: boolean; crouch: boolean; yaw: number; seq: number; use: boolean };

export const westGate: Box = { x: -28, z: 0, w: 0.5, d: 6, h: 4 };

/** Compute walkable floor height at (x, z) from 2nd/3rd/4th floor decks and stair ramps. */
export function floorHeight(x: number, z: number, curY: number, map: MapDef): number {
  let best = map.voxelSandbox ? voxelFloorAt(map.worldSeed ?? 1, x, z) : 0;
  for (const d of map.decks) {
    if (curY + 0.8 >= d.y && Math.abs(x - d.x) <= d.w / 2 && Math.abs(z - d.z) <= d.d / 2) {
      if (d.y > best) best = d.y;
    }
  }
  for (const r of map.ramps) {
    const dx = r.x2 - r.x1, dz = r.z2 - r.z1;
    const lenSq = dx * dx + dz * dz || 1;
    const t = ((x - r.x1) * dx + (z - r.z1) * dz) / lenSq;
    if (t < -0.05 || t > 1.05) continue;
    const tc = Math.max(0, Math.min(1, t));
    const px = r.x1 + dx * tc, pz = r.z1 + dz * tc;
    if (Math.hypot(x - px, z - pz) <= r.hw) {
      const ry = r.y1 + (r.y2 - r.y1) * tc;
      if (curY + 1.1 >= ry && ry > best) best = ry;
    }
  }
  return best;
}

/** Movement used by both the server (authoritative) and the client (prediction). */
export function step(p: Move, mx: number, mz: number, speed: number, dt: number, doorOpen: boolean, map: MapDef, prep = false) {
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  p.x += mx * speed * dt;
  p.z += mz * speed * dt;
  const gY = floorHeight(p.x, p.z, p.y, map);
  if (p.y > gY || p.vy !== 0) {
    p.vy -= 14 * dt; p.y += p.vy * dt;
    if (p.y <= gY) { p.y = gY; p.vy = 0; }
  } else {
    p.y = gY;
  }
  const boxes = [
    ...(p.y >= 3.0 && !map.city ? [] : map.walls.filter(b => p.y < b.h - 0.35)),
    ...(p.y >= 3.0 || map.voxelSandbox ? [] : worldTreesNear(p.x, p.z, map)),
    ...(p.y > 0.35 ? [] : map.furniture),
    ...(doorOpen || p.y >= 3.0 || map.mode === 'survival' ? [] : [exitDoor]),
    ...(prep && map.mode !== 'survival' ? [westGate] : []),
  ];
  for (const b of boxes) {
    const nx = Math.max(b.x - b.w / 2, Math.min(p.x, b.x + b.w / 2));
    const nz = Math.max(b.z - b.d / 2, Math.min(p.z, b.z + b.d / 2));
    const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
    if (d >= R) continue;
    if (d > 1e-6) { p.x = nx + (dx / d) * R; p.z = nz + (dz / d) * R; }
    else {
      const ox = b.w / 2 + R - Math.abs(p.x - b.x), oz = b.d / 2 + R - Math.abs(p.z - b.z);
      if (ox < oz) p.x += Math.sign(p.x - b.x || 1) * ox; else p.z += Math.sign(p.z - b.z || 1) * oz;
    }
  }
  if (!map.unbounded) {
    const bounds = map.bounds ?? BOUNDS;
    p.x = Math.max(bounds.minX + R, Math.min(p.x, doorOpen ? bounds.maxX + 2 : bounds.maxX - R));
    p.z = Math.max(bounds.minZ + R, Math.min(p.z, bounds.maxZ - R));
  }
}
