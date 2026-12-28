import React, { useEffect, useRef, useState } from "react";
import { Award, Crosshair, Radio, RotateCcw, X } from "lucide-react";
import {
  COMBINE_CENTER_X,
  COMBINE_CENTER_Y,
  COMBINE_TOTAL_TARGETS,
  evaluateCombineShot,
  generateCombineTargets,
  summarizeCombineRun,
  type CombineShotResult,
  type CombineTarget,
} from "../engine/combineMode";
import { soundEngine } from "../engine/audio";

interface Props {
  playerTag: string;
  onClose: () => void;
}

/**
 * 30-Second Cloud9 Pro Audio-Flick Combine Drill:
 * 5 invisible targets emit Binaural HRTF pings + acoustic wall ripples in pitch darkness.
 * Click straight at the sound (1-Hand Mouse ready!) to benchmark your Pro Ear ms & degree error.
 */
export const CombineOverlay: React.FC<Props> = ({ playerTag, onClose }) => {
  const [targets, setTargets] = useState<CombineTarget[]>(() => generateCombineTargets(Date.now()));
  const [idx, setIdx] = useState<number>(0);
  const [results, setResults] = useState<CombineShotResult[]>([]);
  const [lastFlash, setLastFlash] = useState<{ x: number; y: number; tx: number; ty: number; hit: boolean; ms: number } | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(30.0);
  const [pulseAge, setPulseAge] = useState<number>(0);
  const cueMsRef = useRef<number>(performance.now());
  const done = idx >= COMBINE_TOTAL_TARGETS || timeLeft <= 0;

  // Fire binaural sonar ping whenever active target advances
  useEffect(() => {
    if (done) return;
    const t = targets[idx];
    if (!t) return;
    cueMsRef.current = performance.now();
    setPulseAge(0);
    soundEngine.play({ kind: "metal_step" }, t.pan);
    const repeat = window.setInterval(() => {
      setPulseAge(0);
      soundEngine.play({ kind: "footstep" }, t.pan);
    }, 1550);
    return () => window.clearInterval(repeat);
  }, [idx, targets, done]);

  // Smooth 30fps timer & expanding echo ring animation
  useEffect(() => {
    if (done) return;
    const id = window.setInterval(() => {
      setTimeLeft((s) => Math.max(0, Number((s - 0.05).toFixed(2))));
      setPulseAge((a) => Math.min(1.5, a + 0.05));
    }, 50);
    return () => window.clearInterval(id);
  }, [done]);

  const handleArenaClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (done) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 1000;
    const y = ((e.clientY - rect.top) / rect.height) * 600;
    const cur = { ...targets[idx], cueAtMs: cueMsRef.current };
    const res = evaluateCombineShot(cur, x, y, performance.now());
    soundEngine.play({ kind: res.hit ? "kill" : "shot" }, cur.pan);
    setLastFlash({ x, y, tx: cur.x, ty: cur.y, hit: res.hit, ms: res.reactionMs });
    setResults((prev) => [...prev, res]);
    setIdx((n) => n + 1);
  };

  const handleRestart = () => {
    setTargets(generateCombineTargets(Date.now()));
    setIdx(0);
    setResults([]);
    setLastFlash(null);
    setTimeLeft(30.0);
  };

  const summary = done ? summarizeCombineRun(results) : null;
  const active = !done ? targets[idx] : null;

  return (
    <div className="fixed inset-0 z-40 bg-[#050811]/95 backdrop-blur-md flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-4xl space-y-3">
        <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-[#0B101C] border border-[#00AEEF]/40 font-mono">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-[#00AEEF] animate-pulse" />
            <span className="text-xs font-bold text-white">
              CLOUD9 30s PRO AUDIO-FLICK COMBINE · <span className="text-[#00AEEF]">{playerTag}</span>
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="text-white/70">
              TARGET <strong className="text-[#B9FF2C]">{Math.min(idx + 1, COMBINE_TOTAL_TARGETS)}/{COMBINE_TOTAL_TARGETS}</strong>
            </span>
            <span className="text-white/70">
              CLOCK <strong className="text-amber-300">{timeLeft.toFixed(1)}s</strong>
            </span>
            <button onClick={onClose} className="p-1 rounded bg-white/10 hover:bg-white/20 text-white" aria-label="Close Combine">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative rounded-xl overflow-hidden border border-[#00AEEF]/35 bg-[#06080F] shadow-2xl">
          <svg
            viewBox="0 0 1000 600"
            onClick={handleArenaClick}
            className="w-full aspect-[1000/600] cursor-crosshair select-none"
          >
            {/* Subtle radar rings around center listener */}
            {[120, 220, 320].map((r) => (
              <circle
                key={r}
                cx={COMBINE_CENTER_X}
                cy={COMBINE_CENTER_Y}
                r={r}
                fill="none"
                stroke="rgba(0,174,239,0.12)"
                strokeDasharray="4 6"
              />
            ))}
            <circle cx={COMBINE_CENTER_X} cy={COMBINE_CENTER_Y} r={10} fill="#00AEEF" />
            <text x={COMBINE_CENTER_X} y={COMBINE_CENTER_Y + 26} textAnchor="middle" fill="#7AD6FF" fontSize="11" fontFamily="monospace">
              YOU (BINAURAL HRTF LISTENER)
            </text>

            {/* Expanding sonar wave from invisible target (shows crisp wave front without drawing target dot!) */}
            {active && (
              <>
                <circle
                  cx={active.x}
                  cy={active.y}
                  r={18 + pulseAge * 175}
                  fill="none"
                  stroke="#FF2A5F"
                  strokeWidth={3.6}
                  opacity={Math.max(0.28, 1 - pulseAge / 1.65)}
                />
                <circle
                  cx={active.x}
                  cy={active.y}
                  r={8 + pulseAge * 115}
                  fill="none"
                  stroke="#00AEEF"
                  strokeWidth={2.4}
                  opacity={Math.max(0.22, 0.92 - pulseAge / 1.55)}
                />
              </>
            )}

            {/* Reveal previous shot accuracy flash */}
            {lastFlash && (
              <g>
                <line
                  x1={COMBINE_CENTER_X}
                  y1={COMBINE_CENTER_Y}
                  x2={lastFlash.x}
                  y2={lastFlash.y}
                  stroke={lastFlash.hit ? "#B9FF2C" : "#FF2A5F"}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
                <circle cx={lastFlash.tx} cy={lastFlash.ty} r={16} fill="none" stroke="#FACC15" strokeWidth={2} />
                <text
                  x={lastFlash.tx}
                  y={lastFlash.ty - 22}
                  textAnchor="middle"
                  fill={lastFlash.hit ? "#B9FF2C" : "#FF2A5F"}
                  fontSize="13"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {lastFlash.hit ? `HIT · ${lastFlash.ms}ms` : `MISS · ${lastFlash.ms}ms`}
                </text>
              </g>
            )}
          </svg>

          {!done && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/75 border border-white/15 font-mono text-[11px] text-white/80 pointer-events-none flex items-center gap-2">
              <Crosshair className="w-3.5 h-3.5 text-[#00AEEF]" />
              LISTEN TO THE BINAURAL PING &amp; ECHO RING — CLICK THE ORIGIN IN 1 MOTION (1-HAND MOUSE READY)
            </div>
          )}

          {summary && (
            <div className="absolute inset-0 bg-[#050811]/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
              <Award className="w-10 h-10 text-[#00AEEF]" />
              <div className="font-mono text-xs text-[#7AD6FF] tracking-[0.25em] uppercase">
                CLOUD9 PRO AUDIO-FLICK COMBINE COMPLETE
              </div>
              <div className="font-display text-6xl font-black text-white">
                PRO EAR <span className="text-[#B9FF2C]">{summary.grade}</span> · {summary.totalScore} PTS
              </div>
              <div className="flex flex-wrap justify-center gap-6 font-mono text-xs text-white/80">
                <span>HITS <strong className="text-[#B9FF2C]">{summary.hits}/{summary.totalTargets}</strong></span>
                <span>AVG FLICK <strong className="text-[#00AEEF]">{summary.avgReactionMs}ms</strong></span>
                <span>ANGULAR ERR <strong className="text-amber-300">{summary.avgErrorDeg}°</strong></span>
                <span>PERCENTILE <strong className="text-emerald-300">TOP {100 - summary.percentile}%</strong></span>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={handleRestart}
                  className="px-5 py-2.5 rounded-full bg-[#00AEEF] text-[#050608] font-mono font-bold text-xs inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> RUN AGAIN (30s)
                </button>
                <button
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-full bg-white/10 border border-white/20 text-white font-mono font-bold text-xs"
                >
                  BACK TO BOOTH
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
