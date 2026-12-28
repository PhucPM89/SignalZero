import type { MatchState } from "./simulation";

export interface AcousticCompassCue {
  angleRad: number;
  intensity: number; // 0..1
  distancePx: number;
  kind: "shot" | "decoy" | "step";
}

/**
 * Computes noisy-hall, zero-headphone visual directional threat cues around Player 0
 * strictly from live enemy acoustic ripples (never leaks silent enemy position!).
 */
export function computeAcousticCompass(state: MatchState): AcousticCompassCue | null {
  const [p0] = state.operators;
  if (!p0 || !p0.alive || state.phase !== "playing") return null;

  let best: AcousticCompassCue | null = null;
  for (const rip of state.ripples) {
    if (rip.owner === 0) continue; // Only track opponent sound emissions!
    const progress = rip.age / Math.max(0.01, rip.maxAge);
    const fade = Math.max(0, 1 - progress);
    if (fade <= 0.08) continue;

    const dx = rip.x - p0.x;
    const dy = rip.y - p0.y;
    const dist = Math.hypot(dx, dy);
    const proxWeight = Math.max(0.15, 1 - dist / 950);
    const kindBoost = rip.isShot ? 1.25 : rip.isDecoy ? 1.05 : 0.85;
    const intensity = Math.min(1, fade * proxWeight * kindBoost);

    if (!best || intensity > best.intensity) {
      best = {
        angleRad: Math.atan2(dy, dx),
        intensity,
        distancePx: Math.round(dist),
        kind: rip.isShot ? "shot" : rip.isDecoy ? "decoy" : "step",
      };
    }
  }
  return best;
}

/**
 * Computes real inter-player separation in booth meters (100px = 1.0m) for Crowd X-Ray TV drama alerts.
 */
export function computeProximityMeters(state: MatchState): number | null {
  const [p0, p1] = state.operators;
  if (!p0 || !p1 || !p0.alive || !p1.alive || state.phase !== "playing") return null;
  return Math.round((Math.hypot(p0.x - p1.x, p0.y - p1.y) / 100) * 10) / 10;
}
