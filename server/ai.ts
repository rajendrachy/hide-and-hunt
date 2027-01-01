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
  lastY: number;
  lastZ: number;
  searchCd: number;
  trapTimer: number;
  avoidDir: number;
  chasing: boolean;
  loseSight: number;
  activeRampIdx: number;
  rampEntered: boolean;
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

export function createBrain(map: MapDef, x: number, z: number): AiBrain {
  const waypoints: Pt[] = [
    ...map.generators,
    ...map.lamps,
    map.fuseBox,
    map.totem,
    map.evidence,
    ...map.decks.map(d => ({ x: d.x, z: d.z, y: d.y })),
    { x: exitDoor.x - 2, z: 0, y: 0 },
  ];
  return {
    target: null,
    targetTtl: 0,
    patrolIdx: 0,
    waypoints,
    stuckTime: 0,
    lastX: x,
    lastY: 0,
    lastZ: z,
    searchCd: 4,
    trapTimer: 10,
    avoidDir: 1,
    chasing: false,
    loseSight: 0,
    activeRampIdx: -1,
    rampEntered: false,
  };
}

/** Guide the AI hunter onto the nearest staircase ramp when its goal is on another floor. */
function nextGoalViaRamps(ai: Player, goal: Pt, map: MapDef, brain: AiBrain): Pt {
  const goalY = goal.y ?? 0;
  if (Math.abs(goalY - ai.y) <= 1.7 || map.ramps.length === 0) {
    brain.activeRampIdx = -1;
    brain.rampEntered = false;
    return goal;
  }
  const goingUp = goalY > ai.y;
  const candidates = map.ramps
    .map((r, idx) => {
      const fromLower = r.y1 <= r.y2;
      const enter = goingUp
        ? (fromLower ? { x: r.x1, z: r.z1, y: r.y1 } : { x: r.x2, z: r.z2, y: r.y2 })
        : (fromLower ? { x: r.x2, z: r.z2, y: r.y2 } : { x: r.x1, z: r.z1, y: r.y1 });
      const exit = goingUp
        ? (fromLower ? { x: r.x2, z: r.z2, y: r.y2 } : { x: r.x1, z: r.z1, y: r.y1 })
        : (fromLower ? { x: r.x1, z: r.z1, y: r.y1 } : { x: r.x2, z: r.z2, y: r.y2 });
      const useful = goingUp ? exit.y > enter.y && enter.y <= ai.y + 1.5 && exit.y > ai.y + 0.5
        : exit.y < enter.y && enter.y >= ai.y - 1.5 && exit.y < ai.y - 0.5;
      return { idx, r, enter, exit, useful, floorMatch: Math.abs(enter.y - ai.y) <= 1.7 };
    })
    .filter(c => c.useful && c.floorMatch);

  if (candidates.length === 0) {
    brain.activeRampIdx = -1;
    brain.rampEntered = false;
    return goal;
  }

  let chosen = candidates.find(c => c.idx === brain.activeRampIdx);
  if (!chosen) {
    candidates.sort((a, b) => dist(ai, a.enter) - dist(ai, b.enter));
    chosen = candidates[0];
    brain.activeRampIdx = chosen.idx;
    brain.rampEntered = false;
  }

  const dx = chosen.exit.x - chosen.enter.x;
  const dz = chosen.exit.z - chosen.enter.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const t = ((ai.x - chosen.enter.x) * dx + (ai.z - chosen.enter.z) * dz) / (len * len);
  const perp = Math.abs((ai.x - chosen.enter.x) * -uz + (ai.z - chosen.enter.z) * ux);

  if (t >= -0.05 && t <= 1.05 && perp <= chosen.r.hw * 0.95) {
    brain.rampEntered = true;
  } else if (dist(ai, chosen.enter) < 1.3) {
    brain.rampEntered = true;
  }

  if (!brain.rampEntered) {
    return { x: chosen.enter.x - ux * 0.8, z: chosen.enter.z - uz * 0.8, y: chosen.enter.y };
  }
  return { x: chosen.exit.x + ux * 1.1, z: chosen.exit.z + uz * 1.1, y: chosen.exit.y };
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

  // 1. Visual detection (requires line of sight on same floor, or a brief snapshot when Sense activates)
  let seesNow = false;
  for (const s of activeSurvivors) {
    const d = dist(ai, s);
    if (d <= sightRange && Math.abs(ai.y - s.y) < 2.4 && state.clearLine(ai, s)) {
      brain.target = { x: s.x, z: s.z, y: s.y };
      brain.targetTtl = 3.2;
      brain.loseSight = 1.6;
      seesNow = true;
      break;
    }
  }
  if (!seesNow && ai.abilityLeft > 2.6 && activeSurvivors[0]) {
    // Sense gives a brief last-known ping including floor height
    brain.target = { x: activeSurvivors[0].x, z: activeSurvivors[0].z, y: activeSurvivors[0].y };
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
  const catchTarget = activeSurvivors.find(s => s.invuln <= 0 && Math.abs(ai.y - s.y) < 2.2 && dist(ai, s) < 1.95 && state.clearLine(ai, s));
  if (catchTarget && ai.attackCd <= 0) {
    ai.usePressed = true;
  } else if (!seesNow && brain.searchCd <= 0 && ai.attackCd <= 0) {
    const nearSpot = state.map.hideSpots.find(s => Math.abs(ai.y - (s.y ?? 0)) < 2.2 && dist(ai, s) < 1.4 && state.clearLine(ai, s));
    if (nearSpot && Math.random() < 0.2) {
      ai.usePressed = true;
      brain.searchCd = 8;
    }
  }

  // 6. Pick movement goal: target -> exit (if open) -> patrol waypoint (all floors)
  let goal: Pt;
  if (brain.target && brain.targetTtl > 0) {
    goal = brain.target;
    if (dist(ai, goal) < 1.0 && Math.abs(ai.y - (goal.y ?? 0)) < 1.8 && !seesNow) brain.target = null;
  } else if (state.doorOpen) {
    goal = { x: exitDoor.x - 1.5, z: 0, y: 0 };
  } else {
    goal = brain.waypoints[brain.patrolIdx % brain.waypoints.length];
    if (dist(ai, goal) < 1.4 && Math.abs(ai.y - (goal.y ?? 0)) < 1.8) {
      brain.patrolIdx = (brain.patrolIdx + 1 + Math.floor(Math.random() * 2)) % brain.waypoints.length;
      goal = brain.waypoints[brain.patrolIdx];
    }
  }

  // 7. Check if stuck and recover
  const movedSince = Math.hypot(ai.x - brain.lastX, ai.z - brain.lastZ) + Math.abs(ai.y - brain.lastY);
  if (movedSince < 0.04 * (dt * 30)) {
    brain.stuckTime += dt;
    if (brain.stuckTime > 0.7) {
      brain.avoidDir *= -1;
      brain.stuckTime = 0;
      brain.activeRampIdx = -1;
      brain.rampEntered = false;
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
  brain.lastY = ai.y;
  brain.lastZ = ai.z;

  const navGoal = nextGoalViaRamps(ai, goal, state.map, brain);
  const { mx, mz } = steerToward(ai, navGoal, state.doorOpen, state.map, brain);
  const yaw = Math.atan2(-mx, -mz);
  // Patrol at walking pace; sprint during active chase/frenzy (leaving room for player jukes & hiding)
  const sprint = (brain.chasing || state.frenzy) && !ai.tired && ai.stamina > 25;

  ai.input = { mx, mz, sprint, crouch: false, use: false, yaw, seq: 0 };
}
