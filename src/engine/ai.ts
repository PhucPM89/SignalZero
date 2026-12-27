import type { ArenaDef } from "./arena";
import { hasLineOfSight, isTargetVisibleInCone } from "./visibility";

export interface PlayerInput {
  moveX: number; // -1..1
  moveY: number; // -1..1
  aimAngle: number;
  silent: boolean;
  fire: boolean;
  decoy: boolean;
}

export interface AgentMemory {
  lastHeardX: number;
  lastHeardY: number;
  lastHeardAge: number;
  patrolPhase: number;
  decoyCooldownBias: number;
  /** Tracks how often human player fakes with decoys vs rushes directly */
  playerAggression: number;
}

export function createInitialAIMemory(arena: ArenaDef): AgentMemory {
  return {
    lastHeardX: arena.width * 0.35,
    lastHeardY: arena.height * 0.5,
    lastHeardAge: 99,
    patrolPhase: 0,
    decoyCooldownBias: 0,
    playerAggression: 0.5,
  };
}

/**
 * Adaptive Tactical Ghost AI:
 * - Hunts real sonar ripples & player LOS, can fall for Decoy Pulses (creating real crowd-gasp BAITED moments!),
 * - Uses acoustic stealth walking when closing within 220px of last heard ripple,
 * - Deploys its own flanking Decoy Pulses to bait human players,
 * - Fires Rail-Ping shots both on direct LOS and on hot sonar ripples (blind snipe / wallbang!).
 */
export function computeGhostAIInput(
  arena: ArenaDef,
  ai: { x: number; y: number; angle: number; fireCooldown: number; decoyCooldown: number },
  target: { x: number; y: number; alive: boolean },
  ripples: Array<{ x: number; y: number; owner: 0 | 1; age: number; isDecoy: boolean }>,
  mem: AgentMemory,
  dt: number,
  seedPhase: number
): PlayerInput {
  mem.lastHeardAge += dt;
  mem.patrolPhase += dt;

  // 1. Check direct visual lock on Player 1
  const canSee =
    target.alive &&
    isTargetVisibleInCone(arena, ai.x, ai.y, ai.angle, target.x, target.y, 1.32, 365, 64);

  if (canSee) {
    mem.lastHeardX = target.x;
    mem.lastHeardY = target.y;
    mem.lastHeardAge = 0;
  } else {
    // 2. Listen for freshest enemy sound ripple (including enemy Decoys — so players CAN genuinely bait the AI!)
    for (const r of ripples) {
      if (r.owner === 0 && r.age < 0.25) {
        mem.lastHeardX = r.x;
        mem.lastHeardY = r.y;
        mem.lastHeardAge = 0;
      }
    }
  }

  let goalX = mem.lastHeardX;
  let goalY = mem.lastHeardY;

  // If no sound for > 3.5s, sweep tactical mid lanes
  if (mem.lastHeardAge > 3.5) {
    goalX = arena.width * 0.5 + Math.cos(mem.patrolPhase * 0.75 + seedPhase) * 230;
    goalY = arena.height * 0.5 + Math.sin(mem.patrolPhase * 1.15 + seedPhase) * 190;
  }

  const dx = goalX - ai.x;
  const dy = goalY - ai.y;
  const dist = Math.hypot(dx, dy);
  const desiredAngle = Math.atan2(dy, dx);

  // Smooth turn toward threat / sonar ping
  let angleDiff = desiredAngle - ai.angle;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
  const maxTurn = 6.2 * dt;
  const nextAngle = ai.angle + Math.max(-maxTurn, Math.min(maxTurn, angleDiff));

  // Tactical strafe when locked in LOS; flank when hunting sonar
  let moveX = dist > 35 ? dx / dist : 0;
  let moveY = dist > 35 ? dy / dist : 0;
  if (canSee && dist < 240) {
    const strafeDir = Math.sin(mem.patrolPhase * 2.4) >= 0 ? 1 : -1;
    moveX = -Math.sin(desiredAngle) * strafeDir;
    moveY = Math.cos(desiredAngle) * strafeDir;
  }

  // Stealth-walk when closing in on a fresh ping so AI doesn't broadcast footsteps
  const silent = !canSee && mem.lastHeardAge < 2.2 && dist < 240;

  // Decide shot: direct LOS OR hot sonar ping with pierceable/clear line
  const hasPierceLine = hasLineOfSight(arena, ai.x, ai.y, goalX, goalY, true);
  const aligned = Math.abs(angleDiff) < 0.16;
  const fire =
    ai.fireCooldown <= 0 &&
    aligned &&
    (canSee || (mem.lastHeardAge < 0.55 && hasPierceLine && dist < 440));

  // Deploy Decoy Pulse to bluff when stalking from mid-range
  const decoy = ai.decoyCooldown <= 0 && !canSee && mem.lastHeardAge < 2.0 && dist > 160 && dist < 420;

  return {
    moveX,
    moveY,
    aimAngle: nextAngle,
    silent,
    fire,
    decoy,
  };
}
