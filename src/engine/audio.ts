import type { AudioTrigger } from "./simulation";

/**
 * 100% Procedural WebAudio Foley & Esports Hype Synth.
 * Zero external MP3/WAV assets — guaranteed offline & zero copyright/IP risk!
 */
class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public play(trigger: AudioTrigger): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (trigger.kind === "footstep" || trigger.kind === "metal_step") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = trigger.kind === "metal_step" ? "triangle" : "sine";
      const baseFreq = trigger.kind === "metal_step" ? 210 : 88;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.08);
      gain.gain.setValueAtTime(trigger.kind === "metal_step" ? 0.14 : 0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (trigger.kind === "decoy") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(1180, now + 0.12);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
      return;
    }

    if (trigger.kind === "shot" || trigger.kind === "wallbang" || trigger.kind === "kill") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = trigger.kind === "wallbang" ? "square" : "sawtooth";
      osc.frequency.setValueAtTime(trigger.kind === "wallbang" ? 780 : 480, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.24);
      gain.gain.setValueAtTime(trigger.kind === "shot" ? 0.15 : 0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.27);

      if (trigger.kind === "kill" || trigger.kind === "wallbang") {
        // Sub-bass impact drop + high sonar chime
        const chime = ctx.createOscillator();
        const cg = ctx.createGain();
        chime.type = "sine";
        chime.frequency.setValueAtTime(trigger.kind === "wallbang" ? 1320 : 988, now + 0.04);
        chime.frequency.exponentialRampToValueAtTime(660, now + 0.42);
        cg.gain.setValueAtTime(0.16, now + 0.04);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        chime.connect(cg).connect(ctx.destination);
        chime.start(now + 0.04);
        chime.stop(now + 0.46);
      }
      return;
    }

    if (trigger.kind === "countdown") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    if (trigger.kind === "win") {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        gain.gain.setValueAtTime(0.12, now + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.32);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.34);
      });
    }
  }
}

export const soundEngine = new ProceduralAudioEngine();
