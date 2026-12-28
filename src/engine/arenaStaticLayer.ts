import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "./arena";
import type { AcousticWaveField } from "./waveGrid";

// Precomputed 256-entry power lookup tables (eliminates ~34,200 Math.pow calls/frame in CPU PDE rasterizer)
const POW_135_LUT = new Float32Array(256);
const POW_125_LUT = new Float32Array(256);
const POW_130_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const x = i / 255;
  POW_135_LUT[i] = Math.pow(x, 1.35);
  POW_125_LUT[i] = Math.pow(x, 1.25);
  POW_130_LUT[i] = Math.pow(x, 1.3);
}

export interface BakedArenaLayers {
  floor: HTMLCanvasElement;
  walls: HTMLCanvasElement;
}

/**
 * Pre-bake static floor + steel plates AND static extruded walls/glass into two offscreen canvases
 * (preserving exact Z-order so dynamic raycast vision cones render cleanly between floor and walls).
 * Rebuilt ONLY when arenaId, shatteredWallIndices, or xray mode changes — replacing ~240 draw/clip/gradient
 * calls per frame with 2 offscreen drawImage blits.
 */
export function bakeStaticArenaLayers(
  baseArena: ArenaDef,
  shatteredSet: Set<number>,
  xray: boolean
): BakedArenaLayers {
  const floor = document.createElement("canvas");
  floor.width = ARENA_WIDTH;
  floor.height = ARENA_HEIGHT;
  const fctx = floor.getContext("2d");

  if (fctx) {
    fctx.fillStyle = xray ? "#0B0C10" : "#07080B";
    fctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Architectural concrete expansion joints (single batched path)
    fctx.strokeStyle = xray ? "rgba(255, 255, 255, 0.045)" : "rgba(255, 255, 255, 0.03)";
    fctx.lineWidth = 1;
    fctx.beginPath();
    for (let x = 0; x <= ARENA_WIDTH; x += 60) {
      fctx.moveTo(x, 0);
      fctx.lineTo(x, ARENA_HEIGHT);
    }
    for (let y = 0; y <= ARENA_HEIGHT; y += 60) {
      fctx.moveTo(0, y);
      fctx.lineTo(ARENA_WIDTH, y);
    }
    fctx.stroke();

    // Subtle Swiss architectural floor stencils
    fctx.save();
    fctx.font = "800 34px 'JetBrains Mono', monospace";
    fctx.fillStyle = "rgba(255, 255, 255, 0.028)";
    fctx.textAlign = "center";
    fctx.fillText("SEC-01", 190, 82);
    fctx.fillText("SEC-02", ARENA_WIDTH - 190, ARENA_HEIGHT - 46);
    fctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
    fctx.beginPath();
    fctx.arc(ARENA_WIDTH / 2, ARENA_HEIGHT / 2, 130, 0, Math.PI * 2);
    fctx.stroke();
    fctx.restore();

    // Riveted Brushed-Steel Metal Acoustic Zones (1.6x Sonar Amplifier)
    for (const mz of baseArena.metalZones) {
      fctx.save();
      fctx.fillStyle = "rgba(244, 244, 245, 0.045)";
      fctx.fillRect(mz.x, mz.y, mz.w, mz.h);

      fctx.beginPath();
      fctx.rect(mz.x, mz.y, mz.w, mz.h);
      fctx.clip();
      fctx.strokeStyle = "rgba(185, 255, 44, 0.09)";
      fctx.lineWidth = 2;
      fctx.beginPath();
      for (let d = -mz.h; d < mz.w + mz.h; d += 14) {
        fctx.moveTo(mz.x + d, mz.y);
        fctx.lineTo(mz.x + d + mz.h, mz.y + mz.h);
      }
      fctx.stroke();
      fctx.restore();

      fctx.save();
      fctx.strokeStyle = "rgba(185, 255, 44, 0.32)";
      fctx.lineWidth = 1.2;
      fctx.strokeRect(mz.x, mz.y, mz.w, mz.h);
      fctx.fillStyle = "rgba(185, 255, 44, 0.55)";
      for (const [rx, ry] of [
        [mz.x + 5, mz.y + 5],
        [mz.x + mz.w - 5, mz.y + 5],
        [mz.x + 5, mz.y + mz.h - 5],
        [mz.x + mz.w - 5, mz.y + mz.h - 5],
      ]) {
        fctx.beginPath();
        fctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
        fctx.fill();
      }
      fctx.font = "700 8.5px 'JetBrains Mono', monospace";
      fctx.fillStyle = "rgba(185, 255, 44, 0.6)";
      fctx.textAlign = "center";
      fctx.fillText("STEEL PLATE · 1.6× ECHO", mz.x + mz.w / 2, mz.y + 13);
      fctx.restore();
    }
  }

  const walls = document.createElement("canvas");
  walls.width = ARENA_WIDTH;
  walls.height = ARENA_HEIGHT;
  const wctx = walls.getContext("2d");

  if (wctx) {
    baseArena.walls.forEach((w, idx) => {
      wctx.save();
      if (shatteredSet.has(idx)) {
        wctx.strokeStyle = "rgba(244, 244, 245, 0.22)";
        wctx.lineWidth = 1;
        wctx.setLineDash([3, 6]);
        wctx.strokeRect(w.x, w.y, w.w, w.h);
        wctx.setLineDash([]);
        wctx.restore();
        return;
      }

      if (w.pierceable) {
        wctx.fillStyle = "rgba(224, 242, 254, 0.14)";
        wctx.fillRect(w.x, w.y, w.w, w.h);

        wctx.save();
        wctx.beginPath();
        wctx.rect(w.x, w.y, w.w, w.h);
        wctx.clip();
        wctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
        wctx.lineWidth = 2;
        wctx.beginPath();
        for (let s = -w.h; s < w.w + w.h; s += 16) {
          wctx.moveTo(w.x + s, w.y + w.h);
          wctx.lineTo(w.x + s + 18, w.y);
        }
        wctx.stroke();
        wctx.restore();

        wctx.strokeStyle = "#E0F2FE";
        wctx.lineWidth = 1.6;
        wctx.strokeRect(w.x, w.y, w.w, w.h);
        wctx.strokeStyle = "rgba(185, 255, 44, 0.55)";
        wctx.lineWidth = 1;
        wctx.strokeRect(w.x + 2.5, w.y + 2.5, Math.max(2, w.w - 5), Math.max(2, w.h - 5));
      } else {
        wctx.fillStyle = "rgba(0, 0, 0, 0.65)";
        wctx.fillRect(w.x + 6, w.y + 8, w.w, w.h);

        const wallGrad = wctx.createLinearGradient(w.x, w.y, w.x + w.w, w.y + w.h);
        wallGrad.addColorStop(0, "#242731");
        wallGrad.addColorStop(1, "#14161D");
        wctx.fillStyle = wallGrad;
        wctx.fillRect(w.x, w.y, w.w, w.h);

        wctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        wctx.lineWidth = 1.5;
        wctx.beginPath();
        wctx.moveTo(w.x, w.y + w.h);
        wctx.lineTo(w.x, w.y);
        wctx.lineTo(w.x + w.w, w.y);
        wctx.stroke();

        wctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
        wctx.lineWidth = 1.8;
        wctx.beginPath();
        wctx.moveTo(w.x + w.w, w.y);
        wctx.lineTo(w.x + w.w, w.y + w.h);
        wctx.lineTo(w.x, w.y + w.h);
        wctx.stroke();

        if (w.w > 24 && w.h > 24) {
          wctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
          wctx.lineWidth = 1;
          wctx.strokeRect(w.x + 6, w.y + 6, w.w - 12, w.h - 12);
        }
      }
      wctx.restore();
    });
  }

  return { floor, walls };
}

/**
 * Zero-Math.pow, 32-bit packed Uint32Array rasterizer for the 2D Acoustic Wave PDE fallback grid.
 * Writes 1 packed ABGR uint32 per cell instead of 4 separate byte writes + 3 Math.pow calls.
 * Returns true if at least one non-zero pixel was written (allows skipping drawImage on silent frames).
 */
export function rasterizePdeToUint32(
  field: AcousticWaveField,
  trBuf: Float32Array | null,
  px32: Uint32Array,
  blackout: boolean
): boolean {
  const curr = field.curr;
  const own = field.ownerField;
  const interf = field.interference;
  const alphaGain = blackout ? 210 : 165;
  let anyActive = false;

  for (let i = 0, len = curr.length; i < len; i++) {
    const rawAbs = curr[i];
    const e = rawAbs < 0 ? -rawAbs : rawAbs;
    let trE = 0;
    if (trBuf) {
      const trAbs = trBuf[i] < 0 ? -trBuf[i] : trBuf[i];
      if (trAbs > 0.025) {
        const idxTr = trAbs >= 0.74 ? 255 : (trAbs * 344.25) | 0;
        trE = POW_130_LUT[idxTr];
      }
    }
    if (e < 0.035 && trE < 0.035) {
      px32[i] = 0;
      continue;
    }
    anyActive = true;
    const rawIdx = e >= 0.869 ? 255 : (e * 293.25) | 0;
    const crest = POW_135_LUT[rawIdx];
    const interRaw = interf[i] * 3.8;
    const inter = interRaw >= 1 ? 1 : interRaw <= 0 ? 0 : POW_125_LUT[(interRaw * 255) | 0];
    const c2 = crest * crest;

    let rC: number;
    let gC: number;
    let bC: number;
    if (own[i] >= 0) {
      rC = 130 + 65 * crest;
      gC = 220 + 35 * crest;
      bC = 32 + 55 * c2;
    } else {
      rC = 245;
      gC = 35 + 65 * c2;
      bC = 85 + 50 * c2;
    }

    if (inter > 0) {
      const invI = 1 - inter;
      rC = rC * invI + 255 * inter;
      gC = gC * invI + 224 * inter;
      bC = bC * invI + 75 * inter;
    }

    if (trE > 0) {
      const trMix = trE >= 0.74 ? 1 : trE * 1.35;
      const invT = 1 - trMix;
      rC = rC * invT + 56 * trMix;
      gC = gC * invT + 228 * trMix;
      bC = bC * invT + 255 * trMix;
    }

    let aC = (crest * alphaGain + inter * 115 + trE * 205) | 0;
    if (aC > 215) aC = 215;
    // Little-endian ABGR packing for Canvas ImageData
    px32[i] = (aC << 24) | ((bC | 0) << 16) | ((gC | 0) << 8) | (rC | 0);
  }
  return anyActive;
}
