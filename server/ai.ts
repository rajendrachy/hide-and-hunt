/** Server-side AI Hunter controller for solo matches (1 human survivor vs 1 AI hunter). */
import { Pt, MapDef, exitDoor } from '../shared/map';
import { step } from '../shared/rules';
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
  chasing: boolean;
  loseSight: number;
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
    searchCd: 4,
    trapTimer: 10,
    avoidDir: 1,
    chasing: false,
    loseSight: 0,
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
  brain.loseSight = Math.max(0, brain.loseSight - dt);

  const sightRange = state.blackout ? 6.5 : 11.5;
  const activeSurvivors = state.players.filter(p => p.role === 'survivor' && p.status === 'active');

  // 1. Visual detection (requires line of sight, or a brief snapshot when Sense activates)
  let seesNow = false;
  for (const s of activeSurvivors) {
    const d = dist(ai, s);
    if (d <= sightRange && state.clearLine(ai, s)) {
      brain.target = { x: s.x, z: s.z };
      brain.targetTtl = 3.2;
      brain.loseSight = 1.6;
      seesNow = true;
      break;
    }
  }
  if (!seesNow && ai.abilityLeft > 2.6 && activeSurvivors[0]) {
    // Sense gives a brief last-known ping rather than continuous wallhacks
    brain.target = { x: activeSurvivors[0].x, z: activeSurvivors[0].z };
    brain.targetTtl = 3.0;
  }
  brain.chasing = seesNow || brain.loseSight > 0;

  // 2. Investigate freshest noise if not actively seeing someone
  if (!seesNow && state.noises.length > 0) {
    const latest = state.noises[state.noises.length - 1];
    brain.target = { x: latest.x, z: latest.z };
    brain.targetTtl = 3.5;
  }

  // 3. Use Sense ability periodically when patrolling without a target
  if (!brain.chasing && !brain.target && ai.cooldown <= 0) {
    state.onAction('ability');
  }

  // 4. Periodically place a trap near generators or exit
  if (!brain.chasing && ai.trapCd <= 0 && brain.trapTimer <= 0) {
    const nearObj = state.map.generators.some(g => dist(ai, g) < 3.0) || dist(ai, { x: exitDoor.x - 1.5, z: 0 }) < 3.2;
    if (nearObj) {
      state.onAction('trap');
      brain.trapTimer = 18;
    }
  }

  // 5. Catch/hit survivor (respecting post-hit invulnerability & attack cooldown) or occasionally check a nearby wardrobe
  const catchTarget = activeSurvivors.find(s => s.invuln <= 0 && dist(ai, s) < 1.95 && state.clearLine(ai, s));
  if (catchTarget && ai.attackCd <= 0) {
    ai.usePressed = true;
  } else if (!seesNow && brain.searchCd <= 0 && ai.attackCd <= 0) {
    const nearSpot = state.map.hideSpots.find(s => dist(ai, s) < 1.4 && state.clearLine(ai, s));
    if (nearSpot && Math.random() < 0.2) {
      ai.usePressed = true;
      brain.searchCd = 8;
    }
  }

  // 6. Pick movement goal: target -> exit (if open) -> patrol waypoint
  let goal: Pt;
  if (brain.target && brain.targetTtl > 0) {
    goal = brain.target;
    if (dist(ai, goal) < 1.0 && !seesNow) brain.target = null;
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
      if (!brain.chasing) {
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
  // Patrol at walking pace; sprint during active chase/frenzy (leaving room for player jukes & hiding)
  const sprint = (brain.chasing || state.frenzy) && !ai.tired && ai.stamina > 25;

  ai.input = { mx, mz, sprint, use: false, yaw, seq: 0 };
}
