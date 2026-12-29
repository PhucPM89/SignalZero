import React, { useEffect, useRef } from "react";
import { ARENA_HEIGHT, ARENA_WIDTH, getArenaById } from "../engine/arena";
import { computeWallReflectionAngle, type KillcamFrame, type MatchState } from "../engine/simulation";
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
import { WebGLAcoustic3DRenderer } from "../engine/webglAcoustic3d";
import { WebGL2WavePdeSolver } from "../engine/webglWavePde";
import { computeAcousticCompass } from "../engine/acousticCompass";
import { renderFirstPerson3DView } from "./arenaRender3d";
import {
  renderCountdownOverlay,
  renderKillcamGhostOverlay,
  renderPdeOscilloscope,
  renderTensionVignette,
} from "./arenaOverlays";
import {
  bakeStaticArenaLayers,
  rasterizePdeToUint32,
  type BakedArenaLayers,
} from "../engine/arenaStaticLayer";

interface Props {
  state: MatchState;
  viewMode: "player" | "xray";
  blackout?: boolean;
  view3D?: boolean;
  timeFrozen?: boolean;
  prisms?: AcousticPrism[];
  trmTriggerSeq?: number;
  drawHandleRef?: React.MutableRefObject<((st: MatchState) => void) | null>;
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
  drawHandleRef,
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
  const staticCacheRef = useRef<{ key: string; layers: BakedArenaLayers } | null>(null);
  const waveRef = useRef<{
    arenaId: string;
    shatteredKey: string;
    seenRippleIds: Set<number>;
    field: AcousticWaveField;
    trm: TimeReversalState;
    lastTrmSeq: number;
    offscreen: HTMLCanvasElement | null;
    imgData: ImageData | null;
    px32: Uint32Array | null;
    scopeP1: number[];
    scopeP2: number[];
    scopeInt: number[];
    resonanceFlash: { x: number; y: number; ttl: number } | null;
  } | null>(null);
  const optsRef = useRef({ viewMode, blackout, view3D, timeFrozen, prisms, trmTriggerSeq, compact });
  optsRef.current = { viewMode, blackout, view3D, timeFrozen, prisms, trmTriggerSeq, compact };

  const renderStateToCanvas = (st: MatchState) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const {
      viewMode: curViewMode,
      blackout: curBlackout,
      view3D: curView3D,
      timeFrozen: curTimeFrozen,
      prisms: curPrisms,
      trmTriggerSeq: curTrmSeq,
      compact: curCompact,
    } = optsRef.current;
    const state = st;
    const viewMode = curViewMode;
    const blackout = curBlackout;
    const view3D = curView3D;
    const timeFrozen = curTimeFrozen;
    const prisms = curPrisms;
    const trmTriggerSeq = curTrmSeq;
    const compact = curCompact;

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
    const p0 = kcFrame ? { ...state.operators[0], ...kcFrame.p0 } : state.operators[0];
    const p1 = kcFrame ? { ...state.operators[1], ...kcFrame.p1 } : state.operators[1];
    const is3dActive =
      view3D &&
      (((state.phase === "playing" || state.phase === "countdown") && !xray && p0.alive) ||
        (isKillcam && viewMode === "player"));
    const shKey = (state.shatteredWallIndices || []).join(",");
    if (!is3dActive) {
      const staticKey = `${state.arenaId}|${shKey}|${xray ? 1 : 0}`;
      if (!staticCacheRef.current || staticCacheRef.current.key !== staticKey) {
        staticCacheRef.current = {
          key: staticKey,
          layers: bakeStaticArenaLayers(baseArena, shatteredSet, xray),
        };
      }
    }

    ctx.save();
    if (state.shakePower > 0.25 && !isKillcam) {
      ctx.translate(Math.sin(state.tick * 1.9) * state.shakePower, Math.cos(state.tick * 2.3) * state.shakePower);
    }

    // Skip entire 2D floor/cones/walls/fog pass when First-Person 3D WebGL2 view overwrites the full frame!
    if (!is3dActive && staticCacheRef.current) {
      // 1 & 2. Pre-baked Concrete Floor + Expansion Grid + Riveted Steel Acoustic Plates (1 fast blit!)
      ctx.drawImage(staticCacheRef.current.layers.floor, 0, 0);

      // 3. Dynamic 2D Raycast Tactical Vision Cones (Acid-Lime vs Thermal-Infrared)
      const drawCone = (op: typeof p0, colorFill: string, colorStroke: string) => {
        if (!op.alive) return;
        const poly = computeVisionConePolygon(arena, op.x, op.y, op.angle, 1.28, 360, 48);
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

      // 4. Pre-baked 2.5D Extruded Beveled Architectural Walls & Acoustic Glass (1 fast blit!)
      ctx.drawImage(staticCacheRef.current.layers.walls, 0, 0);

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
          if (maxEcho > 0.22) {
            ctx.strokeStyle = `rgba(${hitColor}, ${(maxEcho * 0.28).toFixed(2)})`;
            ctx.lineWidth = 6;
            ctx.strokeRect(w.x, w.y, w.w, w.h);
          }
          ctx.strokeStyle = `rgba(${hitColor}, ${(baseAlpha + maxEcho * 0.78).toFixed(2)})`;
          ctx.lineWidth = maxEcho > 0.18 ? 2.2 : 1.1;
          ctx.strokeRect(w.x, w.y, w.w, w.h);
          ctx.restore();
        });
      }
    }

    // 4b-PDE. REAL-TIME 2D ACOUSTIC WAVE-EQUATION PDE INTERFERENCE FIELD (Diffracts around corners & bounces off concrete!)
    if (!waveRef.current || waveRef.current.arenaId !== state.arenaId) {
      const off = document.createElement("canvas");
      off.width = WAVE_W;
      off.height = WAVE_H;
      const octx = off.getContext("2d");
      const imgData = octx ? octx.createImageData(WAVE_W, WAVE_H) : null;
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
        imgData,
        px32: imgData ? new Uint32Array(imgData.data.buffer) : null,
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

    // 4b-3D. TRUE 60FPS GPU WEBGL2 GLSL 3D RAYTRACED ACOUSTIC-PDE ECHOLOCATION VIEW ([V])!
    // Executed BEFORE 2D PDE blitting so 3D mode pays zero redundant 2D/GPU-PDE texture work!
    if (is3dActive) {
      renderFirstPerson3DView({
        ctx,
        state,
        arena,
        p0,
        p1,
        isKillcam,
        blackout,
        timeFrozen,
        prisms,
        field: wState.field,
        trm: wState.trm,
        trmFocusActive: trmStep.active && Boolean(trmStep.focusPeak),
        p2Energy: waveTel.p2Energy,
        hasResonanceFlash: Boolean(wState.resonanceFlash),
        gpuRef: webgl3DRef,
      });
      ctx.restore();
      return;
    }

    const gpuCanvas =
      !timeFrozen && !wState.trm.active && gpuWaveRef.current?.isReady()
        ? gpuWaveRef.current.stepAndRender(gpuImpulses, 2, blackout ? 0.92 : 0.78, { x: p1.x, y: p1.y, alive: p1.alive })
        : null;
    if (gpuCanvas) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(gpuCanvas, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();
    } else if (wState.offscreen && wState.imgData && wState.px32) {
      const octx = wState.offscreen.getContext("2d");
      if (octx) {
        const trBuf = wState.trm.active ? wState.trm.currTR : null;
        const anyActive = rasterizePdeToUint32(wState.field, trBuf, wState.px32, blackout);
        if (anyActive) {
          octx.putImageData(wState.imgData, 0, 0);
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(wState.offscreen, 0, 0, ARENA_WIDTH, ARENA_HEIGHT);
          ctx.restore();
        }
      }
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
      ctx.arc(ex, ey, 16, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(185, 255, 44, 0.26)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex, ey, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#B9FF2C";
      ctx.fill();
      ctx.font = "800 9px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#F4F4F5";
      ctx.textAlign = "center";
      ctx.fillText("EMP CORE", ex, ey - 20);
      ctx.restore();
    }

    // 4d. Flying Shattered Glass Shards & Hot Plasma Impact Sparks
    for (const sh of state.shards || []) {
      const a = Math.max(0, 1 - sh.age / sh.maxAge);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = sh.color || "#38BDF8";
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.age * 13);
      ctx.beginPath();
      ctx.moveTo(-sh.size, 0);
      ctx.lineTo(0, -sh.size * 0.55);
      ctx.lineTo(sh.size, 0);
      ctx.lineTo(0, sh.size * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4e. v26.0 Sudden Death Closing Plasma Storm Ring (last 8s)
    if (state.phase === "playing" && state.roundClockSec <= 8.0 && state.suddenDeathRadius < 550) {
      const cx = ARENA_WIDTH / 2;
      const cy = ARENA_HEIGHT / 2;
      const r = state.suddenDeathRadius;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.arc(cx, cy, r, 0, Math.PI * 2, true);
      ctx.fillStyle = "rgba(255, 42, 95, 0.14)";
      ctx.fill();

      ctx.strokeStyle = "rgba(255, 42, 95, 0.92)";
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = "rgba(250, 204, 21, 0.45)";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4f. v26.0 Phantom Dash Neon Afterimage Trails
    for (const dtTrail of state.dashTrails || []) {
      const a = Math.max(0, 1 - dtTrail.age / dtTrail.maxAge);
      ctx.save();
      ctx.globalAlpha = a * 0.6;
      ctx.translate(dtTrail.x, dtTrail.y);
      ctx.rotate(dtTrail.angle);
      ctx.strokeStyle = dtTrail.owner === 0 ? "#38BDF8" : "#FF2A5F";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6, -8);
      ctx.lineTo(22, 0);
      ctx.lineTo(6, 8);
      ctx.stroke();
      ctx.restore();
    }

    // 4g. v26.0 Kill Impact Shockwave Ring
    if (state.killShockwave) {
      const ks = state.killShockwave;
      const t = Math.min(1, ks.age / ks.maxAge);
      const r = 16 + t * 240;
      const a = Math.max(0, 1 - t);
      ctx.save();
      ctx.globalAlpha = a * 0.92;
      ctx.strokeStyle = ks.color;
      ctx.lineWidth = 4.5 * (1 - t * 0.6);
      ctx.beginPath();
      ctx.arc(ks.x, ks.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = a * 0.35;
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 10 * (1 - t * 0.7);
      ctx.beginPath();
      ctx.arc(ks.x, ks.y, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();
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
          isRicochet: b.isRicochet,
        }));

    for (const b of beamsToDraw) {
      ctx.save();
      const isRic = "isRicochet" in b && Boolean((b as { isRicochet?: boolean }).isRicochet);
      const rgb = isRic ? "56, 189, 248" : b.wallbanged ? "250, 204, 21" : b.owner === 0 ? "185, 255, 44" : "255, 42, 95";
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      // Outer additive halo (replaces expensive software ctx.shadowBlur)
      ctx.strokeStyle = `rgba(${rgb}, ${(b.alpha * 0.28).toFixed(2)})`;
      ctx.lineWidth = b.wallbanged ? 11 : 8;
      ctx.stroke();
      ctx.strokeStyle = `rgba(${rgb}, ${b.alpha})`;
      ctx.lineWidth = b.wallbanged ? 5 : 3;
      ctx.stroke();
      // White hot laser core
      ctx.strokeStyle = `rgba(255, 255, 255, ${b.alpha * 0.9})`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // 8. Articulated Tactical Operators with Live Clipped Weapon Laser Rangefinder
    const drawOperator = (op: typeof p0, isP1: boolean, visible: boolean) => {
      if (!visible) return;
      ctx.save();
      ctx.globalAlpha = op.alive ? 1 : 0.3;
      const col = isP1 ? "#B9FF2C" : "#FF2A5F";

      // Clipped Laser Rangefinder Sightline + Live Ricochet Bank-Shot Preview!
      if (op.alive) {
        const isRicKit = isP1 && op.kit === "ricochet";
        const hit = castRayAgainstWalls(op.x, op.y, op.angle, arena.walls, isRicKit ? 480 : 220, ARENA_WIDTH, ARENA_HEIGHT, isRicKit);
        ctx.strokeStyle = isRicKit
          ? "rgba(56, 189, 248, 0.55)"
          : isP1
          ? "rgba(185, 255, 44, 0.38)"
          : "rgba(255, 42, 95, 0.35)";
        ctx.lineWidth = isRicKit ? 1.4 : 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(op.x, op.y);
        ctx.lineTo(hit.x, hit.y);
        ctx.stroke();
        if (isRicKit && hit.dist < 475) {
          const rAng = computeWallReflectionAngle(hit.x, hit.y, op.angle, hit.wall, ARENA_WIDTH, ARENA_HEIGHT);
          const bHit = castRayAgainstWalls(hit.x + Math.cos(rAng) * 3, hit.y + Math.sin(rAng) * 3, rAng, arena.walls, 220, ARENA_WIDTH, ARENA_HEIGHT, true);
          ctx.strokeStyle = "rgba(56, 189, 248, 0.42)";
          ctx.beginPath();
          ctx.moveTo(hit.x, hit.y);
          ctx.lineTo(bHit.x, bHit.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "#38BDF8";
          ctx.beginPath();
          ctx.arc(hit.x, hit.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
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

    // 8a. v26.0 Proximity Heartbeat Threat Vignette (crimson edge pulse when enemy creeps within 200px!)
    if (!xray && !compact && state.phase === "playing" && p0.alive && p1.alive) {
      const threatDist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
      if (threatDist < 205) {
        const proximity = Math.max(0, 1 - threatDist / 205);
        const pulse = 0.55 + 0.45 * Math.sin(state.tick * 0.28);
        const edgeAlpha = proximity * pulse * 0.28;
        ctx.save();
        const vig = ctx.createRadialGradient(
          ARENA_WIDTH / 2,
          ARENA_HEIGHT / 2,
          ARENA_HEIGHT * 0.32,
          ARENA_WIDTH / 2,
          ARENA_HEIGHT / 2,
          ARENA_WIDTH * 0.62
        );
        vig.addColorStop(0, "rgba(255, 42, 95, 0)");
        vig.addColorStop(1, `rgba(255, 42, 95, ${edgeAlpha.toFixed(3)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
        ctx.restore();
      }
    }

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

      // 8c. Zero-Tutorial 3.5-Second Diegetic Floor Onboarding (clamped inside arena bounds so never clipped!)
      if (state.roundNumber === 1 && state.roundClockSec > 16.2) {
        const fade = Math.min(1, (state.roundClockSec - 16.2) / 1.4);
        const hintX = Math.max(155, Math.min(ARENA_WIDTH - 155, p0.x));
        ctx.save();
        ctx.globalAlpha = fade * 0.85;
        ctx.font = "800 10.5px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#B9FF2C";
        ctx.fillText("WASD · MOVE (RADIATES SONAR)", hintX, Math.max(44, p0.y - 44));
        ctx.fillStyle = "#F4F4F5";
        ctx.fillText("CLICK · SHOOT  |  RIGHT-CLICK · DECOY", hintX, Math.min(ARENA_HEIGHT - 28, p0.y + 52));
        ctx.restore();
      }

      // 8d. High-Tension Heartbeat Danger Vignette (lets muted players FEEL proximity tension in 100dB halls!)
      renderTensionVignette(ctx, state);
    }

    // 9. LIGHTS-ON POST-ROUND GHOST-PATH REPLAY & NEAR-MISS REVEAL (Killcam Overlay!)
    if (isKillcam) {
      renderKillcamGhostOverlay(ctx, state);
    }

    // 9b. Live Dual-Channel PDE Acoustic Oscilloscope (Main Canvas Only, Non-Attract)
    if (!compact && state.phase === "playing" && waveRef.current) {
      renderPdeOscilloscope(ctx, waveRef.current.scopeP1, waveRef.current.scopeP2, waveRef.current.scopeInt);
    }

    // 10. Countdown Overlay
    if (state.phase === "countdown") {
      renderCountdownOverlay(ctx, state.phaseTimerSec);
    }

    ctx.restore();
  };

  useEffect(() => {
    if (drawHandleRef) {
      drawHandleRef.current = renderStateToCanvas;
      return () => {
        drawHandleRef.current = null;
      };
    }
    return undefined;
  }, [drawHandleRef]);

  useEffect(() => {
    renderStateToCanvas(state);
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
