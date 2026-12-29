import { describe, expect, it } from "vitest";
import { ARENAS, getArenaById } from "../arena";
import {
  castRayAgainstWalls,
  computeVisionConePolygon,
  hasLineOfSight,
  isTargetVisibleInCone,
  resolveWallCollisions,
} from "../visibility";
import { createMatchState, PLAYER_RADIUS, stepMatch, triggerVoiceSonar } from "../simulation";
import { classifyPlaystyle, loadChampionGhost } from "../ghostDna";

const IDLE = { moveX: 0, moveY: 0, aimAngle: 0, silent: false, fire: false, decoy: false };

describe("SIGNAL ZERO — 60Hz Deterministic Acoustic & Raycast Physics Suite", () => {
  it("All 3 arenas have valid non-colliding spawns and balanced bounds", () => {
    expect(ARENAS.length).toBe(3);
    for (const arena of ARENAS) {
      for (const sp of arena.spawns) {
        const resolved = resolveWallCollisions(arena, sp.x, sp.y, PLAYER_RADIUS);
        expect(Math.hypot(resolved.x - sp.x, resolved.y - sp.y)).toBeLessThan(1);
      }
    }
  });

  it("2D Raycast Visibility Polygon & LOS never penetrate solid bunker walls", () => {
    const arena = getArenaById("nexus-grid");
    // Center solid bunker is at x=[446..514], y=[236..364]
    expect(hasLineOfSight(arena, 380, 300, 580, 300, false)).toBe(false);
    // Open corridor above center bunker has clear LOS
    expect(hasLineOfSight(arena, 380, 205, 580, 205, false)).toBe(true);

    const cone = computeVisionConePolygon(arena, 380, 300, 0, 1.2, 360, 48);
    expect(cone.length).toBe(50);
    // Center ray straight right must stop at x=446 wall face
    const midRay = cone[25];
    expect(midRay.x).toBeLessThanOrEqual(447);
  });

  it("Thin acoustic glass baffles block vision but allow Rail-Ping WALLBANG shots", () => {
    const arena = getArenaById("nexus-grid");
    // Pierceable baffle at x=[464..496], y=[98..184]
    const visionHit = castRayAgainstWalls(400, 140, 0, arena.walls, 300, arena.width, arena.height, false);
    const shotHit = castRayAgainstWalls(400, 140, 0, arena.walls, 300, arena.width, arena.height, true);

    expect(visionHit.wall?.pierceable).toBe(true);
    expect(visionHit.dist).toBeLessThan(70);
    // Pierces glass baffle (64px) and reaches solid right elbow cover at x=638 (238px)!
    expect(shotHit.dist).toBeGreaterThan(220);
  });

  it("Shooting an opponent Decoy triggers BAITED BY DECOY callout and +150 style bonus", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "P1", "P2", "playing");
    st.operators[0].x = 200;
    st.operators[0].y = 300;
    st.operators[1].x = 760;
    st.operators[1].y = 100;
    // P2 deploys a decoy right at (360, 300) in P1's crosshair
    st.decoys.push({
      id: 999,
      owner: 1,
      x: 340,
      y: 300,
      vx: 0,
      vy: 0,
      age: 0.2,
      maxAge: 2.5,
      pingTimer: 0.2,
    });
    stepMatch(st, { ...IDLE, aimAngle: 0, fire: true }, IDLE, 1 / 60);
    expect(st.operators[1].decoysBaited).toBe(1);
    expect(st.operators[1].score).toBeGreaterThanOrEqual(150);
    expect(st.callout?.headline).toContain("BAITED");
  });

  it("Sprint generates sonar ripples while silent walking stays completely acoustically dark", () => {
    const sprintState = createMatchState("nexus-grid", "2p-duel", "P1", "P2", "playing");
    const silentState = createMatchState("nexus-grid", "2p-duel", "P1", "P2", "playing");

    for (let f = 0; f < 30; f++) {
      stepMatch(sprintState, { ...IDLE, moveX: 1, silent: false }, IDLE, 1 / 60);
      stepMatch(silentState, { ...IDLE, moveX: 1, silent: true }, IDLE, 1 / 60);
    }

    expect(sprintState.ripples.length).toBeGreaterThan(0);
    expect(silentState.ripples.length).toBe(0);
  });

  it("Decoy Pulse spawns a moving holographic orb that emits deceptive sonar ripples away from caster", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "P1", "P2", "playing");
    stepMatch(st, { ...IDLE, aimAngle: 0, decoy: true }, IDLE, 1 / 60);
    expect(st.decoys.length).toBe(1);

    const startX = st.decoys[0].x;
    for (let f = 0; f < 25; f++) {
      stepMatch(st, IDLE, IDLE, 1 / 60);
    }
    expect(st.decoys[0].x).toBeGreaterThan(startX + 40);
    expect(st.ripples.some((r) => r.isDecoy && r.owner === 0)).toBe(true);
  });

  it("Wallbang kill triggers Slow-Mo X-Ray Killcam, increments wallbang stat & records replay buffer", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "P1", "P2", "playing");
    // Place P1 & P2 across the pierceable top glass baffle (x=464..496, y=98..184)
    st.operators[0].x = 410;
    st.operators[0].y = 140;
    st.operators[1].x = 550;
    st.operators[1].y = 140;

    // Warm killcam buffer for 10 ticks
    for (let f = 0; f < 10; f++) stepMatch(st, IDLE, IDLE, 1 / 60);
    // Fire directly through acoustic glass!
    stepMatch(st, { ...IDLE, aimAngle: 0, fire: true }, IDLE, 1 / 60);

    expect(st.operators[1].alive).toBe(false);
    expect(st.operators[0].wallbangs).toBe(1);
    expect(st.operators[0].roundsWon).toBe(1);
    expect(st.phase).toBe("killcam");
    expect(st.killcamBuffer.length).toBeGreaterThanOrEqual(11);
    expect(st.killcamHeadline).toContain("WALLBANG");
  });

  it("60Hz Lockstep Determinism: identical inputs produce bit-identical state and killcam frames", () => {
    const sA = createMatchState("echo-vault", "1p-ai", "ALPHA", "GHOST", "playing");
    const sB = createMatchState("echo-vault", "1p-ai", "ALPHA", "GHOST", "playing");

    for (let f = 0; f < 90; f++) {
      const inp = {
        moveX: f < 45 ? 1 : 0,
        moveY: f >= 45 ? 1 : 0,
        aimAngle: 0.3,
        silent: f % 10 < 3,
        fire: f === 50,
        decoy: f === 20,
      };
      stepMatch(sA, inp, null, 1 / 60);
      stepMatch(sB, inp, null, 1 / 60);
    }

    expect(sA.operators[0].x).toBe(sB.operators[0].x);
    expect(sA.operators[1].x).toBe(sB.operators[1].x);
    expect(sA.operators[1].y).toBe(sB.operators[1].y);
    expect(sA.tensionScore).toBe(sB.tensionScore);
    expect(sA.killcamBuffer.length).toBe(sB.killcamBuffer.length);
  });

  it("Vision cone rejects targets behind observer even with unobstructed LOS", () => {
    const arena = getArenaById("nexus-grid");
    // Facing right (0 rad), target is 140px behind (to the left)
    expect(isTargetVisibleInCone(arena, 300, 200, 0, 160, 200)).toBe(false);
    // Target 140px ahead is visible
    expect(isTargetVisibleInCone(arena, 300, 200, 0, 440, 200)).toBe(true);
  });

  it("Shooting acoustic glass shatters the panel permanently for the round & spawns 18 neon shards", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "P1", "P2", "playing");
    st.operators[0].x = 410;
    st.operators[0].y = 140;
    st.operators[1].x = 850;
    st.operators[1].y = 500;
    stepMatch(st, { ...IDLE, aimAngle: 0, fire: true }, IDLE, 1 / 60);

    expect(st.shatteredWallIndices.length).toBe(1);
    expect(st.shards.length).toBe(18);
    expect(st.shakePower).toBeGreaterThan(5);
  });

  it("Live Mic Voice-Sonar exposes operator with VOICE PING ripple & callout", () => {
    const st = createMatchState("nexus-grid", "1p-ai", "ACE", "GHOST", "playing");
    triggerVoiceSonar(st, 0);
    expect(st.ripples.some((r) => r.isVoice && r.owner === 0)).toBe(true);
    expect(st.callout?.headline).toContain("VOICE LEAK");
  });

  it("Champion Ghost DNA boss mode & Playstyle Archetype classification work deterministically", () => {
    const ghost = loadChampionGhost();
    const st = createMatchState("nexus-grid", "ghost-boss", "ACE", ghost.tag, "playing");
    for (let f = 0; f < 30; f++) {
      stepMatch(st, { ...IDLE, moveX: 1, silent: true }, null, 1 / 60, ghost);
    }
    expect(st.recordedSamples.length).toBeGreaterThanOrEqual(4);
    expect(
      classifyPlaystyle({
        silentTicks: 180,
        totalTicks: 240,
        decoysUsed: 1,
        decoysBaited: 0,
        wallbangs: 0,
        blindKills: 1,
        shotsFired: 2,
        roundsWon: 2,
      }).title
    ).toBe("SILENT ASSASSIN");
  });

  it("OVERDRIVE EMP CORE spawns at 12s remaining and grants +250 & X-Ray sweep on capture", () => {
    const st = createMatchState("nexus-grid", "1p-ai", "ACE", "GHOST", "playing");
    st.roundClockSec = 12.01;
    stepMatch(st, IDLE, IDLE, 1 / 60);
    expect(st.empCore.active).toBe(true);

    // Move ACE onto EMP Core
    st.operators[0].x = st.empCore.x;
    st.operators[0].y = st.empCore.y;
    stepMatch(st, IDLE, IDLE, 1 / 60);
    expect(st.empCore.active).toBe(false);
    expect(st.empCore.capturedBy).toBe(0);
    expect(st.empCore.revealTimerSec).toBeGreaterThan(2.0);
    expect(st.operators[0].score).toBe(250);
  });

  it("1st-order sonar ripples bounce off solid walls and return a thermal echolocation ping on covered opponents", () => {
    const st = createMatchState("nexus-grid", "1p-ai", "ACE", "BOT", "playing");
    st.operators[0].x = 340;
    st.operators[0].y = 300;
    st.operators[1].x = 530;
    st.operators[1].y = 300;
    // Emit a primary strong sonar ripple from P0
    st.ripples.push({
      id: 999,
      owner: 0,
      x: 340,
      y: 300,
      age: 0,
      maxAge: 1.0,
      maxRadius: 320,
      isDecoy: false,
      isShot: true,
    });
    let sawEchoRipple = false;
    let sawThermalPing = false;
    for (let i = 0; i < 60; i++) {
      stepMatch(st, IDLE, IDLE, 1 / 60);
      if (st.ripples.some((r) => r.isEcho)) sawEchoRipple = true;
      if (st.echoPings.length > 0) sawThermalPing = true;
    }
    expect(sawEchoRipple).toBe(true);
    expect(sawThermalPing).toBe(true);
  });

  it("1,000-tick multi-arena fuzz test across all 3 arenas never produces NaN or out-of-bounds coordinates", () => {
    for (const arenaId of ["nexus-grid", "echo-vault", "crossfire-lab"]) {
      const st = createMatchState(arenaId, "1p-ai", "ACE", "BOT", "playing");
      for (let t = 0; t < 360; t++) {
        const p0In = {
          moveX: Math.cos(t * 0.07),
          moveY: Math.sin(t * 0.09),
          aimAngle: t * 0.11,
          silent: t % 5 === 0,
          fire: t % 45 === 10,
          decoy: t % 120 === 20,
        };
        stepMatch(st, p0In, IDLE, 1 / 60);
        for (const op of st.operators) {
          expect(Number.isFinite(op.x)).toBe(true);
          expect(Number.isFinite(op.y)).toBe(true);
          expect(op.x).toBeGreaterThanOrEqual(0);
          expect(op.x).toBeLessThanOrEqual(1000);
          expect(op.y).toBeGreaterThanOrEqual(0);
          expect(op.y).toBeLessThanOrEqual(600);
        }
        if (st.phase !== "playing") break;
      }
    }
  });

  it("600-tick lockstep determinism: identical inputs produce bit-identical state across independent runs", () => {
    const run = () => {
      const st = createMatchState("nexus-grid", "1p-ai", "ACE", "BOT", "playing");
      for (let t = 0; t < 600; t++) {
        stepMatch(
          st,
          {
            moveX: Math.sin(t * 0.05),
            moveY: Math.cos(t * 0.04),
            aimAngle: t * 0.07,
            silent: t % 7 === 0,
            fire: t % 60 === 15,
            decoy: t % 180 === 30,
          },
          null,
          1 / 60
        );
      }
      return {
        p0: [st.operators[0].x, st.operators[0].y, st.operators[0].angle, st.operators[0].score],
        p1: [st.operators[1].x, st.operators[1].y, st.operators[1].angle, st.operators[1].score],
        tick: st.tick,
        phase: st.phase,
      };
    };
    expect(run()).toEqual(run());
  });

  it("v26.0 RICOCHET bank-shot reflects off boundary wall and scores RICOCHET BANK KILL (+600)", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "ACE", "GHOST", "playing");
    st.operators[0].kit = "ricochet";
    st.operators[0].x = 120;
    st.operators[0].y = 120;
    st.operators[1].x = 360;
    st.operators[1].y = 120;
    // Shoot at -45 deg up into top arena wall (y=0) at x=240 -> reflects at +45 deg straight into (360, 120)!
    stepMatch(
      st,
      { moveX: 0, moveY: 0, aimAngle: -Math.PI / 4, silent: false, fire: true, decoy: false },
      { moveX: 0, moveY: 0, aimAngle: Math.PI, silent: false, fire: false, decoy: false },
      1 / 60
    );
    expect(st.operators[1].alive).toBe(false);
    expect(st.beams.some((b) => b.isRicochet)).toBe(true);
    expect(st.killcamHeadline).toContain("RICOCHET BANK KILL");
    expect(st.killShockwave).not.toBeNull();
    expect(st.hitstopSec).toBeGreaterThan(0);
  });

  it("v26.0 PHANTOM DASH leaves neon trails and silently slices nearby opponent", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "ACE", "GHOST", "playing");
    st.operators[0].kit = "dash";
    st.operators[0].x = 120;
    st.operators[0].y = 120;
    st.operators[1].x = 210;
    st.operators[1].y = 120;
    stepMatch(
      st,
      { moveX: 0, moveY: 0, aimAngle: 0, silent: false, fire: true, decoy: false },
      { moveX: 0, moveY: 0, aimAngle: Math.PI, silent: false, fire: false, decoy: false },
      1 / 60
    );
    expect(st.dashTrails.length).toBeGreaterThan(0);
    expect(st.operators[1].alive).toBe(false);
    expect(st.killcamHeadline).toContain("PHANTOM BLADE SLASH");
  });

  it("v26.0 Sudden Death Plasma Ring shrinks below 8.0s and exposes out-of-bounds players", () => {
    const st = createMatchState("nexus-grid", "2p-duel", "ACE", "GHOST", "playing");
    st.roundClockSec = 4.0;
    st.tick = 19;
    st.operators[0].x = 60;
    st.operators[0].y = 60;
    stepMatch(
      st,
      { moveX: 0, moveY: 0, aimAngle: 0, silent: true, fire: false, decoy: false },
      { moveX: 0, moveY: 0, aimAngle: Math.PI, silent: true, fire: false, decoy: false },
      1 / 60
    );
    expect(st.suddenDeathRadius).toBeLessThan(350);
    expect(st.suddenDeathAnnounced).toBe(true);
    expect(st.ripples.some((r) => r.owner === 0 && r.isShot)).toBe(true);
  });
});
