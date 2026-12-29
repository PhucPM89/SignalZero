import { ARENA_HEIGHT, ARENA_WIDTH, type ArenaDef } from "../engine/arena";
import type { MatchState } from "../engine/simulation";
import type { AcousticPrism, AcousticWaveField } from "../engine/waveGrid";
import type { TimeReversalState } from "../engine/timeReversal";
import { castAcoustic3DFrame } from "../engine/raycaster3d";
import { WebGLAcoustic3DRenderer } from "../engine/webglAcoustic3d";

export interface Render3DParams {
  ctx: CanvasRenderingContext2D;
  state: MatchState;
  arena: ArenaDef;
  p0: MatchState["operators"][0];
  p1: MatchState["operators"][1];
  isKillcam: boolean;
  blackout: boolean;
  timeFrozen: boolean;
  prisms: AcousticPrism[];
  field: AcousticWaveField;
  trm: TimeReversalState;
  trmFocusActive: boolean;
  p2Energy: number;
  hasResonanceFlash: boolean;
  gpuRef: { current: WebGLAcoustic3DRenderer | null };
}

/**
 * Modular First-Person 3D Acoustic-PDE View renderer (extracted from ArenaCanvas.tsx).
 * Renders GPU WebGL2 volumetric raymarched walls/waves (with Canvas2D fallback),
 * railgun viewmodel, top acoustic compass tape, reticle, and status pill.
 */
export function renderFirstPerson3DView(params: Render3DParams): void {
  const {
    ctx,
    state,
    arena,
    p0,
    p1,
    isKillcam,
    blackout,
    timeFrozen,
    prisms,
    field,
    trm,
    trmFocusActive,
    p2Energy,
    hasResonanceFlash,
    gpuRef,
  } = params;

  const fov = 1.24;
  const horizonY = ARENA_HEIGHT * 0.5;

  if (!gpuRef.current) {
    gpuRef.current = new WebGLAcoustic3DRenderer(ARENA_WIDTH, ARENA_HEIGHT);
  }
  const gpu = gpuRef.current;
  const hasEchoGlow =
    trmFocusActive || (state.echoPings || []).some((ep) => ep.revealedFor === 0)
      ? 0.9
      : Math.min(0.65, p2Energy * 1.2);
  const fireFlash = p0.fireCooldown > 0.54 ? (p0.fireCooldown - 0.54) * 5.0 : 0;
  const goldCharge = hasResonanceFlash ? 1.0 : 0.0;

  const gpuRendered =
    gpu.isReady() &&
    gpu.render({
      arena,
      camX: isKillcam ? (p0.alive ? p0.x : p1.x) : p0.x,
      camY: isKillcam ? (p0.alive ? p0.y : p1.y) : p0.y,
      camAngle: isKillcam ? (p0.alive ? p0.angle : p1.angle) : p0.angle,
      timeSec: state.tick / 60,
      blackout,
      field,
      trm,
      enemyX: p1.x,
      enemyY: p1.y,
      enemyVisible: p1.alive,
      enemyEchoGlow: p1.alive ? hasEchoGlow : 0,
      prisms,
      fireFlash,
      goldCharge,
      timeFrozen,
      activeBeam:
        state.beams.length > 0
          ? (() => {
              const lb = state.beams[state.beams.length - 1];
              return {
                x1: lb.x1,
                y1: lb.y1,
                x2: lb.x2,
                y2: lb.y2,
                owner: lb.owner,
                wallbanged: lb.wallbanged,
                alpha: Math.max(0, 1 - lb.age / lb.maxAge),
              };
            })()
          : null,
    });

  if (gpuRendered) {
    ctx.drawImage(gpu.canvas, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
  } else {
    const numCols = 200;
    const cols = castAcoustic3DFrame(arena, p0.x, p0.y, p0.angle, field, trm, numCols, fov);
    const colW = ARENA_WIDTH / numCols;
    ctx.fillStyle = "#04060A";
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    for (let i = 0; i < numCols; i++) {
      const c = cols[i];
      const wallH = Math.min(ARENA_HEIGHT * 0.86, (ARENA_HEIGHT * 68) / Math.max(24, c.perpDist));
      const top = horizonY - wallH * 0.5;
      ctx.fillStyle = c.isGlass ? "rgba(56,189,248,0.35)" : "#141923";
      ctx.fillRect(i * colW, top, colW + 0.8, wallH);
    }
  }

  // 3D Tactical Railgun Viewmodel
  const swayX = Math.sin(state.tick * 0.09) * 5;
  const swayY = Math.cos(state.tick * 0.18) * 3;
  const recoil = p0.fireCooldown > 0.45 ? (p0.fireCooldown - 0.45) * 85 : 0;
  const gunX = ARENA_WIDTH * 0.57 + swayX;
  const gunY = ARENA_HEIGHT - 120 + swayY + recoil;
  const gunAccent = hasResonanceFlash ? "#FACC15" : "#B9FF2C";

  ctx.save();
  if (p0.fireCooldown > 0.56) {
    ctx.strokeStyle = gunAccent;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(gunX - 18, gunY - 42);
    ctx.lineTo(ARENA_WIDTH / 2, horizonY);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  ctx.fillStyle = "#0F1219";
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(gunX - 28, gunY - 48);
  ctx.lineTo(gunX + 18, gunY - 38);
  ctx.lineTo(gunX + 95, gunY + 135);
  ctx.lineTo(gunX - 6, gunY + 135);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = gunAccent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(gunX - 16, gunY - 36);
  ctx.lineTo(gunX + 34, gunY + 84);
  ctx.stroke();
  ctx.restore();

  // 3D Top Acoustic Compass Tape
  ctx.save();
  const tapeW = 280;
  const tapeX = ARENA_WIDTH / 2 - tapeW / 2;
  const tapeY = 66;
  ctx.fillStyle = "rgba(5, 6, 8, 0.72)";
  ctx.fillRect(tapeX, tapeY, tapeW, 20);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.strokeRect(tapeX, tapeY, tapeW, 20);

  const cardinals: Array<[string, number]> = [
    ["E", 0],
    ["S", Math.PI / 2],
    ["W", Math.PI],
    ["N", -Math.PI / 2],
  ];
  ctx.font = "800 9px 'JetBrains Mono', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [lbl, ang] of cardinals) {
    let d = ang - p0.angle;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < fov * 0.6) {
      const cxT = ARENA_WIDTH / 2 + (d / fov) * tapeW;
      ctx.fillStyle = "rgba(244, 244, 245, 0.75)";
      ctx.fillText(lbl, cxT, tapeY + 10);
    }
  }
  if (p2Energy > 0.04 && p1.alive) {
    let dE = Math.atan2(p1.y - p0.y, p1.x - p0.x) - p0.angle;
    while (dE > Math.PI) dE -= Math.PI * 2;
    while (dE < -Math.PI) dE += Math.PI * 2;
    const clamped = Math.max(-0.48, Math.min(0.48, dE / fov));
    const bx = ARENA_WIDTH / 2 + clamped * tapeW;
    ctx.fillStyle = "#FF2A5F";
    ctx.beginPath();
    ctx.arc(bx, tapeY + 10, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Reticle + mode badge + countdown
  ctx.save();
  ctx.strokeStyle = "#B9FF2C";
  ctx.lineWidth = 1.6;
  const cx = ARENA_WIDTH / 2;
  const cy = horizonY;
  ctx.beginPath();
  ctx.moveTo(cx - 16, cy);
  ctx.lineTo(cx - 6, cy);
  ctx.moveTo(cx + 6, cy);
  ctx.lineTo(cx + 16, cy);
  ctx.moveTo(cx, cy - 16);
  ctx.lineTo(cx, cy - 6);
  ctx.moveTo(cx, cy + 6);
  ctx.lineTo(cx, cy + 16);
  ctx.stroke();

  ctx.font = "800 9.5px 'JetBrains Mono', monospace";
  const badgeText = isKillcam
    ? "3D GPU BULLET-TIME KILLCAM (0.42x SLOW-MO)"
    : timeFrozen
    ? "TENET TIME-CRYSTAL FREEZE · WALK THROUGH 3D WAVES · [T] RESUME"
    : "GPU WEBGL2 VOLUMETRIC PDE 3D · [T] FREEZE · [X] BOOM · [V] 2D";
  const bw = Math.max(280, ctx.measureText(badgeText).width + 26);
  ctx.fillStyle = "rgba(5, 6, 8, 0.78)";
  ctx.fillRect(ARENA_WIDTH / 2 - bw / 2, ARENA_HEIGHT - 60, bw, 22);
  ctx.strokeStyle = timeFrozen ? "rgba(56, 189, 248, 0.65)" : "rgba(185, 255, 44, 0.45)";
  ctx.strokeRect(ARENA_WIDTH / 2 - bw / 2, ARENA_HEIGHT - 60, bw, 22);
  ctx.fillStyle = timeFrozen ? "#7DD3FC" : "#B9FF2C";
  ctx.textAlign = "center";
  ctx.fillText(badgeText, ARENA_WIDTH / 2, ARENA_HEIGHT - 45);

  if (state.phase === "countdown") {
    ctx.fillStyle = "rgba(6, 6, 8, 0.42)";
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    ctx.font = "900 76px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#B9FF2C";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const n = Math.max(1, Math.ceil(state.phaseTimerSec));
    ctx.fillText(`0${n}`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  }
  ctx.restore();
}
