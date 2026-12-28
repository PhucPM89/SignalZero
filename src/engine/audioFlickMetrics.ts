/**
 * SIGNAL ZERO v7.0 — Pro Esports Audio-to-Flick Skill Telemetry & 1-Hand Mouse-Only Booth Control.
 * Directly showcases a real competitive FPS skill (blind audio-cue flick speed & bearing precision)
 * while enabling instant zero-tutorial 1-hand mouse play at Cloud9 expo booths.
 */

export interface AudioFlickSample {
  reactionMs: number | null;
  angularErrorDeg: number;
  hit: boolean;
}

export interface AudioFlickReport {
  shotsTracked: number;
  avgReactionMs: number | null;
  avgErrorDeg: number | null;
  grade: "S+" | "S" | "A" | "B";
  rankLabel: string;
}

export interface MouseOnlyControlOutput {
  moveX: number;
  moveY: number;
  silent: boolean;
}

const DEADZONE_PX = 68;
const SNEAK_RADIUS_PX = 138;
const FULL_SPEED_PX = 210;

/**
 * Pure 1-hand mouse movement solver for zero-tutorial booth play:
 * - Cursor inside 68px deadzone: stand still & aim cleanly.
 * - Cursor 68..138px away: silent crouch-walk toward cursor (zero footsteps!).
 * - Cursor >138px away: sprint toward cursor.
 */
export function computeMouseOnlyVector(
  px: number,
  py: number,
  mouseX: number,
  mouseY: number
): MouseOnlyControlOutput {
  const dx = mouseX - px;
  const dy = mouseY - py;
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist <= DEADZONE_PX) {
    return { moveX: 0, moveY: 0, silent: true };
  }
  const scale = Math.min(1, (dist - DEADZONE_PX) / (FULL_SPEED_PX - DEADZONE_PX));
  return {
    moveX: (dx / dist) * scale,
    moveY: (dy / dist) * scale,
    silent: dist <= SNEAK_RADIUS_PX,
  };
}

/**
 * Computes smallest unsigned angular difference in degrees [0, 180].
 */
export function computeAngularErrorDeg(aimAngleRad: number, targetAngleRad: number): number {
  let diff = ((aimAngleRad - targetAngleRad + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return Number((Math.abs(diff) * (180 / Math.PI)).toFixed(1));
}

/**
 * Aggregates player blind-shot audio reaction & angular precision into a pro esports drill grade.
 */
export function evaluateAudioFlickSkill(
  samples: AudioFlickSample[],
  blindKills: number
): AudioFlickReport {
  if (samples.length === 0) {
    return {
      shotsTracked: 0,
      avgReactionMs: null,
      avgErrorDeg: null,
      grade: "B",
      rankLabel: "BOOTH WARMUP",
    };
  }

  const validReactions = samples
    .map((s) => s.reactionMs)
    .filter((ms): ms is number => ms !== null && ms >= 80 && ms <= 2500);
  const avgReactionMs =
    validReactions.length > 0
      ? Math.round(validReactions.reduce((a, b) => a + b, 0) / validReactions.length)
      : null;

  const avgErrorDeg = Number(
    (samples.reduce((a, s) => a + s.angularErrorDeg, 0) / samples.length).toFixed(1)
  );

  let grade: AudioFlickReport["grade"] = "B";
  let rankLabel = "CALIBRATING EAR";
  if ((avgReactionMs !== null && avgReactionMs <= 280 && avgErrorDeg <= 10) || (blindKills >= 2 && avgErrorDeg <= 12)) {
    grade = "S+";
    rankLabel = "RADIANT ACOUSTIC FLICK";
  } else if ((avgReactionMs !== null && avgReactionMs <= 420 && avgErrorDeg <= 18) || blindKills >= 1) {
    grade = "S";
    rankLabel = "PRO STAGE EAR";
  } else if (avgErrorDeg <= 28) {
    grade = "A";
    rankLabel = "SHARP ECHO TRACKER";
  }

  return {
    shotsTracked: samples.length,
    avgReactionMs,
    avgErrorDeg,
    grade,
    rankLabel,
  };
}
