import { ToneId } from '../types';

export interface ToneOption {
  id: ToneId;
  name: string;
  description: string;
}

export const TONE_OPTIONS: ToneOption[] = [
  {
    id: 'sunrise',
    name: 'Morning Sunrise',
    description: 'Warm rising harmonic arpeggio',
  },
  {
    id: 'chime',
    name: 'Crisp Chime',
    description: 'Clear two-note bell for gentle reminders',
  },
  {
    id: 'classic-alarm',
    name: 'Classic Wake-Up',
    description: 'High-clarity pulsing alarm cadence',
  },
  {
    id: 'soft-pulse',
    name: 'Soft Pulse',
    description: 'Calm low-pitch timer finish tone',
  },
];

class OfflineAudioEngine {
  private ctx: AudioContext | null = null;
  private loopHandle: number | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock(): void {
    this.getContext();
  }

  public playToneOnce(toneId: ToneId, vibrate = true): void {
    const ctx = this.getContext();
    if (vibrate && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(toneId === 'classic-alarm' ? [220, 120, 220, 120, 220] : [140, 80, 140]);
      } catch {
        // Ignore vibration permission failures on desktop browsers
      }
    }
    if (!ctx) return;

    const now = ctx.currentTime + 0.02;

    if (toneId === 'sunrise') {
      const notes = [392.0, 493.88, 587.33, 783.99];
      notes.forEach((freq, i) => {
        this.scheduleNote(ctx, freq, now + i * 0.16, 0.42, 'triangle', 0.22);
      });
      return;
    }

    if (toneId === 'chime') {
      this.scheduleNote(ctx, 659.25, now, 0.35, 'sine', 0.22);
      this.scheduleNote(ctx, 880.0, now + 0.18, 0.55, 'sine', 0.24);
      return;
    }

    if (toneId === 'classic-alarm') {
      for (let i = 0; i < 4; i++) {
        this.scheduleNote(ctx, 987.77, now + i * 0.16, 0.1, 'square', 0.18);
      }
      this.scheduleNote(ctx, 1174.66, now + 0.72, 0.22, 'sawtooth', 0.16);
      return;
    }

    // soft-pulse
    this.scheduleNote(ctx, 440.0, now, 0.28, 'sine', 0.2);
    this.scheduleNote(ctx, 523.25, now + 0.3, 0.45, 'sine', 0.22);
  }

  public startAlarmLoop(toneId: ToneId, vibrate = true): void {
    this.stopAlarmLoop();
    this.playToneOnce(toneId, vibrate);
    const intervalMs = toneId === 'classic-alarm' ? 1450 : 2100;
    this.loopHandle = window.setInterval(() => {
      this.playToneOnce(toneId, vibrate);
    }, intervalMs);
  }

  public stopAlarmLoop(): void {
    if (this.loopHandle !== null) {
      window.clearInterval(this.loopHandle);
      this.loopHandle = null;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
  }

  private scheduleNote(
    ctx: AudioContext,
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }
}

export const audioEngine = new OfflineAudioEngine();
