import React from "react";
import { Award, Download, RotateCcw } from "lucide-react";
import type { MatchState } from "../engine/simulation";
import { extractGhostReplay } from "../engine/ghostPathReplay";
import { evaluateAudioFlickSkill, type AudioFlickSample } from "../engine/audioFlickMetrics";
import type { PlaystyleArchetype } from "../engine/ghostDna";

interface Props {
  renderState: MatchState;
  playerTag: string;
  savedScore: boolean;
  flickSamples: AudioFlickSample[];
  archetype: PlaystyleArchetype;
  onChangeTag: (tag: string) => void;
  onSaveScore: () => void;
  onRematch: () => void;
  onDownloadScoutCard: () => void;
  onResetToAttract: () => void;
}

export const MatchOverOverlay: React.FC<Props> = ({
  renderState,
  playerTag,
  savedScore,
  flickSamples,
  archetype,
  onChangeTag,
  onSaveScore,
  onRematch,
  onDownloadScoutCard,
  onResetToAttract,
}) => {
  const [p0, p1] = renderState.operators;
  const closestMeters = extractGhostReplay(renderState.killcamBuffer).closestMeters;
  const af = evaluateAudioFlickSkill(flickSamples, p0.blindKills);

  return (
    <div className="fixed inset-0 z-30 bg-[#050608]/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
      <Award className="w-10 h-10 text-[#B9FF2C] mb-2" />
      <div className="text-[11px] font-mono text-white/50 uppercase tracking-[0.25em] mb-1">MATCH COMPLETE</div>
      <h2 className="font-display text-6xl font-black text-white uppercase mb-3">
        {renderState.winnerId === 0 ? `${p0.name} WINS` : `${p1.name} WINS`}
      </h2>
      <div className="flex flex-wrap justify-center gap-6 font-mono text-xs text-white/65 mb-4">
        <span>SCORE <strong className="text-[#B9FF2C]">{p0.score}</strong></span>
        <span>WALLBANGS <strong className="text-white">{p0.wallbangs}</strong></span>
        <span>BLIND <strong className="text-white">{p0.blindKills}</strong></span>
        <span>BAITS <strong className="text-[#FACC15]">{p0.decoysBaited}</strong></span>
        {closestMeters !== null && (
          <span>CLOSEST <strong className="text-[#FF2A5F]">{closestMeters.toFixed(1)}m</strong></span>
        )}
      </div>

      <div className="flex items-center gap-4 px-5 py-2 mb-4 rounded-lg bg-[#00AEEF]/10 border border-[#00AEEF]/40 font-mono text-xs">
        <span className="text-[#00AEEF] font-black text-base">PRO EAR {af.grade}</span>
        <span className="text-white/80">{af.rankLabel}</span>
        <span className="text-white/50">·</span>
        <span className="text-white/80">
          FLICK <strong className="text-[#B9FF2C]">{af.avgReactionMs ? `${af.avgReactionMs}ms` : "—"}</strong>
        </span>
        <span className="text-white/80">
          AIM ERR <strong className="text-[#7AD6FF]">{af.avgErrorDeg !== null ? `${af.avgErrorDeg}°` : "—"}</strong>
        </span>
      </div>

      <div className="rounded-lg border border-white/10 bg-white/[0.04] px-6 py-3 mb-5 text-center">
        <div className="text-[10px] font-mono text-[#B9FF2C] tracking-widest uppercase">PLAYSTYLE DNA ARCHETYPE</div>
        <div className="font-display text-2xl font-black text-white uppercase">{archetype.title}</div>
        <div className="text-xs text-white/60">{archetype.tagline}</div>
      </div>

      {!savedScore ? (
        <div className="flex items-center gap-2 mb-5">
          <input
            value={playerTag}
            onChange={(e) => onChangeTag(e.target.value.toUpperCase().slice(0, 3))}
            className="w-20 text-center bg-black border border-white/25 rounded-full py-1.5 text-sm font-mono font-black text-[#B9FF2C] uppercase"
          />
          <button
            onClick={onSaveScore}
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
          onClick={onRematch}
          className="px-5 py-2.5 rounded-full bg-white text-[#050608] font-mono font-bold text-xs inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" /> REMATCH
        </button>
        <button
          onClick={onDownloadScoutCard}
          className="px-5 py-2.5 rounded-full bg-white/10 border border-[#B9FF2C]/70 text-[#B9FF2C] font-mono font-bold text-xs inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" /> SCOUT CARD (.PNG)
        </button>
        <button
          onClick={onResetToAttract}
          className="px-5 py-2.5 rounded-full bg-white/5 border border-white/15 text-white/75 font-mono font-bold text-xs"
        >
          NEXT FAN
        </button>
      </div>
    </div>
  );
};
