import { ToneId } from '../types';
import { loadCustomAudioFile } from './customSoundStorage';

export interface ToneOption {
  id: Exclude<ToneId, 'custom'>;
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
  private tempMuteHandle: number | null = null;
  private previewStopHandle: number | null = null;
  private activeLoopTone: ToneId | null = null;
  private activeLoopVibrate = true;
  private customAudioUrl: string | null = null;
  private customAudioEl: HTMLAudioElement | null = null;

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

  public getUnlockedContext(): AudioContext | null {
    return this.getContext();
  }

  public hasCustomAudio(): boolean {
    return this.customAudioUrl !== null;
  }

  public setCustomAudioBlob(blob: Blob): void {
    if (typeof window === 'undefined') return;
    this.stopCustomAudioElement();
    if (this.customAudioUrl) {
      URL.revokeObjectURL(this.customAudioUrl);
    }
    this.customAudioUrl = URL.createObjectURL(blob);
  }

  public async loadCustomAudioFromStorage(): Promise<string | null> {
    const saved = await loadCustomAudioFile();
    if (!saved) return null;
    this.setCustomAudioBlob(saved.blob);
    return saved.name;
  }

  public clearCustomAudio(): void {
    this.stopCustomAudioElement();
    if (this.customAudioUrl) {
      URL.revokeObjectURL(this.customAudioUrl);
      this.customAudioUrl = null;
    }
  }

  public stopCustomPreview(): void {
    if (this.previewStopHandle !== null) {
      window.clearTimeout(this.previewStopHandle);
      this.previewStopHandle = null;
    }
    if (!this.activeLoopTone) {
      this.stopCustomAudioElement();
    }
  }

  public previewCustomAudio(durationMs = 5000): boolean {
    if (!this.customAudioUrl) return false;
    this.stopCustomPreview();
    const ok = this.startCustomAudioElement(false);
    if (!ok) return false;
    this.previewStopHandle = window.setTimeout(() => {
      this.previewStopHandle = null;
      if (!this.activeLoopTone) {
        this.stopCustomAudioElement();
      }
    }, durationMs);
    return true;
  }

  private startCustomAudioElement(loop: boolean): boolean {
    if (typeof window === 'undefined' || !this.customAudioUrl) return false;
    try {
      this.stopCustomAudioElement();
      const audio = new Audio(this.customAudioUrl);
      audio.loop = loop;
      audio.volume = 1.0;
      this.customAudioEl = audio;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        void playPromise.catch(() => {
          // Autoplay or decode fallback handled silently
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  private stopCustomAudioElement(): void {
    if (this.customAudioEl) {
      try {
        this.customAudioEl.pause();
        this.customAudioEl.currentTime = 0;
      } catch {
        // Ignore
      }
      this.customAudioEl = null;
    }
  }

  private vibratePattern(toneId: ToneId): void {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(
          toneId === 'classic-alarm' || toneId === 'custom'
            ? [260, 140, 260, 140, 260]
            : [140, 80, 140]
        );
      } catch {
        // Ignore vibration permission failures on desktop browsers
      }
    }
  }

  public playToneOnce(toneId: ToneId, vibrate = true): void {
    if (toneId === 'custom') {
      if (vibrate) this.vibratePattern('custom');
      if (this.previewCustomAudio(4000)) {
        return;
      }
      // Fallback to classic alarm if custom audio blob isn't loaded
      toneId = 'classic-alarm';
    }

    const ctx = this.getContext();
    if (vibrate) {
      this.vibratePattern(toneId);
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
    this.activeLoopTone = toneId;
    this.activeLoopVibrate = vibrate;

    if (toneId === 'custom' && this.customAudioUrl) {
      this.startCustomAudioElement(true);
      if (vibrate) {
        this.vibratePattern('custom');
        this.loopHandle = window.setInterval(() => {
          this.vibratePattern('custom');
        }, 1800);
      }
      return;
    }

    const effectiveTone: ToneId = toneId === 'custom' ? 'classic-alarm' : toneId;
    this.playToneOnce(effectiveTone, vibrate);
    const intervalMs = effectiveTone === 'classic-alarm' ? 1450 : 2100;
    this.loopHandle = window.setInterval(() => {
      this.playToneOnce(effectiveTone, vibrate);
    }, intervalMs);
  }

  public temporarilyMuteLoop(durationMs = 8500): void {
    if (!this.activeLoopTone) return;
    if (this.loopHandle !== null) {
      window.clearInterval(this.loopHandle);
      this.loopHandle = null;
    }
    if (this.customAudioEl) {
      try {
        this.customAudioEl.pause();
      } catch {
        // Ignore
      }
    }
    if (this.tempMuteHandle !== null) {
      window.clearTimeout(this.tempMuteHandle);
      this.tempMuteHandle = null;
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
    this.tempMuteHandle = window.setTimeout(() => {
      this.tempMuteHandle = null;
      this.resumeAlarmLoopImmediately();
    }, durationMs);
  }

  public resumeAlarmLoopImmediately(): void {
    if (this.tempMuteHandle !== null) {
      window.clearTimeout(this.tempMuteHandle);
      this.tempMuteHandle = null;
    }
    if (!this.activeLoopTone) return;

    const tone = this.activeLoopTone;
    const vibrate = this.activeLoopVibrate;

    if (tone === 'custom' && this.customAudioUrl) {
      if (this.customAudioEl) {
        void this.customAudioEl.play().catch(() => {});
      } else {
        this.startCustomAudioElement(true);
      }
      if (vibrate && this.loopHandle === null) {
        this.vibratePattern('custom');
        this.loopHandle = window.setInterval(() => {
          this.vibratePattern('custom');
        }, 1800);
      }
      return;
    }

    if (this.loopHandle !== null) return;
    const effectiveTone: ToneId = tone === 'custom' ? 'classic-alarm' : tone;
    this.playToneOnce(effectiveTone, vibrate);
    const intervalMs = effectiveTone === 'classic-alarm' ? 1450 : 2100;
    this.loopHandle = window.setInterval(() => {
      this.playToneOnce(effectiveTone, vibrate);
    }, intervalMs);
  }

  public stopAlarmLoop(): void {
    this.activeLoopTone = null;
    this.stopCustomPreview();
    this.stopCustomAudioElement();
    if (this.tempMuteHandle !== null) {
      window.clearTimeout(this.tempMuteHandle);
      this.tempMuteHandle = null;
    }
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
