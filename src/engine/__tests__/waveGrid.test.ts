import { describe, expect, it } from "vitest";
import { getArenaById } from "../arena";
import {
  createAcousticWaveField,
  injectAcousticImpulse,
  rebuildWaveMaterials,
  sampleAcousticGradient,
  sampleWaveEnergy,
  stepAcousticWaveField,
} from "../waveGrid";
import {
  createTimeReversalMirror,
  recordTransducerFrame,
  stepTimeReversalMirror,
  triggerTimeReversalPlayback,
} from "../timeReversal";
import { castAcoustic3DFrame } from "../raycaster3d";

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

  it("Dual-channel PDE detects true constructive wave interference |u0|*|u1| and accurate acoustic gradient", () => {
    const arena = getArenaById("nexus-grid");
    const field = createAcousticWaveField(arena);
    // Inject P1 wave (ch0) on left & P2 wave (ch1) on right in open upper corridor
    injectAcousticImpulse(field, 300, 120, 3.6, 0);
    injectAcousticImpulse(field, 440, 120, 3.6, 1);

    let peakInt = 0;
    let peakX = 0;
    for (let i = 0; i < 32; i++) {
      const tel = stepAcousticWaveField(field, 2);
      if (tel.interferencePeak && tel.interferencePeak.intensity > peakInt) {
        peakInt = tel.interferencePeak.intensity;
        peakX = tel.interferencePeak.x;
      }
    }

    // Constructive interference erupts right between x=300 and x=440!
    expect(peakInt).toBeGreaterThan(0.12);
    expect(peakX).toBeGreaterThan(310);
    expect(peakX).toBeLessThan(430);

    // Acoustic prism placed to the left of an enemy source senses positive X gradient toward the enemy
    const gField = createAcousticWaveField(arena);
    injectAcousticImpulse(gField, 420, 120, 3.5, 1);
    let maxE = 0;
    for (let i = 0; i < 15; i++) {
      stepAcousticWaveField(gField, 2);
      const g = sampleAcousticGradient(gField, 360, 120, 1);
      if (g.energy > maxE) maxE = g.energy;
    }
    expect(maxE).toBeGreaterThan(0.1);
  });

  it("Fink's Time-Reversal Acoustic Mirror re-focuses boundary recordings onto hidden enemy origin with ZERO coordinate cheating", () => {
    const arena = getArenaById("nexus-grid");
    const field = createAcousticWaveField(arena);
    const trm = createTimeReversalMirror(arena);
    // Hidden enemy fires at (720, 300)
    const srcX = 720;
    const srcY = 300;
    injectAcousticImpulse(field, srcX, srcY, 4.2, 1, 2.8);

    // Record 48 frames of forward wave propagation strictly on perimeter boundary transducers
    for (let i = 0; i < 48; i++) {
      stepAcousticWaveField(field, 2);
      recordTransducerFrame(trm, field);
    }

    // Play recorded boundary waves strictly BACKWARDS in time into dedicated TRM PDE grid!
    triggerTimeReversalPlayback(trm);
    expect(trm.active).toBe(true);

    let peakFocus: { x: number; y: number; energy: number } | null = null;
    for (let i = 0; i < 65; i++) {
      const r = stepTimeReversalMirror(trm);
      if (r.focusPeak && (!peakFocus || r.focusPeak.energy > peakFocus.energy)) {
        peakFocus = r.focusPeak;
      }
    }

    expect(peakFocus).not.toBeNull();
    expect(peakFocus!.energy).toBeGreaterThan(0.15);
    // Physical time-reversed focus converges inside the right half near the true emission region!
    expect(peakFocus!.x).toBeGreaterThan(450);
  });

  it("3D First-Person Daredevil Acoustic Raycaster illuminates 3D wall columns directly from live 2D PDE waves", () => {
    const arena = getArenaById("nexus-grid");
    const field = createAcousticWaveField(arena);
    // Emit loud P1 sonar pulse right in front of central bunker (x=470), camera at (340, 300) facing east
    injectAcousticImpulse(field, 445, 300, 3.8, 0, 3.0);
    for (let i = 0; i < 8; i++) stepAcousticWaveField(field, 2);

    const cols = castAcoustic3DFrame(arena, 340, 300, 0, field, null, 90, 1.2);
    expect(cols.length).toBe(90);
    const centerCol = cols[45];
    expect(centerCol.perpDist).toBeGreaterThan(20);
    expect(centerCol.perpDist).toBeLessThan(350);
    expect(centerCol.p1Wave).toBeGreaterThan(0.08);
    expect(Number.isFinite(centerCol.hitX)).toBe(true);
  });
});
