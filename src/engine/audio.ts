import type { AudioTrigger } from "./simulation";

export interface BinauralParams {
  pan: number;
  leftDelaySec: number;
  rightDelaySec: number;
  leftLowpassHz: number;
  rightLowpassHz: number;
}

/**
 * Computes physical Binaural HRTF Interaural Time Delay (ITD, Woodworth ~0.65ms max)
 * and Interaural Level/Head-Shadow Low-Pass cutoff (ILD) for a normalized azimuth pan in [-1, 1].
 */
export function computeBinauralParams(pan: number): BinauralParams {
  const p = Math.max(-1, Math.min(1, Number.isFinite(pan) ? pan : 0));
  const maxItdSec = 0.00065; // ~0.65ms human head diameter acoustic travel time
  const leftDelaySec = p > 0 ? p * maxItdSec : 0;
  const rightDelaySec = p < 0 ? -p * maxItdSec : 0;
  // Far ear experiences acoustic head-shadow attenuation above ~2.6kHz
  const leftLowpassHz = p > 0 ? Math.round(14000 - p * 11200) : 14000;
  const rightLowpassHz = p < 0 ? Math.round(14000 + p * 11200) : 14000;
  return { pan: p, leftDelaySec, rightDelaySec, leftLowpassHz, rightLowpassHz };
}

/**
 * 100% Procedural WebAudio Foley & True Binaural HRTF (ITD + Head-Shadow ILD) 3D Spatial Synth.
 * Zero external assets — instant zero-latency booth audio!
 */
class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createOutputNode(ctx: AudioContext, pan = 0): AudioNode {
    const bp = computeBinauralParams(pan);
    if (Math.abs(bp.pan) <= 0.01) return ctx.destination;

    // True Binaural ITD + Head-Shadow ILD graph when WebAudio merger/delay/biquad are supported
    if (
      typeof ctx.createChannelMerger === "function" &&
      typeof ctx.createDelay === "function" &&
      typeof ctx.createBiquadFilter === "function"
    ) {
      const input = ctx.createGain();
      const merger = ctx.createChannelMerger(2);

      const dL = ctx.createDelay(0.01);
      const dR = ctx.createDelay(0.01);
      dL.delayTime.setValueAtTime(bp.leftDelaySec, ctx.currentTime);
      dR.delayTime.setValueAtTime(bp.rightDelaySec, ctx.currentTime);

      const fL = ctx.createBiquadFilter();
      const fR = ctx.createBiquadFilter();
      fL.type = "lowpass";
      fR.type = "lowpass";
      fL.frequency.setValueAtTime(bp.leftLowpassHz, ctx.currentTime);
      fR.frequency.setValueAtTime(bp.rightLowpassHz, ctx.currentTime);

      const gL = ctx.createGain();
      const gR = ctx.createGain();
      gL.gain.setValueAtTime(bp.pan > 0 ? Math.max(0.28, 1 - bp.pan * 0.65) : 1, ctx.currentTime);
      gR.gain.setValueAtTime(bp.pan < 0 ? Math.max(0.28, 1 + bp.pan * 0.65) : 1, ctx.currentTime);

      input.connect(dL).connect(fL).connect(gL).connect(merger, 0, 0);
      input.connect(dR).connect(fR).connect(gR).connect(merger, 0, 1);
      merger.connect(ctx.destination);
      return input;
    }

    if (typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(bp.pan, ctx.currentTime);
      panner.connect(ctx.destination);
      return panner;
    }
    return ctx.destination;
  }

  public play(trigger: AudioTrigger, pan = 0): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.createOutputNode(ctx, pan);

    if (trigger.kind === "footstep" || trigger.kind === "metal_step") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = trigger.kind === "metal_step" ? "triangle" : "sine";
      const baseFreq = trigger.kind === "metal_step" ? 210 : 88;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.08);
      gain.gain.setValueAtTime(trigger.kind === "metal_step" ? 0.14 : 0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain).connect(out);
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
      osc.connect(gain).connect(out);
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
      osc.connect(gain).connect(out);
      osc.start(now);
      osc.stop(now + 0.27);

      if (trigger.kind === "kill" || trigger.kind === "wallbang") {
        const chime = ctx.createOscillator();
        const cg = ctx.createGain();
        chime.type = "sine";
        chime.frequency.setValueAtTime(trigger.kind === "wallbang" ? 1320 : 988, now + 0.04);
        chime.frequency.exponentialRampToValueAtTime(660, now + 0.42);
        cg.gain.setValueAtTime(0.16, now + 0.04);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        chime.connect(cg).connect(out);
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
      osc.connect(gain).connect(out);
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
        osc.connect(gain).connect(out);
        osc.start(now + i * 0.08);
        osc.stop(now + i * 0.08 + 0.34);
      });
    }
  }
}

export const soundEngine = new ProceduralAudioEngine();
