import { ARENA_HEIGHT, ARENA_WIDTH } from "../engine/arena";
import type { MatchState } from "../engine/simulation";
import { extractGhostReplay } from "../engine/ghostPathReplay";

/**
 * Modular Arena HUD & Killcam Overlay renderer (extracted from ArenaCanvas.tsx):
 * - High-tension heartbeat danger vignette (for 100dB no-headphone convention halls)
 * - Lights-On post-round Ghost-Path Replay trails & pulsing Near-Miss rings
 * - Live Dual-Channel PDE Acoustic Oscilloscope
 * - Round 3-2-1 Countdown overlay
 */
export function renderTensionVignette(ctx: CanvasRenderingContext2D, state: MatchState): void {
  if (state.tensionScore < 68) return;
  const pulse = 0.5 + 0.5 * Math.sin(state.tick * 0.24);
  const alpha = Math.min(0.42, ((state.tensionScore - 68) / 32) * 0.28 + pulse * 0.14);
  const vg = ctx.createRadialGradient(
    ARENA_WIDTH * 0.5,
    ARENA_HEIGHT * 0.5,
    ARENA_HEIGHT * 0.34,
    ARENA_WIDTH * 0.5,
    ARENA_HEIGHT * 0.5,
    ARENA_WIDTH * 0.62
  );
  vg.addColorStop(0, "rgba(255, 42, 95, 0)");
  vg.addColorStop(1, `rgba(255, 42, 95, ${alpha.toFixed(2)})`);
  ctx.save();
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
  ctx.restore();
}

export function renderKillcamGhostOverlay(ctx: CanvasRenderingContext2D, state: MatchState): void {
  const replay = extractGhostReplay(state.killcamBuffer, state.killcamPlaybackIdx);
  const drawGhostTrail = (pts: Array<{ x: number; y: number }>, stroke: string) => {
    if (pts.length < 2) return;
    ctx.save();
    ctx.beginPath();
    pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  };
  drawGhostTrail(replay.p0Trail, "rgba(185, 255, 44, 0.85)");
  drawGhostTrail(replay.p1Trail, "rgba(255, 42, 95, 0.85)");

  for (const nm of replay.nearMisses) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(nm.x, nm.y, 20, 0, Math.PI * 2);
    ctx.strokeStyle = "#FACC15";
    ctx.lineWidth = 2.2;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(5, 6, 8, 0.9)";
    const lbl = `⚡ ${nm.distMeters.toFixed(1)}m NEAR MISS`;
    ctx.font = "800 9.5px 'JetBrains Mono', monospace";
    const lw = ctx.measureText(lbl).width + 12;
    ctx.fillRect(nm.x - lw / 2, nm.y - 34, lw, 16);
    ctx.fillStyle = "#FACC15";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(lbl, nm.x, nm.y - 26);
    ctx.restore();
  }

  ctx.save();
  const nmCount = replay.nearMisses.length;
  const tag =
    nmCount > 0
      ? `LIGHTS ON · GHOST-PATH REPLAY · ${nmCount} NEAR MISS${nmCount > 1 ? "ES" : ""} IN THE DARK`
      : "LIGHTS ON · 0.4x X-RAY GHOST-PATH REPLAY";
  ctx.font = "800 10.5px 'JetBrains Mono', monospace";
  const tw = ctx.measureText(tag).width + 20;
  ctx.fillStyle = "rgba(6, 6, 8, 0.92)";
  ctx.fillRect(14, ARENA_HEIGHT - 36, tw, 22);
  ctx.fillStyle = "#FACC15";
  ctx.fillRect(14, ARENA_HEIGHT - 36, 3, 22);
  ctx.fillStyle = "#F4F4F5";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(tag, 24, ARENA_HEIGHT - 25);
  ctx.restore();
}

export function renderPdeOscilloscope(
  ctx: CanvasRenderingContext2D,
  scopeP1: number[],
  scopeP2: number[],
  scopeInt: number[]
): void {
  const ox = 16;
  const oy = 38;
  const ow = 168;
  const oh = 46;
  ctx.save();
  ctx.fillStyle = "rgba(6, 7, 10, 0.72)";
  ctx.fillRect(ox, oy, ow, oh);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1;
  ctx.strokeRect(ox, oy, ow, oh);

  const drawTrace = (arr: number[], color: string) => {
    ctx.beginPath();
    arr.forEach((v, idx) => {
      const tx = ox + 4 + (idx / (arr.length - 1)) * (ow - 8);
      const ty = oy + oh - 5 - Math.min(1, v * 1.4) * (oh - 16);
      if (idx === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  };
  drawTrace(scopeP1, "#B9FF2C");
  drawTrace(scopeP2, "#FF2A5F");
  drawTrace(scopeInt, "#FACC15");

  ctx.font = "700 8px 'JetBrains Mono', monospace";
  ctx.fillStyle = "rgba(244, 244, 245, 0.65)";
  ctx.textAlign = "left";
  ctx.fillText("PDE SCOPE · LIME/RED/GOLD", ox + 6, oy + 10);
  ctx.restore();
}

export function renderCountdownOverlay(ctx: CanvasRenderingContext2D, phaseTimerSec: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(6, 6, 8, 0.58)";
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
  ctx.font = "900 76px 'JetBrains Mono', monospace";
  ctx.fillStyle = "#B9FF2C";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const n = Math.max(1, Math.ceil(phaseTimerSec));
  ctx.fillText(`0${n}`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  ctx.restore();
}
