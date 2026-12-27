import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";

export const WAVE_W = 125;
export const WAVE_H = 75;
const CELL_W = ARENA_WIDTH / WAVE_W; // 8px per cell
const CELL_H = ARENA_HEIGHT / WAVE_H; // 8px per cell

/** Cell material types for the 2D Finite-Difference Acoustic Wave PDE */
export const MAT_AIR = 0;
export const MAT_GLASS = 1; // Partially transmissive acoustic glass (c = 0.55x, damps 25%)
export const MAT_CONCRETE = 2; // Rigid Neumann reflector (zero transmission, bounces waves!)

export interface AcousticWaveField {
  w: number;
  h: number;
  curr: Float32Array;
  prev: Float32Array;
  next: Float32Array;
  /** Signed ownership tint per cell (-1 = Red P2 acoustic energy, +1 = Acid-Lime P1 acoustic energy) */
  ownerField: Float32Array;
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
    curr: new Float32Array(n),
    prev: new Float32Array(n),
    next: new Float32Array(n),
    ownerField: new Float32Array(n),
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
          field.curr[row + gx] = 0;
          field.prev[row + gx] = 0;
        }
      }
    }
  }
}

/**
 * Injects a smooth Gaussian acoustic pressure impulse into the 2D Wave Equation PDE grid.
 * Automatically propagates, diffracts around corners, reflects off concrete bunkers,
 * and leaks through frosted glass or shattered wall breaches!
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
  const sign = owner === 0 ? 1 : -1;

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
      field.curr[idx] = Math.max(-4.5, Math.min(4.5, field.curr[idx] + add));
      field.ownerField[idx] = Math.max(-1, Math.min(1, field.ownerField[idx] * 0.4 + sign * falloff));
    }
  }
}

/**
 * Advances the 2D Damped Acoustic Wave PDE:
 *   u^{n+1} = (2 - damp)*u^n - (1 - damp)*u^{n-1} + c^2 * Laplacian(u^n)
 * Uses CFL-stable c^2 = 0.24 (< 0.5 stability bound) with rigid Neumann wall reflection!
 */
export function stepAcousticWaveField(
  field: AcousticWaveField,
  substeps = 2,
  enemyScatterPos?: { x: number; y: number; active: boolean }
): { enemyBackscatterEnergy: number } {
  const W = field.w;
  const H = field.h;
  const mat = field.material;
  let backscatter = 0;

  const ex = enemyScatterPos ? Math.floor(enemyScatterPos.x / CELL_W) : -1;
  const ey = enemyScatterPos ? Math.floor(enemyScatterPos.y / CELL_H) : -1;

  for (let s = 0; s < substeps; s++) {
    const curr = field.curr;
    const prev = field.prev;
    const next = field.next;
    const own = field.ownerField;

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
        // Rigid Neumann reflection: concrete neighbors mirror local pressure u (zero normal derivative!)
        const uL = mat[idx - 1] === MAT_CONCRETE ? u : curr[idx - 1];
        const uR = mat[idx + 1] === MAT_CONCRETE ? u : curr[idx + 1];
        const uU = mat[idx - W] === MAT_CONCRETE ? u : curr[idx - W];
        const uD = mat[idx + W] === MAT_CONCRETE ? u : curr[idx + W];

        const lap = uL + uR + uU + uD - 4 * u;
        const c2 = m === MAT_GLASS ? 0.11 : 0.24; // Acoustic glass slows & partially reflects sound
        const damp = m === MAT_GLASS ? 0.045 : 0.018;

        let val = (2 - damp) * u - (1 - damp) * prev[idx] + c2 * lap;
        // Soft saturation clamp guarantees absolute numerical stability
        if (val > 4.5) val = 4.5;
        else if (val < -4.5) val = -4.5;
        next[idx] = val;

        // Diffuse acoustic ownership tint smoothly along wavefront
        own[idx] =
          (own[idx] * 0.56 +
            (own[idx - 1] + own[idx + 1] + own[idx - W] + own[idx + W]) * 0.11) *
          0.996;
      }
    }

    // Absorbing outer arena rim (prevents endless box ringing)
    for (let x = 0; x < W; x++) {
      next[x] = 0;
      next[(H - 1) * W + x] = 0;
    }
    for (let y = 0; y < H; y++) {
      next[y * W] = 0;
      next[y * W + (W - 1)] = 0;
    }

    // Rotate buffers in-place (zero GC allocations per frame!)
    field.prev = curr;
    field.curr = next;
    field.next = prev;

    // Measure incident wave energy hitting an active opponent body (for physical echolocation return!)
    if (enemyScatterPos?.active && ex > 1 && ex < W - 2 && ey > 1 && ey < H - 2) {
      const eIdx = ey * W + ex;
      backscatter = Math.max(backscatter, Math.abs(field.curr[eIdx]));
    }
  }

  return { enemyBackscatterEnergy: backscatter };
}

/** Sample acoustic pressure magnitude at arena pixel coordinates (x, y) */
export function sampleWaveEnergy(field: AcousticWaveField, arenaX: number, arenaY: number): number {
  const gx = Math.max(0, Math.min(WAVE_W - 1, Math.floor(arenaX / CELL_W)));
  const gy = Math.max(0, Math.min(WAVE_H - 1, Math.floor(arenaY / CELL_H)));
  return Math.abs(field.curr[gy * WAVE_W + gx]);
}
