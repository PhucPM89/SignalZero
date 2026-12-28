import { computeAngularErrorDeg } from "./audioFlickMetrics";

export interface CombineTarget {
  id: number;
  x: number;
  y: number;
  radiusPx: number;
  pan: number;
  cueAtMs: number;
}

export interface CombineShotResult {
  targetId: number;
  reactionMs: number;
  angularErrorDeg: number;
  distErrorPx: number;
  hit: boolean;
  points: number;
}

export interface CombineSummary {
  totalScore: number;
  hits: number;
  totalTargets: number;
  avgReactionMs: number;
  avgErrorDeg: number;
  percentile: number;
  grade: "S+" | "S" | "A" | "B";
}

export const COMBINE_TOTAL_TARGETS = 5;
export const COMBINE_CENTER_X = 500;
export const COMBINE_CENTER_Y = 300;

/**
 * Generates a balanced 360-degree blind acoustic target ring around center (500, 300)
 * so every 30-second Cloud9 Pro Audio-Flick Combine run tests left, right, far-flank, and diagonal angles.
 */
export function generateCombineTargets(seed = Date.now()): CombineTarget[] {
  const baseAngles = [-2.55, -0.55, 2.35, 0.42, -1.55];
  const jitter = ((seed % 100) / 100 - 0.5) * 0.35;
  return baseAngles.map((ang, i) => {
    const a = ang + jitter * (i % 2 === 0 ? 1 : -1);
    const r = 175 + ((i * 53 + (seed % 47)) % 95);
    const x = Math.round(Math.max(110, Math.min(890, COMBINE_CENTER_X + Math.cos(a) * r)));
    const y = Math.round(Math.max(85, Math.min(515, COMBINE_CENTER_Y + Math.sin(a) * r)));
    const pan = Number(Math.max(-1, Math.min(1, (x - COMBINE_CENTER_X) / 360)).toFixed(2));
    return {
      id: i + 1,
      x,
      y,
      radiusPx: 42,
      pan,
      cueAtMs: 0,
    };
  });
}

export function evaluateCombineShot(
  target: CombineTarget,
  clickX: number,
  clickY: number,
  clickMs: number
): CombineShotResult {
  const reactionMs = Math.max(90, Math.min(4000, Math.round(clickMs - target.cueAtMs)));
  const trueAng = Math.atan2(target.y - COMBINE_CENTER_Y, target.x - COMBINE_CENTER_X);
  const aimAng = Math.atan2(clickY - COMBINE_CENTER_Y, clickX - COMBINE_CENTER_X);
  const angularErrorDeg = computeAngularErrorDeg(aimAng, trueAng);
  const distErrorPx = Math.round(Math.hypot(clickX - target.x, clickY - target.y));
  const hit = distErrorPx <= target.radiusPx * 1.45 || angularErrorDeg <= 10.5;
  const speedBonus = Math.max(0, Math.round((900 - reactionMs) * 0.45));
  const accBonus = Math.max(0, Math.round((20 - angularErrorDeg) * 14));
  const points = hit ? 200 + speedBonus + accBonus : Math.max(0, Math.round((35 - angularErrorDeg) * 3));
  return {
    targetId: target.id,
    reactionMs,
    angularErrorDeg,
    distErrorPx,
    hit,
    points,
  };
}

export function summarizeCombineRun(results: CombineShotResult[]): CombineSummary {
  const n = Math.max(1, results.length);
  const hits = results.filter((r) => r.hit).length;
  const totalScore = results.reduce((s, r) => s + r.points, 0);
  const avgReactionMs = Math.round(results.reduce((s, r) => s + r.reactionMs, 0) / n);
  const avgErrorDeg = Number((results.reduce((s, r) => s + r.angularErrorDeg, 0) / n).toFixed(1));

  const grade: CombineSummary["grade"] =
    hits >= 4 && avgReactionMs <= 420 && avgErrorDeg <= 9
      ? "S+"
      : hits >= 3 && avgErrorDeg <= 15
      ? "S"
      : hits >= 2
      ? "A"
      : "B";

  const percentile =
    grade === "S+" ? 98 : grade === "S" ? 89 : grade === "A" ? 71 : 45;

  return {
    totalScore,
    hits,
    totalTargets: COMBINE_TOTAL_TARGETS,
    avgReactionMs,
    avgErrorDeg,
    percentile,
    grade,
  };
}
