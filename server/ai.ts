/** Server-side AI Hunter controller for solo matches (1 human survivor vs 1 AI hunter). */
import { Pt, MapDef, exitDoor } from '../shared/map';
import { step, CFG } from '../shared/rules';
import type { Player, Noise } from './game';

export type AiBrain = {
  target: Pt | null;
  targetTtl: number;
  patrolIdx: number;
  waypoints: Pt[];
  stuckTime: number;
  lastX: number;
  lastZ: number;
  searchCd: number;
  trapTimer: number;
  avoidDir: number;
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

export function createBrain(map: MapDef, x: number, z: number): AiBrain {
  const waypoints: Pt[] = [
    ...map.generators,
    ...map.lamps,
    { x: exitDoor.x - 2, z: 0 },
  ];
  return {
    target: null,
    targetTtl: 0,
    patrolIdx: 0,
    waypoints,
    stuckTime: 0,
    lastX: x,
    lastZ: z,
    searchCd: 0,
    trapTimer: 5,
    avoidDir: 1,
  };
}

/** Pick an unblocked movement direction toward `goal` using short lookahead probes. */
function steerToward(
  p: Player,
  goal: Pt,
  doorOpen: boolean,
  map: MapDef,
  brain: AiBrain
): { mx: number; mz: number; blockedAhead: boolean } {
  const baseAngle = Math.atan2(goal.z - p.z, goal.x - p.x);
  const angles = [0, 0.55 * brain.avoidDir, -0.55 * brain.avoidDir, 1.1 * brain.avoidDir, -1.1 * brain.avoidDir, 1.75 * brain.avoidDir, -1.75 * brain.avoidDir];
  const probeDist = 0.75;

  for (let i = 0; i < angles.length; i++) {
    const a = baseAngle + angles[i];
    const mx = Math.cos(a);
    const mz = Math.sin(a);
    const probe = { x: p.x, z: p.z, y: p.y, vy: 0 };
    step(probe, mx, mz, probeDist / 0.15, 0.15, doorOpen, map);
    const moved = Math.hypot(probe.x - p.x, probe.z - p.z);
    if (moved > probeDist * 0.65) {
      return { mx, mz, blockedAhead: i > 0 };
    }
  }
  return { mx: Math.cos(baseAngle), mz: Math.sin(baseAngle), blockedAhead: true };
}

export function stepAiHunter(
  ai: Player,
  brain: AiBrain,
  dt: number,
  state: {
    phase: string;
    doorOpen: boolean;
    blackout: boolean;
    frenzy: boolean;
    map: MapDef;
    players: Player[];
    noises: Noise[];
    clearLine: (a: Pt, b: Pt) => boolean;
    onAction: (kind: string) => void;
  }
) {
  if (state.phase !== 'playing' || ai.status !== 'active') return;

  brain.targetTtl = Math.max(0, brain.targetTtl - dt);
  brain.searchCd = Math.max(0, brain.searchCd - dt);
  brain.trapTimer = Math.max(0, brain.trapTimer - dt);

  const sightRange = state.blackout ? 8.5 : 15;
  const activeSurvivors = state.players.filter(p => p.role === 'survivor' && p.status === 'active');

  // 1. Visual detection (or Sense ability active)
  let chasing = false;
  for (const s of activeSurvivors) {
    const d = dist(ai, s);
    if ((ai.abilityLeft > 0) || (d <= sightRange && state.clearLine(ai, s))) {
      brain.target = { x: s.x, z: s.z };
      brain.targetTtl = 4.5;
      chasing = true;
      break;
    }
  }

  // 2. Investigate freshest noise if not actively seeing someone
  if (!chasing && state.noises.length > 0) {
    const latest = state.noises[state.noises.length - 1];
    brain.target = { x: latest.x, z: latest.z };
    brain.targetTtl = 4.0;
  }

  // 3. Use Sense ability when cooldown is ready and no active target
  if (!chasing && ai.cooldown <= 0) {
    state.onAction('ability');
  }

  // 4. Periodically place a trap near generators or exit
  if (!chasing && ai.trapCd <= 0 && brain.trapTimer <= 0) {
    const nearObj = state.map.generators.some(g => dist(ai, g) < 3.2) || dist(ai, { x: exitDoor.x - 1.5, z: 0 }) < 3.5;
    if (nearObj) {
      state.onAction('trap');
      brain.trapTimer = 14;
    }
  }

  // 5. Catch survivor or occasionally search nearby wardrobe
  const catchTarget = activeSurvivors.find(s => s.invuln <= 0 && dist(ai, s) < 1.55 && state.clearLine(ai, s));
  if (catchTarget && ai.attackCd <= 0) {
    ai.usePressed = true;
  } else if (!chasing && brain.searchCd <= 0 && ai.attackCd <= 0) {
    const nearSpot = state.map.hideSpots.find(s => dist(ai, s) < 1.45 && state.clearLine(ai, s));
    if (nearSpot && Math.random() < 0.35) {
      ai.usePressed = true;
      brain.searchCd = 6;
    }
  }

  // 6. Pick movement goal: target -> exit (if open) -> patrol waypoint
  let goal: Pt;
  if (brain.target && brain.targetTtl > 0) {
    goal = brain.target;
    if (dist(ai, goal) < 1.0 && !chasing) brain.target = null;
  } else if (state.doorOpen) {
    goal = { x: exitDoor.x - 1.5, z: 0 };
  } else {
    goal = brain.waypoints[brain.patrolIdx % brain.waypoints.length];
    if (dist(ai, goal) < 1.4) {
      brain.patrolIdx = (brain.patrolIdx + 1 + Math.floor(Math.random() * 2)) % brain.waypoints.length;
      goal = brain.waypoints[brain.patrolIdx];
    }
  }

  // 7. Check if stuck and recover
  const movedSince = Math.hypot(ai.x - brain.lastX, ai.z - brain.lastZ);
  if (movedSince < 0.04 * (dt * 30)) {
    brain.stuckTime += dt;
    if (brain.stuckTime > 0.7) {
      brain.avoidDir *= -1;
      brain.stuckTime = 0;
      if (!chasing) {
        brain.target = null;
        brain.patrolIdx = (brain.patrolIdx + 1) % brain.waypoints.length;
      } else if (ai.y === 0) {
        state.onAction('jump');
      }
    }
  } else {
    brain.stuckTime = 0;
  }
  brain.lastX = ai.x;
  brain.lastZ = ai.z;

  const { mx, mz } = steerToward(ai, goal, state.doorOpen, state.map, brain);
  const yaw = Math.atan2(-mx, -mz);
  const sprint = (chasing || state.doorOpen || state.frenzy) && !ai.tired && ai.stamina > 20;

  ai.input = { mx, mz, sprint, use: false, yaw, seq: 0 };
}
