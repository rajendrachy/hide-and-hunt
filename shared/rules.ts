import { MapDef, Box, exitDoor, BOUNDS } from './map';

export const R = 0.4;
export const CFG = {
  prep: 60, match: 480, results: 20, capture: 45, rescue: 4, repair: 14,
  keysNeeded: 3, walk: 3.9, sprint: 6.6, hunterWalk: 3.8, hunterSprint: 5.4,
  maxPlayers: 10, reconnect: 40, maxTraps: 3,
  blackout: 8, frenzy: 60, frenzyBoost: 0.5,
  rescueInvuln: 3, rescueHaste: 0.8, catchChance: 0.35,
};
export { CHARS } from './chars';
export type Move = { x: number; z: number; y: number; vy: number };
export type Input = { mx: number; mz: number; sprint: boolean; yaw: number; seq: number; use: boolean };

export const westGate: Box = { x: -28, z: 0, w: 0.5, d: 6, h: 4 };

/** Movement used by both the server (authoritative) and the client (prediction). */
export function step(p: Move, mx: number, mz: number, speed: number, dt: number, doorOpen: boolean, map: MapDef, prep = false) {
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  p.x += mx * speed * dt;
  p.z += mz * speed * dt;
  if (p.y > 0 || p.vy > 0) {
    p.vy -= 14 * dt; p.y += p.vy * dt;
    if (p.y <= 0) { p.y = 0; p.vy = 0; }
  }
  const boxes = [...map.walls, ...(p.y > 0.35 ? [] : map.furniture), ...(doorOpen ? [] : [exitDoor]), ...(prep ? [westGate] : [])];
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
  p.x = Math.max(BOUNDS.minX + R, Math.min(p.x, doorOpen ? BOUNDS.maxX + 2 : BOUNDS.maxX - R));
  p.z = Math.max(BOUNDS.minZ + R, Math.min(p.z, BOUNDS.maxZ - R));
}
