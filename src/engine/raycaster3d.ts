import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";
import { WAVE_H, WAVE_W, type AcousticWaveField } from "./waveGrid";
import type { TimeReversalState } from "./timeReversal";

type WallRect = ArenaDef["walls"][number];

const CELL_W = ARENA_WIDTH / WAVE_W;
const CELL_H = ARENA_HEIGHT / WAVE_H;

export interface Ray3DColumn {
  dist: number;
  perpDist: number;
  hitX: number;
  hitY: number;
  hitWall: WallRect | null;
  isGlass: boolean;
  sideNormal: "x" | "y";
  /** Live PDE acoustic wave intensities sampled RIGHT AT THE 3D WALL SURFACE! */
  p1Wave: number;
  p2Wave: number;
  interWave: number;
  trmWave: number;
}

/**
 * Analytical Ray-vs-AABB intersection returning closest positive hit distance + surface normal.
 */
function intersectRayRect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  w: WallRect
): { t: number; side: "x" | "y" } | null {
  const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
  const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;

  const t1 = (w.x - ox) * invX;
  const t2 = (w.x + w.w - ox) * invX;
  const t3 = (w.y - oy) * invY;
  const t4 = (w.y + w.h - oy) * invY;

  const tminX = Math.min(t1, t2);
  const tmaxX = Math.max(t1, t2);
  const tminY = Math.min(t3, t4);
  const tmaxY = Math.max(t3, t4);

  const tEnter = Math.max(tminX, tminY);
  const tExit = Math.min(tmaxX, tmaxY);

  if (tExit < 0 || tEnter > tExit) return null;
  const t = tEnter >= 0 ? tEnter : tExit;
  if (t <= 0.5) return null;
  return { t, side: tminX > tminY ? "x" : "y" };
}

/**
 * Samples live 2D PDE wave amplitudes at a 3x3 neighborhood around (x, y) — stepping 1 cell off
 * the wall face toward the viewer so Neumann concrete walls pick up the exact incident acoustic wave!
 */
function sampleWallSurfaceAcoustics(
  field: AcousticWaveField,
  trm: TimeReversalState | null,
  hitX: number,
  hitY: number,
  dx: number,
  dy: number
): { p1Wave: number; p2Wave: number; interWave: number; trmWave: number } {
  // Step 9px back along ray so sample sits in the air cell right in front of the concrete face!
  const sx = Math.max(8, Math.min(ARENA_WIDTH - 9, hitX - dx * 9));
  const sy = Math.max(8, Math.min(ARENA_HEIGHT - 9, hitY - dy * 9));
  const gx = Math.max(1, Math.min(WAVE_W - 2, Math.floor(sx / CELL_W)));
  const gy = Math.max(1, Math.min(WAVE_H - 2, Math.floor(sy / CELL_H)));

  let p1 = 0;
  let p2 = 0;
  let inter = 0;
  let trmE = 0;

  for (let oy = -1; oy <= 1; oy++) {
    const row = (gy + oy) * WAVE_W;
    for (let ox = -1; ox <= 1; ox++) {
      const idx = row + gx + ox;
      p1 = Math.max(p1, Math.abs(field.curr0[idx]));
      p2 = Math.max(p2, Math.abs(field.curr1[idx]));
      inter = Math.max(inter, field.interference[idx]);
      if (trm?.active) {
        trmE = Math.max(trmE, Math.abs(trm.currTR[idx]));
      }
    }
  }

  return { p1Wave: p1, p2Wave: p2, interWave: inter, trmWave: trmE };
}

/**
 * TRUE 3D FIRST-PERSON ACOUSTIC-PDE RAYCASTER ("DAREDEVIL SONAR VISION")
 *
 * Casts `numColumns` perspective rays across the player's FOV into the 2D concrete/glass arena,
 * sampling live 2D Wave-Equation PDE pressure (Lime P1, Crimson P2, Gold Interference, Cyan TRM)
 * right on every 3D wall face! Walls stay pitch-black until real acoustic waves wash across them!
 */
export function castAcoustic3DFrame(
  arena: ArenaDef,
  camX: number,
  camY: number,
  camAngle: number,
  field: AcousticWaveField,
  trm: TimeReversalState | null,
  numColumns = 180,
  fovRad = 1.24
): Ray3DColumn[] {
  const cols: Ray3DColumn[] = new Array(numColumns);
  const maxDist = 1150;

  // Outer arena boundary walls as virtual rects so corridors close cleanly in 3D
  const bounds: WallRect[] = [
    { x: -16, y: 0, w: 16, h: ARENA_HEIGHT, pierceable: false },
    { x: ARENA_WIDTH, y: 0, w: 16, h: ARENA_HEIGHT, pierceable: false },
    { x: 0, y: -16, w: ARENA_WIDTH, h: 16, pierceable: false },
    { x: 0, y: ARENA_HEIGHT, w: ARENA_WIDTH, h: 16, pierceable: false },
  ];

  for (let i = 0; i < numColumns; i++) {
    const u = (i + 0.5) / numColumns - 0.5; // -0.5 .. +0.5
    const rayAngle = camAngle + u * fovRad;
    const dx = Math.cos(rayAngle);
    const dy = Math.sin(rayAngle);

    let bestT = maxDist;
    let bestWall: WallRect | null = null;
    let bestSide: "x" | "y" = "x";

    for (const w of arena.walls) {
      const h = intersectRayRect(camX, camY, dx, dy, w);
      if (h && h.t < bestT) {
        bestT = h.t;
        bestWall = w;
        bestSide = h.side;
      }
    }
    for (const bw of bounds) {
      const h = intersectRayRect(camX, camY, dx, dy, bw);
      if (h && h.t < bestT) {
        bestT = h.t;
        bestWall = bw;
        bestSide = h.side;
      }
    }

    const hitX = camX + dx * bestT;
    const hitY = camY + dy * bestT;
    // Correct fisheye distortion using cos(rayAngle - camAngle)
    const perpDist = Math.max(8, bestT * Math.cos(rayAngle - camAngle));
    const ac = sampleWallSurfaceAcoustics(field, trm, hitX, hitY, dx, dy);

    cols[i] = {
      dist: bestT,
      perpDist,
      hitX,
      hitY,
      hitWall: bestWall,
      isGlass: Boolean(bestWall?.pierceable),
      sideNormal: bestSide,
      ...ac,
    };
  }

  return cols;
}
