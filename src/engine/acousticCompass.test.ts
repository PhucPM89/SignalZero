import { describe, expect, it } from "vitest";
import { createMatchState } from "./simulation";
import { computeAcousticCompass, computeProximityMeters } from "./acousticCompass";

describe("SIGNAL ZERO v2.0 Noisy-Hall Acoustic Compass & Crowd Proximity", () => {
  it("never leaks silent enemy position when zero opponent ripples exist", () => {
    const st = createMatchState("nexus", "1p-ai", "ACE");
    st.phase = "playing";
    st.ripples = [
      { id: 1, owner: 0, x: 200, y: 200, age: 0.1, maxAge: 1.0, maxRadius: 240, isDecoy: false, isShot: false },
    ];
    expect(computeAcousticCompass(st)).toBeNull();
  });

  it("points accurately toward the strongest live enemy sound emission", () => {
    const st = createMatchState("nexus", "1p-ai", "ACE");
    st.phase = "playing";
    st.operators[0].x = 300;
    st.operators[0].y = 300;
    st.ripples = [
      { id: 2, owner: 1, x: 500, y: 300, age: 0.1, maxAge: 1.0, maxRadius: 300, isDecoy: false, isShot: true },
    ];
    const cue = computeAcousticCompass(st);
    expect(cue).not.toBeNull();
    expect(Math.abs(cue!.angleRad)).toBeLessThan(0.05);
    expect(cue!.intensity).toBeGreaterThan(0.5);
    expect(cue!.kind).toBe("shot");
  });

  it("computes real booth proximity meters for Crowd X-Ray close-call alerts", () => {
    const st = createMatchState("nexus", "1p-ai", "ACE");
    st.phase = "playing";
    st.operators[0].x = 400;
    st.operators[0].y = 300;
    st.operators[1].x = 550;
    st.operators[1].y = 300;
    expect(computeProximityMeters(st)).toBe(1.5);
  });
});
