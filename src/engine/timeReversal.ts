import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";
import {
  createAcousticWaveField,
  MAT_CONCRETE,
  MAT_GLASS,
  rebuildWaveMaterials,
  WAVE_H,
  WAVE_W,
  type AcousticWaveField,
} from "./waveGrid";

const CELL_W = ARENA_WIDTH / WAVE_W;
const CELL_H = ARENA_HEIGHT / WAVE_H;
const TRM_HISTORY_LEN = 50;

export interface Transducer {
  gx: number;
  gy: number;
}

export interface TimeReversalState {
  arenaId: string;
  transducers: Transducer[];
  /** Ring buffer: [frameIdx][transducerIdx] recording raw enemy PDE pressure u1(t) */
  history: Float32Array[];
  writeHead: number;
  recordedFrames: number;
  /** Dedicated Time-Reversed back-propagation PDE field (active during playback!) */
  active: boolean;
  playbackRemaining: number;
  playbackFrames: Float32Array[];
  currTR: Float32Array;
  prevTR: Float32Array;
  nextTR: Float32Array;
  material: Uint8Array;
  /** Converged physical focus peak purely from time-reversed PDE focusing (ZERO cheating!) */
  focusPeak: { x: number; y: number; energy: number } | null;
}

/**
 * Places 48 acoustic boundary transducers around the arena perimeter (avoiding concrete cells)
 * forming a true Fink Time-Reversal Acoustic Cavity!
 */
function buildPerimeterTransducers(material: Uint8Array): Transducer[] {
  const out: Transducer[] = [];
  const stepX = Math.floor((WAVE_W - 8) / 14);
  const stepY = Math.floor((WAVE_H - 8) / 10);

  for (let gx = 4; gx <= WAVE_W - 5; gx += stepX) {
    if (material[4 * WAVE_W + gx] !== MAT_CONCRETE) out.push({ gx, gy: 4 });
    if (material[(WAVE_H - 5) * WAVE_W + gx] !== MAT_CONCRETE) out.push({ gx, gy: WAVE_H - 5 });
  }
  for (let gy = 8; gy <= WAVE_H - 9; gy += stepY) {
    if (material[gy * WAVE_W + 4] !== MAT_CONCRETE) out.push({ gx: 4, gy });
    if (material[gy * WAVE_W + (WAVE_W - 5)] !== MAT_CONCRETE) out.push({ gx: WAVE_W - 5, gy });
  }
  return out;
}

export function createTimeReversalMirror(
  arena: ArenaDef,
  shatteredWallIndices: number[] = []
): TimeReversalState {
  const temp = createAcousticWaveField(arena, shatteredWallIndices);
  const transducers = buildPerimeterTransducers(temp.material);
  const history = Array.from({ length: TRM_HISTORY_LEN }, () => new Float32Array(transducers.length));
  const n = WAVE_W * WAVE_H;
  return {
    arenaId: arena.id,
    transducers,
    history,
    writeHead: 0,
    recordedFrames: 0,
    active: false,
    playbackRemaining: 0,
    playbackFrames: [],
    currTR: new Float32Array(n),
    prevTR: new Float32Array(n),
    nextTR: new Float32Array(n),
    material: new Uint8Array(temp.material),
    focusPeak: null,
  };
}

export function syncTimeReversalMaterials(
  trm: TimeReversalState,
  arena: ArenaDef,
  shatteredWallIndices: number[]
): void {
  const temp = createAcousticWaveField(arena, shatteredWallIndices);
  rebuildWaveMaterials(temp, arena, shatteredWallIndices);
  trm.material.set(temp.material);
}

/**
 * Records the instantaneous enemy PDE pressure u1(x_i, t) arriving at all perimeter transducers.
 */
export function recordTransducerFrame(trm: TimeReversalState, field: AcousticWaveField): void {
  const slot = trm.history[trm.writeHead];
  const src = field.curr1;
  for (let i = 0; i < trm.transducers.length; i++) {
    const tr = trm.transducers[i];
    slot[i] = src[tr.gy * WAVE_W + tr.gx];
  }
  trm.writeHead = (trm.writeHead + 1) % TRM_HISTORY_LEN;
  trm.recordedFrames = Math.min(TRM_HISTORY_LEN, trm.recordedFrames + 1);
}

/**
 * Triggers FINK'S TIME-REVERSAL ACOUSTIC MIRROR!
 * Snapshots the last N recorded boundary pressure frames and reverses them in time (t -> -t).
 * As the reversed boundary pressure propagates back into the 2D wave PDE, it physically
 * un-diffracts around concrete bunkers and collapses onto the hidden enemy's emission origin!
 */
export function triggerTimeReversalPlayback(trm: TimeReversalState): void {
  const count = Math.min(TRM_HISTORY_LEN, trm.recordedFrames);
  if (count < 4) return;
  const reversed: Float32Array[] = [];
  for (let k = 0; k < count; k++) {
    const idx = (trm.writeHead - 1 - k + TRM_HISTORY_LEN) % TRM_HISTORY_LEN;
    reversed.push(new Float32Array(trm.history[idx]));
  }
  trm.playbackFrames = reversed;
  trm.playbackRemaining = reversed.length;
  trm.active = true;
  trm.currTR.fill(0);
  trm.prevTR.fill(0);
  trm.nextTR.fill(0);
  trm.focusPeak = null;
}

/**
 * Advances the Time-Reversed back-propagation PDE by 1 frame (2 CFL-stable substeps).
 * Injects time-reversed boundary samples and tracks the strongest interior convergence focus!
 */
export function stepTimeReversalMirror(trm: TimeReversalState): {
  active: boolean;
  focusPeak: { x: number; y: number; energy: number } | null;
} {
  if (!trm.active) return { active: false, focusPeak: null };

  const W = WAVE_W;
  const H = WAVE_H;
  const mat = trm.material;

  // Inject next time-reversed boundary frame into perimeter transducers
  if (trm.playbackRemaining > 0) {
    const frameIdx = trm.playbackFrames.length - trm.playbackRemaining;
    const sample = trm.playbackFrames[frameIdx];
    for (let i = 0; i < trm.transducers.length; i++) {
      const tr = trm.transducers[i];
      const idx = tr.gy * W + tr.gx;
      // Amplify boundary re-emission (gain compensates for geometric 1/r spreading!)
      trm.currTR[idx] = Math.max(-4.5, Math.min(4.5, trm.currTR[idx] + sample[i] * 2.8));
    }
    trm.playbackRemaining -= 1;
  }

  for (let s = 0; s < 2; s++) {
    const curr = trm.currTR;
    const prev = trm.prevTR;
    const next = trm.nextTR;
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
        const damp = 0.012; // Low damping preserves crisp time-reversal refocusing!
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
    trm.prevTR = curr;
    trm.currTR = next;
    trm.nextTR = prev;
  }

  // Locate strongest INTERIOR convergence focus (excluding 10-cell rim around transducers)
  let maxE = 0;
  let bestIdx = -1;
  const c = trm.currTR;
  for (let y = 10; y < H - 10; y++) {
    const row = y * W;
    for (let x = 10; x < W - 10; x++) {
      const idx = row + x;
      if (mat[idx] === MAT_CONCRETE) continue;
      const e = Math.abs(c[idx]);
      if (e > maxE) {
        maxE = e;
        bestIdx = idx;
      }
    }
  }

  if (maxE > 0.12 && bestIdx >= 0) {
    const fx = ((bestIdx % W) + 0.5) * CELL_W;
    const fy = (Math.floor(bestIdx / W) + 0.5) * CELL_H;
    if (!trm.focusPeak || maxE > trm.focusPeak.energy * 0.85) {
      trm.focusPeak = { x: fx, y: fy, energy: maxE };
    }
  }

  // Terminate once playback finishes and residual field settles
  if (trm.playbackRemaining <= 0 && maxE < 0.03) {
    trm.active = false;
  }

  return { active: trm.active, focusPeak: trm.focusPeak };
}
