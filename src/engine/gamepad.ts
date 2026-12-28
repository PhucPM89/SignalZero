import type { PlayerInput } from "./ai";

export interface GamepadPollResult {
  connectedCount: number;
  p0: Partial<PlayerInput> | null;
  p1: Partial<PlayerInput> | null;
}

const DEADZONE = 0.22;

function readSinglePad(pad: Gamepad | null): Partial<PlayerInput> | null {
  if (!pad || !pad.connected) return null;
  const lx = Math.abs(pad.axes[0] ?? 0) > DEADZONE ? pad.axes[0] : 0;
  const ly = Math.abs(pad.axes[1] ?? 0) > DEADZONE ? pad.axes[1] : 0;
  const rx = pad.axes[2] ?? 0;
  const ry = pad.axes[3] ?? 0;
  const hasAim = Math.hypot(rx, ry) > 0.35;
  const fire = Boolean(pad.buttons[7]?.pressed || pad.buttons[0]?.pressed); // RT / R2 or A / Cross
  const decoy = Boolean(pad.buttons[6]?.pressed || pad.buttons[1]?.pressed); // LT / L2 or B / Circle
  const sneak = Boolean(pad.buttons[4]?.pressed || pad.buttons[5]?.pressed); // LB/RB
  return {
    moveX: lx,
    moveY: ly,
    aimAngle: hasAim ? Math.atan2(ry, rx) : undefined,
    fire,
    decoy,
    silent: sneak,
  };
}

/** Poll standard Xbox / PlayStation gamepads for zero-keyboard booth arcade play. */
export function pollBoothGamepads(): GamepadPollResult {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
    return { connectedCount: 0, p0: null, p1: null };
  }
  const pads = Array.from(navigator.getGamepads() || []).filter((p): p is Gamepad => Boolean(p && p.connected));
  return {
    connectedCount: pads.length,
    p0: readSinglePad(pads[0] ?? null),
    p1: readSinglePad(pads[1] ?? null),
  };
}

/** Fire brief dual-rumble haptic feedback on connected booth controllers (shots, wallbangs, kills). */
export function pulseBoothRumble(padIndex: 0 | 1, durationMs = 110, strong = 0.65): void {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return;
  const pads = Array.from(navigator.getGamepads() || []).filter((p): p is Gamepad => Boolean(p && p.connected));
  const pad = pads[padIndex] as (Gamepad & { vibrationActuator?: { playEffect?: (...a: unknown[]) => Promise<unknown> } }) | undefined;
  try {
    pad?.vibrationActuator?.playEffect?.("dual-rumble", {
      startDelay: 0,
      duration: durationMs,
      weakMagnitude: strong * 0.6,
      strongMagnitude: strong,
    });
  } catch {
    // Graceful no-op on browsers without haptics
  }
}
