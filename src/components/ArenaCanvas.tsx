import React, { useEffect, useRef } from "react";
import { ARENA_HEIGHT, ARENA_WIDTH, getArenaById } from "../engine/arena";
import type { KillcamFrame, MatchState } from "../engine/simulation";
import { castRayAgainstWalls, computeVisionConePolygon, isTargetVisibleInCone } from "../engine/visibility";
import {
  createAcousticWaveField,
  injectAcousticImpulse,
  rebuildWaveMaterials,
  sampleAcousticGradient,
  stepAcousticWaveField,
  WAVE_H,
  WAVE_W,
  type AcousticPrism,
  type AcousticWaveField,
} from "../engine/waveGrid";
import {
  createTimeReversalMirror,
  recordTransducerFrame,
  stepTimeReversalMirror,
  syncTimeReversalMaterials,
  triggerTimeReversalPlayback,
  type TimeReversalState,
} from "../engine/timeReversal";
import { castAcoustic3DFrame } from "../engine/raycaster3d";
import { WebGLAcoustic3DRenderer } from "../engine/webglAcoustic3d";
import { WebGL2WavePdeSolver } from "../engine/webglWavePde";
import { computeAcousticCompass } from "../engine/acousticCompass";
import { extractGhostReplay } from "../engine/ghostPathReplay";

interface Props {
  state: MatchState;
  viewMode: "player" | "xray";
  blackout?: boolean;
  view3D?: boolean;
  timeFrozen?: boolean;
  prisms?: AcousticPrism[];
  trmTriggerSeq?: number;
  onMouseAim?: (arenaX: number, arenaY: number) => void;
  onMouseDelta3D?: (deltaX: number) => void;
  onMouseFire?: () => void;
  onMouseDecoy?: () => void;
  compact?: boolean;
}

export const ArenaCanvas: React.FC<Props> = ({
  state,
  viewMode,
  blackout = false,
  view3D = false,
  timeFrozen = false,
  prisms = [],
  trmTriggerSeq = 0,
  onMouseAim,
  onMouseDelta3D,
  onMouseFire,
  onMouseDecoy,
  compact = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastClientXRef = useRef<number | null>(null);
  const webgl3DRef = useRef<WebGLAcoustic3DRenderer | null>(null);
  const gpuWaveRef = useRef<WebGL2WavePdeSolver | null>(null);
  const waveRef = useRef<{
    arenaId: string;
    shatteredKey: string;
    seenRippleIds: Set<number>;
    field: AcousticWaveField;
    trm: TimeReversalState;
    lastTrmSeq: number;
    offscreen: HTMLCanvasElement | null;
    imgData: ImageData | null;
    scopeP1: number[];
    scopeP2: number[];
    scopeInt: number[];
    resonanceFlash: { x: number; y: number; ttl: number } | null;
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

    // 4b-ECHO. Neon Acoustic Wall-Echo Illumination (Zero Dead-Black Void — Sound Paints the Architecture!)
    if (!xray) {
      baseArena.walls.forEach((w, idx) => {
        if (shatteredSet.has(idx)) return;
        const cx = w.x + w.w * 0.5;
        const cy = w.y + w.h * 0.5;
        const halfDiag = Math.hypot(w.w, w.h) * 0.5;
        let maxEcho = 0;
        let hitColor = w.pierceable ? "56, 189, 248" : "0, 174, 255";
        for (const r of state.ripples) {
          const curR = (r.age / Math.max(0.01, r.maxAge)) * r.maxRadius;
          const dist = Math.hypot(cx - r.x, cy - r.y);
          const ringDelta = Math.abs(dist - curR);
          if (ringDelta < halfDiag + 44) {
            const fade = Math.max(0, 1 - r.age / r.maxAge);
            const strength = fade * Math.max(0, 1 - ringDelta / (halfDiag + 44));
            if (strength > maxEcho) {
              maxEcho = strength;
              hitColor = r.isDecoy
                ? "250, 204, 21"
                : r.owner === 0
                ? "185, 255, 44"
                : "255, 42, 95";
            }
          }
        }
        ctx.save();
        // Crisp faint tactical wireframe outline so booth spectators always read arena geometry
        const baseAlpha = w.pierceable ? 0.24 : 0.13;
        ctx.strokeStyle = `rgba(${hitColor}, ${(baseAlpha + maxEcho * 0.78).toFixed(2)})`;
        ctx.lineWidth = maxEcho > 0.18 ? 2.2 : 1.1;
        if (maxEcho > 0.22) {
          ctx.shadowBlur = 12 * maxEcho;
          ctx.shadowColor = `rgb(${hitColor})`;
        }
        ctx.strokeRect(w.x, w.y, w.w, w.h);
        ctx.restore();
      });
    }

    // 4b-PDE. REAL-TIME 2D ACOUSTIC WAVE-EQUATION PDE INTERFERENCE FIELD (Diffracts around corners & bounces off concrete!)
    const shKey = (state.shatteredWallIndices || []).join(",");
    if (!waveRef.current || waveRef.current.arenaId !== state.arenaId) {
      const off = document.createElement("canvas");
      off.width = WAVE_W;
      off.height = WAVE_H;
      const octx = off.getContext("2d");
      if (!gpuWaveRef.current) gpuWaveRef.current = new WebGL2WavePdeSolver();
      gpuWaveRef.current.uploadArenaMask(baseArena, state.shatteredWallIndices || []);
      waveRef.current = {
        arenaId: state.arenaId,
        shatteredKey: shKey,
        seenRippleIds: new Set<number>(),
        field: createAcousticWaveField(baseArena, state.shatteredWallIndices || []),
        trm: createTimeReversalMirror(baseArena, state.shatteredWallIndices || []),
        lastTrmSeq: trmTriggerSeq,
        offscreen: off,
        imgData: octx ? octx.createImageData(WAVE_W, WAVE_H) : null,
        scopeP1: new Array(48).fill(0),
        scopeP2: new Array(48).fill(0),
        scopeInt: new Array(48).fill(0),
        resonanceFlash: null,
      };
    }
    const wState = waveRef.current;
    if (wState.shatteredKey !== shKey) {
      wState.shatteredKey = shKey;
      rebuildWaveMaterials(wState.field, baseArena, state.shatteredWallIndices || []);
      syncTimeReversalMaterials(wState.trm, baseArena, state.shatteredWallIndices || []);
      gpuWaveRef.current?.uploadArenaMask(baseArena, state.shatteredWallIndices || []);
    }
    if (trmTriggerSeq !== wState.lastTrmSeq) {
      wState.lastTrmSeq = trmTriggerSeq;
      triggerTimeReversalPlayback(wState.trm);
    }
    // Inject newly spawned ripples into both CPU telemetry PDE & 320x192 GPU WebGL2 Ping-Pong PDE!
    const gpuImpulses: Array<{ x: number; y: number; amp: number; owner: 0 | 1 }> = [];
    for (const rp of state.ripples) {
      if (!rp.isEcho && !wState.seenRippleIds.has(rp.id)) {
        wState.seenRippleIds.add(rp.id);
        if (wState.seenRippleIds.size > 200) wState.seenRippleIds.clear();
        const amp = rp.isShot ? 3.8 : rp.isVoice ? 3.4 : rp.isDecoy ? 2.4 : rp.maxRadius > 200 ? 2.7 : 1.75;
        injectAcousticImpulse(wState.field, rp.x, rp.y, amp, rp.owner, rp.isShot ? 3.1 : 2.3);
        gpuImpulses.push({ x: rp.x, y: rp.y, amp: Math.min(2.0, amp * 0.52), owner: rp.owner });
      }
    }
    const waveTel = timeFrozen
      ? { enemyBackscatterEnergy: 0, p1Energy: 0.4, p2Energy: 0.4, interferenceEnergy: 0.25, interferencePeak: null }
      : stepAcousticWaveField(wState.field, 2);
    // Continuously record enemy boundary waves on perimeter transducers + step Fink's TRM playback!
    recordTransducerFrame(wState.trm, wState.field);
    const trmStep = stepTimeReversalMirror(wState.trm);
    wState.scopeP1.push(waveTel.p1Energy);
    wState.scopeP1.shift();
    wState.scopeP2.push(waveTel.p2Energy);
    wState.scopeP2.shift();
    wState.scopeInt.push(waveTel.interferenceEnergy);
    wState.scopeInt.shift();
    if (waveTel.interferencePeak && waveTel.interferencePeak.intensity > 0.14) {
      wState.resonanceFlash = {
        x: waveTel.interferencePeak.x,
        y: waveTel.interferencePeak.y,
        ttl: 28,
      };
    } else if (wState.resonanceFlash) {
      wState.resonanceFlash.ttl -= 1;
      if (wState.resonanceFlash.ttl <= 0) wState.resonanceFlash = null;
    }

    const gpuCanvas =
      !timeFrozen && !wState.trm.active && gpuWaveRef.current?.isReady()
        ? gpuWaveRef.current.stepAndRender(gpuImpulses, 2, blackout ? 0.92 : 0.78)
        : null;
    if (gpuCanvas) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(gpuCanvas, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();
    } else if (wState.offscreen && wState.imgData) {
      const octx = wState.offscreen.getContext("2d");
      if (octx) {
        const px = wState.imgData.data;
        const curr = wState.field.curr;
        const own = wState.field.ownerField;
        const interf = wState.field.interference;
        const trBuf = wState.trm.active ? wState.trm.currTR : null;
        for (let i = 0; i < curr.length; i++) {
          const e = Math.abs(curr[i]);
          const trRaw = trBuf ? Math.min(1, Math.abs(trBuf[i]) * 1.35) : 0;
          const trE = Math.pow(trRaw, 1.3);
          const o = i * 4;
          if (e < 0.035 && trE < 0.035) {
            px[o] = 0;
            px[o + 1] = 0;
            px[o + 2] = 0;
            px[o + 3] = 0;
          } else {
            const inter = Math.min(1, Math.pow(interf[i] * 3.8, 1.25));
            const raw = Math.min(1, e * 1.15);
            const crest = Math.pow(raw, 1.35);
            const t = own[i]; // +1 = Acid-Lime P1, -1 = Thermal-Crimson P2
            let rC = t >= 0 ? 130 + 65 * crest : 245;
            let gC = t >= 0 ? 220 + 35 * crest : 35 + 65 * crest * crest;
            let bC = t >= 0 ? 32 + 55 * crest * crest : 85 + 50 * crest * crest;
            // Smoothly blend Gold constructive interference
            rC = rC * (1 - inter) + 255 * inter;
            gC = gC * (1 - inter) + 224 * inter;
            bC = bC * (1 - inter) + 75 * inter;
            // Smoothly blend Fink Time-Reversal Cyan-Electric wave!
            const trMix = Math.min(1, trE * 1.35);
            px[o] = Math.round(rC * (1 - trMix) + 56 * trMix);
            px[o + 1] = Math.round(gC * (1 - trMix) + 228 * trMix);
            px[o + 2] = Math.round(bC * (1 - trMix) + 255 * trMix);
            px[o + 3] = Math.min(
              215,
              Math.round(crest * (blackout ? 210 : 165) + inter * 115 + trE * 205)
            );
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

    // 4b-3D. TRUE 60FPS GPU WEBGL2 GLSL 3D RAYTRACED ACOUSTIC-PDE ECHOLOCATION VIEW ([V])!
    if (view3D && (((state.phase === "playing" || state.phase === "countdown") && !xray && p0.alive) || (isKillcam && viewMode === "player"))) {
      const fov = 1.24;
      const horizonY = ARENA_HEIGHT * 0.5;

      // Lazy-init GPU WebGL2 Shader Renderer (1000x600 native per-pixel raytracing + bilinear PDE texture!)
      if (!webgl3DRef.current) {
        webgl3DRef.current = new WebGLAcoustic3DRenderer(ARENA_WIDTH, ARENA_HEIGHT);
      }
      const gpu = webgl3DRef.current;
      const hasEchoGlow =
        (trmStep.active && Boolean(trmStep.focusPeak)) ||
        (state.echoPings || []).some((ep) => ep.revealedFor === 0)
          ? 0.9
          : Math.min(0.65, waveTel.p2Energy * 1.2);
      const fireFlash = p0.fireCooldown > 0.54 ? (p0.fireCooldown - 0.54) * 5.0 : 0;
      const goldCharge = wState.resonanceFlash ? 1.0 : 0.0;

      const gpuRendered =
        gpu.isReady() &&
        gpu.render({
          arena,
          camX: isKillcam ? (p0.alive ? p0.x : p1.x) : p0.x,
          camY: isKillcam ? (p0.alive ? p0.y : p1.y) : p0.y,
          camAngle: isKillcam ? (p0.alive ? p0.angle : p1.angle) : p0.angle,
          timeSec: state.tick / 60,
          blackout,
          field: wState.field,
          trm: wState.trm,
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
        // Graceful Canvas2D fallback if WebGL2 is unavailable
        const numCols = 200;
        const cols = castAcoustic3DFrame(arena, p0.x, p0.y, p0.angle, wState.field, wState.trm, numCols, fov);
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

      // 3D Tactical Railgun Viewmodel (Bottom-Right Perspective Weapon with Sway, Recoil & Charge Core!)
      const swayX = Math.sin(state.tick * 0.09) * 5;
      const swayY = Math.cos(state.tick * 0.18) * 3;
      const recoil = p0.fireCooldown > 0.45 ? (p0.fireCooldown - 0.45) * 85 : 0;
      const gunX = ARENA_WIDTH * 0.57 + swayX;
      const gunY = ARENA_HEIGHT - 120 + swayY + recoil;
      const isChargedGold = Boolean(wState.resonanceFlash);
      const gunAccent = isChargedGold ? "#FACC15" : "#B9FF2C";

      ctx.save();
      // Muzzle flash laser beam into 3D vanishing point when firing!
      if (p0.fireCooldown > 0.56) {
        ctx.strokeStyle = gunAccent;
        ctx.lineWidth = 5;
        ctx.shadowBlur = 18;
        ctx.shadowColor = gunAccent;
        ctx.beginPath();
        ctx.moveTo(gunX - 18, gunY - 42);
        ctx.lineTo(ARENA_WIDTH / 2, horizonY);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Main chassis polygon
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

      // Glowing acoustic capacitor rail strips
      ctx.strokeStyle = gunAccent;
      ctx.lineWidth = 3;
      ctx.shadowBlur = 10;
      ctx.shadowColor = gunAccent;
      ctx.beginPath();
      ctx.moveTo(gunX - 16, gunY - 36);
      ctx.lineTo(gunX + 34, gunY + 84);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.restore();

      // 3D Top Acoustic Compass Tape (N · E · S · W + live enemy acoustic bearing tick!)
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
      // Show Crimson Acoustic Bearing tick on compass when enemy is emitting waves!
      if (waveTel.p2Energy > 0.04 && p1.alive) {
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

      // 3D First-Person Tactical Railgun Reticle + Acoustic Bearing HUD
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

      // Mode badge (auto-sized pill so long Tenet/Killcam strings never clip!)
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

      ctx.restore();
      return;
    }

    // 4b-PRISM. Deployable [Q] TDOA Acoustic Prisms — sample enemy PDE channel gradient around blind corners!
    for (const pr of prisms) {
      const grad = sampleAcousticGradient(wState.field, pr.x, pr.y, pr.owner === 0 ? 1 : 0);
      const hot = grad.energy > 0.06;
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k - Math.PI / 6;
        const r = hot ? 10.5 : 8.5;
        if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = hot ? "rgba(250, 204, 21, 0.32)" : "rgba(185, 255, 44, 0.14)";
      ctx.fill();
      ctx.strokeStyle = hot ? "#FACC15" : "#B9FF2C";
      ctx.lineWidth = hot ? 2 : 1.4;
      ctx.stroke();

      if (hot && (Math.abs(grad.gradX) > 0.05 || Math.abs(grad.gradY) > 0.05)) {
        // Directional TDOA Acoustic Bearing Arrow pointing toward hidden enemy wave source!
        const len = Math.min(68, 28 + grad.energy * 95);
        ctx.strokeStyle = "#FACC15";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(grad.gradX * len, grad.gradY * len);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(grad.gradX * len, grad.gradY * len, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = "#FACC15";
        ctx.fill();
      }
      ctx.font = "800 8px 'JetBrains Mono', monospace";
      ctx.fillStyle = hot ? "#FACC15" : "rgba(185, 255, 44, 0.8)";
      ctx.textAlign = "center";
      ctx.fillText(hot ? "TDOA LOCK" : "PRISM", 0, -14);
      ctx.restore();
    }

    // 4b-TRM. Fink Time-Reversal Acoustic Focus Convergence Reticle!
    if (trmStep.active && trmStep.focusPeak) {
      const fp = trmStep.focusPeak;
      ctx.save();
      ctx.strokeStyle = "#38BDF8";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(fp.x, fp.y, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(fp.x - 24, fp.y);
      ctx.lineTo(fp.x + 24, fp.y);
      ctx.moveTo(fp.x, fp.y - 24);
      ctx.lineTo(fp.x, fp.y + 24);
      ctx.stroke();
      ctx.font = "800 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#7DD3FC";
      ctx.textAlign = "center";
      ctx.fillText("⟲ TRM FOCUS LOCK", fp.x, fp.y - 24);
      ctx.restore();
    }

    // 4b-RESONANCE. Constructive Wave Interference Reticle ("PHASE RESONANCE!")
    if (wState.resonanceFlash) {
      const rf = wState.resonanceFlash;
      const a = Math.min(1, rf.ttl / 18);
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${a})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(rf.x, rf.y, 16 + (28 - rf.ttl) * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = "800 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = `rgba(254, 240, 138, ${a})`;
      ctx.textAlign = "center";
      ctx.fillText("⚡ PHASE INTERFERENCE", rf.x, rf.y - 20);
      ctx.restore();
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

    // 8b. Noisy-Hall Zero-Headphone Visual Acoustic Compass (points strictly to live enemy sound ripples!)
    if (!xray && !compact && state.phase === "playing" && p0.alive) {
      const cue = computeAcousticCompass(state);
      if (cue && cue.intensity > 0.12) {
        const arcSpan = 0.42 + (1 - cue.intensity) * 0.25;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, 42, cue.angleRad - arcSpan, cue.angleRad + arcSpan);
        ctx.strokeStyle = `rgba(255, 42, 95, ${(0.35 + cue.intensity * 0.65).toFixed(2)})`;
        ctx.lineWidth = 3.2;
        ctx.lineCap = "round";
        ctx.stroke();
        // Outer chevron pip pointing directly toward sound emission
        const tipX = p0.x + Math.cos(cue.angleRad) * 51;
        const tipY = p0.y + Math.sin(cue.angleRad) * 51;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 42, 95, ${(0.5 + cue.intensity * 0.5).toFixed(2)})`;
        ctx.fill();
        ctx.restore();
      }

      // 8c. Zero-Tutorial 3.5-Second Diegetic Floor Onboarding (fades out automatically!)
      if (state.roundNumber === 1 && state.roundClockSec > 16.2) {
        const fade = Math.min(1, (state.roundClockSec - 16.2) / 1.4);
        ctx.save();
        ctx.globalAlpha = fade * 0.85;
        ctx.font = "800 10.5px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#B9FF2C";
        ctx.fillText("WASD · MOVE (RADIATES SONAR)", p0.x, Math.max(44, p0.y - 44));
        ctx.fillStyle = "#F4F4F5";
        ctx.fillText("CLICK · SHOOT  |  RIGHT-CLICK · DECOY", p0.x, Math.min(ARENA_HEIGHT - 28, p0.y + 52));
        ctx.restore();
      }

      // 8d. High-Tension Heartbeat Danger Vignette (lets muted players FEEL proximity tension in 100dB halls!)
      if (state.tensionScore >= 68) {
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
    }

    // 9. LIGHTS-ON POST-ROUND GHOST-PATH REPLAY & NEAR-MISS REVEAL (Killcam Overlay!)
    if (isKillcam) {
      const replay = extractGhostReplay(state.killcamBuffer, state.killcamPlaybackIdx);
      const drawGhostTrail = (pts: Array<{ x: number; y: number }>, stroke: string) => {
        if (pts.length < 2) return;
        ctx.save();
        ctx.beginPath();
        pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.6;
        ctx.setLineDash([6, 4]);
        ctx.shadowBlur = 10;
        ctx.shadowColor = stroke;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      };
      drawGhostTrail(replay.p0Trail, "rgba(185, 255, 44, 0.85)");
      drawGhostTrail(replay.p1Trail, "rgba(255, 42, 95, 0.85)");

      // Stamp pulsing NEAR MISS rings where players brushed past each other unseen in the dark!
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

    // 9b. Live Dual-Channel PDE Acoustic Oscilloscope (Main Canvas Only, Non-Attract)
    if (!compact && state.phase === "playing" && waveRef.current) {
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
      drawTrace(waveRef.current.scopeP1, "#B9FF2C");
      drawTrace(waveRef.current.scopeP2, "#FF2A5F");
      drawTrace(waveRef.current.scopeInt, "#FACC15");

      ctx.font = "700 8px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(244, 244, 245, 0.65)";
      ctx.textAlign = "left";
      ctx.fillText("PDE SCOPE · LIME/RED/GOLD", ox + 6, oy + 10);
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
  }, [state, viewMode, blackout, view3D, timeFrozen, prisms, trmTriggerSeq, compact]);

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
        if (view3D && onMouseDelta3D) {
          let dx = 0;
          if (document.pointerLockElement === e.currentTarget) {
            dx = e.movementX;
          } else {
            if (lastClientXRef.current !== null) {
              dx = e.clientX - lastClientXRef.current;
            }
            lastClientXRef.current = e.clientX;
          }
          if (dx !== 0) onMouseDelta3D(dx);
          return;
        }
        lastClientXRef.current = null;
        if (!onMouseAim) return;
        const [x, y] = toArenaCoords(e);
        onMouseAim(x, y);
      }}
      onMouseLeave={() => {
        lastClientXRef.current = null;
      }}
      onMouseDown={(e) => {
        if (view3D && e.button === 0 && document.pointerLockElement !== e.currentTarget) {
          e.currentTarget.requestPointerLock?.();
        }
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
