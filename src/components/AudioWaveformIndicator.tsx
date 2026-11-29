import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../utils/audio';
import { formatSecondsClock } from '../utils/voiceMastery';

interface AudioWaveformIndicatorProps {
  /** Live microphone MediaStream from getUserMedia for real-time frequency analysis. */
  stream: MediaStream | null;
  /** Whether the microphone session is active (recording or paused). */
  isActive: boolean;
  /** Whether the active recording session is currently paused. */
  isPaused?: boolean;
  /** Elapsed recording seconds (optional, shown when provided). */
  elapsedSec?: number;
  /** Maximum recording seconds (optional, renders progress rail when provided). */
  maxSec?: number;
  /** Compact variant for inline dictation mode. */
  compact?: boolean;
}

const BAR_COUNT = 24;
const IDLE_BARS = Array.from({ length: BAR_COUNT }, (_, i) => {
  const centerDist = Math.abs(i - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2);
  return 0.14 + (1 - centerDist) * 0.08;
});

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export const AudioWaveformIndicator: React.FC<AudioWaveformIndicatorProps> = ({
  stream,
  isActive,
  isPaused = false,
  elapsedSec,
  maxSec,
  compact = false,
}) => {
  const [levels, setLevels] = useState<number[]>(IDLE_BARS);
  const [voiceDetected, setVoiceDetected] = useState(false);

  const rafRef = useRef<number | null>(null);
  const smoothedRef = useRef<number[]>([...IDLE_BARS]);
  const voiceHoldUntilRef = useRef<number>(0);

  useEffect(() => {
    if (!isActive || isPaused) {
      smoothedRef.current = [...IDLE_BARS];
      setLevels(IDLE_BARS);
      setVoiceDetected(false);
      return;
    }

    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let ownsAudioCtx = false;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let timeData: Uint8Array<ArrayBuffer> | null = null;
    let usingRealAnalyser = false;

    if (stream && stream.getAudioTracks().length > 0) {
      // Reuse gesture-unlocked AudioContext first so iOS Safari runs live analysis reliably
      const sharedCtx = audioEngine.getUnlockedContext();
      const AudioCtxCtor = getAudioContextConstructor();
      const candidateCtx = sharedCtx ?? (AudioCtxCtor ? new AudioCtxCtor() : null);
      ownsAudioCtx = !sharedCtx && candidateCtx !== null;

      if (candidateCtx) {
        try {
          audioCtx = candidateCtx;
          if (audioCtx.state === 'suspended') {
            void audioCtx.resume().catch(() => {});
          }
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          analyser.smoothingTimeConstant = 0.72;
          source = audioCtx.createMediaStreamSource(stream);
          source.connect(analyser);

          freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
          timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          usingRealAnalyser = true;
        } catch {
          usingRealAnalyser = false;
        }
      }
    }

    let lastRenderTime = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      rafRef.current = window.requestAnimationFrame(tick);

      // Throttle React state updates to ~30fps for buttery smooth visuals & low mobile CPU usage
      if (now - lastRenderTime < 33) return;
      lastRenderTime = now;

      const nextLevels = new Array<number>(BAR_COUNT);
      let energy = 0;
      const analyserReady =
        usingRealAnalyser &&
        analyser !== null &&
        freqData !== null &&
        timeData !== null &&
        audioCtx !== null &&
        audioCtx.state === 'running';

      if (analyserReady && analyser && freqData && timeData) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        // Compute normalized time-domain RMS so quiet speech & deep chest tones register cleanly
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const centered = (timeData[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        energy = Math.min(1, rms * 4.2);

        const half = BAR_COUNT / 2;
        // Focus on bins 1..26 (human vocal fundamental & harmonics ~150Hz–4kHz)
        const usableBins = Math.min(freqData.length - 1, 26);

        for (let i = 0; i < BAR_COUNT; i++) {
          // Mirror bars symmetrically from center outward so vocal resonance blooms in the middle
          const distFromCenter = Math.abs(i - (BAR_COUNT - 1) / 2);
          const normDist = distFromCenter / (half - 0.5); // 0 at center, 1 at edges
          const binIndex = Math.min(
            usableBins,
            Math.max(1, Math.round(1 + normDist * (usableBins - 1)))
          );
          const binVal = freqData[binIndex] / 255;

          // Subtle idle breathing wave so the user sees the mic is alive even during pauses
          const idleRipple =
            0.14 +
            (1 - normDist) * 0.08 +
            Math.sin(now * 0.0055 + i * 0.55) * 0.045;

          const envelope = 1 - normDist * 0.35;
          const liveSignal = Math.max(binVal * 1.15, energy * (0.88 - normDist * 0.25)) * envelope;
          const target = Math.min(1, Math.max(idleRipple, 0.14 + liveSignal * 0.92));

          // Fast attack, smooth decay
          const prev = smoothedRef.current[i] ?? 0.16;
          const factor = target > prev ? 0.52 : 0.24;
          const smoothed = prev + (target - prev) * factor;
          smoothedRef.current[i] = smoothed;
          nextLevels[i] = smoothed;
        }
      } else {
        // Fallback smooth organic animation when AnalyserNode is suspended/unavailable (e.g. dictation or iOS audio lock)
        const half = BAR_COUNT / 2;
        for (let i = 0; i < BAR_COUNT; i++) {
          const normDist = Math.abs(i - (BAR_COUNT - 1) / 2) / (half - 0.5);
          const waveA = Math.sin(now * 0.0065 + i * 0.62);
          const waveB = Math.cos(now * 0.0041 - i * 0.38);
          const combined = (waveA * 0.55 + waveB * 0.45 + 1) / 2; // 0..1
          const envelope = 1 - normDist * 0.42;
          const target = Math.min(0.88, Math.max(0.16, (0.2 + combined * 0.62) * envelope));

          const prev = smoothedRef.current[i] ?? 0.2;
          const smoothed = prev + (target - prev) * 0.35;
          smoothedRef.current[i] = smoothed;
          nextLevels[i] = smoothed;
        }
        energy = 0.25;
      }

      if (energy > 0.08) {
        voiceHoldUntilRef.current = now + 450;
      }
      const detected = analyserReady ? now < voiceHoldUntilRef.current : true;

      setLevels(nextLevels);
      setVoiceDetected((prev) => (prev === detected ? prev : detected));
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      try {
        source?.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      try {
        analyser?.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      if (ownsAudioCtx && audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
    };
  }, [isActive, isPaused, stream]);

  if (!isActive) return null;

  const progressPct =
    typeof elapsedSec === 'number' && typeof maxSec === 'number' && maxSec > 0
      ? Math.min(100, Math.max(0, (elapsedSec / maxSec) * 100))
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={
        isPaused
          ? 'Voice recording paused'
          : voiceDetected
            ? 'Microphone active and capturing voice input'
            : 'Microphone active, waiting for voice input'
      }
      data-testid="audio-waveform-indicator"
      className={`relative overflow-hidden rounded-xl border bg-[#FAF8F5] dark:bg-[#121110] transition-colors ${
        isPaused
          ? 'border-[#B45309]/35 dark:border-[#F59E0B]/35'
          : 'border-[#B91C1C]/25 dark:border-[#F87171]/30'
      } ${compact ? 'px-3 py-2' : 'px-3.5 py-3'}`}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="inline-flex items-center gap-2 min-w-0">
          {isPaused ? (
            <span className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-[#B45309] dark:bg-[#F59E0B]" />
          ) : (
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#B91C1C]/70 dark:bg-[#F87171]/70 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#B91C1C] dark:bg-[#F87171]" />
            </span>
          )}
          <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate">
            {isPaused
              ? 'Recording paused · tap Resume to continue'
              : voiceDetected
                ? 'Mic capturing voice'
                : 'Mic active · speak now'}
          </span>
        </div>

        {typeof elapsedSec === 'number' && typeof maxSec === 'number' ? (
          <span
            className={`font-mono tabular-nums font-semibold shrink-0 ${
              isPaused
                ? 'text-[#B45309] dark:text-[#F59E0B]'
                : 'text-[#B91C1C] dark:text-[#F87171]'
            }`}
          >
            {formatSecondsClock(elapsedSec)} / {formatSecondsClock(maxSec)}
          </span>
        ) : (
          <span
            className={`font-mono text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
              isPaused
                ? 'text-[#B45309] dark:text-[#F59E0B]'
                : 'text-[#B91C1C] dark:text-[#F87171]'
            }`}
          >
            {isPaused ? 'Paused' : 'Live'}
          </span>
        )}
      </div>

      {/* Symmetrical real-time audio waveform bars */}
      <div
        aria-hidden="true"
        className={`mt-2.5 flex items-center justify-center gap-[3px] sm:gap-1 w-full ${
          compact ? 'h-7' : 'h-11'
        }`}
      >
        {levels.map((level, idx) => {
          const heightPct = Math.round(Math.max(14, Math.min(100, level * 100)));
          const isHot = !isPaused && level > 0.68;
          const isMid = !isPaused && level > 0.32;
          return (
            <span
              key={idx}
              className={`w-[3px] sm:w-1 rounded-full transition-[height,background-color] duration-150 ease-out ${
                isPaused
                  ? 'bg-[#B45309]/45 dark:bg-[#F59E0B]/45'
                  : isHot
                    ? 'bg-[#B91C1C] dark:bg-[#F87171]'
                    : isMid
                      ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                      : 'bg-[#1E5B45]/45 dark:bg-[#4CA683]/45'
              }`}
              style={{ height: `${heightPct}%` }}
            />
          );
        })}
      </div>

      {/* Subtle recording progress rail along the bottom edge */}
      {progressPct !== null && (
        <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[#E7E3DC]/70 dark:bg-[#2E2C28]">
          <div
            className={`h-full transition-[width] duration-200 ease-linear ${
              isPaused
                ? 'bg-[#B45309] dark:bg-[#F59E0B]'
                : 'bg-[#B91C1C] dark:bg-[#F87171]'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </div>
  );
};
