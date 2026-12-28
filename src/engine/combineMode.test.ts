import { describe, it, expect } from "vitest";
import { computeBinauralParams } from "./audio";
import {
  COMBINE_TOTAL_TARGETS,
  evaluateCombineShot,
  generateCombineTargets,
  summarizeCombineRun,
} from "./combineMode";

describe("SIGNAL ZERO v8.0 — Binaural HRTF (ITD/ILD) & 30s C9 Pro Audio-Flick Combine", () => {
  it("computes asymmetric Woodworth ITD delay & head-shadow low-pass cutoff for far ear", () => {
    const right = computeBinauralParams(1.0);
    expect(right.leftDelaySec).toBeCloseTo(0.00065, 5);
    expect(right.rightDelaySec).toBe(0);
    expect(right.leftLowpassHz).toBeLessThan(3500);
    expect(right.rightLowpassHz).toBe(14000);

    const center = computeBinauralParams(0);
    expect(center.leftDelaySec).toBe(0);
    expect(center.rightDelaySec).toBe(0);
    expect(center.leftLowpassHz).toBe(14000);
  });

  it("generates 5 blind targets in-bounds and awards S+ grade for fast, accurate blind flicks", () => {
    const targets = generateCombineTargets(42);
    expect(targets).toHaveLength(COMBINE_TOTAL_TARGETS);
    for (const t of targets) {
      expect(t.x).toBeGreaterThanOrEqual(110);
      expect(t.x).toBeLessThanOrEqual(890);
      expect(t.pan).toBeGreaterThanOrEqual(-1);
      expect(t.pan).toBeLessThanOrEqual(1);
    }

    const shots = targets.map((t) => {
      const armed = { ...t, cueAtMs: 1000 };
      return evaluateCombineShot(armed, t.x + 6, t.y - 4, 1260);
    });
    const summary = summarizeCombineRun(shots);
    expect(summary.hits).toBe(5);
    expect(summary.grade).toBe("S+");
    expect(summary.avgReactionMs).toBe(260);
    expect(summary.percentile).toBe(98);
  });
});
