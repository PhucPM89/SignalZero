import React, { useEffect, useRef } from "react";
import { ARENA_HEIGHT, ARENA_WIDTH, getArenaById } from "../engine/arena";
import type { KillcamFrame, MatchState } from "../engine/simulation";
import { computeVisionConePolygon, isTargetVisibleInCone } from "../engine/visibility";

interface Props {
  state: MatchState;
  viewMode: "player" | "xray";
  onMouseAim?: (arenaX: number, arenaY: number) => void;
  onMouseFire?: () => void;
  onMouseDecoy?: () => void;
  compact?: boolean;
}

export const ArenaCanvas: React.FC<Props> = ({
  state,
  viewMode,
  onMouseAim,
  onMouseFire,
  onMouseDecoy,
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const baseArena = getArenaById(state.arenaId);
    const shatteredSet = new Set(state.shatteredWallIndices || []);
    const arena =
      shatteredSet.size > 0
        ? { ...baseArena, walls: baseArena.walls.filter((_, idx) => !shatteredSet.has(idx)) }
        : baseArena;

    const isKillcam = state.phase === "killcam" && state.killcamBuffer.length > 0;
    const kcFrame: KillcamFrame | null = isKillcam
      ? state.killcamBuffer[Math.min(state.killcamBuffer.length - 1, Math.floor(state.killcamPlaybackIdx))]
      : null;

    // In Killcam OR Broadcast X-Ray view -> FULL GOD-VIEW X-RAY!
    const xray = viewMode === "xray" || isKillcam || state.phase === "attract";

    ctx.save();
    // Deterministic Camera Screen Shake on shots, wallbangs & kills!
    if (state.shakePower > 0.25 && !isKillcam) {
      const sx = Math.sin(state.tick * 1.9) * state.shakePower;
      const sy = Math.cos(state.tick * 2.3) * state.shakePower;
      ctx.translate(sx, sy);
    }

    // 1. Dark Cyber Grid Background
    ctx.fillStyle = xray ? "#070c18" : "#04070e";
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Subtle tactical grid
    ctx.strokeStyle = xray ? "rgba(56, 189, 248, 0.08)" : "rgba(30, 41, 59, 0.22)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= ARENA_WIDTH; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ARENA_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= ARENA_HEIGHT; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(ARENA_WIDTH, y);
      ctx.stroke();
    }

    // 2. Metal Acoustic Amplifier Floor Zones
    for (const mz of arena.metalZones) {
      ctx.save();
      ctx.fillStyle = xray ? "rgba(245, 158, 11, 0.09)" : "rgba(245, 158, 11, 0.05)";
      ctx.fillRect(mz.x, mz.y, mz.w, mz.h);
      ctx.strokeStyle = "rgba(245, 158, 11, 0.28)";
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(mz.x, mz.y, mz.w, mz.h);
      ctx.setLineDash([]);
      ctx.font = "700 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(251, 191, 36, 0.45)";
      ctx.textAlign = "center";
      ctx.fillText("METAL · 1.6× SONAR", mz.x + mz.w / 2, mz.y + 14);
      ctx.restore();
    }

    const p0 = kcFrame ? { ...state.operators[0], ...kcFrame.p0 } : state.operators[0];
    const p1 = kcFrame ? { ...state.operators[1], ...kcFrame.p1 } : state.operators[1];

    // 3. Draw Vision Cones (Dynamic 2D Raycast Polygons!)
    const drawCone = (op: typeof p0, colorFill: string, colorStroke: string) => {
      if (!op.alive) return;
      const poly = computeVisionConePolygon(arena, op.x, op.y, op.angle, 1.28, 360, 56);
      ctx.save();
      ctx.beginPath();
      poly.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      const grad = ctx.createRadialGradient(op.x, op.y, 12, op.x, op.y, 360);
      grad.addColorStop(0, colorFill);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = colorStroke;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    };

    if (xray) {
      drawCone(p0, "rgba(34, 211, 238, 0.22)", "rgba(34, 211, 238, 0.25)");
      drawCone(p1, "rgba(244, 63, 94, 0.22)", "rgba(244, 63, 94, 0.25)");
    } else {
      // In Player View (1P or 2P local): P1 always casts cyan flashlight; in 2P duel both cast cones inside darkness!
      drawCone(p0, "rgba(34, 211, 238, 0.28)", "rgba(34, 211, 238, 0.35)");
      if (state.mode === "2p-duel") {
        drawCone(p1, "rgba(244, 63, 94, 0.24)", "rgba(244, 63, 94, 0.3)");
      }
    }

    // 4. Draw Arena Walls (Solid Steel vs Pierceable Acoustic Glass; shattered baffles show broken frame!)
    baseArena.walls.forEach((w, idx) => {
      ctx.save();
      if (shatteredSet.has(idx)) {
        ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 6]);
        ctx.strokeRect(w.x, w.y, w.w, w.h);
        ctx.setLineDash([]);
        ctx.restore();
        return;
      }
      if (w.pierceable) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
        ctx.fillRect(w.x, w.y, w.w, w.h);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.8)";
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(w.x, w.y, w.w, w.h);
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = "#111a2e";
        ctx.fillRect(w.x, w.y, w.w, w.h);
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1.8;
        ctx.strokeRect(w.x, w.y, w.w, w.h);
      }
      ctx.restore();
    });

    // 4b. True Pitch-Black Fog-of-War Shadow Mask (Player View ONLY — carves exact 2D Raycast Vision Cone!)
    // Everything outside the vision cone drops into deep darkness; ONLY Sonar Ripples, Beams & EMP Core shine through!
    if (!xray) {
      const cone0 = p0.alive ? computeVisionConePolygon(arena, p0.x, p0.y, p0.angle, 1.28, 360, 64) : [];
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      if (cone0.length > 2) {
        cone0.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.closePath();
      }
      if (p0.alive) {
        ctx.moveTo(p0.x + 62, p0.y);
        ctx.arc(p0.x, p0.y, 62, 0, Math.PI * 2);
      }
      if (state.mode === "2p-duel" && p1.alive) {
        const cone1 = computeVisionConePolygon(arena, p1.x, p1.y, p1.angle, 1.28, 360, 56);
        if (cone1.length > 2) {
          cone1.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
          ctx.closePath();
        }
        ctx.moveTo(p1.x + 62, p1.y);
        ctx.arc(p1.x, p1.y, 62, 0, Math.PI * 2);
      }
      ctx.fillStyle = "rgba(2, 4, 10, 0.90)";
      ctx.fill("evenodd");
      ctx.restore();
    }

    // 4c. Mid-Round OVERDRIVE EMP CORE Objective
    if (state.empCore?.active) {
      const ex = state.empCore.x;
      const ey = state.empCore.y;
      const pulse = 14 + Math.sin(state.tick * 0.16) * 4;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ex, ey, pulse + 8, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(52, 211, 153, 0.5)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#10b981";
      ctx.shadowBlur = 16;
      ctx.shadowColor = "#10b981";
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = "800 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#a7f3d0";
      ctx.textAlign = "center";
      ctx.fillText("⚡ EMP CORE", ex, ey - 18);
      ctx.restore();
    }

    // 4d. Flying Shattered Neon Glass Shards
    for (const sh of state.shards || []) {
      const a = Math.max(0, 1 - sh.age / sh.maxAge);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = sh.color;
      ctx.shadowBlur = 8;
      ctx.shadowColor = sh.color;
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.age * 10);
      ctx.fillRect(-sh.size / 2, -sh.size / 2, sh.size, sh.size * 0.6);
      ctx.restore();
    }

    // 5. Acoustic Sonar Ripples (Always visible through fog-of-war — core mechanic!)
    const ripplesToDraw = kcFrame
      ? kcFrame.ripples.map((r) => ({ ...r, isVoice: false }))
      : state.ripples.map((r) => ({
          x: r.x,
          y: r.y,
          owner: r.owner,
          r: (r.age / r.maxAge) * r.maxRadius,
          alpha: Math.max(0, 1 - r.age / r.maxAge),
          isDecoy: r.isDecoy,
          isShot: r.isShot,
          isVoice: Boolean(r.isVoice),
        }));

    for (const rp of ripplesToDraw) {
      ctx.save();
      const baseCol = rp.isVoice
        ? "251, 191, 36"
        : rp.isShot
        ? rp.owner === 0
          ? "34, 211, 238"
          : "244, 63, 94"
        : rp.owner === 0
        ? "34, 211, 238"
        : "251, 113, 133";

      ctx.strokeStyle = `rgba(${baseCol}, ${rp.alpha * (rp.isShot || rp.isVoice ? 0.92 : 0.78)})`;
      ctx.lineWidth = rp.isShot || rp.isVoice ? 3 : 2;
      if (xray && rp.isDecoy) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, Math.max(4, rp.r), 0, Math.PI * 2);
      ctx.stroke();

      // Inner echo ring
      if (rp.r > 24) {
        ctx.strokeStyle = `rgba(${baseCol}, ${rp.alpha * 0.35})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r * 0.62, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (rp.isVoice && rp.alpha > 0.3) {
        ctx.font = "800 10px 'JetBrains Mono', monospace";
        ctx.fillStyle = `rgba(253, 224, 71, ${rp.alpha})`;
        ctx.textAlign = "center";
        ctx.fillText("🎤 VOICE LEAK!", rp.x, rp.y - 12);
      } else if (xray && rp.isDecoy && rp.alpha > 0.35) {
        ctx.font = "700 9px 'JetBrains Mono', monospace";
        ctx.fillStyle = `rgba(251, 191, 36, ${rp.alpha})`;
        ctx.textAlign = "center";
        ctx.fillText("DECOY BLUFF", rp.x, rp.y - 8);
      }
      ctx.restore();
    }

    // 6. Active Decoy Orbs (visible to caster + X-Ray crowd)
    const decoysToDraw = kcFrame ? kcFrame.decoys : state.decoys;
    for (const d of decoysToDraw) {
      if (!xray && state.mode === "1p-ai" && d.owner === 1) continue;
      ctx.save();
      ctx.beginPath();
      ctx.arc(d.x, d.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(251, 191, 36, 0.85)";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // 7. Rail-Ping Beams
    const beamsToDraw = kcFrame
      ? kcFrame.beams
      : state.beams.map((b) => ({
          x1: b.x1,
          y1: b.y1,
          x2: b.x2,
          y2: b.y2,
          owner: b.owner,
          alpha: Math.max(0, 1 - b.age / b.maxAge),
          wallbanged: b.wallbanged,
        }));

    for (const b of beamsToDraw) {
      ctx.save();
      ctx.strokeStyle = b.wallbanged
        ? `rgba(251, 191, 36, ${b.alpha})`
        : b.owner === 0
        ? `rgba(34, 211, 238, ${b.alpha})`
        : `rgba(244, 63, 94, ${b.alpha})`;
      ctx.lineWidth = b.wallbanged ? 5 : 3.5;
      ctx.shadowBlur = 14;
      ctx.shadowColor = b.wallbanged ? "#fbbf24" : b.owner === 0 ? "#22d3ee" : "#f43f5e";
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Draw Operators (P1 & P2 — P2 hidden in Fog-of-War in 1P Player view unless inside P1 vision cone!)
    const drawOperator = (op: typeof p0, isCyan: boolean, visible: boolean) => {
      if (!visible) return;
      ctx.save();
      ctx.globalAlpha = op.alive ? 1 : 0.35;
      const col = isCyan ? "#22d3ee" : "#f43f5e";

      // Stealth ring
      if (op.silent && op.alive) {
        ctx.beginPath();
        ctx.arc(op.x, op.y, 21, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Direction laser tip
      if (op.alive) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(op.x, op.y);
        ctx.lineTo(op.x + Math.cos(op.angle) * 24, op.y + Math.sin(op.angle) * 24);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(op.x, op.y, 14, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.shadowBlur = 12;
      ctx.shadowColor = col;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#060912";
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.font = "800 10px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#f8fafc";
      ctx.textAlign = "center";
      ctx.fillText(op.alive ? op.name : "✕ DOWN", op.x, op.y - 20);
      ctx.restore();
    };

    const empRevealed = state.empCore?.revealTimerSec > 0 && state.empCore?.capturedBy === 0;
    const p1VisibleToP0 =
      xray ||
      empRevealed ||
      !p1.alive ||
      isTargetVisibleInCone(arena, p0.x, p0.y, p0.angle, p1.x, p1.y, 1.28, 360, 58);

    const p0Visible =
      xray ||
      state.mode === "1p-ai" ||
      !p0.alive ||
      isTargetVisibleInCone(arena, p1.x, p1.y, p1.angle, p0.x, p0.y, 1.28, 360, 58) ||
      true;

    drawOperator(p0, true, p0Visible);
    drawOperator(p1, false, state.mode === "2p-duel" ? xray || !p1.alive || p1VisibleToP0 : p1VisibleToP0);

    // 9. X-Ray Killcam / Broadcast Overlay Badge inside canvas
    if (isKillcam) {
      ctx.save();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.7)";
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, ARENA_WIDTH - 4, ARENA_HEIGHT - 4);
      ctx.fillStyle = "rgba(7, 11, 20, 0.88)";
      ctx.fillRect(16, 14, 290, 30);
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(16, 14, 290, 30);
      ctx.font = "800 12px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#fde047";
      ctx.textAlign = "left";
      ctx.fillText("● 0.4× X-RAY SLOW-MO KILLCAM", 28, 33);
      ctx.restore();
    } else if (xray) {
      ctx.save();
      ctx.fillStyle = "rgba(7, 11, 20, 0.82)";
      ctx.fillRect(14, 12, 232, 24);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.5)";
      ctx.lineWidth = 1;
      ctx.strokeRect(14, 12, 232, 24);
      ctx.font = "700 10.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#38bdf8";
      ctx.textAlign = "left";
      ctx.fillText("LIVE CROWD X-RAY GOD-VIEW", 24, 27.5);
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = "rgba(7, 11, 20, 0.82)";
      ctx.fillRect(14, 12, 210, 24);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(14, 12, 210, 24);
      ctx.font = "700 10.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "left";
      ctx.fillText("PLAYER FOG-OF-WAR VIEW", 24, 27.5);
      ctx.restore();
    }

    // 10. Countdown Overlay
    if (state.phase === "countdown") {
      ctx.save();
      ctx.fillStyle = "rgba(6, 9, 18, 0.52)";
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.font = "900 72px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#22d3ee";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const n = Math.max(1, Math.ceil(state.phaseTimerSec));
      ctx.fillText(`R${state.roundNumber} · ${n}`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
      ctx.restore();
    }

    ctx.restore();
  }, [state, viewMode]);

  const toArenaCoords = (e: React.MouseEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * ARENA_WIDTH) / rect.width,
      ((e.clientY - rect.top) * ARENA_HEIGHT) / rect.height,
    ];
  };

  return (
    <canvas
      ref={canvasRef}
      width={ARENA_WIDTH}
      height={ARENA_HEIGHT}
      onMouseMove={(e) => {
        if (!onMouseAim) return;
        const [x, y] = toArenaCoords(e);
        onMouseAim(x, y);
      }}
      onMouseDown={(e) => {
        if (e.button === 0 && onMouseFire) onMouseFire();
        if (e.button === 2 && onMouseDecoy) onMouseDecoy();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={`w-full h-auto block rounded-xl border ${
        viewMode === "xray"
          ? "border-sky-500/45 shadow-lg shadow-sky-950/50"
          : "border-slate-700/90 shadow-2xl cursor-crosshair"
      } ${compact ? "max-h-[380px]" : ""}`}
    />
  );
};
