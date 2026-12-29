import React from "react";
import {
  Crosshair,
  Eye,
  Monitor,
  Settings,
  SplitSquareHorizontal,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { ARENAS } from "../engine/arena";
import type { MatchState, WeaponKit } from "../engine/simulation";
import type { AcousticPrism } from "../engine/waveGrid";
import { ArenaCanvas } from "./ArenaCanvas";

interface LiveHudOverlayProps {
  renderState: MatchState;
  judgeSeed: string | null;
  fps3DMode: boolean;
  judgeSplitView: boolean;
  fxOpen: boolean;
  blackoutMode: boolean;
  micEnabled: boolean;
  micLevel: number;
  muted: boolean;
  oneHandMode: boolean;
  prisms: AcousticPrism[];
  trmTriggerSeq: number;
  pipCanvasDrawRef: React.MutableRefObject<((st: MatchState) => void) | null>;
  onResetToAttract: () => void;
  onToggleFps3D: () => void;
  onToggleSplitView: () => void;
  onToggleFxOpen: () => void;
  onToggleBlackout: () => void;
  onToggleMic: () => void;
  onOpenOps: () => void;
  onToggleMute: () => void;
  onSelectKit: (kit: WeaponKit) => void;
}

export const LiveHudOverlay: React.FC<LiveHudOverlayProps> = ({
  renderState,
  judgeSeed,
  fps3DMode,
  judgeSplitView,
  fxOpen,
  blackoutMode,
  micEnabled,
  micLevel,
  muted,
  oneHandMode,
  prisms,
  trmTriggerSeq,
  pipCanvasDrawRef,
  onResetToAttract,
  onToggleFps3D,
  onToggleSplitView,
  onToggleFxOpen,
  onToggleBlackout,
  onToggleMic,
  onOpenOps,
  onToggleMute,
  onSelectKit,
}) => {
  const p0 = renderState.operators[0];
  const p1 = renderState.operators[1];

  return (
    <>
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
        {judgeSeed && (
          <span className="px-2 py-0.5 rounded bg-[#00AEEF]/20 border border-[#00AEEF]/50 text-[9.5px] font-mono font-bold text-[#7AD6FF]">
            SEED #{judgeSeed}
          </span>
        )}
      </div>

      {/* FLOATING TOP-CENTER DIEGETIC BROADCAST SCOREBOARD */}
      <div className="fixed top-3.5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-6 px-6 py-1.5 rounded-full bg-[#07090F]/92 border border-white/10">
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
            onClick={onResetToAttract}
            className="px-2.5 py-1.5 rounded-full bg-[#07090F]/90 border border-white/15 hover:border-white/40 text-white/80 hover:text-white text-[10.5px] font-mono font-bold transition"
            title="Exit match to menu (ESC)"
          >
            ESC
          </button>
        )}
        <button
          onClick={onToggleFps3D}
          className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-mono font-bold border inline-flex items-center gap-1.5 transition ${
            fps3DMode
              ? "bg-[#38BDF8] border-[#38BDF8] text-[#050608]"
              : "bg-black/60 border-white/10 text-white/75 hover:text-white hover:border-white/30"
          }`}
          title="Toggle 60fps 3D First-Person Daredevil Acoustic-PDE View (V)"
        >
          {fps3DMode ? "3D ON" : "3D [V]"}
        </button>
        <button
          onClick={onToggleSplitView}
          className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-mono font-bold border inline-flex items-center gap-1.5 transition ${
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
            onClick={onToggleFxOpen}
            className={`px-2.5 py-1.5 rounded-full text-[10.5px] font-mono font-bold border inline-flex items-center gap-1 transition ${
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
                onClick={onToggleBlackout}
                className="w-full text-left px-2.5 py-1.5 rounded text-[10.5px] font-mono hover:bg-white/10 text-white flex items-center justify-between"
              >
                <span>Blackout [B]</span>
                <span className={blackoutMode ? "text-[#B9FF2C] font-bold" : "text-white/40"}>
                  {blackoutMode ? "ON" : "OFF"}
                </span>
              </button>
              <button
                onClick={onToggleMic}
                className="w-full text-left px-2.5 py-1.5 rounded text-[10.5px] font-mono hover:bg-white/10 text-white flex items-center justify-between"
              >
                <span>Mic Sonar</span>
                <span className={micEnabled ? "text-[#FACC15] font-bold" : "text-white/40"}>
                  {micEnabled ? `${Math.round(micLevel * 100)}%` : "OFF"}
                </span>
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
          onClick={onOpenOps}
          className="p-1.5 rounded-full bg-[#07090F]/90 border border-white/10 text-white/70 hover:text-white"
          title="Staff Queue & Booth Ops"
        >
          <Settings className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onToggleMute}
          className="p-1.5 rounded-full bg-[#07090F]/90 border border-white/10 text-white/70 hover:text-white"
          aria-label="Toggle WebAudio sound"
        >
          {muted ? (
            <VolumeX className="w-3.5 h-3.5 text-[#FF2A5F]" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#B9FF2C]" />
          )}
        </button>
      </div>

      {/* FLOATING CASTER CALLOUT TOAST (DURING LIVE ACTION) */}
      {renderState.callout && renderState.phase !== "attract" && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none flex items-center gap-3 px-4 py-1 rounded-full bg-[#07090F]/92 border border-[#B9FF2C]/40">
          <span className="font-display text-sm font-black tracking-wider text-[#B9FF2C] uppercase flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5" /> {renderState.callout.headline}
          </span>
          <span className="text-[10.5px] font-mono text-white/70">{renderState.callout.subline}</span>
        </div>
      )}

      {/* FLOATING BOTTOM-LEFT DIEGETIC ABILITY & LOADOUT PILLS (LIVE PLAY ONLY) */}
      {renderState.phase !== "attract" && (
        <div className="fixed bottom-4 left-5 z-20 flex flex-wrap items-center gap-2 font-mono text-[11px]">
          <div className="px-3 py-1.5 rounded-full bg-[#07090F]/92 border border-white/10 flex items-center gap-2 pointer-events-none">
            <span className="text-white/45">
              {(p0.kit || "railgun") === "ricochet" ? "RICOCHET" : (p0.kit || "railgun") === "dash" ? "DASH BLADE" : "RAIL"} [LMB]
            </span>
            <span className={p0.fireCooldown <= 0 ? "text-[#B9FF2C] font-bold" : "text-white/60"}>
              {p0.fireCooldown <= 0 ? "READY" : `${p0.fireCooldown.toFixed(1)}s`}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-full bg-[#07090F]/92 border border-white/10 flex items-center gap-2 pointer-events-none">
            <span className="text-white/45">DECOY [E]</span>
            <span className={p0.decoyCooldown <= 0 ? "text-[#FACC15] font-bold" : "text-white/60"}>
              {p0.decoyCooldown <= 0 ? "READY" : `${p0.decoyCooldown.toFixed(1)}s`}
            </span>
          </div>
          <div className="flex items-center gap-1 p-0.5 rounded-full bg-[#07090F]/92 border border-white/15">
            {(
              [
                ["railgun", "[1] RAIL"],
                ["ricochet", "[2] RICOCHET"],
                ["dash", "[3] DASH"],
              ] as const
            ).map(([k, label]) => {
              const active = (p0.kit || "railgun") === k;
              return (
                <button
                  key={k}
                  onClick={() => onSelectKit(k)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition ${
                    active
                      ? k === "ricochet"
                        ? "bg-[#38BDF8] text-[#050608]"
                        : k === "dash"
                        ? "bg-[#A78BFA] text-[#050608]"
                        : "bg-[#B9FF2C] text-[#050608]"
                      : "text-white/60 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* FLOATING BOTTOM-RIGHT PICTURE-IN-PICTURE CROWD X-RAY MONITOR (LIVE PLAY) */}
      {judgeSplitView && renderState.phase !== "attract" && (
        <div className="fixed bottom-4 right-5 z-20 w-[340px] sm:w-[390px] rounded-lg overflow-hidden bg-[#07090F]/95 border border-white/15 shadow-2xl">
          <div className="px-3 py-1.5 flex items-center justify-between text-[10px] font-mono border-b border-white/10">
            <span className="flex items-center gap-1.5 text-[#B9FF2C] font-bold">
              <Eye className="w-3 h-3" /> OVERHEAD CROWD X-RAY
            </span>
            <span className="text-[#FF2A5F] font-bold">TENSION {renderState.tensionScore}%</span>
          </div>
          <ArenaCanvas
            state={renderState}
            viewMode="xray"
            prisms={prisms}
            trmTriggerSeq={trmTriggerSeq}
            drawHandleRef={pipCanvasDrawRef}
            compact
          />
        </div>
      )}
    </>
  );
};
