import { describe, it, expect } from "vitest";
import { ARENAS } from "./arena";
import { WAVE_H, WAVE_W } from "./waveGrid";
import {
  buildObstacleMaskBytes,
  GPU_CELL_COUNT,
  GPU_CFL_C2,
  GPU_WAVE_H,
  GPU_WAVE_W,
  WebGL2WavePdeSolver,
} from "./webglWavePde";

describe("SIGNAL ZERO v10.0 — GPU WebGL2 Ping-Pong 2D Wave-Equation PDE (61,440 cells)", () => {
  it("satisfies 2D 5-point CFL numerical stability bound and exceeds CPU resolution by >6x", () => {
    expect(GPU_CFL_C2).toBeLessThanOrEqual(0.5);
    expect(GPU_CFL_C2).toBeGreaterThan(0);
    expect(GPU_CELL_COUNT).toBe(GPU_WAVE_W * GPU_WAVE_H);
    expect(GPU_CELL_COUNT / (WAVE_W * WAVE_H)).toBeGreaterThan(6.0);
  });

  it("rasterizes concrete (255) and frosted glass (128) obstacles accurately and clears shattered walls", () => {
    for (const arena of ARENAS) {
      const fullMask = buildObstacleMaskBytes(arena, []);
      let concreteCells = 0;
      let glassCells = 0;
      for (let i = 0; i < fullMask.length; i += 4) {
        if (fullMask[i] === 255) concreteCells += 1;
        if (fullMask[i] === 128) glassCells += 1;
      }
      expect(concreteCells).toBeGreaterThan(100);
      expect(glassCells).toBeGreaterThan(20);

      // Shattering every glass wall must zero out glass cells cleanly
      const glassIndices = arena.walls
        .map((w, idx) => (w.pierceable ? idx : -1))
        .filter((idx) => idx >= 0);
      const shatteredMask = buildObstacleMaskBytes(arena, glassIndices);
      let remGlass = 0;
      for (let i = 0; i < shatteredMask.length; i += 4) {
        if (shatteredMask[i] === 128) remGlass += 1;
      }
      expect(remGlass).toBe(0);
    }
  });

  it("degrades safely without throwing in headless Node/Vitest environment", () => {
    const solver = new WebGL2WavePdeSolver();
    expect(solver.isReady()).toBe(false);
    expect(solver.stepAndRender([{ x: 300, y: 300, amp: 1, owner: 0 }])).toBeNull();
  });
});
