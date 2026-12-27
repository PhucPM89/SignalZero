/**
 * Real-Time WebAudio Microphone Acoustic Stealth Monitor (100% browser-native, zero deps).
 * On a live convention booth floor, speaking or trash-talking above threshold emits a
 * real in-game VOICE SONAR RIPPLE exposing your operator in the fog-of-war!
 */
export class MicSonarMonitor {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private buf: Uint8Array<ArrayBuffer> | null = null;
  public active = false;
  public level = 0; // 0..1 normalized RMS volume

  async start(): Promise<boolean> {
    if (this.active) return true;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      src.connect(this.analyser);
      this.buf = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      this.active = true;
      return true;
    } catch {
      this.stop();
      return false;
    }
  }

  sampleLevel(): number {
    if (!this.active || !this.analyser || !this.buf) {
      this.level = 0;
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.buf);
    let sumSq = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = (this.buf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.buf.length);
    this.level = Math.min(1, rms * 3.8);
    return this.level;
  }

  stop(): void {
    this.active = false;
    this.level = 0;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.buf = null;
  }
}

export const micSonar = new MicSonarMonitor();
