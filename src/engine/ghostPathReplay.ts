import type { KillcamFrame } from "./simulation";

export interface GhostTrailPoint {
  x: number;
  y: number;
}

export interface NearMissMarker {
  x: number;
  y: number;
  distMeters: number;
  frameIdx: number;
}

export interface GhostReplaySummary {
  p0Trail: GhostTrailPoint[];
  p1Trail: GhostTrailPoint[];
  nearMisses: NearMissMarker[];
  closestMeters: number | null;
}

const PX_PER_METER = 55;
const NEAR_MISS_THRESHOLD_PX = 148; // ~2.7m in arena coordinates

/**
 * Extracts full-round stealth trails and detects closest-approach Near-Miss crossings
 * for the Lights-On Post-Round Ghost-Path Reveal Replay (Player Kiosk + Crowd X-Ray TV).
 */
export function extractGhostReplay(
  buffer: KillcamFrame[],
  upToFrameIdx?: number
): GhostReplaySummary {
  if (!buffer || buffer.length === 0) {
    return { p0Trail: [], p1Trail: [], nearMisses: [], closestMeters: null };
  }

  const end =
    upToFrameIdx === undefined
      ? buffer.length
      : Math.max(1, Math.min(buffer.length, Math.floor(upToFrameIdx) + 1));

  const p0Trail: GhostTrailPoint[] = [];
  const p1Trail: GhostTrailPoint[] = [];
  const dists: number[] = [];
  let minPx = Infinity;

  for (let i = 0; i < end; i++) {
    const f = buffer[i];
    if (i % 2 === 0 || i === end - 1) {
      p0Trail.push({ x: f.p0.x, y: f.p0.y });
      p1Trail.push({ x: f.p1.x, y: f.p1.y });
    }
    const d = Math.hypot(f.p0.x - f.p1.x, f.p0.y - f.p1.y);
    dists.push(d);
    if (f.p0.alive && f.p1.alive && d < minPx) {
      minPx = d;
    }
  }

  // Detect distinct local-minimum near-misses where both players were still alive
  const nearMisses: NearMissMarker[] = [];
  let lastAddedIdx = -45;
  for (let i = 1; i < dists.length - 1; i++) {
    const f = buffer[i];
    if (!f.p0.alive || !f.p1.alive) continue;
    const d = dists[i];
    if (d <= NEAR_MISS_THRESHOLD_PX && d <= dists[i - 1] && d <= dists[i + 1]) {
      if (i - lastAddedIdx >= 36) {
        nearMisses.push({
          x: (f.p0.x + f.p1.x) * 0.5,
          y: (f.p0.y + f.p1.y) * 0.5,
          distMeters: Number((d / PX_PER_METER).toFixed(1)),
          frameIdx: i,
        });
        lastAddedIdx = i;
      }
    }
  }

  // Fallback: if players stayed within threshold without a sharp local minimum, mark global closest alive point
  if (nearMisses.length === 0 && Number.isFinite(minPx) && minPx <= NEAR_MISS_THRESHOLD_PX) {
    let bestI = 0;
    for (let i = 0; i < dists.length; i++) {
      if (buffer[i].p0.alive && buffer[i].p1.alive && dists[i] === minPx) {
        bestI = i;
        break;
      }
    }
    const f = buffer[bestI];
    nearMisses.push({
      x: (f.p0.x + f.p1.x) * 0.5,
      y: (f.p0.y + f.p1.y) * 0.5,
      distMeters: Number((minPx / PX_PER_METER).toFixed(1)),
      frameIdx: bestI,
    });
  }

  return {
    p0Trail,
    p1Trail,
    nearMisses: nearMisses.slice(0, 3),
    closestMeters: Number.isFinite(minPx) ? Number((minPx / PX_PER_METER).toFixed(1)) : null,
  };
}
