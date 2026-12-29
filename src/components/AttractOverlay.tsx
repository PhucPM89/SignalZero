import React from "react";
import { Ghost, Play, Radio, Trophy, Users, Zap } from "lucide-react";
import { ARENAS } from "../engine/arena";
import type { LeaderboardEntry } from "../booth/boothStore";
import type { ChampionGhostDNA } from "../engine/ghostDna";

interface Props {
  arenaId: string;
  playerTag: string;
  oneHandMode: boolean;
  championGhost: ChampionGhostDNA;
  leaderboard: LeaderboardEntry[];
  onSelectArena: (id: string) => void;
  onChangeTag: (tag: string) => void;
  onSetOneHandMode: (v: boolean) => void;
  onStartMatch: (mode: "1p-ai" | "ghost-boss" | "2p-duel") => void;
  onTriggerNearMissDemo: () => void;
  onOpenCombine: () => void;
}

export const AttractOverlay: React.FC<Props> = ({
  arenaId,
  playerTag,
  oneHandMode,
  championGhost,
  leaderboard,
  onSelectArena,
  onChangeTag,
  onSetOneHandMode,
  onStartMatch,
  onTriggerNearMissDemo,
  onOpenCombine,
}) => (
  <div className="fixed inset-0 z-30 bg-gradient-to-t from-[#050608]/95 via-[#050608]/68 to-[#050608]/55 flex flex-col items-center justify-center px-6 text-center">
    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#00AEEF]/15 border border-[#00AEEF]/45 text-[10.5px] font-mono font-bold tracking-[0.2em] text-[#7AD6FF] uppercase mb-3">
      <span>CLOUD9 × JETBRAINS EXPO BOOTH</span>
      <span className="text-white/35">·</span>
      <span className="text-[#B9FF2C]">60s AUDIO-FLICK DUEL</span>
    </div>
    <h2 className="font-display text-6xl sm:text-8xl font-black tracking-tight text-white leading-[0.92] uppercase mb-4">
      THE CROWD SEES <span className="text-[#B9FF2C]">ALL</span>.
      <br />
      YOU HUNT BY <span className="text-[#FF2A5F]">SOUND</span>.
    </h2>
    <p className="text-sm text-white/70 max-w-lg mb-7 leading-relaxed">
      Every sprint sends wall-bouncing <strong className="text-white">Sonar Echoes</strong>. Hold{" "}
      <strong className="text-white">SHIFT</strong> to move silently, throw{" "}
      <strong className="text-[#FACC15]">Decoys (E/RMB)</strong>, and shatter frosted acoustic glass with{" "}
      <strong className="text-[#FF2A5F]">Wallbangs</strong>.
    </p>

    <div className="flex items-center justify-center gap-2 mb-3">
      <button
        onClick={() => onSetOneHandMode(true)}
        className={`px-3.5 py-1 rounded-full text-[11px] font-mono font-bold border ${
          oneHandMode
            ? "bg-[#00AEEF] border-[#00AEEF] text-[#050608]"
            : "bg-[#111520] border-white/30 text-white hover:border-white/60"
        }`}
      >
        1-HAND MOUSE ONLY (ZERO TUTORIAL)
      </button>
      <button
        onClick={() => onSetOneHandMode(false)}
        className={`px-3.5 py-1 rounded-full text-[11px] font-mono font-bold border ${
          !oneHandMode
            ? "bg-[#B9FF2C] border-[#B9FF2C] text-[#050608]"
            : "bg-[#111520] border-white/30 text-white hover:border-white/60"
        }`}
      >
        WASD + MOUSE / GAMEPAD
      </button>
    </div>

    <div className="flex flex-wrap justify-center gap-2 mb-6">
      {ARENAS.map((a) => (
        <button
          key={a.id}
          onClick={() => onSelectArena(a.id)}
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

    {/* Primary Booth Play CTAs (1-Click Instant Start) */}
    <div className="flex flex-wrap items-center justify-center gap-3 mb-3">
      <input
        value={playerTag}
        onChange={(e) => onChangeTag(e.target.value.toUpperCase().slice(0, 3))}
        aria-label="Player 3-letter arcade tag"
        className="w-20 text-center bg-black/70 border border-white/25 rounded-full py-2.5 text-sm font-mono font-black tracking-widest text-[#B9FF2C] uppercase outline-none focus:border-[#B9FF2C]"
      />
      <button
        onClick={() => onStartMatch("1p-ai")}
        className="px-8 py-3 rounded-full bg-[#B9FF2C] hover:bg-[#CEFF62] text-[#050608] font-display text-xl font-black tracking-wider uppercase inline-flex items-center gap-2 shadow-[0_0_36px_rgba(185,255,44,0.35)] transition"
      >
        <Play className="w-4 h-4 fill-[#050608]" /> Play 1P vs AI
      </button>
      <button
        onClick={() => onStartMatch("2p-duel")}
        className="px-6 py-3 rounded-full bg-[#FF2A5F] hover:bg-[#E11D48] text-white font-display text-xl font-bold tracking-wider uppercase inline-flex items-center gap-2 transition"
      >
        <Users className="w-4 h-4" /> 2P Booth Duel
      </button>
    </div>

    {/* Secondary Showcase & Combine Modes (Clean Visual Hierarchy) */}
    <div className="flex flex-wrap items-center justify-center gap-2">
      <button
        onClick={() => onStartMatch("ghost-boss")}
        className="px-3.5 py-1.5 rounded-full bg-black/60 hover:bg-white/10 border border-[#FACC15]/55 text-[#FACC15] font-mono text-[11px] font-bold inline-flex items-center gap-1.5 transition"
        title={`Fight the recorded DNA clone of reigning #1 champion ${championGhost.tag}`}
      >
        <Ghost className="w-3.5 h-3.5" /> Beat #{championGhost.tag}
      </button>
      <button
        onClick={onTriggerNearMissDemo}
        className="px-3.5 py-1.5 rounded-full bg-amber-400/12 hover:bg-amber-400/22 border border-amber-400/45 text-amber-300 font-mono text-[11px] font-bold inline-flex items-center gap-1.5 transition"
        title="Preview the post-round Lights-On Ghost-Path Near-Miss Reveal Replay in 1 click"
      >
        <Zap className="w-3.5 h-3.5" /> 5s Near-Miss Replay
      </button>
      <button
        onClick={onOpenCombine}
        className="px-3.5 py-1.5 rounded-full bg-[#00AEEF]/15 hover:bg-[#00AEEF]/30 border border-[#00AEEF]/55 text-[#7AD6FF] font-mono text-[11px] font-bold inline-flex items-center gap-1.5 transition"
        title="Run the 30-Second Cloud9 Wall-Diffraction Pro Audio-Flick Combine Drill"
      >
        <Radio className="w-3.5 h-3.5" /> 30s C9 Combine
      </button>
    </div>

    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-6 px-5 py-2 rounded-full bg-black/65 border border-white/10 font-mono text-[11px] text-white/60">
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
);
