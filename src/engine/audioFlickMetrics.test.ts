import { describe, it, expect } from "vitest";
import {
  computeAngularErrorDeg,
  computeMouseOnlyVector,
  evaluateAudioFlickSkill,
} from "./audioFlickMetrics";

describe("SIGNAL ZERO v7.0 — 1-Hand Mouse Control & Pro Audio-Flick Skill Telemetry", () => {
  it("keeps player stationary inside deadzone, sneaks mid-range, and sprints far-range in 1-Hand Mouse Mode", () => {
    const still = computeMouseOnlyVector(300, 300, 330, 310);
    expect(still.moveX).toBe(0);
    expect(still.moveY).toBe(0);
    expect(still.silent).toBe(true);

    const sneak = computeMouseOnlyVector(300, 300, 410, 300);
    expect(sneak.moveX).toBeGreaterThan(0);
    expect(sneak.silent).toBe(true);

    const sprint = computeMouseOnlyVector(300, 300, 600, 300);
    expect(sprint.moveX).toBeCloseTo(1, 3);
    expect(sprint.silent).toBe(false);
  });

  it("grades fast blind audio-cue flicks accurately with wrapped angular error", () => {
    expect(computeAngularErrorDeg(Math.PI - 0.05, -Math.PI + 0.05)).toBeCloseTo(5.7, 0);

    const pro = evaluateAudioFlickSkill(
      [
        { reactionMs: 215, angularErrorDeg: 4.2, hit: true },
        { reactionMs: 255, angularErrorDeg: 6.1, hit: true },
      ],
      2
    );
    expect(pro.grade).toBe("S+");
    expect(pro.avgReactionMs).toBe(235);
    expect(pro.avgErrorDeg).toBeCloseTo(5.2, 1);
  });
});
