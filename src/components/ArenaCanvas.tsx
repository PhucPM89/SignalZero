import React, { useEffect, useRef } from "react";
import { ARENA_HEIGHT, ARENA_WIDTH, getArenaById } from "../engine/arena";
import type { KillcamFrame, MatchState } from "../engine/simulation";
import { castRayAgainstWalls, computeVisionConePolygon, isTargetVisibleInCone } from "../engine/visibility";
import {
  createAcousticWaveField,
  injectAcousticImpulse,
  rebuildWaveMaterials,
  stepAcousticWaveField,
  WAVE_H,
  WAVE_W,
  type AcousticWaveField,
} from "../engine/waveGrid";

interface Props {
  state: MatchState;
  viewMode: "player" | "xray";
  blackout?: boolean;
  onMouseAim?: (arenaX: number, arenaY: number) => void;
  onMouseFire?: () => void;
  onMouseDecoy?: () => void;
  compact?: boolean;
}

export const ArenaCanvas: React.FC<Props> = ({
  state,
  viewMode,
  blackout = false,
  onMouseAim,
  onMouseFire,
  onMouseDecoy,
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<{
    arenaId: string;
    shatteredKey: string;
    seenRippleIds: Set<number>;
    field: AcousticWaveField;
    offscreen: HTMLCanvasElement | null;
    imgData: ImageData | null;
  } | null>(null);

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

    const xray = viewMode === "xray" || isKillcam || state.phase === "attract";

    ctx.save();
    if (state.shakePower > 0.25 && !isKillcam) {
      ctx.translate(Math.sin(state.tick * 1.9) * state.shakePower, Math.cos(state.tick * 2.3) * state.shakePower);
    }

    // 1. Matte Architectural Concrete Floor (Pure Industrial Carbon — ZERO Generic Dark-Navy!)
    ctx.fillStyle = xray ? "#0B0C10" : "#07080B";
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // Architectural concrete expansion joints & fine crosshair ticks
    ctx.strokeStyle = xray ? "rgba(255, 255, 255, 0.045)" : "rgba(255, 255, 255, 0.03)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= ARENA_WIDTH; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ARENA_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= ARENA_HEIGHT; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(ARENA_WIDTH, y);
      ctx.stroke();
    }

    // Subtle Swiss architectural floor stencils
    ctx.save();
    ctx.font = "800 34px 'JetBrains Mono', monospace";
    ctx.fillStyle = "rgba(255, 255, 255, 0.028)";
    ctx.textAlign = "center";
    ctx.fillText("SEC-01", 190, 82);
    ctx.fillText("SEC-02", ARENA_WIDTH - 190, ARENA_HEIGHT - 46);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH / 2, ARENA_HEIGHT / 2, 130, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 2. Riveted Brushed-Steel Metal Acoustic Zones (1.6x Sonar Amplifier)
    for (const mz of arena.metalZones) {
      ctx.save();
      ctx.fillStyle = "rgba(244, 244, 245, 0.045)";
      ctx.fillRect(mz.x, mz.y, mz.w, mz.h);

      // Clipped 45-degree industrial steel tread hatching
      ctx.beginPath();
      ctx.rect(mz.x, mz.y, mz.w, mz.h);
      ctx.clip();
      ctx.strokeStyle = "rgba(185, 255, 44, 0.09)";
      ctx.lineWidth = 2;
      for (let d = -mz.h; d < mz.w + mz.h; d += 14) {
        ctx.beginPath();
        ctx.moveTo(mz.x + d, mz.y);
        ctx.lineTo(mz.x + d + mz.h, mz.y + mz.h);
        ctx.stroke();
      }
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(185, 255, 44, 0.32)";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(mz.x, mz.y, mz.w, mz.h);
      // Corner rivets
      ctx.fillStyle = "rgba(185, 255, 44, 0.55)";
      for (const [rx, ry] of [
        [mz.x + 5, mz.y + 5],
        [mz.x + mz.w - 5, mz.y + 5],
        [mz.x + 5, mz.y + mz.h - 5],
        [mz.x + mz.w - 5, mz.y + mz.h - 5],
      ]) {
        ctx.beginPath();
        ctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = "700 8.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(185, 255, 44, 0.6)";
      ctx.textAlign = "center";
      ctx.fillText("STEEL PLATE · 1.6× ECHO", mz.x + mz.w / 2, mz.y + 13);
      ctx.restore();
    }

    const p0 = kcFrame ? { ...state.operators[0], ...kcFrame.p0 } : state.operators[0];
    const p1 = kcFrame ? { ...state.operators[1], ...kcFrame.p1 } : state.operators[1];

    // 3. Dynamic 2D Raycast Tactical Vision Cones (Acid-Lime vs Thermal-Infrared)
    const drawCone = (op: typeof p0, colorFill: string, colorStroke: string) => {
      if (!op.alive) return;
      const poly = computeVisionConePolygon(arena, op.x, op.y, op.angle, 1.28, 360, 60);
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
      if (!blackout) {
        drawCone(p0, "rgba(185, 255, 44, 0.20)", "rgba(185, 255, 44, 0.30)");
        drawCone(p1, "rgba(255, 42, 95, 0.20)", "rgba(255, 42, 95, 0.30)");
      }
    } else if (!blackout) {
      drawCone(p0, "rgba(185, 255, 44, 0.26)", "rgba(185, 255, 44, 0.38)");
      if (state.mode === "2p-duel") {
        drawCone(p1, "rgba(255, 42, 95, 0.22)", "rgba(255, 42, 95, 0.32)");
      }
    }

    // 4. 2.5D Extruded Beveled Architectural Walls & Crystalline Specular Acoustic Glass
    baseArena.walls.forEach((w, idx) => {
      ctx.save();
      if (shatteredSet.has(idx)) {
        // Shattered glass frame + debris stubs
        ctx.strokeStyle = "rgba(244, 244, 245, 0.22)";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 6]);
        ctx.strokeRect(w.x, w.y, w.w, w.h);
        ctx.setLineDash([]);
        ctx.restore();
        return;
      }

      if (w.pierceable) {
        // Crystalline Frosted Acoustic Glass with diagonal specular refraction streaks
        ctx.fillStyle = "rgba(224, 242, 254, 0.14)";
        ctx.fillRect(w.x, w.y, w.w, w.h);

        ctx.save();
        ctx.beginPath();
        ctx.rect(w.x, w.y, w.w, w.h);
        ctx.clip();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
        ctx.lineWidth = 2;
        for (let s = -w.h; s < w.w + w.h; s += 16) {
          ctx.beginPath();
          ctx.moveTo(w.x + s, w.y + w.h);
          ctx.lineTo(w.x + s + 18, w.y);
          ctx.stroke();
        }
        ctx.restore();

        ctx.strokeStyle = "#E0F2FE";
        ctx.lineWidth = 1.6;
        ctx.strokeRect(w.x, w.y, w.w, w.h);
        ctx.strokeStyle = "rgba(185, 255, 44, 0.55)";
        ctx.lineWidth = 1;
        ctx.strokeRect(w.x + 2.5, w.y + 2.5, Math.max(2, w.w - 5), Math.max(2, w.h - 5));
      } else {
        // 2.5D Extruded Concrete Block with Ground Ambient Occlusion Drop Shadow + Chamfer Bevel
        ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
        ctx.fillRect(w.x + 6, w.y + 8, w.w, w.h);

        const wallGrad = ctx.createLinearGradient(w.x, w.y, w.x + w.w, w.y + w.h);
        wallGrad.addColorStop(0, "#242731");
        wallGrad.addColorStop(1, "#14161D");
        ctx.fillStyle = wallGrad;
        ctx.fillRect(w.x, w.y, w.w, w.h);

        // Top-left specular architectural bevel
        ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w.x, w.y + w.h);
        ctx.lineTo(w.x, w.y);
        ctx.lineTo(w.x + w.w, w.y);
        ctx.stroke();

        // Bottom-right shadow edge
        ctx.strokeStyle = "rgba(0, 0, 0, 0.75)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(w.x + w.w, w.y);
        ctx.lineTo(w.x + w.w, w.y + w.h);
        ctx.lineTo(w.x, w.y + w.h);
        ctx.stroke();

        // Recessed structural seam inside concrete slab
        if (w.w > 24 && w.h > 24) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
          ctx.lineWidth = 1;
          ctx.strokeRect(w.x + 6, w.y + 6, w.w - 12, w.h - 12);
        }
      }
      ctx.restore();
    });

    // 4b. True Pitch-Black Fog-of-War Shadow Mask (Player View ONLY — in BLACKOUT mode even vision cones die!)
    if (!xray) {
      const cone0 = !blackout && p0.alive ? computeVisionConePolygon(arena, p0.x, p0.y, p0.angle, 1.28, 360, 64) : [];
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      if (cone0.length > 2) {
        cone0.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.closePath();
      }
      if (p0.alive) {
        const selfR = blackout ? 44 : 64;
        ctx.moveTo(p0.x + selfR, p0.y);
        ctx.arc(p0.x, p0.y, selfR, 0, Math.PI * 2);
      }
      if (!blackout && state.mode === "2p-duel" && p1.alive) {
        const cone1 = computeVisionConePolygon(arena, p1.x, p1.y, p1.angle, 1.28, 360, 56);
        if (cone1.length > 2) {
          cone1.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
          ctx.closePath();
        }
        ctx.moveTo(p1.x + 64, p1.y);
        ctx.arc(p1.x, p1.y, 64, 0, Math.PI * 2);
      }
      ctx.fillStyle = blackout ? "rgba(2, 2, 4, 0.97)" : "rgba(3, 3, 5, 0.93)";
      ctx.fill("evenodd");
      ctx.restore();
    }

    // 4b-PDE. REAL-TIME 2D ACOUSTIC WAVE-EQUATION PDE INTERFERENCE FIELD (Diffracts around corners & bounces off concrete!)
    const shKey = (state.shatteredWallIndices || []).join(",");
    if (!waveRef.current || waveRef.current.arenaId !== state.arenaId) {
      const off = document.createElement("canvas");
      off.width = WAVE_W;
      off.height = WAVE_H;
      const octx = off.getContext("2d");
      waveRef.current = {
        arenaId: state.arenaId,
        shatteredKey: shKey,
        seenRippleIds: new Set<number>(),
        field: createAcousticWaveField(baseArena, state.shatteredWallIndices || []),
        offscreen: off,
        imgData: octx ? octx.createImageData(WAVE_W, WAVE_H) : null,
      };
    }
    const wState = waveRef.current;
    if (wState.shatteredKey !== shKey) {
      wState.shatteredKey = shKey;
      rebuildWaveMaterials(wState.field, baseArena, state.shatteredWallIndices || []);
    }
    // Inject newly spawned ripples into the 2D PDE grid
    for (const rp of state.ripples) {
      if (!rp.isEcho && !wState.seenRippleIds.has(rp.id)) {
        wState.seenRippleIds.add(rp.id);
        if (wState.seenRippleIds.size > 200) wState.seenRippleIds.clear();
        const amp = rp.isShot ? 3.8 : rp.isVoice ? 3.4 : rp.isDecoy ? 2.4 : rp.maxRadius > 200 ? 2.7 : 1.75;
        injectAcousticImpulse(wState.field, rp.x, rp.y, amp, rp.owner, rp.isShot ? 3.1 : 2.3);
      }
    }
    stepAcousticWaveField(wState.field, 2);

    if (wState.offscreen && wState.imgData) {
      const octx = wState.offscreen.getContext("2d");
      if (octx) {
        const px = wState.imgData.data;
        const curr = wState.field.curr;
        const own = wState.field.ownerField;
        for (let i = 0; i < curr.length; i++) {
          const e = Math.abs(curr[i]);
          const o = i * 4;
          if (e < 0.035) {
            px[o] = 0;
            px[o + 1] = 0;
            px[o + 2] = 0;
            px[o + 3] = 0;
          } else {
            // Crisp wave-crest contrast curve: preserves razor-sharp diffraction rings & concrete geometry!
            const raw = Math.min(1, e * 1.15);
            const crest = Math.pow(raw, 1.35);
            const t = own[i]; // +1 = Acid-Lime P1, -1 = Thermal-Crimson P2
            if (t >= 0) {
              px[o] = Math.round(130 + 65 * crest);
              px[o + 1] = Math.round(220 + 35 * crest);
              px[o + 2] = Math.round(32 + 55 * crest * crest);
            } else {
              px[o] = 245;
              px[o + 1] = Math.round(35 + 65 * crest * crest);
              px[o + 2] = Math.round(85 + 50 * crest * crest);
            }
            px[o + 3] = Math.min(155, Math.round(crest * (blackout ? 165 : 125)));
          }
        }
        octx.putImageData(wState.imgData, 0, 0);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(wState.offscreen, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
        ctx.restore();
      }
    }

    // 4c. Mid-Round OVERDRIVE EMP CORE
    if (state.empCore?.active) {
      const ex = state.empCore.x;
      const ey = state.empCore.y;
      const pulse = 15 + Math.sin(state.tick * 0.16) * 4;
      ctx.save();
      ctx.beginPath();
      ctx.arc(ex, ey, pulse + 9, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(185, 255, 44, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#B9FF2C";
      ctx.shadowBlur = 14;
      ctx.shadowColor = "#B9FF2C";
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = "800 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#F4F4F5";
      ctx.textAlign = "center";
      ctx.fillText("EMP CORE", ex, ey - 20);
      ctx.restore();
    }

    // 4d. Flying Shattered Glass Shards
    for (const sh of state.shards || []) {
      const a = Math.max(0, 1 - sh.age / sh.maxAge);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = "#E0F2FE";
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.age * 11);
      ctx.beginPath();
      ctx.moveTo(-sh.size, 0);
      ctx.lineTo(0, -sh.size * 0.55);
      ctx.lineTo(sh.size, 0);
      ctx.lineTo(0, sh.size * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 5. Acoustic Sonar Ripples + 1st-Order Wall-Bouncing Echo Waves
    const ripplesToDraw = kcFrame
      ? kcFrame.ripples.map((r) => ({ ...r, isVoice: false, isEcho: false }))
      : state.ripples.map((r) => ({
          x: r.x,
          y: r.y,
          owner: r.owner,
          r: (r.age / r.maxAge) * r.maxRadius,
          alpha: Math.max(0, 1 - r.age / r.maxAge),
          isDecoy: r.isDecoy,
          isShot: r.isShot,
          isVoice: Boolean(r.isVoice),
          isEcho: Boolean(r.isEcho),
        }));

    for (const rp of ripplesToDraw) {
      ctx.save();
      const baseCol = rp.isVoice
        ? "250, 204, 21"
        : rp.isEcho
        ? "244, 244, 245"
        : rp.owner === 0
        ? "185, 255, 44"
        : "255, 42, 95";

      ctx.strokeStyle = `rgba(${baseCol}, ${rp.alpha * (rp.isEcho ? 0.55 : rp.isShot || rp.isVoice ? 0.92 : 0.78)})`;
      ctx.lineWidth = rp.isEcho ? 1.4 : rp.isShot || rp.isVoice ? 2.8 : 2;
      if (rp.isEcho || (xray && rp.isDecoy)) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, Math.max(4, rp.r), 0, Math.PI * 2);
      ctx.stroke();

      if (!rp.isEcho && rp.r > 24) {
        ctx.strokeStyle = `rgba(${baseCol}, ${rp.alpha * 0.28})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r * 0.62, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (rp.isVoice && rp.alpha > 0.3) {
        ctx.font = "800 10px 'JetBrains Mono', monospace";
        ctx.fillStyle = `rgba(250, 204, 21, ${rp.alpha})`;
        ctx.textAlign = "center";
        ctx.fillText("MIC LEAK", rp.x, rp.y - 12);
      } else if (xray && rp.isDecoy && rp.alpha > 0.35) {
        ctx.font = "700 9px 'JetBrains Mono', monospace";
        ctx.fillStyle = `rgba(250, 204, 21, ${rp.alpha})`;
        ctx.textAlign = "center";
        ctx.fillText("DECOY", rp.x, rp.y - 8);
      }
      ctx.restore();
    }

    // 5b. v4 Thermal Echolocation Ghost Lock Reticles (Reveals covered opponent when sonar bounces!)
    for (const ep of state.echoPings || []) {
      if (!xray && ep.revealedFor !== 0) continue;
      const alpha = Math.max(0, 1 - ep.age / ep.maxAge);
      ctx.save();
      ctx.translate(ep.x, ep.y);
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = `rgba(255, 42, 95, ${alpha * 0.95})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(-11, -11, 22, 22);
      ctx.fillStyle = `rgba(255, 42, 95, ${alpha * 0.22})`;
      ctx.fillRect(-11, -11, 22, 22);
      ctx.restore();

      ctx.save();
      ctx.font = "800 8.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = `rgba(255, 110, 145, ${alpha})`;
      ctx.textAlign = "center";
      ctx.fillText("ECHO LOCK", ep.x, ep.y - 18);
      ctx.restore();
    }

    // 6. Active Decoy Orbs
    const decoysToDraw = kcFrame ? kcFrame.decoys : state.decoys;
    for (const d of decoysToDraw) {
      if (!xray && state.mode === "1p-ai" && d.owner === 1) continue;
      ctx.save();
      ctx.beginPath();
      ctx.arc(d.x, d.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#FACC15";
      ctx.fill();
      ctx.strokeStyle = "#060608";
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
      const col = b.wallbanged
        ? `rgba(250, 204, 21, ${b.alpha})`
        : b.owner === 0
        ? `rgba(185, 255, 44, ${b.alpha})`
        : `rgba(255, 42, 95, ${b.alpha})`;
      ctx.strokeStyle = col;
      ctx.lineWidth = b.wallbanged ? 5 : 3;
      ctx.shadowBlur = 12;
      ctx.shadowColor = b.wallbanged ? "#FACC15" : b.owner === 0 ? "#B9FF2C" : "#FF2A5F";
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      // White hot laser core
      ctx.shadowBlur = 0;
      ctx.strokeStyle = `rgba(255, 255, 255, ${b.alpha * 0.9})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Articulated Tactical Operators with Live Clipped Weapon Laser Rangefinder
    const drawOperator = (op: typeof p0, isP1: boolean, visible: boolean) => {
      if (!visible) return;
      ctx.save();
      ctx.globalAlpha = op.alive ? 1 : 0.3;
      const col = isP1 ? "#B9FF2C" : "#FF2A5F";

      // Clipped Laser Rangefinder Sightline (stops cleanly on solid walls!)
      if (op.alive) {
        const hit = castRayAgainstWalls(op.x, op.y, op.angle, arena.walls, 220, ARENA_WIDTH, ARENA_HEIGHT, false);
        ctx.strokeStyle = isP1 ? "rgba(185, 255, 44, 0.35)" : "rgba(255, 42, 95, 0.35)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(op.x, op.y);
        ctx.lineTo(hit.x, hit.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Stealth ring
      if (op.silent && op.alive) {
        ctx.beginPath();
        ctx.arc(op.x, op.y, 22, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(244, 244, 245, 0.45)";
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Articulated tactical shoulders + helmet + rail barrel
      ctx.save();
      ctx.translate(op.x, op.y);
      ctx.rotate(op.angle);

      // Shoulders / Tactical Rig
      ctx.fillStyle = "#18181B";
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(-10, -14, 16, 28, 6);
      ctx.fill();
      ctx.stroke();

      // Railgun Barrel
      ctx.fillStyle = "#F4F4F5";
      ctx.fillRect(4, -2.5, 20, 5);
      ctx.fillStyle = col;
      ctx.fillRect(19, -2, 5, 4);

      // Visor / Helmet Core
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.fillStyle = "#060608";
      ctx.fillRect(2, -5, 4, 10);
      ctx.restore();

      ctx.font = "800 9.5px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#F4F4F5";
      ctx.textAlign = "center";
      ctx.fillText(op.alive ? op.name : "DOWN", op.x, op.y - 22);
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
    // In 2P local duel on a shared screen, P2 must see their own operator to steer; in 1P/Ghost Boss, enemy stays hidden in Fog-of-War!
    drawOperator(p1, false, state.mode === "2p-duel" ? true : p1VisibleToP0);

    // 9. Swiss Editorial Corner Frame Tag (Killcam ONLY — avoids overlapping full-bleed floating HUD!)
    if (isKillcam) {
      ctx.save();
      const tag = "0.4x X-RAY KILLCAM";
      ctx.font = "800 10.5px 'JetBrains Mono', monospace";
      const tw = ctx.measureText(tag).width + 20;
      ctx.fillStyle = "rgba(6, 6, 8, 0.9)";
      ctx.fillRect(14, ARENA_HEIGHT - 36, tw, 22);
      ctx.fillStyle = "#FACC15";
      ctx.fillRect(14, ARENA_HEIGHT - 36, 3, 22);
      ctx.fillStyle = "#F4F4F5";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, 24, ARENA_HEIGHT - 25);
      ctx.restore();
    }

    // 10. Countdown Overlay
    if (state.phase === "countdown") {
      ctx.save();
      ctx.fillStyle = "rgba(6, 6, 8, 0.58)";
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.font = "900 76px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#B9FF2C";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const n = Math.max(1, Math.ceil(state.phaseTimerSec));
      ctx.fillText(`0${n}`, ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
      ctx.restore();
    }

    ctx.restore();
  }, [state, viewMode, blackout]);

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
      className={`w-full h-auto block rounded-md border ${
        viewMode === "xray"
          ? "border-[#27272A]"
          : "border-[#3F3F46] cursor-crosshair"
      } ${compact ? "max-h-[380px]" : ""}`}
    />
  );
};
