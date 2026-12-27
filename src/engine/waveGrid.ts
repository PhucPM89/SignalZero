import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";

export const WAVE_W = 125;
export const WAVE_H = 75;
const CELL_W = ARENA_WIDTH / WAVE_W; // 8px per cell
const CELL_H = ARENA_HEIGHT / WAVE_H; // 8px per cell

/** Cell material types for the 2D Finite-Difference Acoustic Wave PDE */
export const MAT_AIR = 0;
export const MAT_GLASS = 1; // Partially transmissive acoustic glass (c = 0.55x, damps 25%)
export const MAT_CONCRETE = 2; // Rigid Neumann reflector (zero transmission, bounces waves!)

export interface AcousticPrism {
  id: number;
  owner: 0 | 1;
  x: number;
  y: number;
  age: number;
  maxAge: number;
  triggeredEnergy: number;
  /** Acoustic gradient unit vector pointing along the corridor toward the incoming enemy wave */
  gradX: number;
  gradY: number;
}

export interface WaveStepTelemetry {
  enemyBackscatterEnergy: number;
  p1Energy: number;
  p2Energy: number;
  interferenceEnergy: number;
  interferencePeak: { x: number; y: number; intensity: number } | null;
}

export interface AcousticWaveField {
  w: number;
  h: number;
  /** Independent Channel 0 (P1 Acid-Lime) PDE pressure buffers */
  curr0: Float32Array;
  prev0: Float32Array;
  next0: Float32Array;
  /** Independent Channel 1 (P2 Thermal-Crimson) PDE pressure buffers */
  curr1: Float32Array;
  prev1: Float32Array;
  next1: Float32Array;
  /** Combined views kept for backwards compatibility & direct energy inspection */
  curr: Float32Array;
  ownerField: Float32Array;
  /** True local constructive interference product |u0| * |u1| (Golden Phase-Resonance!) */
  interference: Float32Array;
  material: Uint8Array;
}

export function createAcousticWaveField(
  arena: ArenaDef,
  shatteredWallIndices: number[] = []
): AcousticWaveField {
  const n = WAVE_W * WAVE_H;
  const field: AcousticWaveField = {
    w: WAVE_W,
    h: WAVE_H,
    curr0: new Float32Array(n),
    prev0: new Float32Array(n),
    next0: new Float32Array(n),
    curr1: new Float32Array(n),
    prev1: new Float32Array(n),
    next1: new Float32Array(n),
    curr: new Float32Array(n),
    ownerField: new Float32Array(n),
    interference: new Float32Array(n),
    material: new Uint8Array(n),
  };
  rebuildWaveMaterials(field, arena, shatteredWallIndices);
  return field;
}

export function rebuildWaveMaterials(
  field: AcousticWaveField,
  arena: ArenaDef,
  shatteredWallIndices: number[] = []
): void {
  const shattered = new Set(shatteredWallIndices);
  field.material.fill(MAT_AIR);

  for (let idx = 0; idx < arena.walls.length; idx++) {
    if (shattered.has(idx)) continue;
    const w = arena.walls[idx];
    const mat = w.pierceable ? MAT_GLASS : MAT_CONCRETE;
    const x0 = Math.max(1, Math.floor(w.x / CELL_W));
    const x1 = Math.min(WAVE_W - 2, Math.ceil((w.x + w.w) / CELL_W));
    const y0 = Math.max(1, Math.floor(w.y / CELL_H));
    const y1 = Math.min(WAVE_H - 2, Math.ceil((w.y + w.h) / CELL_H));
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * WAVE_W;
      for (let gx = x0; gx <= x1; gx++) {
        field.material[row + gx] = mat;
        if (mat === MAT_CONCRETE) {
          field.curr0[row + gx] = 0;
          field.prev0[row + gx] = 0;
          field.curr1[row + gx] = 0;
          field.prev1[row + gx] = 0;
          field.curr[row + gx] = 0;
          field.interference[row + gx] = 0;
        }
      }
    }
  }
}

/**
 * Injects a smooth Gaussian acoustic pressure impulse into the owner's independent 2D PDE channel.
 * Channel 0 (P1) and Channel 1 (P2) propagate independently and interfere constructively on contact!
 */
export function injectAcousticImpulse(
  field: AcousticWaveField,
  arenaX: number,
  arenaY: number,
  amplitude: number,
  owner: 0 | 1,
  radiusCells = 2.4
): void {
  const cx = Math.floor(arenaX / CELL_W);
  const cy = Math.floor(arenaY / CELL_H);
  const r = Math.ceil(radiusCells);
  const target = owner === 0 ? field.curr0 : field.curr1;

  for (let dy = -r; dy <= r; dy++) {
    const gy = cy + dy;
    if (gy <= 1 || gy >= WAVE_H - 2) continue;
    for (let dx = -r; dx <= r; dx++) {
      const gx = cx + dx;
      if (gx <= 1 || gx >= WAVE_W - 2) continue;
      const idx = gy * WAVE_W + gx;
      if (field.material[idx] === MAT_CONCRETE) continue;
      const d2 = dx * dx + dy * dy;
      const falloff = Math.exp(-d2 / (radiusCells * radiusCells * 0.55));
      const add = amplitude * falloff;
      target[idx] = Math.max(-4.5, Math.min(4.5, target[idx] + add));
    }
  }
}

function stepSingleChannel(
  curr: Float32Array,
  prev: Float32Array,
  next: Float32Array,
  mat: Uint8Array,
  W: number,
  H: number
): void {
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const idx = row + x;
      const m = mat[idx];
      if (m === MAT_CONCRETE) {
        next[idx] = 0;
        continue;
      }
      const u = curr[idx];
      const uL = mat[idx - 1] === MAT_CONCRETE ? u : curr[idx - 1];
      const uR = mat[idx + 1] === MAT_CONCRETE ? u : curr[idx + 1];
      const uU = mat[idx - W] === MAT_CONCRETE ? u : curr[idx - W];
      const uD = mat[idx + W] === MAT_CONCRETE ? u : curr[idx + W];

      const lap = uL + uR + uU + uD - 4 * u;
      const c2 = m === MAT_GLASS ? 0.11 : 0.24;
      const damp = m === MAT_GLASS ? 0.045 : 0.019;

      let val = (2 - damp) * u - (1 - damp) * prev[idx] + c2 * lap;
      if (val > 4.5) val = 4.5;
      else if (val < -4.5) val = -4.5;
      next[idx] = val;
    }
  }
  for (let x = 0; x < W; x++) {
    next[x] = 0;
    next[(H - 1) * W + x] = 0;
  }
  for (let y = 0; y < H; y++) {
    next[y * W] = 0;
    next[y * W + (W - 1)] = 0;
  }
}

/**
 * Advances BOTH independent 2D Acoustic Wave PDE channels simultaneously and computes
 * true constructive wave interference |u0(x,y)| * |u1(x,y)| for Golden Phase-Overcharge!
 */
export function stepAcousticWaveField(
  field: AcousticWaveField,
  substeps = 2,
  enemyScatterPos?: { x: number; y: number; active: boolean }
): WaveStepTelemetry {
  const W = field.w;
  const H = field.h;
  const mat = field.material;
  let backscatter = 0;

  const ex = enemyScatterPos ? Math.floor(enemyScatterPos.x / CELL_W) : -1;
  const ey = enemyScatterPos ? Math.floor(enemyScatterPos.y / CELL_H) : -1;

  for (let s = 0; s < substeps; s++) {
    stepSingleChannel(field.curr0, field.prev0, field.next0, mat, W, H);
    stepSingleChannel(field.curr1, field.prev1, field.next1, mat, W, H);

    // Zero-GC buffer rotation
    const oldPrev0 = field.prev0;
    field.prev0 = field.curr0;
    field.curr0 = field.next0;
    field.next0 = oldPrev0;

    const oldPrev1 = field.prev1;
    field.prev1 = field.curr1;
    field.curr1 = field.next1;
    field.next1 = oldPrev1;

    if (enemyScatterPos?.active && ex > 1 && ex < W - 2 && ey > 1 && ey < H - 2) {
      const eIdx = ey * W + ex;
      backscatter = Math.max(backscatter, Math.abs(field.curr0[eIdx]));
    }
  }

  // Fuse channels for oscilloscope telemetry & exact constructive interference locus
  let p1Sum = 0;
  let p2Sum = 0;
  let intSum = 0;
  let maxInt = 0;
  let maxIntIdx = -1;

  const c0 = field.curr0;
  const c1 = field.curr1;
  const comb = field.curr;
  const own = field.ownerField;
  const interf = field.interference;
  const n = W * H;

  for (let i = 0; i < n; i++) {
    const a0 = Math.abs(c0[i]);
    const a1 = Math.abs(c1[i]);
    const sum = a0 + a1;
    comb[i] = sum;
    if (sum > 1e-4) {
      own[i] = (a0 - a1) / sum; // +1 pure P1 lime, -1 pure P2 crimson, 0 exact collision
    } else {
      own[i] = 0;
    }
    const prod = a0 * a1;
    interf[i] = prod;
    p1Sum += a0;
    p2Sum += a1;
    intSum += prod;
    if (prod > maxInt) {
      maxInt = prod;
      maxIntIdx = i;
    }
  }

  const interferencePeak =
    maxInt > 0.08 && maxIntIdx >= 0
      ? {
          x: ((maxIntIdx % W) + 0.5) * CELL_W,
          y: (Math.floor(maxIntIdx / W) + 0.5) * CELL_H,
          intensity: maxInt,
        }
      : null;

  return {
    enemyBackscatterEnergy: backscatter,
    p1Energy: Math.min(1, p1Sum / 260),
    p2Energy: Math.min(1, p2Sum / 260),
    interferenceEnergy: Math.min(1, intSum / 28),
    interferencePeak,
  };
}

/** Sample total or channel-specific acoustic pressure magnitude at arena pixel coordinates (x, y) */
export function sampleWaveEnergy(
  field: AcousticWaveField,
  arenaX: number,
  arenaY: number,
  channel: "both" | 0 | 1 = "both"
): number {
  const gx = Math.max(0, Math.min(WAVE_W - 1, Math.floor(arenaX / CELL_W)));
  const gy = Math.max(0, Math.min(WAVE_H - 1, Math.floor(arenaY / CELL_H)));
  const idx = gy * WAVE_W + gx;
  if (channel === 0) return Math.abs(field.curr0[idx]);
  if (channel === 1) return Math.abs(field.curr1[idx]);
  return field.curr[idx];
}

/**
 * Computes the spatial acoustic energy gradient (gradX, gradY) of an enemy's PDE channel
 * at a given Acoustic Prism or AI Sensor location — points directly up the diffraction wavefront!
 */
export function sampleAcousticGradient(
  field: AcousticWaveField,
  arenaX: number,
  arenaY: number,
  targetChannel: 0 | 1
): { energy: number; gradX: number; gradY: number } {
  const gx = Math.max(2, Math.min(WAVE_W - 3, Math.floor(arenaX / CELL_W)));
  const gy = Math.max(2, Math.min(WAVE_H - 3, Math.floor(arenaY / CELL_H)));
  const buf = targetChannel === 0 ? field.curr0 : field.curr1;
  const W = field.w;
  const c = Math.abs(buf[gy * W + gx]);
  const dx = Math.abs(buf[gy * W + gx + 2]) - Math.abs(buf[gy * W + gx - 2]);
  const dy = Math.abs(buf[(gy + 2) * W + gx]) - Math.abs(buf[(gy - 2) * W + gx]);
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return { energy: c, gradX: 0, gradY: 0 };
  return { energy: c, gradX: dx / len, gradY: dy / len };
}
