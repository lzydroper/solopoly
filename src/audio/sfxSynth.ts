import type { SfxId } from '../types/ids.ts';

/**
 * 原生 Web Audio API 轻量拟真 SFX 合成器（0 KB 静态资源，远低于 ≤ 500 KB 预算）。
 * 严禁用于 BGM 整首解码。
 */
export class SfxSynth {
  private ctx: AudioContext | null = null;
  private volume = 0.7;
  private muted = false;

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  play(sfxId: SfxId, pitchShift = 0): void {
    if (this.muted || this.volume <= 0.001) {
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const gainScale = this.volume;
    const shift = Math.pow(2, pitchShift / 12);

    switch (sfxId) {
      case 'page_flip':
        this.playTone(ctx, now, 320 * shift, 520 * shift, 0.07, 0.14 * gainScale, 'triangle');
        break;
      case 'dice_roll':
        this.playTone(ctx, now, 220 * shift, 140 * shift, 0.06, 0.22 * gainScale, 'square');
        this.playTone(ctx, now + 0.07, 290 * shift, 190 * shift, 0.06, 0.2 * gainScale, 'square');
        this.playTone(ctx, now + 0.14, 260 * shift, 160 * shift, 0.07, 0.18 * gainScale, 'triangle');
        break;
      case 'token_step':
        this.playTone(ctx, now, 340 * shift, 240 * shift, 0.08, 0.22 * gainScale, 'triangle');
        break;
      case 'wax_stamp':
        this.playTone(ctx, now, 130 * shift, 58, 0.16, 0.34 * gainScale, 'sine');
        break;
      case 'coin_cascade':
        this.playTone(ctx, now, 880 * shift, 920 * shift, 0.09, 0.16 * gainScale, 'sine');
        this.playTone(ctx, now + 0.06, 1174 * shift, 1210 * shift, 0.1, 0.15 * gainScale, 'sine');
        this.playTone(ctx, now + 0.12, 1318 * shift, 1360 * shift, 0.12, 0.14 * gainScale, 'sine');
        break;
      case 'bridge_toggle':
        this.playTone(ctx, now, 110 * shift, 82, 0.24, 0.28 * gainScale, 'sawtooth');
        break;
      case 'fortress_horn':
        this.playTone(ctx, now, 196 * shift, 220 * shift, 0.28, 0.24 * gainScale, 'sawtooth');
        this.playTone(ctx, now + 0.05, 293 * shift, 293 * shift, 0.25, 0.16 * gainScale, 'triangle');
        break;
      case 'danger_gong':
        this.playTone(ctx, now, 146 * shift, 98, 0.36, 0.32 * gainScale, 'triangle');
        this.playTone(ctx, now, 220 * shift, 130, 0.32, 0.18 * gainScale, 'sine');
        break;
      case 'robot_duel':
        this.playTone(ctx, now, 440 * shift, 660 * shift, 0.09, 0.18 * gainScale, 'square');
        this.playTone(ctx, now + 0.1, 587 * shift, 330 * shift, 0.14, 0.2 * gainScale, 'sawtooth');
        break;
    }
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    try {
      this.ctx = new AudioCtx();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    peakGain: number,
    type: OscillatorType,
  ): void {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, startFreq), startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + durationSec);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + durationSec + 0.02);
    } catch {
      // Safe silent fallback on constrained audio hardware
    }
  }
}
