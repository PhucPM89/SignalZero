import React, { useEffect, useState } from "react";
import { Activity, EyeOff, Radio, Trophy, Volume2, Zap } from "lucide-react";
import { ArenaCanvas } from "./ArenaCanvas";
import { computeProximityMeters } from "../engine/acousticCompass";
import type { MatchState } from "../engine/simulation";
import { broadcastBoothMessage, type BoothStreak, type LeaderboardEntry } from "../booth/boothStore";

interface Props {
  renderState: MatchState;
  boothStreak: BoothStreak;
  leaderboard: LeaderboardEntry[];
  onSwitchScreen: (s: "play" | "broadcast" | "ops") => void;
}

export const BroadcastWallScreen: React.FC<Props> = ({
  renderState,
  boothStreak,
  leaderboard,
  onSwitchScreen,
}) => {
  const [p0, p1] = renderState.operators;
  const proxM = computeProximityMeters(renderState);
  const [crowdActions, setCrowdActions] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [lastCrowdEvent, setLastCrowdEvent] = useState<string | null>(null);

  const fireCrowdPower = (kind: "seismic" | "blackout" | "decoy") => {
    if (cooldownSec > 0) return;
    if (kind === "seismic") {
      broadcastBoothMessage({ type: "CROWD_SEISMIC_PULSE", intensity: 1.0 });
      setLastCrowdEvent("⚡ CROWD SEISMIC PULSE FIRED — ALL STEEL PLATES RINGING!");
    } else if (kind === "blackout") {
      broadcastBoothMessage({ type: "CROWD_BLACKOUT_FLARE", durationSec: 4.0 });
      setLastCrowdEvent("🌑 4s CROWD BLACKOUT FLARE — PLAYERS BLIND, CROWD X-RAY ON!");
    } else {
      broadcastBoothMessage({ type: "CROWD_DECOY_DROP" });
      setLastCrowdEvent("🔊 CROWD DECOY PING DROPPED AT CENTER ARENA!");
    }
    setCrowdActions((c) => c + 1);
    setCooldownSec(6);
  };

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = window.setInterval(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(t);
  }, [cooldownSec]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "1") fireCrowdPower("seismic");
      else if (e.key === "2") fireCrowdPower("blackout");
      else if (e.key === "3") fireCrowdPower("decoy");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cooldownSec]);

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100 p-5 flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00AEEF]/35 pb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#00AEEF] to-cyan-400 flex items-center justify-center shadow-lg shadow-[#00AEEF]/25">
            <Radio className="w-5 h-5 text-slate-950 stroke-[2.6]" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-black tracking-tight text-white">
                SIGNAL <span className="text-[#00AEEF]">ZERO</span>
              </h1>
              <span className="px-2 py-0.5 rounded bg-[#00AEEF]/15 border border-[#00AEEF]/45 text-[#7AD6FF] font-mono text-[10.5px] font-bold">
                CLOUD9 × JETBRAINS BOOTH
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-mono text-[11px] font-bold animate-pulse">
                ● LIVE CROWD X-RAY BROADCAST
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/45 text-amber-300 font-mono text-[11px] font-bold">
                👑 KING OF THE BOOTH · {boothStreak.championTag} ({boothStreak.streak}W STREAK)
              </span>
            </div>
            <p className="text-xs font-mono text-slate-400">
              THE CROWD SEES EVERYTHING · THE PLAYERS HUNT BY SOUND · ZERO WI-FI BROADCASTCHANNEL SYNC
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fireCrowdPower("seismic")}
            disabled={cooldownSec > 0}
            className="px-3 py-1.5 rounded-lg bg-amber-400/20 border border-amber-400/60 text-amber-200 text-xs font-mono font-bold hover:bg-amber-400/35 disabled:opacity-45 inline-flex items-center gap-1.5"
            title="Crowd Queue Power [1]: Fire acoustic shockwaves from all arena steel plates"
          >
            <Zap className="w-3.5 h-3.5" /> {cooldownSec > 0 ? `Cooldown ${cooldownSec}s` : "[1] Seismic Pulse"}
          </button>
          <button
            onClick={() => fireCrowdPower("blackout")}
            disabled={cooldownSec > 0}
            className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/60 text-rose-200 text-xs font-mono font-bold hover:bg-rose-500/35 disabled:opacity-45 inline-flex items-center gap-1.5"
            title="Crowd Queue Power [2]: Trigger 4s Pitch-Black Sonar-Only Blackout on the kiosk"
          >
            <EyeOff className="w-3.5 h-3.5" /> [2] 4s Blackout
          </button>
          <button
            onClick={() => fireCrowdPower("decoy")}
            disabled={cooldownSec > 0}
            className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/60 text-cyan-200 text-xs font-mono font-bold hover:bg-cyan-500/35 disabled:opacity-45 inline-flex items-center gap-1.5"
            title="Crowd Queue Power [3]: Drop a decoy sonar burst at center arena to bait both players"
          >
            <Volume2 className="w-3.5 h-3.5" /> [3] Bait Ping
          </button>
          <span className="px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/15 font-mono text-[11px] text-[#B9FF2C] font-bold">
            QUEUE ACTIONS: {crowdActions}
          </span>
          <button
            onClick={() => onSwitchScreen("play")}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 hover:border-[#00AEEF]"
          >
            ← Back to Kiosk
          </button>
          <button
            onClick={() => onSwitchScreen("ops")}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200 hover:border-amber-400"
          >
            Staff Ops
          </button>
        </div>
      </header>

      {lastCrowdEvent && (
        <div className="rounded-lg border border-[#B9FF2C]/45 bg-[#B9FF2C]/10 px-4 py-1.5 font-mono text-xs text-[#B9FF2C] font-bold flex items-center justify-between">
          <span>{lastCrowdEvent}</span>
          <span className="text-white/60">THE QUEUE CONTROLS THE ARENA (ZERO-WI-FI SYNC)</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 flex-1">
        <div className="lg:col-span-8 flex flex-col gap-3">
          <div className="grid grid-cols-3 items-center rounded-xl border border-[#1E1E24] bg-[#0D0E12] px-5 py-3 font-mono">
            <div className="flex items-center gap-3">
              <span className="text-2xl font-black text-[#00AEEF]">{p0.roundsWon}</span>
              <div>
                <div className="text-sm font-bold text-white">{p0.name}</div>
                <div className="text-[11px] text-[#7AD6FF]">{p0.score} PTS</div>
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

          {proxM !== null && proxM <= 2.4 && !renderState.callout && (
            <div className="rounded-xl border border-rose-500/70 bg-rose-500/15 px-4 py-2.5 flex items-center justify-between animate-pulse">
              <span className="text-base font-black tracking-wide text-rose-300">
                ⚡ CLOSE CALL · ONLY {proxM.toFixed(1)}m APART IN THE DARK!
              </span>
              <span className="text-xs font-mono text-white/90">CROWD SEES BOTH · PLAYERS BLIND</span>
            </div>
          )}

          {renderState.callout && (
            <div className="rounded-xl border border-amber-400/60 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between">
              <span className="text-base font-black tracking-wide text-amber-300">{renderState.callout.headline}</span>
              <span className="text-xs font-mono text-slate-200">{renderState.callout.subline}</span>
            </div>
          )}

          <ArenaCanvas state={renderState} viewMode="xray" />
        </div>

        <div className="lg:col-span-4 flex flex-col gap-4">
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

          <div className="rounded-xl border border-[#1E1E24] bg-[#0D0E12] p-4 flex-1">
            <div className="flex items-center justify-between font-mono text-xs text-amber-300 font-bold mb-3">
              <span className="flex items-center gap-1.5">
                <Trophy className="w-4 h-4" /> BOOTH TOP LEADERBOARD
              </span>
              <span className="text-slate-500">OFFLINE LOCAL</span>
            </div>
            <div className="space-y-2">
              {leaderboard.slice(0, 7).map((row, idx) => (
                <div
                  key={row.id}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg border font-mono text-xs ${
                    idx === 0
                      ? "bg-[#00AEEF]/10 border-[#00AEEF]/50 text-[#7AD6FF]"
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
};
