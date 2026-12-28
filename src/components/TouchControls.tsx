import React from "react";

interface Props {
  onMoveChange: (dx: number, dy: number) => void;
  onFire: () => void;
  onDecoy: () => void;
  onSneakChange: (active: boolean) => void;
}

/** Auto-appearing translucent arcade touch pad for judges testing SIGNAL ZERO on iOS / Android tablets or phones. */
export const TouchControls: React.FC<Props> = ({
  onMoveChange,
  onFire,
  onDecoy,
  onSneakChange,
}) => {
  const isTouch =
    typeof window !== "undefined" &&
    ("ontouchstart" in window || navigator.maxTouchPoints > 0);
  if (!isTouch) return null;

  const btn =
    "w-12 h-12 rounded-full bg-black/65 border border-white/25 text-white font-mono text-xs font-bold active:bg-[#B9FF2C] active:text-[#050608] select-none touch-none flex items-center justify-center";

  return (
    <div className="fixed inset-x-4 bottom-16 z-30 flex items-end justify-between pointer-events-none">
      {/* Left D-Pad */}
      <div className="grid grid-cols-3 gap-1.5 pointer-events-auto">
        <div />
        <button
          className={btn}
          onTouchStart={() => onMoveChange(0, -1)}
          onTouchEnd={() => onMoveChange(0, 0)}
        >
          ▲
        </button>
        <div />
        <button
          className={btn}
          onTouchStart={() => onMoveChange(-1, 0)}
          onTouchEnd={() => onMoveChange(0, 0)}
        >
          ◀
        </button>
        <button
          className={btn}
          onTouchStart={() => onMoveChange(0, 1)}
          onTouchEnd={() => onMoveChange(0, 0)}
        >
          ▼
        </button>
        <button
          className={btn}
          onTouchStart={() => onMoveChange(1, 0)}
          onTouchEnd={() => onMoveChange(0, 0)}
        >
          ▶
        </button>
      </div>

      {/* Right Action Buttons */}
      <div className="flex items-center gap-2 pointer-events-auto">
        <button
          className="px-3.5 py-3 rounded-full bg-black/65 border border-white/25 text-white/85 font-mono text-[11px] font-bold active:bg-white active:text-black touch-none"
          onTouchStart={() => onSneakChange(true)}
          onTouchEnd={() => onSneakChange(false)}
        >
          SNEAK
        </button>
        <button
          className="px-3.5 py-3 rounded-full bg-amber-400/20 border border-amber-400/60 text-amber-300 font-mono text-[11px] font-bold active:bg-amber-400 active:text-black touch-none"
          onTouchStart={onDecoy}
        >
          DECOY
        </button>
        <button
          className="w-16 h-16 rounded-full bg-[#B9FF2C]/90 border-2 border-white text-[#050608] font-mono text-xs font-black active:scale-95 touch-none shadow-lg"
          onTouchStart={onFire}
        >
          FIRE
        </button>
      </div>
    </div>
  );
};
