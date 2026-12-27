import { describe, expect, it } from "vitest";
import { getArenaById } from "../arena";
import {
  createAcousticWaveField,
  injectAcousticImpulse,
  rebuildWaveMaterials,
  sampleWaveEnergy,
  stepAcousticWaveField,
} from "../waveGrid";

describe("SIGNAL ZERO v6 — 2D PDE Acoustic Wave-Equation Physics Verification", () => {
  it("CFL-stable 2D wave solver stays bounded with zero NaN across 400 steps", () => {
    const arena = getArenaById("nexus-grid");
    const field = createAcousticWaveField(arena);
    injectAcousticImpulse(field, 250, 300, 3.2, 0);

    for (let i = 0; i < 400; i++) {
      stepAcousticWaveField(field, 2);
    }

    for (let i = 0; i < field.curr.length; i++) {
      expect(Number.isFinite(field.curr[i])).toBe(true);
      expect(Math.abs(field.curr[i])).toBeLessThanOrEqual(4.5);
    }
  });

  it("Concrete bunker blocks direct acoustic transmission while open flank carries diffracted wavefront", () => {
    const arena = getArenaById("nexus-grid");
    const field = createAcousticWaveField(arena);
    // Emit right in front of the central concrete bunker (x=470..530, y=220..380)
    injectAcousticImpulse(field, 430, 300, 3.5, 0);

    let maxBehindBunker = 0;
    let maxOpenCorridor = 0;
    for (let i = 0; i < 35; i++) {
      stepAcousticWaveField(field, 2);
      maxBehindBunker = Math.max(maxBehindBunker, sampleWaveEnergy(field, 565, 300));
      maxOpenCorridor = Math.max(maxOpenCorridor, sampleWaveEnergy(field, 430, 175));
    }

    expect(maxOpenCorridor).toBeGreaterThan(0.25);
    expect(maxBehindBunker).toBeLessThan(maxOpenCorridor * 0.45);
  });

  it("Shattering an acoustic glass baffle measurably increases wave energy leaking through the breach", () => {
    const arena = getArenaById("nexus-grid");
    const glassIdx = arena.walls.findIndex((w) => w.pierceable && w.x < 400);
    expect(glassIdx).toBeGreaterThanOrEqual(0);
    const gw = arena.walls[glassIdx];

    const intactField = createAcousticWaveField(arena, []);
    const shatteredField = createAcousticWaveField(arena, []);
    rebuildWaveMaterials(shatteredField, arena, [glassIdx]);

    const srcX = gw.x - 24;
    const probeX = gw.x + gw.w + 24;
    const cy = gw.y + gw.h / 2;

    injectAcousticImpulse(intactField, srcX, cy, 3.5, 0);
    injectAcousticImpulse(shatteredField, srcX, cy, 3.5, 0);

    let peakIntact = 0;
    let peakShattered = 0;
    for (let i = 0; i < 25; i++) {
      stepAcousticWaveField(intactField, 2);
      stepAcousticWaveField(shatteredField, 2);
      peakIntact = Math.max(peakIntact, sampleWaveEnergy(intactField, probeX, cy));
      peakShattered = Math.max(peakShattered, sampleWaveEnergy(shatteredField, probeX, cy));
    }

    expect(peakShattered).toBeGreaterThan(peakIntact * 1.15);
  });
});
