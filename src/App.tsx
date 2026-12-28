import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Award,
  Crosshair,
  Eye,
  Monitor,
  Play,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  SplitSquareHorizontal,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap,
  Mic,
  MicOff,
  Ghost,
  Download,
} from "lucide-react";
import { ARENAS } from "./engine/arena";
import { soundEngine } from "./engine/audio";
import { computeProximityMeters } from "./engine/acousticCompass";
import { buildNearMissShowcaseReplay, extractGhostReplay } from "./engine/ghostPathReplay";
import { TouchControls } from "./components/TouchControls";
import { pollBoothGamepads, pulseBoothRumble } from "./engine/gamepad";
import { computeGhostAIInput, createInitialAIMemory, type PlayerInput } from "./engine/ai";
import {
  classifyPlaystyle,
  loadChampionGhost,
  saveChampionGhost,
  type ChampionGhostDNA,
} from "./engine/ghostDna";
import { micSonar } from "./engine/micSonar";
import {
  createMatchState,
  stepMatch,
  triggerVoiceSonar,
  type MatchMode,
  type MatchState,
} from "./engine/simulation";
import { ArenaCanvas } from "./components/ArenaCanvas";
import type { AcousticPrism } from "./engine/waveGrid";
import {
  addLeaderboardEntry,
  broadcastBoothMessage,
  loadBoothStreak,
  recordBoothWin,
  loadLeaderboard,
  loadQueue,
  resetLeaderboard,
  saveQueue,
  subscribeBoothMessages,
  type BoothStreak,
  type LeaderboardEntry,
  type QueueEntry,
} from "./booth/boothStore";

type ScreenMode = "play" | "broadcast" | "ops";

function getInitialScreen(): ScreenMode {
  if (typeof window === "undefined") return "play";
  const p = new URLSearchParams(window.location.search).get("screen");
  if (p === "broadcast" || p === "ops") return p;
  return "play";
}

export default function App() {
  const [screen, setScreen] = useState<ScreenMode>(getInitialScreen);
  const [arenaId, setArenaId] = useState<string>("nexus-grid");
  const [matchMode, setMatchMode] = useState<MatchMode>("1p-ai");
  const [judgeSplitView, setJudgeSplitView] = useState<boolean>(true);
  const [muted, setMuted] = useState<boolean>(false);
  const [playerTag, setPlayerTag] = useState<string>("ACE");
  const [savedScore, setSavedScore] = useState<boolean>(false);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() => loadLeaderboard());
  const [boothStreak, setBoothStreak] = useState<BoothStreak>(() => loadBoothStreak());
  const [queue, setQueue] = useState<QueueEntry[]>(() => loadQueue());
  const [opsNewTag, setOpsNewTag] = useState<string>("");
  const [championGhost, setChampionGhost] = useState<ChampionGhostDNA>(() => loadChampionGhost());
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [blackoutMode, setBlackoutMode] = useState<boolean>(false);
  const [fxOpen, setFxOpen] = useState<boolean>(false);
  const [prisms, setPrisms] = useState<AcousticPrism[]>([]);
  const [trmTriggerSeq, setTrmTriggerSeq] = useState<number>(0);
  const [fps3DMode, setFps3DMode] = useState<boolean>(false);
  const [timeFrozen, setTimeFrozen] = useState<boolean>(false);
  const fps3DModeRef = useRef<boolean>(false);
  const fpsYawRef = useRef<number>(0);

  const toggleFps3D = () => {
    setFps3DMode((prev) => {
      const next = !prev;
      fps3DModeRef.current = next;
      if (next) {
        fpsYawRef.current = stateRef.current.operators[0].angle;
      } else if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      return next;
    });
  };
  const [micLevel, setMicLevel] = useState<number>(0);
  const voiceCooldownRef = useRef<number>(0);
  const lastOverdriveMsRef = useRef<number>(0);

  const stateRef = useRef<MatchState>(createMatchState("nexus-grid", "1p-ai", "ALPHA", "GHOST-AI", "attract"));
  const [renderState, setRenderState] = useState<MatchState>(() => ({ ...stateRef.current }));

  // Input refs (zero React re-render overhead per key event!)
  const keysRef = useRef<Set<string>>(new Set());
  const touchMoveRef = useRef<{ x: number; y: number; silent: boolean }>({ x: 0, y: 0, silent: false });
  const mouseArenaRef = useRef<{ x: number; y: number }>({ x: 600, y: 300 });
  const pendingFire0Ref = useRef<boolean>(false);
  const pendingDecoy0Ref = useRef<boolean>(false);
  const pendingFire1Ref = useRef<boolean>(false);
  const pendingDecoy1Ref = useRef<boolean>(false);
  const attractAiMem0Ref = useRef(createInitialAIMemory(ARENAS[0]));

  // Sync URL query param when switching screen tabs
  const switchScreen = (next: ScreenMode) => {
    setScreen(next);
    const url = new URL(window.location.href);
    url.searchParams.set("screen", next);
    window.history.replaceState({}, "", url.toString());
  };

  // Start a live booth match
  const startMatch = (mode: MatchMode, nextArenaId = arenaId, customTag?: string) => {
    const cleanTag = (customTag || playerTag || "PLY").toUpperCase().slice(0, 3);
    setMatchMode(mode);
    setArenaId(nextArenaId);
    setSavedScore(false);
    setPrisms([]);
    fpsYawRef.current = 0;
    const fresh = createMatchState(
      nextArenaId,
      mode,
      cleanTag,
      mode === "ghost-boss" ? `GHOST:${championGhost.tag}` : mode === "1p-ai" ? "GHOST-AI" : "P2",
      "countdown"
    );
    stateRef.current = fresh;
    setRenderState({ ...fresh });
    broadcastBoothMessage({ type: "STATE_SNAPSHOT", snapshot: fresh });
  };

  const triggerNearMissDemo = () => {
    const demoState = createMatchState(arenaId, "1p-ai", playerTag.trim() || "ACE", "GHOST-AI", "killcam");
    demoState.killcamBuffer = buildNearMissShowcaseReplay();
    demoState.killcamPlaybackIdx = 78;
    demoState.phaseTimerSec = 6.5;
    demoState.roundWinnerId = 0;
    demoState.callout = {
      id: 999,
      headline: "LIGHTS ON · GHOST-PATH NEAR-MISS REPLAY",
      subline: "Watch both stealth trails cross inches apart in the dark!",
      tone: "amber",
      age: 0,
      maxAge: 5.2,
    };
    stateRef.current = demoState;
    setRenderState({ ...demoState });
  };

  const resetToAttract = () => {
    const fresh = createMatchState(arenaId, "1p-ai", "ALPHA", "GHOST-AI", "attract");
    stateRef.current = fresh;
    attractAiMem0Ref.current = createInitialAIMemory(ARENAS.find((a) => a.id === arenaId) || ARENAS[0]);
    setRenderState({ ...fresh });
    setSavedScore(false);
  };

  // Keyboard bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const code = e.code;
      keysRef.current.add(code);
      if (code === "Escape" && stateRef.current.phase !== "attract") {
        resetToAttract();
        return;
      }
      if (code === "ArrowUp" || code === "ArrowDown" || code === "ArrowLeft" || code === "ArrowRight") {
        e.preventDefault();
      }
      if (code === "Space") {
        e.preventDefault();
        pendingFire0Ref.current = true;
      } else if (code === "KeyF") {
        // Active Bat-Echolocation PDE Sonar Pulse!
        const st = stateRef.current;
        if (st.phase === "playing" && st.operators[0].alive) {
          st.ripples.push({
            id: st.nextEntityId++,
            owner: 0,
            x: st.operators[0].x,
            y: st.operators[0].y,
            age: 0,
            maxAge: 1.5,
            maxRadius: 340,
            isDecoy: false,
            isShot: true,
          });
          soundEngine.play({ kind: "decoy" });
        }
      } else if (code === "KeyQ") {
        // Deploy TDOA Acoustic Prism (max 2 active) to triangulate hidden enemy PDE waves around corners!
        const st = stateRef.current;
        if (st.phase === "playing" && st.operators[0].alive) {
          setPrisms((prev) => [
            ...prev.slice(-1),
            {
              id: Date.now(),
              owner: 0,
              x: st.operators[0].x,
              y: st.operators[0].y,
              age: 0,
              maxAge: 14,
              triggeredEnergy: 0,
              gradX: 0,
              gradY: 0,
            },
          ]);
          soundEngine.play({ kind: "countdown" });
        }
      } else if (code === "KeyR") {
        // Trigger Fink's Time-Reversal Acoustic Mirror (back-propagates boundary pressure to focus onto hidden enemy!)
        const st = stateRef.current;
        if (st.phase === "playing") {
          setTrmTriggerSeq((n) => n + 1);
          soundEngine.play({ kind: "win" });
        }
      } else if (code === "KeyX") {
        // [X] GOLDEN SONIC OVERDRIVE SHOCKWAVE (8s cooldown): shatters nearest glass panel + erupts massive 2D/3D PDE shockwave!
        const st = stateRef.current;
        const nowMs = performance.now();
        if (st.phase === "playing" && st.operators[0].alive && nowMs - lastOverdriveMsRef.current >= 8000) {
          lastOverdriveMsRef.current = nowMs;
          const p0s = st.operators[0];
          const ar = ARENAS.find((a) => a.id === st.arenaId) || ARENAS[0];
          ar.walls.forEach((w, idx) => {
            if (w.pierceable && !st.shatteredWallIndices.includes(idx)) {
              const dist = Math.hypot(w.x + w.w / 2 - p0s.x, w.y + w.h / 2 - p0s.y);
              if (dist < 320) st.shatteredWallIndices.push(idx);
            }
          });
          st.ripples.push({
            id: st.nextEntityId++,
            owner: 0,
            x: p0s.x,
            y: p0s.y,
            age: 0,
            maxAge: 1.8,
            maxRadius: 460,
            isDecoy: false,
            isShot: true,
            isVoice: true,
          });
          st.shakePower = Math.max(st.shakePower, 14);
          soundEngine.play({ kind: "wallbang" });
        }
      } else if (code === "KeyT") {
        setTimeFrozen((v) => !v);
      } else if (code === "KeyV") {
        toggleFps3D();
      } else if (code === "KeyB") {
        setBlackoutMode((v) => !v);
      } else if (code === "KeyE") {
        pendingDecoy0Ref.current = true;
      } else if (code === "Enter") {
        pendingFire1Ref.current = true;
      } else if (code === "Slash") {
        pendingDecoy1Ref.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Cross-tab zero-Wi-Fi BroadcastChannel sync (Kiosk <-> Crowd X-Ray Wall <-> Ops Console)
  useEffect(() => {
    return subscribeBoothMessages((msg) => {
      if (msg.type === "LEADERBOARD_SYNC") setLeaderboard(msg.leaderboard);
      if (msg.type === "QUEUE_SYNC") setQueue(msg.queue);
      if (msg.type === "STREAK_SYNC") setBoothStreak(msg.streak);
      if (screen === "broadcast" && msg.type === "STATE_SNAPSHOT") {
        stateRef.current = msg.snapshot;
        setRenderState({ ...msg.snapshot });
      }
      if (screen === "play" && msg.type === "OPS_START_MATCH") {
        setPlayerTag(msg.tag);
        startMatch(msg.mode, msg.arenaId, msg.tag);
      }
      if (screen === "play" && msg.type === "OPS_RESET_ATTRACT") {
        resetToAttract();
      }
    });
  }, [screen, arenaId, playerTag]);

  // 60Hz Fixed-Timestep Simulation Loop (runs on Kiosk; also runs live attract AI duel in background!)
  useEffect(() => {
    if (screen === "broadcast" || screen === "ops") return;

    let rafId = 0;
    let lastTs = performance.now();
    let acc = 0;
    let broadcastCounter = 0;
    const FIXED_DT = 1 / 60;

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      acc += dt;

      const st = stateRef.current;
      const arena = ARENAS.find((a) => a.id === st.arenaId) || ARENAS[0];

      while (acc >= FIXED_DT) {
        acc -= FIXED_DT;

        if (st.phase === "attract") {
          // Run live AI-vs-AI demo behind the attract overlay so booth screens stay alive!
          const simState = st;
          const origPhase = simState.phase;
          simState.phase = "playing";
          const ai0 = computeGhostAIInput(
            arena,
            simState.operators[0],
            simState.operators[1],
            simState.ripples.map((r) => ({ ...r, owner: (1 - r.owner) as 0 | 1 })),
            attractAiMem0Ref.current,
            FIXED_DT,
            0.5
          );
          ai0.fire = false; // keep attract duel flowing continuously without round resets
          const ai1 = computeGhostAIInput(
            arena,
            simState.operators[1],
            simState.operators[0],
            simState.ripples,
            simState.aiMemory,
            FIXED_DT,
            2.1
          );
          ai1.fire = false;
          stepMatch(simState, ai0, ai1, FIXED_DT);
          simState.roundClockSec = 20;
          simState.phase = origPhase;
        } else {
          const keys = keysRef.current;
          const p0 = st.operators[0];
          const p1 = st.operators[1];

          let mx0 = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
          let my0 = (keys.has("KeyS") ? 1 : 0) - (keys.has("KeyW") ? 1 : 0);
          let aim0: number;

          if (fps3DModeRef.current && (st.mode === "1p-ai" || st.mode === "ghost-boss")) {
            // TRUE FIRST-PERSON 3D FPS CONTROLS:
            // Mouse Right (+deltaX) or ArrowRight turns clockwise (+yaw); Mouse Left / ArrowLeft turns left (-yaw)
            const keyTurn = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
            if (keyTurn !== 0) fpsYawRef.current += keyTurn * 2.6 * FIXED_DT;
            aim0 = fpsYawRef.current;

            // Camera-relative WASD: W=Forward, S=Back, D=Strafe Right, A=Strafe Left
            const fwd = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
            const strafe = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
            mx0 = fwd * Math.cos(aim0) - strafe * Math.sin(aim0);
            my0 = fwd * Math.sin(aim0) + strafe * Math.cos(aim0);
          } else {
            aim0 =
              st.mode === "1p-ai" || st.mode === "ghost-boss"
                ? Math.atan2(mouseArenaRef.current.y - p0.y, mouseArenaRef.current.x - p0.x)
                : mx0 !== 0 || my0 !== 0
                ? Math.atan2(my0, mx0)
                : p0.angle;
          }

          const gp = pollBoothGamepads();
          const tm = touchMoveRef.current;
          const gp0 = gp.p0;
          const inp0: PlayerInput = {
            moveX: gp0 && Math.abs(gp0.moveX ?? 0) > 0.05 ? (gp0.moveX ?? 0) : (tm.x !== 0 ? tm.x : mx0),
            moveY: gp0 && Math.abs(gp0.moveY ?? 0) > 0.05 ? (gp0.moveY ?? 0) : (tm.y !== 0 ? tm.y : my0),
            aimAngle: gp0?.aimAngle !== undefined ? gp0.aimAngle : aim0,
            silent: keys.has("ShiftLeft") || Boolean(gp0?.silent) || tm.silent,
            fire: pendingFire0Ref.current || Boolean(gp0?.fire),
            decoy: pendingDecoy0Ref.current || Boolean(gp0?.decoy),
          };
          pendingFire0Ref.current = false;
          pendingDecoy0Ref.current = false;

          let inp1: PlayerInput | null = null;
          if (st.mode === "2p-duel") {
            const gp1 = gp.p1;
            const mx1 = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
            const my1 = (keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0);
            inp1 = {
              moveX: gp1 && Math.abs(gp1.moveX ?? 0) > 0.05 ? (gp1.moveX ?? 0) : mx1,
              moveY: gp1 && Math.abs(gp1.moveY ?? 0) > 0.05 ? (gp1.moveY ?? 0) : my1,
              aimAngle: gp1?.aimAngle !== undefined ? gp1.aimAngle : (mx1 !== 0 || my1 !== 0 ? Math.atan2(my1, mx1) : p1.angle),
              silent: keys.has("ShiftRight") || Boolean(gp1?.silent),
              fire: pendingFire1Ref.current || Boolean(gp1?.fire),
              decoy: pendingDecoy1Ref.current || Boolean(gp1?.decoy),
            };
            pendingFire1Ref.current = false;
            pendingDecoy1Ref.current = false;
          }

          stepMatch(st, inp0, inp1, FIXED_DT, st.mode === "ghost-boss" ? championGhost : null);

          // Live Microphone Acoustic Stealth sampling
          if (micSonar.active && st.phase === "playing") {
            const lvl = micSonar.sampleLevel();
            voiceCooldownRef.current = Math.max(0, voiceCooldownRef.current - FIXED_DT);
            if (lvl > 0.28 && voiceCooldownRef.current <= 0) {
              triggerVoiceSonar(st, 0);
              voiceCooldownRef.current = 1.25;
            }
            if (st.tick % 6 === 0) setMicLevel(lvl);
          }

          for (const trig of st.pendingAudio) {
            soundEngine.play(trig);
            if (trig.kind === "kill" || trig.kind === "wallbang") { pulseBoothRumble(0, 220, 0.9); pulseBoothRumble(1, 220, 0.9); } else if (trig.kind === "shot") { pulseBoothRumble(0, 95, 0.55); }
          }
        }
      }

      setRenderState({ ...stateRef.current });

      broadcastCounter += 1;
      if (broadcastCounter >= 3) {
        broadcastCounter = 0;
        broadcastBoothMessage({ type: "STATE_SNAPSHOT", snapshot: stateRef.current });
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [screen]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.muted = next;
  };

  const handleToggleMic = async () => {
    if (micEnabled) {
      micSonar.stop();
      setMicEnabled(false);
      setMicLevel(0);
    } else {
      const ok = await micSonar.start();
      setMicEnabled(ok);
      if (!ok) {
        // Fallback: trigger simulated voice leak ping on headless/no-mic laptops so judges can still feel the mechanic!
        triggerVoiceSonar(stateRef.current, 0);
        setRenderState({ ...stateRef.current });
      }
    }
  };

  const computePlayerArchetype = () => {
    const st = renderState;
    return classifyPlaystyle({
      silentTicks: st.p0Stats.silentTicks,
      totalTicks: st.p0Stats.totalTicks,
      decoysUsed: st.p0Stats.decoysUsed,
      decoysBaited: st.operators[0].decoysBaited,
      wallbangs: st.operators[0].wallbangs,
      blindKills: st.operators[0].blindKills,
      shotsFired: st.p0Stats.shotsFired,
      roundsWon: st.operators[0].roundsWon,
    });
  };

  const handleDownloadScoutCard = () => {
    const arch = computePlayerArchetype();
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 400;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#060912";
    ctx.fillRect(0, 0, 720, 400);
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 700, 380);
    ctx.font = "900 28px monospace";
    ctx.fillStyle = "#22d3ee";
    ctx.fillText("SIGNAL ZERO · TACTICAL SCOUT CARD", 36, 58);
    ctx.font = "900 44px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`${(playerTag || "ACE").toUpperCase()} — ${arch.title}`, 36, 122);
    ctx.font = "600 16px monospace";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText(arch.tagline, 36, 156);
    ctx.fillStyle = "#fde047";
    ctx.font = "800 22px monospace";
    ctx.fillText(
      `SCORE: ${p0.score}   WALLBANGS: ${p0.wallbangs}   BLIND SNIPES: ${p0.blindKills}   BAITS: ${p0.decoysBaited}`,
      36,
      208
    );
    const bars: Array<[string, number, string]> = [
      ["STEALTH", arch.stealth, "#22d3ee"],
      ["DECEPTION", arch.deception, "#fbbf24"],
      ["AGGRESSION", arch.aggression, "#fb7185"],
      ["PRECISION", arch.precision, "#34d399"],
    ];
    bars.forEach(([lbl, val, col], i) => {
      const y = 246 + i * 32;
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 14px monospace";
      ctx.fillText(lbl, 36, y + 14);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(160, y, 440, 18);
      ctx.fillStyle = col;
      ctx.fillRect(160, y, (val / 100) * 440, 18);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(`${val}`, 616, y + 14);
    });
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `SignalZero_${(playerTag || "ACE").toUpperCase()}_ScoutCard.png`;
    a.click();
  };

  const handleSaveScore = () => {
    const st = renderState;
    const winner = st.operators[0];
    const clean = (playerTag || "PLY").toUpperCase().slice(0, 3);
    const finalScore = Math.max(winner.score, st.operators[1].score);
    const updated = addLeaderboardEntry({
      tag: clean,
      score: finalScore,
      arenaId: st.arenaId,
      mode: st.mode,
      wallbangs: winner.wallbangs,
      blindKills: winner.blindKills,
      decoysBaited: winner.decoysBaited,
    });
    setLeaderboard(updated);
    if (st.recordedSamples.length >= 6 && winner.score >= championGhost.score * 0.6) {
      const nextGhost = saveChampionGhost({
        tag: clean,
        score: winner.score,
        arenaId: st.arenaId,
        archetype: computePlayerArchetype(),
        samples: st.recordedSamples,
        recordedAt: Date.now(),
      });
      setChampionGhost(nextGhost);
    }
    if (stateRef.current.winnerId === 0) setBoothStreak(recordBoothWin(playerTag));
    setSavedScore(true);
  };

  const [p0, p1] = renderState.operators;

  // ===================== SCREEN 2: OVERHEAD CROWD X-RAY BROADCAST WALL =====================
  if (screen === "broadcast") {
    return (
      <div className="min-h-screen bg-[#050811] text-slate-100 p-5 flex flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-500/30 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-rose-500 flex items-center justify-center shadow-lg shadow-cyan-500/25">
              <Radio className="w-5 h-5 text-slate-950 stroke-[2.6]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black tracking-tight text-white">
                  SIGNAL <span className="text-cyan-400">ZERO</span>
                </h1>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-mono text-[11px] font-bold animate-pulse">
                  ● LIVE CROWD X-RAY BROADCAST
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/45 text-amber-300 font-mono text-[11px] font-bold">
                  👑 KING OF THE BOOTH · {boothStreak.championTag} ({boothStreak.streak}W STREAK)
                </span>
              </div>
              <p className="text-xs font-mono text-slate-400">
                THE CROWD SEES EVERYTHING · THE PLAYERS PLAY IN DARKNESS · ZERO WI-FI SYNC
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={() => switchScreen("play")} className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 hover:border-cyan-400">
              ← Back to Kiosk
            </button>
            <button onClick={() => switchScreen("ops")} className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 hover:border-amber-400">
              Staff Ops
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
          <div className="lg:col-span-8 flex flex-col gap-3">
            {/* Scoreboard Banner */}
            <div className="grid grid-cols-3 items-center rounded-xl border border-[#1E1E24] bg-[#0D0E12] px-5 py-3 font-mono">
              <div className="flex items-center gap-3">
                <span className="text-2xl font-black text-cyan-400">{p0.roundsWon}</span>
                <div>
                  <div className="text-sm font-bold text-white">{p0.name}</div>
                  <div className="text-[11px] text-cyan-300">{p0.score} PTS</div>
                </div>
              </div>
              <div className="text-center">
                <div className="text-xs text-slate-400">ROUND {renderState.roundNumber} · BO3</div>
                <div className="text-2xl font-black text-amber-300">{renderState.roundClockSec.toFixed(1)}s</div>
              </div>
              <div className="flex items-center justify-end gap-3 text-right">
                <div>
                  <div className="text-sm font-bold text-white">{p1.name}</div>
                  <div className="text-[11px] text-rose-300">{p1.score} PTS</div>
                </div>
                <span className="text-2xl font-black text-rose-400">{p1.roundsWon}</span>
              </div>
            </div>

            {(() => {
              const proxM = computeProximityMeters(renderState);
              if (proxM !== null && proxM <= 2.4 && !renderState.callout) {
                return (
                  <div className="rounded-xl border border-rose-500/70 bg-rose-500/15 px-4 py-2.5 flex items-center justify-between animate-pulse">
                    <span className="text-base font-black tracking-wide text-rose-300">
                      ⚡ CLOSE CALL · ONLY {proxM.toFixed(1)}m APART IN THE DARK!
                    </span>
                    <span className="text-xs font-mono text-white/90">CROWD SEES BOTH · PLAYERS BLIND</span>
                  </div>
                );
              }
              return null;
            })()}

            {renderState.callout && (
              <div className="rounded-xl border border-amber-400/60 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between">
                <span className="text-base font-black tracking-wide text-amber-300">{renderState.callout.headline}</span>
                <span className="text-xs font-mono text-slate-200">{renderState.callout.subline}</span>
              </div>
            )}

            <ArenaCanvas state={renderState} viewMode="xray" />
          </div>

          <div className="lg:col-span-4 flex flex-col gap-4">
            {/* Live Crowd Tension ECG */}
            <div className="rounded-xl border border-[#1E1E24] bg-[#0D0E12] p-4">
              <div className="flex items-center justify-between font-mono text-xs mb-2">
                <span className="text-rose-400 font-bold flex items-center gap-1.5">
                  <Activity className="w-4 h-4" /> CROWD TENSION ECG
                </span>
                <span className="text-lg font-black text-white">{renderState.tensionScore}%</span>
              </div>
              <svg viewBox="0 0 240 52" className="w-full h-14 overflow-visible">
                <polyline
                  fill="none"
                  stroke="#fb7185"
                  strokeWidth="2.4"
                  points={renderState.tensionHistory
                    .map((v, i) => `${(i / Math.max(1, renderState.tensionHistory.length - 1)) * 240},${50 - (v / 100) * 46}`)
                    .join(" ")}
                />
              </svg>
            </div>

            {/* Booth Leaderboard */}
            <div className="rounded-xl border border-[#1E1E24] bg-[#0D0E12] p-4 flex-1">
              <div className="flex items-center justify-between font-mono text-xs text-amber-300 font-bold mb-3">
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-4 h-4" /> BOOTH TOP LEADERBOARD
                </span>
                <span className="text-slate-500">TODAY</span>
              </div>
              <div className="space-y-2">
                {leaderboard.slice(0, 7).map((row, idx) => (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg border font-mono text-xs ${
                      idx === 0
                        ? "bg-amber-500/10 border-amber-400/50 text-amber-200"
                        : "bg-slate-900/70 border-[#1E1E24] text-slate-300"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="text-slate-500 font-bold w-4">#{idx + 1}</span>
                      <span className="font-extrabold text-white">{row.tag}</span>
                      {row.wallbangs > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                          {row.wallbangs} WB
                        </span>
                      )}
                    </span>
                    <span className="font-bold text-emerald-300">{row.score}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===================== SCREEN 3: BOOTH STAFF OPS CONSOLE =====================
  if (screen === "ops") {
    return (
      <div className="min-h-screen bg-[#050608] text-[#F4F4F5] p-6 max-w-4xl mx-auto space-y-5">
        <header className="flex items-center justify-between border-b border-[#1E1E24] pb-4">
          <div className="flex items-center gap-2.5">
            <Settings className="w-6 h-6 text-amber-400" />
            <div>
              <h1 className="text-lg font-black text-white">SIGNAL ZERO — BOOTH STAFF OPS CONSOLE</h1>
              <p className="text-xs font-mono text-slate-400">Offline Queue Manager · Remote Kiosk Trigger · Multi-Screen Sync</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={() => switchScreen("play")} className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-mono">
              Kiosk View
            </button>
            <button
              onClick={() => window.open(`${window.location.pathname}?screen=broadcast`, "_blank")}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 text-xs font-mono"
            >
              Launch 2nd-Monitor Broadcast ↗
            </button>
          </div>
        </header>

        <div className="grid md:grid-cols-2 gap-5">
          <div className="rounded-xl border border-[#1E1E24] bg-[#0D0E12] p-4 space-y-3">
            <h2 className="text-xs font-mono font-bold text-cyan-300 flex items-center gap-1.5">
              <Users className="w-4 h-4" /> LIVE BOOTH FAN QUEUE ({queue.length})
            </h2>
            <div className="flex gap-2">
              <input
                value={opsNewTag}
                onChange={(e) => setOpsNewTag(e.target.value.toUpperCase().slice(0, 3))}
                placeholder="3-LETTER TAG (e.g. MAX)"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono uppercase text-white"
              />
              <button
                onClick={() => {
                  if (!opsNewTag.trim()) return;
                  const updated = saveQueue([
                    ...queue,
                    { id: `q-${Date.now()}`, tag: opsNewTag.trim(), mode: "1p-ai", joinedAt: Date.now() },
                  ]);
                  setQueue(updated);
                  setOpsNewTag("");
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-mono font-bold"
              >
                + Add Fan
              </button>
            </div>
            <div className="space-y-1.5">
              {queue.length === 0 ? (
                <div className="text-xs text-slate-500 font-mono py-3 text-center">Queue empty — add walk-up booth fans above.</div>
              ) : (
                queue.map((q, idx) => (
                  <div key={q.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-[#1E1E24] text-xs font-mono">
                    <span>
                      #{idx + 1} <strong className="text-white">{q.tag}</strong>
                    </span>
                    <button
                      onClick={() => {
                        broadcastBoothMessage({ type: "OPS_START_MATCH", tag: q.tag, mode: q.mode, arenaId });
                        setQueue(saveQueue(queue.filter((x) => x.id !== q.id)));
                      }}
                      className="px-2 py-1 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[11px]"
                    >
                      Call to Kiosk →
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#1E1E24] bg-[#0D0E12] p-4 space-y-3">
            <h2 className="text-xs font-mono font-bold text-amber-300">REMOTE KIOSK CONTROLS</h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => broadcastBoothMessage({ type: "OPS_RESET_ATTRACT" })}
                className="py-2 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono hover:border-cyan-400"
              >
                Reset Kiosk Attract
              </button>
              <button
                onClick={() => setLeaderboard(resetLeaderboard())}
                className="py-2 px-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-mono"
              >
                Reset Daily Board
              </button>
            </div>
            <div className="text-[11px] font-mono text-slate-400 bg-slate-900/60 border border-[#1E1E24] rounded-lg p-3 leading-relaxed">
              Multi-screen Booth OS syncs instantly via browser <code>BroadcastChannel</code> with <strong>zero internet / Wi-Fi required</strong>. Open <code>?screen=play</code> on the player monitor and <code>?screen=broadcast</code> on the overhead crowd screen.
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===================== SCREEN 1: 100VH FULL-BLEED ARCADE CABINET (+ FLOATING X-RAY PiP) =====================
  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#050608] text-[#F4F4F5] select-none">
      {/* FULL-BLEED EDGE-TO-EDGE ARENA CANVAS */}
      <div className="absolute inset-0 flex items-center justify-center p-2 md:p-5 bg-[radial-gradient(ellipse_at_center,_rgba(185,255,44,0.05)_0%,_rgba(5,6,8,1)_72%)]">
        <div className="w-full max-w-[min(1380px,calc((100vh-28px)*1000/600))] aspect-[1000/600] relative">
          <ArenaCanvas
            state={renderState}
            viewMode="player"
            blackout={blackoutMode}
            view3D={fps3DMode}
            timeFrozen={timeFrozen}
            prisms={prisms}
            trmTriggerSeq={trmTriggerSeq}
            onMouseAim={(x, y) => {
              mouseArenaRef.current = { x, y };
            }}
            onMouseDelta3D={(dx) => {
              fpsYawRef.current += dx * 0.0042;
            }}
            onMouseFire={() => {
              pendingFire0Ref.current = true;
            }}
            onMouseDecoy={() => {
              pendingDecoy0Ref.current = true;
            }}
          />
        </div>
      </div>

      {/* FLOATING TOP-LEFT MINIMAL BRAND WATERMARK */}
      <div className="fixed top-4 left-5 z-20 flex items-center gap-2.5 pointer-events-none">
        <div className="w-6 h-6 rounded-[3px] bg-[#B9FF2C] flex items-center justify-center">
          <Crosshair className="w-3.5 h-3.5 text-[#050608] stroke-[2.8]" />
        </div>
        <span className="font-display text-lg font-black tracking-[0.14em] text-white uppercase">
          SIGNAL <span className="text-[#B9FF2C]">ZERO</span>
        </span>
        <span className="hidden sm:inline text-[10px] font-mono text-white/40 uppercase">
          / {ARENAS.find((a) => a.id === renderState.arenaId)?.name}
        </span>
      </div>

      {/* FLOATING TOP-CENTER DIEGETIC BROADCAST SCOREBOARD */}
      <div className="fixed top-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-6 px-6 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10">
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono font-bold text-white/70">{p0.name}</span>
          <span className="font-display text-3xl font-black text-[#B9FF2C] leading-none">{p0.roundsWon}</span>
        </div>

        <div className="text-center border-x border-white/10 px-5">
          <div className="font-display text-2xl font-black text-white leading-none tracking-wider">
            {renderState.roundClockSec.toFixed(1)}
          </div>
          <div className="text-[9px] font-mono text-white/45 tracking-widest uppercase">
            R{renderState.roundNumber} / FT{renderState.roundsToWin}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-display text-3xl font-black text-[#FF2A5F] leading-none">{p1.roundsWon}</span>
          <span className="text-[11px] font-mono font-bold text-white/70">{p1.name}</span>
        </div>
      </div>

      {/* FLOATING TOP-RIGHT GHOST ICON CONTROLS */}
      <div className="fixed top-4 right-4 z-20 flex items-center gap-1">
        {renderState.phase !== "attract" && (
          <button
            onClick={resetToAttract}
            className="px-2.5 py-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 hover:border-white/40 text-white/80 hover:text-white text-[10.5px] font-mono font-bold transition"
            title="Exit match to menu (ESC)"
          >
            ESC
          </button>
        )}
        <button
          onClick={toggleFps3D}
          className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-mono font-bold border inline-flex items-center gap-1.5 backdrop-blur-md transition ${
            fps3DMode
              ? "bg-[#38BDF8] border-[#38BDF8] text-[#050608]"
              : "bg-black/60 border-white/10 text-white/75 hover:text-white hover:border-white/30"
          }`}
          title="Toggle 60fps 3D First-Person Daredevil Acoustic-PDE View (V)"
        >
          {fps3DMode ? "3D ON" : "3D [V]"}
        </button>
        <button
          onClick={() => setJudgeSplitView((v) => !v)}
          className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-mono font-bold border inline-flex items-center gap-1.5 backdrop-blur-md transition ${
            judgeSplitView
              ? "bg-white text-[#050608] border-white"
              : "bg-black/60 border-white/10 text-white/70 hover:text-white"
          }`}
          title="Toggle Floating Overhead Crowd X-Ray Picture-in-Picture Monitor"
        >
          <SplitSquareHorizontal className="w-3.5 h-3.5" />
          X-Ray PiP
        </button>

        <div className="relative">
          <button
            onClick={() => setFxOpen((v) => !v)}
            className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-mono font-bold border inline-flex items-center gap-1 backdrop-blur-md transition ${
              micEnabled || blackoutMode
                ? "bg-[#FACC15] border-[#FACC15] text-[#050608]"
                : "bg-black/60 border-white/10 text-white/70 hover:text-white"
            }`}
            title="Booth Modifiers: Blackout [B] & Live Mic Voice-Sonar"
          >
            FX {micEnabled || blackoutMode ? "ON" : "▾"}
          </button>
          {fxOpen && (
            <div className="absolute right-0 mt-1.5 w-44 rounded-lg bg-[#0A0D14]/95 border border-white/15 p-1.5 shadow-2xl flex flex-col gap-1 z-40">
              <button
                onClick={() => { setBlackoutMode((v) => !v); setFxOpen(false); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-[10.5px] font-mono hover:bg-white/10 text-white flex items-center justify-between"
              >
                <span>Blackout [B]</span>
                <span className={blackoutMode ? "text-[#B9FF2C] font-bold" : "text-white/40"}>{blackoutMode ? "ON" : "OFF"}</span>
              </button>
              <button
                onClick={() => { handleToggleMic(); setFxOpen(false); }}
                className="w-full text-left px-2.5 py-1.5 rounded text-[10.5px] font-mono hover:bg-white/10 text-white flex items-center justify-between"
              >
                <span>Mic Sonar</span>
                <span className={micEnabled ? "text-[#FACC15] font-bold" : "text-white/40"}>{micEnabled ? `${Math.round(micLevel * 100)}%` : "OFF"}</span>
              </button>
            </div>
          )}
        </div>
        <button
          onClick={() => window.open(`${window.location.pathname}?screen=broadcast`, "_blank")}
          className="px-2.5 py-1.5 rounded-full bg-[#FF2A5F]/90 hover:bg-[#FF2A5F] text-white text-[10.5px] font-mono font-bold inline-flex items-center gap-1 transition"
          title="Open Dedicated Crowd Broadcast Screen (?screen=broadcast)"
        >
          <Monitor className="w-3.5 h-3.5" /> Crowd Feed
        </button>

        <button
          onClick={() => switchScreen("ops")}
          className="p-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white/70 hover:text-white"
          title="Staff Queue & Booth Ops"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={handleToggleMute}
          className="p-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-white/70 hover:text-white"
          aria-label="Toggle WebAudio sound"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5 text-[#FF2A5F]" /> : <Volume2 className="w-3.5 h-3.5 text-[#B9FF2C]" />}
        </button>
      </div>

      {/* FLOATING CASTER CALLOUT TOAST (DURING LIVE ACTION) */}
      {renderState.callout && renderState.phase !== "attract" && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none flex items-center gap-3 px-4 py-1 rounded-full bg-black/75 backdrop-blur-md border border-[#B9FF2C]/40">
          <span className="font-display text-sm font-black tracking-wider text-[#B9FF2C] uppercase flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5" /> {renderState.callout.headline}
          </span>
          <span className="text-[10.5px] font-mono text-white/70">{renderState.callout.subline}</span>
        </div>
      )}

      {/* FLOATING BOTTOM-LEFT DIEGETIC ABILITY PILLS (LIVE PLAY ONLY) */}
      {renderState.phase !== "attract" && (
        <div className="fixed bottom-4 left-5 z-20 flex items-center gap-2 font-mono text-[11px] pointer-events-none">
          <div className="px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 flex items-center gap-2">
            <span className="text-white/45">RAIL [LMB]</span>
            <span className={p0.fireCooldown <= 0 ? "text-[#B9FF2C] font-bold" : "text-white/60"}>
              {p0.fireCooldown <= 0 ? "READY" : `${p0.fireCooldown.toFixed(1)}s`}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 flex items-center gap-2">
            <span className="text-white/45">DECOY [E]</span>
            <span className={p0.decoyCooldown <= 0 ? "text-[#FACC15] font-bold" : "text-white/60"}>
              {p0.decoyCooldown <= 0 ? "READY" : `${p0.decoyCooldown.toFixed(1)}s`}
            </span>
          </div>
          <div className="hidden md:flex px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 items-center gap-2 text-white/50">
            <span className="text-[#B9FF2C] font-bold">BOOTH CORE: WASD + CLICK</span>
            <span className="text-white/30">·</span>
            <span className="text-white/50">BONUS: [V] 3D · [X] Boom · [T] Freeze</span>
          </div>
        </div>
      )}

      {/* FLOATING BOTTOM-RIGHT PICTURE-IN-PICTURE CROWD X-RAY MONITOR (LIVE PLAY) */}
      {judgeSplitView && renderState.phase !== "attract" && (
        <div className="fixed bottom-4 right-5 z-20 w-[340px] sm:w-[390px] rounded-lg overflow-hidden bg-black/85 backdrop-blur-md border border-white/15 shadow-2xl">
          <div className="px-3 py-1.5 flex items-center justify-between text-[10px] font-mono border-b border-white/10">
            <span className="flex items-center gap-1.5 text-[#B9FF2C] font-bold">
              <Eye className="w-3 h-3" /> OVERHEAD CROWD X-RAY
            </span>
            <span className="text-[#FF2A5F] font-bold">TENSION {renderState.tensionScore}%</span>
          </div>
          <ArenaCanvas state={renderState} viewMode="xray" prisms={prisms} trmTriggerSeq={trmTriggerSeq} compact />
        </div>
      )}

      {renderState.phase === "playing" && (
        <TouchControls
          onMoveChange={(dx, dy) => { touchMoveRef.current.x = dx; touchMoveRef.current.y = dy; }}
          onFire={() => { pendingFire0Ref.current = true; }}
          onDecoy={() => { pendingDecoy0Ref.current = true; }}
          onSneakChange={(active) => { touchMoveRef.current.silent = active; }}
        />
      )}

      {/* CINEMATIC FULL-SCREEN ATTRACT TITLE OVERLAY (DIRECTLY OVER LIVE AI DUEL!) */}
      {renderState.phase === "attract" && (
        <div className="fixed inset-0 z-30 bg-gradient-to-t from-[#050608]/95 via-[#050608]/68 to-[#050608]/55 backdrop-blur-[2px] flex flex-col items-center justify-center px-6 text-center">
          <div className="text-[11px] font-mono font-bold tracking-[0.32em] text-[#B9FF2C] uppercase mb-3">
            60-SECOND ACOUSTIC ESPORTS BOOTH DUEL
          </div>
          <h2 className="font-display text-6xl sm:text-8xl font-black tracking-tight text-white leading-[0.92] uppercase mb-4">
            THE CROWD SEES <span className="text-[#B9FF2C]">ALL</span>.<br />
            YOU HUNT BY <span className="text-[#FF2A5F]">SOUND</span>.
          </h2>
          <p className="text-sm text-white/70 max-w-lg mb-7 leading-relaxed">
            Every sprint sends wall-bouncing <strong className="text-white">Sonar Echoes</strong>. Hold{" "}
            <strong className="text-white">SHIFT</strong> to move silently, throw{" "}
            <strong className="text-[#FACC15]">Decoys (E/RMB)</strong>, and shatter frosted acoustic glass with{" "}
            <strong className="text-[#FF2A5F]">Wallbangs</strong>.
          </p>

          {/* Clean Arena Pills */}
          <div className="flex flex-wrap justify-center gap-2 mb-6">
            {ARENAS.map((a) => (
              <button
                key={a.id}
                onClick={() => {
                  setArenaId(a.id);
                  stateRef.current = createMatchState(a.id, "1p-ai", "ALPHA", "GHOST-AI", "attract");
                  setRenderState({ ...stateRef.current });
                }}
                className={`px-4 py-1.5 rounded-full text-xs font-mono border transition ${
                  arenaId === a.id
                    ? "bg-white border-white text-[#050608] font-bold"
                    : "bg-black/50 border-white/15 text-white/65 hover:text-white"
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>

          {/* Primary Arcade CTA Row */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <input
              value={playerTag}
              onChange={(e) => setPlayerTag(e.target.value.toUpperCase().slice(0, 3))}
              aria-label="Player 3-letter arcade tag"
              className="w-20 text-center bg-black/70 border border-white/25 rounded-full py-2.5 text-sm font-mono font-black tracking-widest text-[#B9FF2C] uppercase outline-none focus:border-[#B9FF2C]"
            />
            <button
              onClick={() => startMatch("1p-ai", arenaId)}
              className="px-7 py-2.5 rounded-full bg-[#B9FF2C] hover:bg-[#CEFF62] text-[#050608] font-display text-lg font-black tracking-wider uppercase inline-flex items-center gap-2 shadow-[0_0_32px_rgba(185,255,44,0.28)] transition"
            >
              <Play className="w-4 h-4 fill-[#050608]" /> Play 1P vs AI
            </button>
            <button
              onClick={() => startMatch("ghost-boss", arenaId)}
              className="px-5 py-2.5 rounded-full bg-black/65 hover:bg-white/10 border border-[#FACC15]/70 text-[#FACC15] font-display text-lg font-bold tracking-wider uppercase inline-flex items-center gap-2 transition"
              title={`Fight the recorded DNA clone of reigning #1 champion ${championGhost.tag}`}
            >
              <Ghost className="w-4 h-4" /> Beat #{championGhost.tag}
            </button>
            <button
              onClick={() => startMatch("2p-duel", arenaId)}
              className="px-5 py-2.5 rounded-full bg-[#FF2A5F] hover:bg-[#E11D48] text-white font-display text-lg font-bold tracking-wider uppercase inline-flex items-center gap-2 transition"
            >
              <Users className="w-4 h-4" /> 2P Booth Duel
            </button>
            <button
              onClick={triggerNearMissDemo}
              className="px-4 py-2.5 rounded-full bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/60 text-amber-300 font-mono text-xs font-bold inline-flex items-center gap-1.5 transition"
              title="Preview the post-round Lights-On Ghost-Path Near-Miss Reveal Replay in 1 click"
            >
              <Zap className="w-3.5 h-3.5" /> 5s Near-Miss Replay
            </button>
          </div>

          {/* Minimal Floating Top-3 Leaderboard Strip at Bottom */}
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-6 px-5 py-2 rounded-full bg-black/65 backdrop-blur-md border border-white/10 font-mono text-[11px] text-white/60">
            <span className="text-[#B9FF2C] font-bold flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5" /> BOOTH TOP 3
            </span>
            {leaderboard.slice(0, 3).map((r, i) => (
              <span key={r.id}>
                0{i + 1} <strong className="text-white">{r.tag}</strong>{" "}
                <span className="text-[#B9FF2C]">{r.score}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* MATCH OVER OVERLAY */}
      {renderState.phase === "match_over" && (
        <div className="fixed inset-0 z-30 bg-[#050608]/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
          <Award className="w-10 h-10 text-[#B9FF2C] mb-2" />
          <div className="text-[11px] font-mono text-white/50 uppercase tracking-[0.25em] mb-1">MATCH COMPLETE</div>
          <h2 className="font-display text-6xl font-black text-white uppercase mb-3">
            {renderState.winnerId === 0 ? `${p0.name} WINS` : `${p1.name} WINS`}
          </h2>
          <div className="flex gap-6 font-mono text-xs text-white/65 mb-4">
            <span>SCORE <strong className="text-[#B9FF2C]">{p0.score}</strong></span>
            <span>WALLBANGS <strong className="text-white">{p0.wallbangs}</strong></span>
            <span>BLIND <strong className="text-white">{p0.blindKills}</strong></span>
            <span>BAITS <strong className="text-[#FACC15]">{p0.decoysBaited}</strong></span>
            {(() => { const cm = extractGhostReplay(renderState.killcamBuffer).closestMeters; return cm !== null ? <span>CLOSEST <strong className="text-[#FF2A5F]">{cm.toFixed(1)}m</strong></span> : null; })()}
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] px-6 py-3 mb-5 text-center">
            <div className="text-[10px] font-mono text-[#B9FF2C] tracking-widest uppercase">PLAYSTYLE DNA ARCHETYPE</div>
            <div className="font-display text-2xl font-black text-white uppercase">{computePlayerArchetype().title}</div>
            <div className="text-xs text-white/60">{computePlayerArchetype().tagline}</div>
          </div>

          {!savedScore ? (
            <div className="flex items-center gap-2 mb-5">
              <input
                value={playerTag}
                onChange={(e) => setPlayerTag(e.target.value.toUpperCase().slice(0, 3))}
                className="w-20 text-center bg-black border border-white/25 rounded-full py-1.5 text-sm font-mono font-black text-[#B9FF2C] uppercase"
              />
              <button
                onClick={handleSaveScore}
                className="px-5 py-2 rounded-full bg-[#B9FF2C] text-[#050608] font-mono font-bold text-xs"
              >
                POST TO LEADERBOARD
              </button>
            </div>
          ) : (
            <div className="text-xs font-mono text-[#B9FF2C] mb-5">SYNCED TO CROWD LEADERBOARD</div>
          )}

          <div className="flex gap-3">
            <button
              onClick={() => startMatch(matchMode, arenaId)}
              className="px-5 py-2.5 rounded-full bg-white text-[#050608] font-mono font-bold text-xs inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> REMATCH
            </button>
            <button
              onClick={handleDownloadScoutCard}
              className="px-5 py-2.5 rounded-full bg-white/10 border border-[#B9FF2C]/70 text-[#B9FF2C] font-mono font-bold text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> SCOUT CARD (.PNG)
            </button>
            <button
              onClick={resetToAttract}
              className="px-5 py-2.5 rounded-full bg-white/5 border border-white/15 text-white/75 font-mono font-bold text-xs"
            >
              NEXT FAN
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
