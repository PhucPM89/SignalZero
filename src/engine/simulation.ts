import { getArenaById, isPointInMetalZone, type ArenaDef } from "./arena";
import { computeGhostAIInput, createInitialAIMemory, type AgentMemory, type PlayerInput } from "./ai";
import { blendChampionGhostInput, type ChampionGhostDNA, type GhostSample } from "./ghostDna";
import { castRayAgainstWalls, hasLineOfSight, isTargetVisibleInCone, resolveWallCollisions } from "./visibility";

export type MatchMode = "1p-ai" | "ghost-boss" | "2p-duel";
export type MatchPhase = "attract" | "countdown" | "playing" | "killcam" | "match_over";
export type WeaponKit = "railgun" | "ricochet" | "dash";

export interface DashAfterimage {
  x: number;
  y: number;
  angle: number;
  owner: 0 | 1;
  age: number;
  maxAge: number;
}

export interface KillShockwave {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  color: string;
}

/** Exact deterministic reflection angle off a hit wall or arena boundary for RICOCHET bank shots. */
export function computeWallReflectionAngle(
  hitX: number,
  hitY: number,
  angle: number,
  wall: { x: number; y: number; w: number; h: number } | null | undefined,
  arenaWidth: number,
  arenaHeight: number
): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  if (wall) {
    const dLeft = Math.abs(hitX - wall.x);
    const dRight = Math.abs(hitX - (wall.x + wall.w));
    const dTop = Math.abs(hitY - wall.y);
    const dBot = Math.abs(hitY - (wall.y + wall.h));
    const minH = Math.min(dLeft, dRight);
    const minV = Math.min(dTop, dBot);
    return minH < minV ? Math.atan2(dy, -dx) : Math.atan2(-dy, dx);
  }
  const nearX = hitX <= 4 || hitX >= arenaWidth - 4;
  return nearX ? Math.atan2(dy, -dx) : Math.atan2(-dy, dx);
}

export interface GlassShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxAge: number;
  color: string;
  size: number;
}

export interface OperatorState {
  id: 0 | 1;
  name: string;
  x: number;
  y: number;
  angle: number;
  alive: boolean;
  silent: boolean;
  fireCooldown: number;
  decoyCooldown: number;
  stepTimer: number;
  roundsWon: number;
  score: number;
  blindKills: number;
  wallbangs: number;
  decoysBaited: number;
  kit?: WeaponKit;
}

export interface SonarRipple {
  id: number;
  owner: 0 | 1;
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxRadius: number;
  isDecoy: boolean;
  isShot: boolean;
  isVoice?: boolean;
  isEcho?: boolean;
  echoSpawned?: boolean;
}

export interface EchoPing {
  id: number;
  revealedFor: 0 | 1;
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

export interface DecoyOrb {
  id: number;
  owner: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  maxAge: number;
  pingTimer: number;
}

export interface BeamShot {
  id: number;
  owner: 0 | 1;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
  maxAge: number;
  wallbanged: boolean;
  hitTarget: boolean;
  isRicochet?: boolean;
}

export interface CasterCallout {
  id: number;
  headline: string;
  subline: string;
  tone: "cyan" | "rose" | "amber" | "emerald";
  age: number;
  maxAge: number;
}

export interface KillcamFrame {
  tick: number;
  p0: { x: number; y: number; angle: number; alive: boolean; silent: boolean };
  p1: { x: number; y: number; angle: number; alive: boolean; silent: boolean };
  ripples: Array<{ x: number; y: number; owner: 0 | 1; r: number; alpha: number; isDecoy: boolean; isShot: boolean }>;
  beams: Array<{ x1: number; y1: number; x2: number; y2: number; owner: 0 | 1; alpha: number; wallbanged: boolean }>;
  decoys: Array<{ x: number; y: number; owner: 0 | 1 }>;
}

export interface AudioTrigger {
  kind: "footstep" | "metal_step" | "decoy" | "shot" | "wallbang" | "kill" | "countdown" | "win";
  intensity?: number;
}

export interface MatchState {
  arenaId: string;
  mode: MatchMode;
  phase: MatchPhase;
  tick: number;
  roundNumber: number;
  roundsToWin: number;
  roundClockSec: number;
  phaseTimerSec: number;
  operators: [OperatorState, OperatorState];
  ripples: SonarRipple[];
  decoys: DecoyOrb[];
  beams: BeamShot[];
  callout: CasterCallout | null;
  tensionScore: number; // 0..100 live crowd excitement ECG meter!
  tensionHistory: number[];
  winnerId: 0 | 1 | null;
  roundWinnerId: 0 | 1 | null;
  nextEntityId: number;
  aiMemory: AgentMemory;
  killcamBuffer: KillcamFrame[];
  killcamPlaybackIdx: number;
  killcamHeadline: string;
  pendingAudio: AudioTrigger[];
  // v2 Destructible Glass + Juice + Champion Ghost DNA Telemetry
  shatteredWallIndices: number[];
  shards: GlassShard[];
  shakePower: number;
  recordedSamples: GhostSample[];
  p0Stats: { silentTicks: number; totalTicks: number; decoysUsed: number; shotsFired: number };
  // v3 Mid-Round Center OVERDRIVE EMP CORE (spawns at t=10s to force high-stakes center fights!)
  empCore: { active: boolean; x: number; y: number; capturedBy: 0 | 1 | null; revealTimerSec: number };
  // v4 1st-Order Wall-Bouncing Acoustic Echolocation Ghost Pings
  echoPings: EchoPing[];
  // v26.0 Game Juice, Kinetic Dash Trails, Kill Shockwave & Sudden Death Plasma Ring
  hitstopSec: number;
  killShockwave: KillShockwave | null;
  dashTrails: DashAfterimage[];
  suddenDeathRadius: number;
  suddenDeathAnnounced: boolean;
}

export const PLAYER_RADIUS = 15;
export const SPRINT_SPEED = 225; // px/s
export const SILENT_SPEED = 112; // px/s
export const FIRE_COOLDOWN_SEC = 0.72;
export const DECOY_COOLDOWN_SEC = 3.2;
export const ROUND_TIME_LIMIT_SEC = 20.0;
const MAX_KILLCAM_FRAMES = 240; // 4s @ 60Hz (played back at 0.4x = 10s slow-mo, capped to 3.6s booth tempo!)

export function createMatchState(
  arenaId = "nexus-grid",
  mode: MatchMode = "1p-ai",
  p1Name = "PLAYER 1",
  p2Name?: string,
  startPhase: MatchPhase = "countdown"
): MatchState {
  const arena = getArenaById(arenaId);
  const s0 = arena.spawns[0];
  const s1 = arena.spawns[1];

  return {
    arenaId: arena.id,
    mode,
    phase: startPhase,
    tick: 0,
    roundNumber: 1,
    roundsToWin: 2, // Best of 3 (~45-60s booth runtime!)
    roundClockSec: ROUND_TIME_LIMIT_SEC,
    phaseTimerSec: startPhase === "countdown" ? 1.8 : 0,
    operators: [
      {
        id: 0,
        name: p1Name,
        x: s0.x,
        y: s0.y,
        angle: s0.angle,
        alive: true,
        silent: false,
        fireCooldown: 0,
        decoyCooldown: 0,
        stepTimer: 0,
        roundsWon: 0,
        score: 0,
        blindKills: 0,
        wallbangs: 0,
        decoysBaited: 0,
      },
      {
        id: 1,
        name: p2Name || (mode === "1p-ai" ? "GHOST-AI" : "PLAYER 2"),
        x: s1.x,
        y: s1.y,
        angle: s1.angle,
        alive: true,
        silent: false,
        fireCooldown: 0,
        decoyCooldown: 0,
        stepTimer: 0,
        roundsWon: 0,
        score: 0,
        blindKills: 0,
        wallbangs: 0,
        decoysBaited: 0,
      },
    ],
    ripples: [],
    decoys: [],
    beams: [],
    callout: null,
    tensionScore: 18,
    tensionHistory: new Array(48).fill(18),
    winnerId: null,
    roundWinnerId: null,
    nextEntityId: 1,
    aiMemory: createInitialAIMemory(arena),
    killcamBuffer: [],
    killcamPlaybackIdx: 0,
    killcamHeadline: "",
    pendingAudio: [],
    shatteredWallIndices: [],
    shards: [],
    shakePower: 0,
    recordedSamples: [],
    p0Stats: { silentTicks: 0, totalTicks: 0, decoysUsed: 0, shotsFired: 0 },
    empCore: { active: false, x: arena.width / 2, y: arena.height * 0.28, capturedBy: null, revealTimerSec: 0 },
    echoPings: [],
    hitstopSec: 0,
    killShockwave: null,
    dashTrails: [],
    suddenDeathRadius: 560,
    suddenDeathAnnounced: false,
  };
}

export function triggerVoiceSonar(state: MatchState, owner: 0 | 1 = 0): void {
  if (state.phase !== "playing") return;
  const op = state.operators[owner];
  if (!op.alive) return;
  state.ripples.push({
    id: state.nextEntityId++,
    owner,
    x: op.x,
    y: op.y,
    age: 0,
    maxAge: 1.6,
    maxRadius: 310,
    isDecoy: false,
    isShot: false,
    isVoice: true,
  });
  pushCallout(state, "MIC VOICE LEAK!", `${op.name} spoke into mic — location exposed on sonar!`, "amber", 1.8);
}

function resetRoundInPlace(state: MatchState, arena: ArenaDef): void {
  const swap = state.roundNumber % 2 === 0;
  const sp0 = swap ? arena.spawns[1] : arena.spawns[0];
  const sp1 = swap ? arena.spawns[0] : arena.spawns[1];

  state.operators[0].x = sp0.x;
  state.operators[0].y = sp0.y;
  state.operators[0].angle = sp0.angle;
  state.operators[0].alive = true;
  state.operators[0].fireCooldown = 0.25;
  state.operators[0].decoyCooldown = 0;
  state.operators[0].stepTimer = 0;

  state.operators[1].x = sp1.x;
  state.operators[1].y = sp1.y;
  state.operators[1].angle = sp1.angle;
  state.operators[1].alive = true;
  state.operators[1].fireCooldown = 0.25;
  state.operators[1].decoyCooldown = 0;
  state.operators[1].stepTimer = 0;

  state.ripples = [];
  state.decoys = [];
  state.beams = [];
  state.roundClockSec = ROUND_TIME_LIMIT_SEC;
  state.roundWinnerId = null;
  state.aiMemory = createInitialAIMemory(arena);
  state.killcamBuffer = [];
  state.killcamPlaybackIdx = 0;
  state.shatteredWallIndices = [];
  state.shards = [];
  state.shakePower = 0;
  state.empCore = { active: false, x: arena.width / 2, y: arena.height * 0.28, capturedBy: null, revealTimerSec: 0 };
  state.echoPings = [];
  state.hitstopSec = 0;
  state.killShockwave = null;
  state.dashTrails = [];
  state.suddenDeathRadius = 560;
  state.suddenDeathAnnounced = false;
}

function pushCallout(
  state: MatchState,
  headline: string,
  subline: string,
  tone: CasterCallout["tone"],
  duration = 2.4
): void {
  state.callout = {
    id: state.nextEntityId++,
    headline,
    subline,
    tone,
    age: 0,
    maxAge: duration,
  };
}

/** Check if ray from (ox, oy) at angle hits target circle of radius r before wallDist */
function rayHitsCircle(
  ox: number,
  oy: number,
  angle: number,
  maxDist: number,
  cx: number,
  cy: number,
  radius: number
): number | null {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / 2;
  if (t >= 0 && t <= maxDist) return t;
  return null;
}

function captureKillcamFrame(state: MatchState): void {
  const [p0, p1] = state.operators;
  state.killcamBuffer.push({
    tick: state.tick,
    p0: { x: p0.x, y: p0.y, angle: p0.angle, alive: p0.alive, silent: p0.silent },
    p1: { x: p1.x, y: p1.y, angle: p1.angle, alive: p1.alive, silent: p1.silent },
    ripples: state.ripples.map((r) => ({
      x: r.x,
      y: r.y,
      owner: r.owner,
      r: (r.age / r.maxAge) * r.maxRadius,
      alpha: Math.max(0, 1 - r.age / r.maxAge),
      isDecoy: r.isDecoy,
      isShot: r.isShot,
    })),
    beams: state.beams.map((b) => ({
      x1: b.x1,
      y1: b.y1,
      x2: b.x2,
      y2: b.y2,
      owner: b.owner,
      alpha: Math.max(0, 1 - b.age / b.maxAge),
      wallbanged: b.wallbanged,
    })),
    decoys: state.decoys.map((d) => ({ x: d.x, y: d.y, owner: d.owner })),
  });
  if (state.killcamBuffer.length > MAX_KILLCAM_FRAMES) {
    state.killcamBuffer.shift();
  }
}

/**
 * Pure 60Hz deterministic simulation step (mutates a shallow-cloned state or in-place).
 * Zero Math.random() calls: identical inputs produce bit-identical replay & killcam frames!
 */
export function stepMatch(
  state: MatchState,
  input0: PlayerInput,
  input1Override: PlayerInput | null,
  dt = 1 / 60,
  championGhost: ChampionGhostDNA | null = null
): MatchState {
  const baseArena = getArenaById(state.arenaId);
  const shatteredSet = new Set(state.shatteredWallIndices);
  const arena: ArenaDef =
    shatteredSet.size > 0
      ? { ...baseArena, walls: baseArena.walls.filter((_, idx) => !shatteredSet.has(idx)) }
      : baseArena;

  state.tick += 1;
  state.pendingAudio = [];
  state.shakePower = Math.max(0, state.shakePower - dt * 26);

  if (state.killShockwave) {
    state.killShockwave.age += dt;
    if (state.killShockwave.age >= state.killShockwave.maxAge) state.killShockwave = null;
  }
  for (let i = state.dashTrails.length - 1; i >= 0; i--) {
    state.dashTrails[i].age += dt;
    if (state.dashTrails[i].age >= state.dashTrails[i].maxAge) state.dashTrails.splice(i, 1);
  }
  if (state.hitstopSec > 0) {
    state.hitstopSec = Math.max(0, state.hitstopSec - dt);
    if (state.phase === "playing") return state;
  }

  // Age & move glass/spark shards cleanly in all phases
  for (let i = state.shards.length - 1; i >= 0; i--) {
    const sh = state.shards[i];
    sh.age += dt;
    if (sh.age >= sh.maxAge) {
      state.shards.splice(i, 1);
      continue;
    }
    sh.x += sh.vx * dt;
    sh.y += sh.vy * dt;
    sh.vx *= 0.94;
    sh.vy *= 0.94;
  }

  if (state.callout) {
    state.callout.age += dt;
    if (state.callout.age >= state.callout.maxAge) state.callout = null;
  }

  // Phase 1: Countdown
  if (state.phase === "countdown") {
    const prevSec = Math.ceil(state.phaseTimerSec);
    state.phaseTimerSec -= dt;
    const curSec = Math.ceil(state.phaseTimerSec);
    if (curSec < prevSec && curSec >= 0) {
      state.pendingAudio.push({ kind: "countdown" });
    }
    if (state.phaseTimerSec <= 0) {
      state.phase = "playing";
      pushCallout(state, `ROUND ${state.roundNumber} LIVE`, "Silence hides you. Sound betrays you.", "cyan", 1.8);
    }
    return state;
  }

  // Phase 2: Slow-Mo X-Ray Killcam Replay
  if (state.phase === "killcam") {
    state.phaseTimerSec -= dt;
    // Play killcam at 0.42x slow-mo
    state.killcamPlaybackIdx = Math.min(
      Math.max(0, state.killcamBuffer.length - 1),
      state.killcamPlaybackIdx + 0.42
    );
    if (state.phaseTimerSec <= 0) {
      const p0Won = state.operators[0].roundsWon >= state.roundsToWin;
      const p1Won = state.operators[1].roundsWon >= state.roundsToWin;
      if (p0Won || p1Won) {
        state.phase = "match_over";
        state.winnerId = p0Won ? 0 : 1;
        state.pendingAudio.push({ kind: "win" });
      } else {
        state.roundNumber += 1;
        resetRoundInPlace(state, arena);
        state.phase = "countdown";
        state.phaseTimerSec = 1.6;
      }
    }
    return state;
  }

  if (state.phase !== "playing") {
    return state;
  }

  // Phase 3: Active Round Simulation
  state.roundClockSec = Math.max(0, state.roundClockSec - dt);

  // v26.0 Sudden Death Closing Plasma Ring (last 8.0s forces dramatic center duels!)
  if (state.roundClockSec <= 8.0) {
    const progress = Math.min(1, (8.0 - state.roundClockSec) / 8.0);
    state.suddenDeathRadius = 540 - progress * 435; // 540px -> 105px
    if (!state.suddenDeathAnnounced) {
      state.suddenDeathAnnounced = true;
      pushCallout(state, "SUDDEN DEATH STORM!", "Plasma ring closing — push center or expose position!", "rose", 2.2);
    }
    const cx = arena.width / 2;
    const cy = arena.height / 2;
    for (let i = 0; i < 2; i++) {
      const op = state.operators[i];
      if (!op.alive) continue;
      if (Math.hypot(op.x - cx, op.y - cy) > state.suddenDeathRadius && state.tick % 20 === 0) {
        state.ripples.push({
          id: state.nextEntityId++,
          owner: op.id,
          x: op.x,
          y: op.y,
          age: 0,
          maxAge: 1.35,
          maxRadius: 270,
          isDecoy: false,
          isShot: true,
        });
      }
    }
  } else {
    state.suddenDeathRadius = 560;
  }

  // v3 OVERDRIVE EMP CORE spawns at 10.0s remaining in center corridor!
  if (state.empCore.revealTimerSec > 0) {
    state.empCore.revealTimerSec = Math.max(0, state.empCore.revealTimerSec - dt);
  }
  if (!state.empCore.active && state.empCore.capturedBy === null && state.roundClockSec <= 12.0) {
    state.empCore.active = true;
    pushCallout(state, "⚡ OVERDRIVE EMP CORE ONLINE!", "Capture top-mid core for 2.2s X-Ray Radar Sweep (+250)!", "emerald", 2.2);
    state.ripples.push({
      id: state.nextEntityId++,
      owner: 0,
      x: state.empCore.x,
      y: state.empCore.y,
      age: 0,
      maxAge: 1.5,
      maxRadius: 260,
      isDecoy: false,
      isShot: false,
      isVoice: true,
    });
  }
  if (state.empCore.active) {
    for (let i = 0; i < 2; i++) {
      const op = state.operators[i];
      if (op.alive && Math.hypot(op.x - state.empCore.x, op.y - state.empCore.y) <= PLAYER_RADIUS + 18) {
        state.empCore.active = false;
        state.empCore.capturedBy = op.id;
        state.empCore.revealTimerSec = 2.4;
        op.score += 250;
        state.shakePower = Math.max(state.shakePower, 7);
        state.pendingAudio.push({ kind: "win" });
        pushCallout(state, `⚡ ${op.name} CAPTURED EMP CORE!`, "2.4s FULL X-RAY RADAR SWEEP ACTIVE (+250)", op.id === 0 ? "cyan" : "rose", 2.4);
        break;
      }
    }
  }

  let input1: PlayerInput;
  if ((state.mode === "1p-ai" || state.mode === "ghost-boss") && !input1Override) {
    const adaptive = computeGhostAIInput(
      arena,
      state.operators[1],
      state.operators[0],
      state.ripples,
      state.aiMemory,
      dt,
      state.roundNumber * 1.7,
      state.suddenDeathRadius
    );
    const hasSignal = state.aiMemory.lastHeardAge < 1.2;
    input1 =
      state.mode === "ghost-boss" && championGhost
        ? blendChampionGhostInput(championGhost, state.tick, adaptive, hasSignal)
        : adaptive;
  } else {
    input1 = input1Override || {
      moveX: 0,
      moveY: 0,
      aimAngle: state.operators[1].angle,
      silent: false,
      fire: false,
      decoy: false,
    };
  }

  // Record P0 Champion DNA samples (10Hz) & archetype telemetry
  state.p0Stats.totalTicks += 1;
  if (input0.silent) state.p0Stats.silentTicks += 1;
  if (input0.decoy && state.operators[0].decoyCooldown <= 0) state.p0Stats.decoysUsed += 1;
  if (input0.fire && state.operators[0].fireCooldown <= 0) state.p0Stats.shotsFired += 1;
  if (state.tick % 6 === 0 && state.recordedSamples.length < 240) {
    state.recordedSamples.push({
      mx: Number(input0.moveX.toFixed(2)),
      my: Number(input0.moveY.toFixed(2)),
      ang: Number(input0.aimAngle.toFixed(2)),
      sil: input0.silent,
      dec: input0.decoy,
    });
  }

  const inputs: [PlayerInput, PlayerInput] = [input0, input1];

  // 1. Update Operator movement, footsteps & cooldowns
  for (let i = 0; i < 2; i++) {
    const op = state.operators[i];
    const inp = inputs[i];
    if (!op.alive) continue;

    op.angle = inp.aimAngle;
    op.silent = inp.silent;
    op.fireCooldown = Math.max(0, op.fireCooldown - dt);
    op.decoyCooldown = Math.max(0, op.decoyCooldown - dt);

    const mag = Math.hypot(inp.moveX, inp.moveY);
    if (mag > 0.05) {
      const speed = inp.silent ? SILENT_SPEED : SPRINT_SPEED;
      const nx = op.x + (inp.moveX / mag) * speed * dt;
      const ny = op.y + (inp.moveY / mag) * speed * dt;
      const resolved = resolveWallCollisions(arena, nx, ny, PLAYER_RADIUS);
      op.x = resolved.x;
      op.y = resolved.y;

      // Sprint generates expanding Sonar Ripples (Metal Zones amplify by 1.6x!)
      if (!inp.silent) {
        op.stepTimer += dt;
        const onMetal = isPointInMetalZone(arena, op.x, op.y);
        const stepInterval = onMetal ? 0.24 : 0.34;
        if (op.stepTimer >= stepInterval) {
          op.stepTimer = 0;
          state.ripples.push({
            id: state.nextEntityId++,
            owner: op.id,
            x: op.x,
            y: op.y,
            age: 0,
            maxAge: onMetal ? 1.55 : 1.15,
            maxRadius: onMetal ? 260 : 175,
            isDecoy: false,
            isShot: false,
          });
          state.pendingAudio.push({ kind: onMetal ? "metal_step" : "footstep", intensity: onMetal ? 1 : 0.6 });
        }
      }
    }

    // 2. Deploy Decoy Pulse (launches hologram sound projector!)
    if (inp.decoy && op.decoyCooldown <= 0) {
      op.decoyCooldown = DECOY_COOLDOWN_SEC;
      state.decoys.push({
        id: state.nextEntityId++,
        owner: op.id,
        x: op.x + Math.cos(op.angle) * 20,
        y: op.y + Math.sin(op.angle) * 20,
        vx: Math.cos(op.angle) * 285,
        vy: Math.sin(op.angle) * 285,
        age: 0,
        maxAge: 2.6,
        pingTimer: 0.12,
      });
      state.pendingAudio.push({ kind: "decoy" });
    }
  }

  // 3. Update Decoys (bounce off walls & emit deceptive footstep sonar!)
  for (let dIdx = state.decoys.length - 1; dIdx >= 0; dIdx--) {
    const dec = state.decoys[dIdx];
    dec.age += dt;
    if (dec.age >= dec.maxAge) {
      state.decoys.splice(dIdx, 1);
      continue;
    }
    const nextX = dec.x + dec.vx * dt;
    const nextY = dec.y + dec.vy * dt;
    const hitX = resolveWallCollisions(arena, nextX, dec.y, 7);
    if (Math.abs(hitX.x - nextX) > 0.5) dec.vx = -dec.vx * 0.85;
    else dec.x = nextX;

    const hitY = resolveWallCollisions(arena, dec.x, nextY, 7);
    if (Math.abs(hitY.y - nextY) > 0.5) dec.vy = -dec.vy * 0.85;
    else dec.y = nextY;

    dec.pingTimer -= dt;
    if (dec.pingTimer <= 0) {
      dec.pingTimer = 0.38;
      state.ripples.push({
        id: state.nextEntityId++,
        owner: dec.owner,
        x: dec.x,
        y: dec.y,
        age: 0,
        maxAge: 1.25,
        maxRadius: 195,
        isDecoy: true,
        isShot: false,
      });
    }
  }

  // 4. Process Tactical Weapon Actions: RAILGUN (wallbang), RICOCHET (bank-shot), PHANTOM DASH (blink-slash)
  for (let i = 0; i < 2; i++) {
    const shooter = state.operators[i];
    const target = state.operators[1 - i];
    const inp = inputs[i];
    if (!shooter.alive || !inp.fire || shooter.fireCooldown > 0) continue;

    const kit: WeaponKit = shooter.kit || "railgun";

    // Kit C: PHANTOM DASH — Silent 135px Blink-Dash + Close-Quarters Acoustic Blade!
    if (kit === "dash") {
      shooter.fireCooldown = 0.85;
      const startX = shooter.x;
      const startY = shooter.y;
      const dashSteps = 6;
      const dashDist = 138;
      let hitTarget = false;
      for (let s = 1; s <= dashSteps; s++) {
        const frac = s / dashSteps;
        const candX = startX + Math.cos(shooter.angle) * (dashDist * frac);
        const candY = startY + Math.sin(shooter.angle) * (dashDist * frac);
        const res = resolveWallCollisions(arena, candX, candY, PLAYER_RADIUS);
        shooter.x = res.x;
        shooter.y = res.y;
        state.dashTrails.push({
          x: res.x,
          y: res.y,
          angle: shooter.angle,
          owner: shooter.id,
          age: (dashSteps - s) * 0.03,
          maxAge: 0.42,
        });
        if (target.alive && Math.hypot(shooter.x - target.x, shooter.y - target.y) <= PLAYER_RADIUS * 2 + 18) {
          hitTarget = true;
          break;
        }
      }
      // Whisper-quiet dash ripple (only 85px vs 380px railgun!)
      state.ripples.push({
        id: state.nextEntityId++,
        owner: shooter.id,
        x: shooter.x,
        y: shooter.y,
        age: 0,
        maxAge: 0.65,
        maxRadius: 85,
        isDecoy: false,
        isShot: false,
      });
      state.shakePower = Math.max(state.shakePower, hitTarget ? 14 : 5);
      if (!hitTarget) {
        state.pendingAudio.push({ kind: "decoy" });
        continue;
      }
      // Blade kill confirmed!
      target.alive = false;
      shooter.roundsWon += 1;
      const speedBonus = Math.round(state.roundClockSec * 12);
      shooter.score += 550 + speedBonus;
      state.roundWinnerId = shooter.id;
      state.hitstopSec = 0.065;
      state.killShockwave = { x: target.x, y: target.y, age: 0, maxAge: 0.55, color: shooter.id === 0 ? "#B9FF2C" : "#FF2A5F" };
      state.pendingAudio.push({ kind: "kill" });
      state.killcamHeadline = `PHANTOM BLADE SLASH! · ${shooter.name} (+${550 + speedBonus})`;
      pushCallout(state, "PHANTOM BLADE SLASH!", `${shooter.name} silent-dashed for the kill!`, shooter.id === 0 ? "cyan" : "rose", 3.5);
      captureKillcamFrame(state);
      state.phase = "killcam";
      state.phaseTimerSec = 3.2;
      state.killcamPlaybackIdx = Math.max(0, state.killcamBuffer.length - 85);
      return state;
    }

    shooter.fireCooldown = kit === "ricochet" ? 0.64 : FIRE_COOLDOWN_SEC;
    // Solid wall stops shot; pierceable acoustic glass allows wallbangs!
    const solidHit = castRayAgainstWalls(
      shooter.x,
      shooter.y,
      shooter.angle,
      arena.walls,
      1100,
      arena.width,
      arena.height,
      true
    );
    const visualHit = castRayAgainstWalls(
      shooter.x,
      shooter.y,
      shooter.angle,
      arena.walls,
      1100,
      arena.width,
      arena.height,
      false
    );

    const targetHitDist = target.alive
      ? rayHitsCircle(shooter.x, shooter.y, shooter.angle, solidHit.dist, target.x, target.y, PLAYER_RADIUS + 4)
      : null;

    const endDist = targetHitDist !== null ? targetHitDist : solidHit.dist;
    const endX = shooter.x + Math.cos(shooter.angle) * endDist;
    const endY = shooter.y + Math.sin(shooter.angle) * endDist;
    const wallbanged = visualHit.wall?.pierceable === true && endDist > visualHit.dist + 2;
    let hitTarget = targetHitDist !== null;
    let ricochetKill = false;

    // Kit B: RICOCHET — 1st-Order Wall-Bounce Bank Shot around blind corners!
    if (kit === "ricochet" && !hitTarget && solidHit.dist < 1090) {
      const reflAngle = computeWallReflectionAngle(endX, endY, shooter.angle, solidHit.wall, arena.width, arena.height);
      const startBX = endX + Math.cos(reflAngle) * 3;
      const startBY = endY + Math.sin(reflAngle) * 3;
      const bounceWall = castRayAgainstWalls(startBX, startBY, reflAngle, arena.walls, 720, arena.width, arena.height, true);
      const bounceHit = target.alive
        ? rayHitsCircle(startBX, startBY, reflAngle, bounceWall.dist, target.x, target.y, PLAYER_RADIUS + 5)
        : null;
      const bDist = bounceHit !== null ? bounceHit : bounceWall.dist;
      if (bounceHit !== null) {
        hitTarget = true;
        ricochetKill = true;
      }
      state.beams.push({
        id: state.nextEntityId++,
        owner: shooter.id,
        x1: startBX,
        y1: startBY,
        x2: startBX + Math.cos(reflAngle) * bDist,
        y2: startBY + Math.sin(reflAngle) * bDist,
        age: 0,
        maxAge: 0.44,
        wallbanged: false,
        hitTarget: ricochetKill,
        isRicochet: true,
      });
      // Spark burst at bounce corner
      for (let k = 0; k < 10; k++) {
        const spA = reflAngle + ((k / 9) - 0.5) * 1.4;
        const spd = 90 + (k * 37) % 140;
        state.shards.push({
          x: endX,
          y: endY,
          vx: Math.cos(spA) * spd,
          vy: Math.sin(spA) * spd,
          age: 0,
          maxAge: 0.45 + (k % 3) * 0.1,
          color: "#38BDF8",
          size: 2.5 + (k % 2) * 1.5,
        });
      }
    } else if (!hitTarget && !wallbanged && solidHit.dist < 1090) {
      // Hot plasma impact sparks bursting off solid wall hit!
      const backAngle = shooter.angle + Math.PI;
      for (let k = 0; k < 8; k++) {
        const spA = backAngle + ((k / 7) - 0.5) * 1.5;
        const spd = 85 + (k * 43) % 145;
        state.shards.push({
          x: endX,
          y: endY,
          vx: Math.cos(spA) * spd,
          vy: Math.sin(spA) * spd,
          age: 0,
          maxAge: 0.36 + (k % 3) * 0.09,
          color: shooter.id === 0 ? "#B9FF2C" : "#FF2A5F",
          size: 2.2 + (k % 2) * 1.2,
        });
      }
    }

    state.shakePower = Math.max(state.shakePower, hitTarget ? 14 : wallbanged ? 9.5 : 5);

    // SHATTER destructible acoustic glass panel on shot impact!
    if (visualHit.wall?.pierceable) {
      const origIdx = baseArena.walls.findIndex(
        (w) => w.x === visualHit.wall!.x && w.y === visualHit.wall!.y && w.w === visualHit.wall!.w
      );
      if (origIdx >= 0 && !state.shatteredWallIndices.includes(origIdx)) {
        state.shatteredWallIndices.push(origIdx);
        // Spawn 18 deterministic neon cyan shards exploding along bullet trajectory!
        for (let k = 0; k < 18; k++) {
          const spread = ((k / 17) - 0.5) * 1.9;
          const spd = 110 + ((k * 47) % 190);
          state.shards.push({
            x: visualHit.x,
            y: visualHit.y,
            vx: Math.cos(shooter.angle + spread) * spd,
            vy: Math.sin(shooter.angle + spread) * spd,
            age: 0,
            maxAge: 0.7 + (k % 4) * 0.14,
            color: k % 3 === 0 ? "#fde047" : "#38bdf8",
            size: 3 + (k % 3) * 1.8,
          });
        }
        // Glass shatter emits a loud arena-wide acoustic ripple!
        state.ripples.push({
          id: state.nextEntityId++,
          owner: shooter.id,
          x: visualHit.x,
          y: visualHit.y,
          age: 0,
          maxAge: 1.65,
          maxRadius: 320,
          isDecoy: false,
          isShot: true,
        });
      }
    }

    state.beams.push({
      id: state.nextEntityId++,
      owner: shooter.id,
      x1: shooter.x,
      y1: shooter.y,
      x2: shooter.x + Math.cos(shooter.angle) * endDist,
      y2: shooter.y + Math.sin(shooter.angle) * endDist,
      age: 0,
      maxAge: 0.36,
      wallbanged,
      hitTarget,
    });

    // Firing creates a massive red/cyan sonar shockwave exposing shooter's location!
    state.ripples.push({
      id: state.nextEntityId++,
      owner: shooter.id,
      x: shooter.x,
      y: shooter.y,
      age: 0,
      maxAge: 1.8,
      maxRadius: 380,
      isDecoy: false,
      isShot: true,
    });

    // Check if shooter got BAITED into shooting an opponent's Decoy!
    if (!hitTarget) {
      const baitedDecoy = state.decoys.find(
        (d) =>
          d.owner !== shooter.id &&
          rayHitsCircle(shooter.x, shooter.y, shooter.angle, endDist, d.x, d.y, 44) !== null
      );
      if (baitedDecoy) {
        target.decoysBaited += 1;
        target.score += 150;
        pushCallout(
          state,
          "BAITED BY DECOY!",
          `${shooter.name} shot ${target.name}'s holographic pulse! +150 STYLE`,
          "amber",
          2.2
        );
      }
      state.pendingAudio.push({ kind: "shot" });
    } else {
      // KILL CONFIRMED! Determine hype classification for Crowd Broadcast!
      const hadDirectVision = isTargetVisibleInCone(
        arena,
        shooter.x,
        shooter.y,
        shooter.angle,
        target.x,
        target.y
      );
      target.alive = false;
      shooter.roundsWon += 1;

      let headline = `${shooter.name} ELIMINATES ${target.name}`;
      let points = 300;
      if (ricochetKill) {
        points = 600;
        headline = `RICOCHET BANK KILL!`;
        state.pendingAudio.push({ kind: "wallbang" });
      } else if (wallbanged) {
        shooter.wallbangs += 1;
        points = 550;
        headline = `ACOUSTIC WALLBANG!`;
        state.pendingAudio.push({ kind: "wallbang" });
      } else if (!hadDirectVision) {
        shooter.blindKills += 1;
        points = 500;
        headline = `BLIND SONAR SNIPE!`;
        state.pendingAudio.push({ kind: "kill" });
      } else if (state.roundClockSec <= 4.0) {
        points = 450;
        headline = `${state.roundClockSec.toFixed(1)}s CLUTCH FINISH!`;
        state.pendingAudio.push({ kind: "kill" });
      } else {
        state.pendingAudio.push({ kind: "kill" });
      }

      // Kill Juice: 65ms tactile hitstop + expanding shockwave ring + debris burst!
      state.hitstopSec = 0.065;
      state.killShockwave = {
        x: target.x,
        y: target.y,
        age: 0,
        maxAge: 0.58,
        color: ricochetKill ? "#38BDF8" : wallbanged ? "#FACC15" : shooter.id === 0 ? "#B9FF2C" : "#FF2A5F",
      };
      for (let k = 0; k < 16; k++) {
        const ang = (Math.PI * 2 * k) / 16;
        const spd = 130 + ((k * 53) % 170);
        state.shards.push({
          x: target.x,
          y: target.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          age: 0,
          maxAge: 0.62 + (k % 3) * 0.14,
          color: k % 2 === 0 ? "#FFFFFF" : state.killShockwave.color,
          size: 3.2 + (k % 3) * 1.4,
        });
      }

      const speedBonus = Math.round(state.roundClockSec * 12);
      shooter.score += points + speedBonus;
      state.roundWinnerId = shooter.id;
      state.killcamHeadline = `${headline} · ${shooter.name} (+${points + speedBonus})`;
      pushCallout(state, headline, `${shooter.name} takes Round ${state.roundNumber} · Replaying X-Ray Killcam`, shooter.id === 0 ? "cyan" : "rose", 3.5);
      captureKillcamFrame(state);

      // Jump straight into 3.2-second Slow-Mo X-Ray Killcam Replay!
      state.phase = "killcam";
      state.phaseTimerSec = 3.2;
      state.killcamPlaybackIdx = Math.max(0, state.killcamBuffer.length - 85);
      return state;
    }
  }

  // 5. Age & prune ripples, beams & 1st-Order Wall-Bouncing Acoustic Echoes + Thermal Echo Pings
  const newEchoRipples: SonarRipple[] = [];
  for (let i = state.ripples.length - 1; i >= 0; i--) {
    const rp = state.ripples[i];
    const prevR = (rp.age / rp.maxAge) * rp.maxRadius;
    rp.age += dt;
    const curR = (rp.age / rp.maxAge) * rp.maxRadius;

    // 1st-Order Wall Reflection: strong primary sonar waves bounce off nearest solid concrete wall
    if (!rp.isEcho && !rp.echoSpawned && rp.maxRadius >= 200 && curR >= 40) {
      for (const w of arena.walls) {
        if (w.pierceable) continue;
        const cx = Math.max(w.x, Math.min(rp.x, w.x + w.w));
        const cy = Math.max(w.y, Math.min(rp.y, w.y + w.h));
        const dWall = Math.hypot(rp.x - cx, rp.y - cy);
        if (dWall >= prevR && dWall <= curR + 8 && dWall > 10) {
          rp.echoSpawned = true;
          newEchoRipples.push({
            id: state.nextEntityId++,
            owner: rp.owner,
            x: cx,
            y: cy,
            age: 0,
            maxAge: 0.72,
            maxRadius: Math.min(185, rp.maxRadius * 0.55),
            isDecoy: rp.isDecoy,
            isShot: false,
            isEcho: true,
          });
          break;
        }
      }
    }

    // Acoustic Echolocation: sweeping sonar wave returns a brief thermal ghost ping of opponent behind cover
    if (rp.maxRadius >= 180) {
      const oppId: 0 | 1 = rp.owner === 0 ? 1 : 0;
      const opp = state.operators[oppId];
      if (opp.alive) {
        const dOpp = Math.hypot(opp.x - rp.x, opp.y - rp.y);
        if (dOpp >= prevR - 6 && dOpp <= curR + 6) {
          const alreadyPinged = state.echoPings.some(
            (ep) => ep.revealedFor === rp.owner && ep.age < 0.28
          );
          if (!alreadyPinged) {
            state.echoPings.push({
              id: state.nextEntityId++,
              revealedFor: rp.owner,
              x: opp.x,
              y: opp.y,
              age: 0,
              maxAge: 0.75,
            });
          }
        }
      }
    }

    if (rp.age >= rp.maxAge) state.ripples.splice(i, 1);
  }
  for (const er of newEchoRipples) state.ripples.push(er);

  for (let i = state.echoPings.length - 1; i >= 0; i--) {
    state.echoPings[i].age += dt;
    if (state.echoPings[i].age >= state.echoPings[i].maxAge) state.echoPings.splice(i, 1);
  }
  for (let i = state.beams.length - 1; i >= 0; i--) {
    state.beams[i].age += dt;
    if (state.beams[i].age >= state.beams[i].maxAge) state.beams.splice(i, 1);
  }

  // 6. Compute live Crowd Tension ECG Score (proximity + LOS threat + active ripples + low clock)
  const [p0, p1] = state.operators;
  const dist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
  const proximity = Math.max(0, 1 - dist / 620);
  const losFactor = hasLineOfSight(arena, p0.x, p0.y, p1.x, p1.y, false) ? 26 : 0;
  const clockPressure = Math.max(0, 1 - state.roundClockSec / ROUND_TIME_LIMIT_SEC) * 24;
  const rippleEnergy = Math.min(20, state.ripples.length * 5);
  const targetTension = Math.min(100, Math.round(14 + proximity * 42 + losFactor + clockPressure + rippleEnergy));
  state.tensionScore = Math.round(state.tensionScore * 0.88 + targetTension * 0.12);
  if (state.tick % 4 === 0) {
    state.tensionHistory.push(state.tensionScore);
    if (state.tensionHistory.length > 48) state.tensionHistory.shift();
  }

  // Record frame to 60Hz Killcam Ring Buffer
  captureKillcamFrame(state);

  // 7. Time limit tie-breaker: closer to arena center wins sudden-death tiebreak!
  if (state.roundClockSec <= 0) {
    const cx = arena.width / 2;
    const cy = arena.height / 2;
    const d0 = Math.hypot(p0.x - cx, p0.y - cy);
    const d1 = Math.hypot(p1.x - cx, p1.y - cy);
    const winId: 0 | 1 = d0 <= d1 ? 0 : 1;
    state.operators[winId].roundsWon += 1;
    state.operators[winId].score += 200;
    state.roundWinnerId = winId;
    state.killcamHeadline = `TIME EXPIRED · ${state.operators[winId].name} HELD CENTER CONTROL`;
    pushCallout(state, "CENTER CONTROL WIN!", `${state.operators[winId].name} wins tie-breaker`, winId === 0 ? "cyan" : "rose", 2.8);
    state.phase = "killcam";
    state.phaseTimerSec = 2.4;
    state.killcamPlaybackIdx = Math.max(0, state.killcamBuffer.length - 65);
  }

  return state;
}
