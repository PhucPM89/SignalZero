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
import {
  addLeaderboardEntry,
  broadcastBoothMessage,
  loadLeaderboard,
  loadQueue,
  resetLeaderboard,
  saveQueue,
  subscribeBoothMessages,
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
  const [queue, setQueue] = useState<QueueEntry[]>(() => loadQueue());
  const [opsNewTag, setOpsNewTag] = useState<string>("");
  const [championGhost, setChampionGhost] = useState<ChampionGhostDNA>(() => loadChampionGhost());
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [micLevel, setMicLevel] = useState<number>(0);
  const voiceCooldownRef = useRef<number>(0);

  const stateRef = useRef<MatchState>(createMatchState("nexus-grid", "1p-ai", "ALPHA", "GHOST-AI", "attract"));
  const [renderState, setRenderState] = useState<MatchState>(() => ({ ...stateRef.current }));

  // Input refs (zero React re-render overhead per key event!)
  const keysRef = useRef<Set<string>>(new Set());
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
      if (code === "Space") {
        e.preventDefault();
        pendingFire0Ref.current = true;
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
          const aim0 =
            st.mode === "1p-ai" || st.mode === "ghost-boss"
              ? Math.atan2(mouseArenaRef.current.y - p0.y, mouseArenaRef.current.x - p0.x)
              : mx0 !== 0 || my0 !== 0
              ? Math.atan2(my0, mx0)
              : p0.angle;

          const inp0: PlayerInput = {
            moveX: mx0,
            moveY: my0,
            aimAngle: aim0,
            silent: keys.has("ShiftLeft"),
            fire: pendingFire0Ref.current,
            decoy: pendingDecoy0Ref.current,
          };
          pendingFire0Ref.current = false;
          pendingDecoy0Ref.current = false;

          let inp1: PlayerInput | null = null;
          if (st.mode === "2p-duel") {
            const mx1 = (keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0);
            const my1 = (keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0);
            inp1 = {
              moveX: mx1,
              moveY: my1,
              aimAngle: mx1 !== 0 || my1 !== 0 ? Math.atan2(my1, mx1) : p1.angle,
              silent: keys.has("ShiftRight"),
              fire: pendingFire1Ref.current,
              decoy: pendingDecoy1Ref.current,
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
            <div className="grid grid-cols-3 items-center rounded-xl border border-slate-800 bg-slate-950/80 px-5 py-3 font-mono">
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
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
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
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 flex-1">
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
                        : "bg-slate-900/70 border-slate-800 text-slate-300"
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
      <div className="min-h-screen bg-[#060912] text-slate-100 p-6 max-w-4xl mx-auto space-y-5">
        <header className="flex items-center justify-between border-b border-slate-800 pb-4">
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
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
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
                  <div key={q.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono">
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

          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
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
            <div className="text-[11px] font-mono text-slate-400 bg-slate-900/60 border border-slate-800 rounded-lg p-3 leading-relaxed">
              Multi-screen Booth OS syncs instantly via browser <code>BroadcastChannel</code> with <strong>zero internet / Wi-Fi required</strong>. Open <code>?screen=play</code> on the player monitor and <code>?screen=broadcast</code> on the overhead crowd screen.
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===================== SCREEN 1: MAIN BOOTH KIOSK (+ JUDGE SPLIT X-RAY) =====================
  return (
    <div className="min-h-screen flex flex-col bg-[#060912] text-slate-100">
      {/* TOP NAVIGATION BAR */}
      <header className="border-b border-slate-800/90 bg-[#060912]/95 backdrop-blur-md">
        <div className="max-w-[1620px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-400 to-rose-500 flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <Crosshair className="w-5 h-5 text-slate-950 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-black tracking-tight text-white">
                  SIGNAL <span className="text-cyan-400">ZERO</span>
                </h1>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/35">
                  X-RAY ACOUSTIC BOOTH DUEL
                </span>
              </div>
              <div className="text-[10.5px] font-mono text-slate-400">
                100% Original IP · 60Hz Deterministic Lockstep · Offline 3-Screen Booth OS
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleToggleMic}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold border inline-flex items-center gap-1.5 transition ${
                micEnabled
                  ? "bg-amber-500/25 border-amber-400 text-amber-200"
                  : "bg-slate-900 hover:border-amber-400/60 border-slate-700 text-slate-300"
              }`}
              title="Enable live microphone voice-sonar: talking exposes your location! (Or click during play to test Voice Leak)"
            >
              {micEnabled ? <Mic className="w-3.5 h-3.5 text-amber-300 animate-pulse" /> : <MicOff className="w-3.5 h-3.5" />}
              {micEnabled ? `Mic Live (${Math.round(micLevel * 100)}%)` : "Mic Stealth"}
            </button>

            <button
              onClick={() => setJudgeSplitView((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold border inline-flex items-center gap-1.5 transition ${
                judgeSplitView
                  ? "bg-sky-500/20 border-sky-400/60 text-sky-200"
                  : "bg-slate-900 border-slate-700 text-slate-400"
              }`}
              title="Preview both Player Fog-of-War Kiosk AND Overhead Crowd X-Ray Monitor side-by-side"
            >
              <SplitSquareHorizontal className="w-3.5 h-3.5" />
              {judgeSplitView ? "Dual-Screen X-Ray: ON" : "Dual-Screen X-Ray: OFF"}
            </button>

            <button
              onClick={() => window.open(`${window.location.pathname}?screen=broadcast`, "_blank")}
              className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-mono font-semibold inline-flex items-center gap-1.5"
            >
              <Monitor className="w-3.5 h-3.5" /> Crowd Screen ↗
            </button>

            <button
              onClick={() => switchScreen("ops")}
              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:border-amber-400 border border-slate-700 text-slate-300 text-xs font-mono inline-flex items-center gap-1"
            >
              <Settings className="w-3.5 h-3.5" /> Ops
            </button>

            <button
              onClick={handleToggleMute}
              className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"
              aria-label="Toggle WebAudio sound"
            >
              {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
            </button>
          </div>
        </div>
      </header>

      {/* MAIN STAGE */}
      <main className="flex-1 max-w-[1620px] w-full mx-auto px-4 py-3.5 flex flex-col gap-3">
        {/* LIVE HUD BAR */}
        <div className="grid grid-cols-3 items-center rounded-xl border border-slate-800/90 bg-slate-950/80 px-4 py-2 font-mono">
          <div className="flex items-center gap-3">
            <span className="text-xl font-black text-cyan-400">{p0.roundsWon}</span>
            <div>
              <div className="text-xs font-bold text-white flex items-center gap-2">
                {p0.name}
                <span className="text-[10px] text-cyan-300">{p0.score} pts</span>
              </div>
              <div className="text-[10px] text-slate-400">
                DECOY: {p0.decoyCooldown <= 0 ? <span className="text-amber-300 font-bold">READY [E/RMB]</span> : `${p0.decoyCooldown.toFixed(1)}s`}
                {" · "}SHOT: {p0.fireCooldown <= 0 ? <span className="text-cyan-300 font-bold">READY [LMB/SPACE]</span> : `${p0.fireCooldown.toFixed(1)}s`}
              </div>
            </div>
          </div>

          <div className="text-center">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider">
              {ARENAS.find((a) => a.id === renderState.arenaId)?.name} · ROUND {renderState.roundNumber} (FIRST TO {renderState.roundsToWin})
            </div>
            <div className="text-xl font-black text-amber-300">{renderState.roundClockSec.toFixed(1)}s</div>
          </div>

          <div className="flex items-center justify-end gap-3 text-right">
            <div>
              <div className="text-xs font-bold text-white flex items-center justify-end gap-2">
                <span className="text-[10px] text-rose-300">{p1.score} pts</span>
                {p1.name}
              </div>
              <div className="text-[10px] text-slate-400">
                TENSION ECG: <span className="text-rose-400 font-bold">{renderState.tensionScore}%</span>
              </div>
            </div>
            <span className="text-xl font-black text-rose-400">{p1.roundsWon}</span>
          </div>
        </div>

        {/* LIVE ESPORTS CASTER CALLOUT STRIP */}
        {renderState.callout && renderState.phase !== "attract" && (
          <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 px-4 py-2 flex items-center justify-between">
            <span className="text-sm font-black tracking-wide text-amber-300 flex items-center gap-2">
              <Zap className="w-4 h-4" /> {renderState.callout.headline}
            </span>
            <span className="text-xs font-mono text-slate-200">{renderState.callout.subline}</span>
          </div>
        )}

        {/* ARENA CANVAS(ES): PLAYER FOG-OF-WAR + OPTIONAL LIVE CROWD X-RAY SPLIT VIEW */}
        <div className={`relative grid gap-4 ${judgeSplitView ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1 max-w-[980px] mx-auto w-full"}`}>
          <div className="relative">
            <ArenaCanvas
              state={renderState}
              viewMode="player"
              onMouseAim={(x, y) => {
                mouseArenaRef.current = { x, y };
              }}
              onMouseFire={() => {
                pendingFire0Ref.current = true;
              }}
              onMouseDecoy={() => {
                pendingDecoy0Ref.current = true;
              }}
            />

            {/* ATTRACT OVERLAY */}
            {renderState.phase === "attract" && (
              <div className="absolute inset-0 rounded-xl bg-slate-950/78 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center">
                <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 font-mono text-[11px] font-bold mb-2">
                  60-SECOND BOOTH MIND-GAME DUEL
                </span>
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white mb-2">
                  THE CROWD SEES <span className="text-cyan-400">ALL</span>.<br />
                  YOU FIGHT IN <span className="text-rose-400">DARKNESS</span>.
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 max-w-md mb-4 leading-relaxed">
                  Sprinting emits expanding <strong className="text-cyan-300">Sonar Ripples</strong>. Hold{" "}
                  <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-[11px]">SHIFT</kbd> to walk silently, launch{" "}
                  <strong className="text-amber-300">Decoy Bluffs</strong> (<kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono text-[11px]">E</kbd>/RMB), and fire{" "}
                  <strong className="text-rose-300">Rail-Ping Wallbangs</strong> through cyan acoustic glass!
                </p>

                {/* Arena Picker */}
                <div className="flex flex-wrap justify-center gap-1.5 mb-4">
                  {ARENAS.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => {
                        setArenaId(a.id);
                        stateRef.current = createMatchState(a.id, "1p-ai", "ALPHA", "GHOST-AI", "attract");
                        setRenderState({ ...stateRef.current });
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition ${
                        arenaId === a.id
                          ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 font-bold"
                          : "bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {a.name}
                    </button>
                  ))}
                </div>

                {/* 3-Letter Arcade Tag + Start Buttons */}
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <input
                    value={playerTag}
                    onChange={(e) => setPlayerTag(e.target.value.toUpperCase().slice(0, 3))}
                    aria-label="Player 3-letter arcade tag"
                    className="w-20 text-center bg-slate-900 border border-cyan-500/50 rounded-lg py-2 text-sm font-mono font-black tracking-widest text-cyan-200 uppercase"
                  />
                  <button
                    onClick={() => startMatch("1p-ai", arenaId)}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 hover:brightness-110 text-slate-950 font-black text-xs sm:text-sm inline-flex items-center gap-1.5 shadow-lg shadow-cyan-500/25 transition"
                  >
                    <Play className="w-4 h-4 fill-slate-950" /> 1P vs GHOST AI
                  </button>
                  <button
                    onClick={() => startMatch("ghost-boss", arenaId)}
                    className="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-100 font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 transition"
                    title={`Fight the recorded DNA clone of reigning #1 champion ${championGhost.tag} (${championGhost.archetype.title})`}
                  >
                    <Ghost className="w-4 h-4 text-amber-300" /> BEAT #1 GHOST ({championGhost.tag})
                  </button>
                  <button
                    onClick={() => startMatch("2p-duel", arenaId)}
                    className="px-4 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/60 text-rose-100 font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 transition"
                  >
                    <Users className="w-4 h-4" /> 2P DUEL
                  </button>
                </div>
              </div>
            )}

            {/* MATCH OVER OVERLAY */}
            {renderState.phase === "match_over" && (
              <div className="absolute inset-0 rounded-xl bg-slate-950/86 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
                <Award className="w-10 h-10 text-amber-400 mb-2" />
                <div className="text-xs font-mono text-amber-300 uppercase tracking-widest mb-1">MATCH COMPLETE</div>
                <h2 className="text-3xl font-black text-white mb-2">
                  {renderState.winnerId === 0 ? `${p0.name} WINS!` : `${p1.name} WINS!`}
                </h2>
                <div className="flex gap-4 font-mono text-xs text-slate-300 mb-3">
                  <span>SCORE: <strong className="text-emerald-300">{p0.score}</strong></span>
                  <span>WALLBANGS: <strong className="text-amber-300">{p0.wallbangs}</strong></span>
                  <span>BLIND SNIPES: <strong className="text-cyan-300">{p0.blindKills}</strong></span>
                  <span>BAITS: <strong className="text-rose-300">{p0.decoysBaited}</strong></span>
                </div>
                <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-4 py-2 mb-3 text-center">
                  <div className="text-[10px] font-mono text-cyan-300">PLAYSTYLE DNA ARCHETYPE</div>
                  <div className="text-sm font-black text-white">{computePlayerArchetype().title}</div>
                  <div className="text-[11px] text-slate-300">{computePlayerArchetype().tagline}</div>
                </div>

                {!savedScore ? (
                  <div className="flex items-center gap-2 mb-4">
                    <input
                      value={playerTag}
                      onChange={(e) => setPlayerTag(e.target.value.toUpperCase().slice(0, 3))}
                      className="w-20 text-center bg-slate-900 border border-amber-400/60 rounded-lg py-1.5 text-sm font-mono font-black text-amber-200 uppercase"
                    />
                    <button
                      onClick={handleSaveScore}
                      className="px-4 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-mono font-bold text-xs hover:brightness-110"
                    >
                      POST TO BOOTH BOARD
                    </button>
                  </div>
                ) : (
                  <div className="text-xs font-mono text-emerald-300 mb-4">✓ Score synced live to Overhead Crowd Leaderboard!</div>
                )}

                <div className="flex gap-2.5">
                  <button
                    onClick={() => startMatch(matchMode, arenaId)}
                    className="px-4 py-2 rounded-lg bg-cyan-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> PLAY AGAIN
                  </button>
                  <button
                    onClick={handleDownloadScoutCard}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 font-bold text-xs inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> SCOUT CARD (.PNG)
                  </button>
                  <button
                    onClick={resetToAttract}
                    className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs"
                  >
                    NEXT FAN (ATTRACT)
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT HALF IN DUAL-SCREEN JUDGE MODE: LIVE CROWD X-RAY GOD-VIEW + TENSION ECG + LEADERBOARD */}
          {judgeSplitView && (
            <div className="flex flex-col gap-3">
              <ArenaCanvas state={renderState} viewMode="xray" />
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-rose-300 font-bold mb-1">
                    <span className="flex items-center gap-1"><Eye className="w-3.5 h-3.5" /> CROWD X-RAY TENSION</span>
                    <span>{renderState.tensionScore}%</span>
                  </div>
                  <svg viewBox="0 0 240 42" className="w-full h-10">
                    <polyline
                      fill="none"
                      stroke="#fb7185"
                      strokeWidth="2.2"
                      points={renderState.tensionHistory
                        .map((v, i) => `${(i / Math.max(1, renderState.tensionHistory.length - 1)) * 240},${40 - (v / 100) * 36}`)
                        .join(" ")}
                    />
                  </svg>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-amber-300 font-bold mb-1.5">
                    <span className="flex items-center gap-1"><Trophy className="w-3.5 h-3.5" /> BOOTH TOP 3</span>
                    <span className="text-slate-500">OFFLINE SYNC</span>
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {leaderboard.slice(0, 3).map((r, i) => (
                      <div key={r.id} className="flex justify-between text-slate-300">
                        <span>#{i + 1} <strong className="text-white">{r.tag}</strong></span>
                        <span className="text-emerald-300 font-bold">{r.score}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM CONTROLS CHEAT-SHEET STRIP */}
        <footer className="rounded-xl border border-slate-800/80 bg-slate-950/75 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span><strong className="text-cyan-300">1P:</strong> WASD Move · Mouse Aim · LMB/Space Rail-Ping · RMB/E Decoy · L-Shift Silent</span>
            <span><strong className="text-rose-300">2P:</strong> Arrows Move · Enter Rail-Ping · / Decoy · R-Shift Silent</span>
          </div>
          <div className="flex items-center gap-2 text-slate-400">
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Cyan Dashed Walls = Pierceable Acoustic Glass (WALLBANG +550)</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
