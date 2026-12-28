import React, { useState } from "react";
import { Settings, Users } from "lucide-react";
import {
  broadcastBoothMessage,
  resetLeaderboard,
  saveQueue,
  type LeaderboardEntry,
  type QueueEntry,
} from "../booth/boothStore";

interface Props {
  queue: QueueEntry[];
  arenaId: string;
  onUpdateQueue: (q: QueueEntry[]) => void;
  onUpdateLeaderboard: (lb: LeaderboardEntry[]) => void;
  onSwitchScreen: (s: "play" | "broadcast" | "ops") => void;
}

export const StaffOpsScreen: React.FC<Props> = ({
  queue,
  arenaId,
  onUpdateQueue,
  onUpdateLeaderboard,
  onSwitchScreen,
}) => {
  const [opsNewTag, setOpsNewTag] = useState<string>("");

  return (
    <div className="min-h-screen bg-[#050608] text-[#F4F4F5] p-6 max-w-4xl mx-auto space-y-5">
      <header className="flex items-center justify-between border-b border-[#1E1E24] pb-4">
        <div className="flex items-center gap-2.5">
          <Settings className="w-6 h-6 text-amber-400" />
          <div>
            <h1 className="text-lg font-black text-white">SIGNAL ZERO — BOOTH STAFF OPS CONSOLE</h1>
            <p className="text-xs font-mono text-slate-400">
              Offline Queue Manager · Remote Kiosk Trigger · Multi-Screen Sync
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => onSwitchScreen("play")}
            className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-mono"
          >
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
                onUpdateQueue(updated);
                setOpsNewTag("");
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 text-xs font-mono font-bold"
            >
              + Add Fan
            </button>
          </div>
          <div className="space-y-1.5">
            {queue.length === 0 ? (
              <div className="text-xs text-slate-500 font-mono py-3 text-center">
                Queue empty — add walk-up booth fans above.
              </div>
            ) : (
              queue.map((q, idx) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900 border border-[#1E1E24] text-xs font-mono"
                >
                  <span>
                    #{idx + 1} <strong className="text-white">{q.tag}</strong>
                  </span>
                  <button
                    onClick={() => {
                      broadcastBoothMessage({ type: "OPS_START_MATCH", tag: q.tag, mode: q.mode, arenaId });
                      onUpdateQueue(saveQueue(queue.filter((x) => x.id !== q.id)));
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
              onClick={() => onUpdateLeaderboard(resetLeaderboard())}
              className="py-2 px-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-mono"
            >
              Reset Daily Board
            </button>
          </div>
          <div className="text-[11px] font-mono text-slate-400 bg-slate-900/60 border border-[#1E1E24] rounded-lg p-3 leading-relaxed">
            Multi-screen Booth OS syncs instantly via browser <code>BroadcastChannel</code> with{" "}
            <strong>zero internet / Wi-Fi required</strong>. Open <code>?screen=play</code> on the player monitor and{" "}
            <code>?screen=broadcast</code> on the overhead crowd screen.
          </div>
        </div>
      </div>
    </div>
  );
};
