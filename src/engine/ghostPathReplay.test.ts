import { describe, expect, it } from "vitest";
import { buildNearMissShowcaseReplay, extractGhostReplay } from "./ghostPathReplay";
import { pollBoothGamepads } from "./gamepad";
import type { KillcamFrame } from "./simulation";

function makeFrame(tick: number, p0x: number, p0y: number, p1x: number, p1y: number, alive = true): KillcamFrame {
  return {
    tick,
    p0: { x: p0x, y: p0y, angle: 0, alive, silent: false },
    p1: { x: p1x, y: p1y, angle: Math.PI, alive, silent: false },
    ripples: [],
    beams: [],
    decoys: [],
  };
}

describe("SIGNAL ZERO v3.0 Lights-On Ghost-Path Replay & Booth Gamepad", () => {
  it("extracts full stealth trails and detects close-call near-misses in the dark", () => {
    const frames: KillcamFrame[] = [];
    for (let i = 0; i < 60; i++) {
      // Players cross right past each other at tick 30 (~55px = 1.0m apart!)
      const p0x = 100 + i * 8;
      const p1x = 580 - i * 8;
      frames.push(makeFrame(i, p0x, 220, p1x, 275, true));
    }
    const res = extractGhostReplay(frames);
    expect(res.p0Trail.length).toBeGreaterThan(20);
    expect(res.p1Trail.length).toBeGreaterThan(20);
    expect(res.nearMisses.length).toBe(1);
    expect(res.nearMisses[0].distMeters).toBeCloseTo(1.0, 1);
    expect(res.closestMeters).toBeCloseTo(1.0, 1);
  });

  it("ignores near-misses when players stay far apart across the entire round", () => {
    const frames = [makeFrame(0, 80, 100, 820, 450), makeFrame(1, 90, 100, 810, 450)];
    const res = extractGhostReplay(frames);
    expect(res.nearMisses.length).toBe(0);
    expect(res.closestMeters).toBeGreaterThan(10);
  });

  it("polls gamepads safely in headless/non-gamepad environments", () => {
    const gp = pollBoothGamepads();
    expect(gp.connectedCount).toBe(0);
    expect(gp.p0).toBeNull();
    expect(gp.p1).toBeNull();
  });

  it("builds a deterministic 1-click 5s Near-Miss Showcase replay with < 1.5m crossing", () => {
    const frames = buildNearMissShowcaseReplay();
    expect(frames.length).toBe(130);
    const summary = extractGhostReplay(frames);
    expect(summary.nearMisses.length).toBeGreaterThanOrEqual(1);
    expect(summary.closestMeters).not.toBeNull();
    expect(summary.closestMeters!).toBeLessThan(1.5);
  });
});
