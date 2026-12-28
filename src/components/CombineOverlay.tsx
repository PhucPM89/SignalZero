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

const COMBINE_WALLS = [
  { x: 255, y: 120, w: 32, h: 120, glass: true, label: "GLASS" },
  { x: 713, y: 120, w: 32, h: 120, glass: true, label: "GLASS" },
  { x: 255, y: 360, w: 32, h: 120, glass: false, label: "STEEL" },
  { x: 713, y: 360, w: 32, h: 120, glass: false, label: "STEEL" },
];

function segmentHitsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  for (let i = 1; i <= 18; i++) {
    const t = i / 18;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) return true;
  }
  return false;
}

/**
 * 30-Second Cloud9 Pro Audio-Flick Combine Drill (v9.0 Wall-Diffraction Edition):
 * 5 invisible targets emit Binaural HRTF pings behind architectural glass & steel walls.
 * Features live neon wall-echo illumination, Glass Wallbang bonus, and Polar Aim Heatmap!
 */
export const CombineOverlay: React.FC<Props> = ({ playerTag, onClose }) => {
  const [targets, setTargets] = useState<CombineTarget[]>(() => generateCombineTargets(Date.now()));
  const [idx, setIdx] = useState<number>(0);
  const [results, setResults] = useState<Array<CombineShotResult & { wallbang: boolean; signedDeg: number }>>([]);
  const [lastFlash, setLastFlash] = useState<{
    x: number;
    y: number;
    tx: number;
    ty: number;
    hit: boolean;
    wallbang: boolean;
    ms: number;
  } | null>(null);
  const [timeLeft, setTimeLeft] = useState<number>(30.0);
  const [pulseAge, setPulseAge] = useState<number>(0);
  const cueMsRef = useRef<number>(performance.now());
  const done = idx >= COMBINE_TOTAL_TARGETS || timeLeft <= 0;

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
    const base = evaluateCombineShot(cur, x, y, performance.now());
    const wallbang =
      base.hit &&
      COMBINE_WALLS.some(
        (w) => w.glass && segmentHitsRect(COMBINE_CENTER_X, COMBINE_CENTER_Y, x, y, w.x, w.y, w.w, w.h)
      );
    const trueAng = Math.atan2(cur.y - COMBINE_CENTER_Y, cur.x - COMBINE_CENTER_X);
    const aimAng = Math.atan2(y - COMBINE_CENTER_Y, x - COMBINE_CENTER_X);
    let diff = ((aimAng - trueAng + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    const signedDeg = Number((diff * (180 / Math.PI)).toFixed(1));

    const res = {
      ...base,
      points: base.points + (wallbang ? 120 : 0),
      wallbang,
      signedDeg,
    };
    soundEngine.play({ kind: wallbang ? "wallbang" : res.hit ? "kill" : "shot" }, cur.pan);
    setLastFlash({ x, y, tx: cur.x, ty: cur.y, hit: res.hit, wallbang, ms: res.reactionMs });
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
  const waveRadius = 18 + pulseAge * 175;

  return (
    <div className="fixed inset-0 z-40 bg-[#050811]/95 backdrop-blur-md flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-4xl space-y-3">
        <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-[#0B101C] border border-[#00AEEF]/40 font-mono">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-[#00AEEF] animate-pulse" />
            <span className="text-xs font-bold text-white">
              CLOUD9 30s WALL-DIFFRACTION AUDIO COMBINE · <span className="text-[#00AEEF]">{playerTag}</span>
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
            {/* Architectural grid & radar rings */}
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
            <line x1={500} y1={20} x2={500} y2={580} stroke="rgba(255,255,255,0.05)" />
            <line x1={40} y1={300} x2={960} y2={300} stroke="rgba(255,255,255,0.05)" />

            {/* Architectural Frosted Acoustic Glass & Steel Reflectors with Live Neon Wave Illumination */}
            {COMBINE_WALLS.map((w, wi) => {
              const cx = w.x + w.w / 2;
              const cy = w.y + w.h / 2;
              const distToWave = active ? Math.abs(Math.hypot(cx - active.x, cy - active.y) - waveRadius) : 999;
              const lit = distToWave < 68;
              return (
                <g key={wi}>
                  <rect
                    x={w.x}
                    y={w.y}
                    width={w.w}
                    height={w.h}
                    rx={3}
                    fill={w.glass ? "rgba(56,189,248,0.16)" : "rgba(30,36,48,0.85)"}
                    stroke={lit ? (w.glass ? "#00AEEF" : "#FF2A5F") : w.glass ? "rgba(186,230,253,0.45)" : "rgba(148,163,184,0.35)"}
                    strokeWidth={lit ? 3.2 : 1.5}
                  />
                  <text
                    x={cx}
                    y={w.y - 7}
                    textAnchor="middle"
                    fill={lit ? "#FFFFFF" : "rgba(148,163,184,0.5)"}
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {w.glass ? "ACOUSTIC GLASS" : "STEEL WALL"}
                  </text>
                </g>
              );
            })}

            <circle cx={COMBINE_CENTER_X} cy={COMBINE_CENTER_Y} r={10} fill="#00AEEF" />
            <text x={COMBINE_CENTER_X} y={COMBINE_CENTER_Y + 26} textAnchor="middle" fill="#7AD6FF" fontSize="11" fontFamily="monospace">
              YOU (BINAURAL HRTF LISTENER)
            </text>

            {/* Expanding dual-channel acoustic wave front */}
            {active && (
              <>
                <circle
                  cx={active.x}
                  cy={active.y}
                  r={waveRadius}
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

            {/* Reveal previous shot + Glass Wallbang line */}
            {lastFlash && (
              <g>
                <line
                  x1={COMBINE_CENTER_X}
                  y1={COMBINE_CENTER_Y}
                  x2={lastFlash.x}
                  y2={lastFlash.y}
                  stroke={lastFlash.wallbang ? "#FACC15" : lastFlash.hit ? "#B9FF2C" : "#FF2A5F"}
                  strokeWidth={lastFlash.wallbang ? 3 : 2}
                  strokeDasharray="5 4"
                />
                <circle cx={lastFlash.tx} cy={lastFlash.ty} r={16} fill="none" stroke="#FACC15" strokeWidth={2} />
                <text
                  x={lastFlash.tx}
                  y={lastFlash.ty - 22}
                  textAnchor="middle"
                  fill={lastFlash.wallbang ? "#FACC15" : lastFlash.hit ? "#B9FF2C" : "#FF2A5F"}
                  fontSize="13"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {lastFlash.wallbang
                    ? `WALLBANG! · ${lastFlash.ms}ms`
                    : lastFlash.hit
                    ? `HIT · ${lastFlash.ms}ms`
                    : `MISS · ${lastFlash.ms}ms`}
                </text>
              </g>
            )}
          </svg>

          {!done && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/75 border border-white/15 font-mono text-[11px] text-white/80 pointer-events-none flex items-center gap-2">
              <Crosshair className="w-3.5 h-3.5 text-[#00AEEF]" />
              WATCH WALL ECHOES + LISTEN IN BINAURAL HRTF — CLICK THE ORIGIN (WALLBANG THROUGH GLASS = +120)
            </div>
          )}

          {summary && (
            <div className="absolute inset-0 bg-[#050811]/92 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-3">
              <Award className="w-9 h-9 text-[#00AEEF]" />
              <div className="font-mono text-xs text-[#7AD6FF] tracking-[0.25em] uppercase">
                CLOUD9 PRO AUDIO-FLICK COMBINE COMPLETE
              </div>
              <div className="font-display text-5xl font-black text-white">
                PRO EAR <span className="text-[#B9FF2C]">{summary.grade}</span> · {summary.totalScore} PTS
              </div>

              {/* Polar Aim-Error Heatmap SVG (all 5 blind flicks plotted relative to 0-deg bullseye!) */}
              <svg viewBox="0 0 180 110" className="w-44 h-28 rounded-lg bg-black/55 border border-[#00AEEF]/30">
                <circle cx={90} cy={55} r={42} fill="none" stroke="rgba(0,174,239,0.25)" />
                <circle cx={90} cy={55} r={22} fill="none" stroke="rgba(185,255,44,0.35)" strokeDasharray="2 2" />
                <circle cx={90} cy={55} r={3} fill="#00AEEF" />
                {results.map((r, ri) => {
                  const rad = (r.signedDeg * Math.PI) / 180;
                  const dist = Math.min(40, (r.angularErrorDeg / 35) * 40);
                  const px = 90 + Math.sin(rad) * dist;
                  const py = 55 - Math.cos(rad) * dist;
                  return (
                    <circle
                      key={ri}
                      cx={px}
                      cy={py}
                      r={4.2}
                      fill={r.hit ? "#B9FF2C" : "#FF2A5F"}
                      stroke="#050811"
                      strokeWidth={1}
                    />
                  );
                })}
                <text x={90} y={104} textAnchor="middle" fill="#94A3B8" fontSize="8" fontFamily="monospace">
                  POLAR AIM ERROR HEATMAP (0° TOP)
                </text>
              </svg>

              <div className="flex flex-wrap justify-center gap-6 font-mono text-xs text-white/80">
                <span>HITS <strong className="text-[#B9FF2C]">{summary.hits}/{summary.totalTargets}</strong></span>
                <span>AVG FLICK <strong className="text-[#00AEEF]">{summary.avgReactionMs}ms</strong></span>
                <span>ANGULAR ERR <strong className="text-amber-300">{summary.avgErrorDeg}°</strong></span>
                <span>PERCENTILE <strong className="text-emerald-300">TOP {100 - summary.percentile}%</strong></span>
              </div>
              <div className="flex gap-3 pt-1">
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
