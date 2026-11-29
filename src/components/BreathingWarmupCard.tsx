import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { BreathingPattern } from '../types';
import { audioEngine } from '../utils/audio';
import { formatSecondsClock } from '../utils/voiceMastery';

interface BreathingWarmupCardProps {
  pattern: BreathingPattern;
  levelName: string;
  onComplete?: () => void;
  onReadyToRecord?: () => void;
}

const DURATION_PRESETS = [
  { label: '1 min', seconds: 60 },
  { label: '3 min', seconds: 180 },
  { label: '5 min', seconds: 300 },
] as const;

type PhaseKey = 'inhale' | 'hold' | 'exhale';

function easeInOutSine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return -(Math.cos(Math.PI * clamped) - 1) / 2;
}

export const BreathingWarmupCard: React.FC<BreathingWarmupCardProps> = ({
  pattern,
  levelName,
  onComplete,
  onReadyToRecord,
}) => {
  const [totalSec, setTotalSec] = useState<number>(180); // Default 3-minute diaphragmatic breathing
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [completed, setCompleted] = useState<boolean>(false);
  const [soundCueEnabled, setSoundCueEnabled] = useState<boolean>(true);

  const accumulatedMsRef = useRef<number>(0);
  const startedAtRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const lastPhaseRef = useRef<PhaseKey | null>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  // Reset if breathing pattern rhythm changes while stopped
  useEffect(() => {
    if (!isRunning) {
      lastPhaseRef.current = null;
    }
  }, [pattern.inhaleSec, pattern.holdSec, pattern.exhaleSec, isRunning]);

  const inhaleSec = Math.max(2, Math.round(pattern.inhaleSec));
  const holdSec = Math.max(0, Math.round(pattern.holdSec));
  const exhaleSec = Math.max(3, Math.round(pattern.exhaleSec));
  const cycleSec = inhaleSec + holdSec + exhaleSec;
  const totalMs = totalSec * 1000;

  useEffect(() => {
    if (!isRunning) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    startedAtRef.current = performance.now();

    const tick = (now: number) => {
      const currentElapsed = accumulatedMsRef.current + (now - startedAtRef.current);
      if (currentElapsed >= totalMs) {
        accumulatedMsRef.current = totalMs;
        setElapsedMs(totalMs);
        setIsRunning(false);
        setCompleted(true);
        audioEngine.playToneOnce('chime', false);
        onCompleteRef.current?.();
        return;
      }

      setElapsedMs(currentElapsed);
      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isRunning, totalMs]);

  const phaseState = useMemo(() => {
    const cycleMs = cycleSec * 1000;
    const posMs = elapsedMs % cycleMs;
    const posSec = posMs / 1000;
    const cycleNumber = Math.floor(elapsedMs / cycleMs) + 1;
    const totalCycles = Math.max(1, Math.round(totalSec / cycleSec));

    if (posSec < inhaleSec) {
      const progress = posSec / inhaleSec;
      const scale = 0.62 + 0.42 * easeInOutSine(progress);
      return {
        key: 'inhale' as PhaseKey,
        title: 'Inhale',
        hinglish: 'Naak se gehri saans pet me lo (pet bahar aaye)',
        secondsLeft: Math.max(1, Math.ceil(inhaleSec - posSec)),
        scale,
        haloOpacity: 0.25 + 0.35 * progress,
        cycleNumber,
        totalCycles,
      };
    }

    if (holdSec > 0 && posSec < inhaleSec + holdSec) {
      const holdPos = posSec - inhaleSec;
      const progress = holdPos / holdSec;
      return {
        key: 'hold' as PhaseKey,
        title: 'Hold',
        hinglish: 'Aaram se roko — kandhe aur gala bilkul dheela',
        secondsLeft: Math.max(1, Math.ceil(inhaleSec + holdSec - posSec)),
        scale: 1.04 + 0.02 * Math.sin(progress * Math.PI),
        haloOpacity: 0.58,
        cycleNumber,
        totalCycles,
      };
    }

    const exhalePos = posSec - (inhaleSec + holdSec);
    const progress = exhalePos / exhaleSec;
    const scale = 1.04 - 0.42 * easeInOutSine(progress);
    return {
      key: 'exhale' as PhaseKey,
      title: 'Exhale',
      hinglish: 'Muh se dheere-dheere saans bahar chhodo',
      secondsLeft: Math.max(1, Math.ceil(cycleSec - posSec)),
      scale,
      haloOpacity: 0.55 - 0.35 * progress,
      cycleNumber,
      totalCycles,
    };
  }, [cycleSec, elapsedMs, exhaleSec, holdSec, inhaleSec, totalSec]);

  // Soft audio pulse on breath phase transitions while active
  useEffect(() => {
    if (!isRunning) return;
    if (lastPhaseRef.current && lastPhaseRef.current !== phaseState.key && soundCueEnabled) {
      audioEngine.playToneOnce('soft-pulse', false);
    }
    lastPhaseRef.current = phaseState.key;
  }, [isRunning, phaseState.key, soundCueEnabled]);

  const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));
  const sessionProgress = Math.min(1, Math.max(0, elapsedMs / totalMs));

  const handleToggleRun = () => {
    audioEngine.unlock();
    if (completed || elapsedMs >= totalMs) {
      accumulatedMsRef.current = 0;
      setElapsedMs(0);
      setCompleted(false);
      lastPhaseRef.current = null;
      setIsRunning(true);
      return;
    }

    if (isRunning) {
      accumulatedMsRef.current = Math.min(
        totalMs,
        accumulatedMsRef.current + (performance.now() - startedAtRef.current)
      );
      setElapsedMs(accumulatedMsRef.current);
      setIsRunning(false);
    } else {
      setIsRunning(true);
    }
  };

  const handleReset = () => {
    setIsRunning(false);
    setCompleted(false);
    accumulatedMsRef.current = 0;
    setElapsedMs(0);
    lastPhaseRef.current = null;
  };

  const handleSelectDuration = (nextSec: number) => {
    setIsRunning(false);
    setCompleted(false);
    accumulatedMsRef.current = 0;
    setElapsedMs(0);
    lastPhaseRef.current = null;
    setTotalSec(nextSec);
  };

  const orbColors =
    !isRunning && elapsedMs === 0
      ? {
          core: 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/18 border-[#1E5B45]/35 dark:border-[#4CA683]/45',
          halo: 'bg-[#1E5B45]/10 dark:bg-[#4CA683]/14',
          ring: '#1E5B45',
          text: 'text-[#1E5B45] dark:text-[#4CA683]',
        }
      : phaseState.key === 'inhale'
        ? {
            core: 'bg-[#1E5B45]/20 dark:bg-[#4CA683]/28 border-[#1E5B45] dark:border-[#4CA683]',
            halo: 'bg-[#1E5B45]/18 dark:bg-[#4CA683]/22',
            ring: '#1E5B45',
            text: 'text-[#1E5B45] dark:text-[#4CA683]',
          }
        : phaseState.key === 'hold'
          ? {
              core: 'bg-[#B45309]/18 dark:bg-[#F59E0B]/24 border-[#B45309] dark:border-[#F59E0B]',
              halo: 'bg-[#B45309]/14 dark:bg-[#F59E0B]/18',
              ring: '#B45309',
              text: 'text-[#B45309] dark:text-[#F59E0B]',
            }
          : {
              core: 'bg-[#0F766E]/18 dark:bg-[#2DD4BF]/24 border-[#0F766E] dark:border-[#2DD4BF]',
              halo: 'bg-[#0F766E]/14 dark:bg-[#2DD4BF]/18',
              ring: '#0F766E',
              text: 'text-[#0F766E] dark:text-[#2DD4BF]',
            };

  const ringRadius = 92;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - sessionProgress);

  return (
    <section
      aria-label="Breathing Warm-up"
      data-testid="breathing-warmup-section"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Duration Presets */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h2 className="text-base font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              Breathing Warm-up · 3-Min Diaphragmatic Guide
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
            Record karne se pehle ghabrahat kam aur awaaz steady karne ke liye pet se saans lo ({levelName}).
          </p>
        </div>

        <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0">
          <div
            role="group"
            aria-label="Breathing duration"
            className="inline-flex rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-0.5"
          >
            {DURATION_PRESETS.map((preset) => {
              const active = totalSec === preset.seconds;
              return (
                <button
                  key={preset.seconds}
                  type="button"
                  disabled={isRunning}
                  onClick={() => handleSelectDuration(preset.seconds)}
                  className={`min-h-[34px] px-2.5 rounded-lg font-mono tabular-nums text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 ${
                    active
                      ? 'bg-[#FFFFFF] dark:bg-[#252320] text-[#1E5B45] dark:text-[#4CA683] shadow-2xs'
                      : 'text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setSoundCueEnabled((v) => !v)}
            aria-label={soundCueEnabled ? 'Mute breathing phase chime' : 'Enable breathing phase chime'}
            title={soundCueEnabled ? 'Phase chime ON' : 'Phase chime OFF'}
            className={`min-h-[36px] min-w-[36px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
              soundCueEnabled
                ? 'border-[#1E5B45]/35 dark:border-[#4CA683]/40 bg-[#1E5B45]/8 dark:bg-[#4CA683]/12 text-[#1E5B45] dark:text-[#4CA683]'
                : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
            }`}
          >
            {soundCueEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Interactive Rhythmic Visual Breathing Orb + Live Hinglish Guide */}
      <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Rhythmic Expansion/Contraction Circle */}
        <div className="md:col-span-5 flex flex-col items-center justify-center">
          <div
            className="relative w-[204px] h-[204px] flex items-center justify-center select-none"
            aria-live="polite"
          >
            {/* Outer 3-minute Session Progress Ring */}
            <svg
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
              viewBox="0 0 204 204"
              aria-hidden="true"
            >
              <circle
                cx="102"
                cy="102"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
                className="text-[#E7E3DC] dark:text-[#2E2C28]"
              />
              <circle
                cx="102"
                cy="102"
                r={ringRadius}
                fill="none"
                stroke={orbColors.ring}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke] duration-300"
              />
            </svg>

            {/* Outer Expanding Soft Breath Halo */}
            <div
              className={`absolute w-36 h-36 rounded-full transition-colors duration-300 pointer-events-none ${orbColors.halo}`}
              style={{
                transform: `scale(${(phaseState.scale * 1.14).toFixed(4)})`,
                opacity: isRunning ? phaseState.haloOpacity : 0.25,
              }}
            />

            {/* Main Expanding / Contracting Diaphragm Sphere */}
            <div
              data-testid="breathing-orb"
              className={`relative w-32 h-32 rounded-full border-2 flex flex-col items-center justify-center text-center shadow-xs transition-colors duration-300 ${orbColors.core}`}
              style={{
                transform: `scale(${(isRunning || elapsedMs > 0 ? phaseState.scale : 0.78).toFixed(4)})`,
              }}
            >
              {completed ? (
                <div className="flex flex-col items-center gap-1 px-2">
                  <CheckCircle2 className="w-7 h-7 text-[#1E5B45] dark:text-[#4CA683]" />
                  <span className="text-xs font-bold text-[#1E5B45] dark:text-[#4CA683]">
                    Complete!
                  </span>
                </div>
              ) : (
                <>
                  <span className={`text-[11px] font-bold uppercase tracking-wider ${orbColors.text}`}>
                    {isRunning || elapsedMs > 0 ? phaseState.title : 'Ready'}
                  </span>
                  <span className="mt-0.5 font-mono tabular-nums text-3xl font-extrabold text-[#1C1917] dark:text-[#F4F1EC] leading-none">
                    {isRunning || elapsedMs > 0
                      ? `${phaseState.secondsLeft}s`
                      : `${inhaleSec}-${holdSec}-${exhaleSec}`}
                  </span>
                  <span className="mt-1 text-[10px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                    {formatSecondsClock(remainingSec)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Live Hinglish Guidance + Rhythm Breakdown + Controls */}
        <div className="md:col-span-7 space-y-3.5">
          {/* Active Phase Hinglish Cue */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                {pattern.label}
              </span>
              <span className="font-mono tabular-nums font-semibold text-[#6B655E] dark:text-[#A39D93]">
                {completed
                  ? 'Warm-up done ✓'
                  : `Cycle ${Math.min(phaseState.cycleNumber, phaseState.totalCycles)}/${phaseState.totalCycles} · ${formatSecondsClock(remainingSec)} left`}
              </span>
            </div>

            <p className="text-base sm:text-lg font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
              {completed
                ? 'Shabaash! Ab aapki saans aur awaaz dono calm & steady hain.'
                : isRunning || elapsedMs > 0
                  ? phaseState.hinglish
                  : 'Start dabao aur circle ke saath saans lo — pet bahar aana chahiye.'}
            </p>

            <p className="text-xs leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
              {pattern.hinglishTip}
            </p>
          </div>

          {/* 3-Phase Visual Rhythm Strip */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  key: 'inhale' as PhaseKey,
                  label: 'Saans Lo',
                  sec: inhaleSec,
                  activeCls:
                    'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/16 text-[#1E5B45] dark:text-[#4CA683]',
                },
                {
                  key: 'hold' as PhaseKey,
                  label: 'Roko',
                  sec: holdSec,
                  activeCls:
                    'border-[#B45309] dark:border-[#F59E0B] bg-[#B45309]/10 dark:bg-[#F59E0B]/16 text-[#B45309] dark:text-[#F59E0B]',
                },
                {
                  key: 'exhale' as PhaseKey,
                  label: 'Dheere Chhodo',
                  sec: exhaleSec,
                  activeCls:
                    'border-[#0F766E] dark:border-[#2DD4BF] bg-[#0F766E]/10 dark:bg-[#2DD4BF]/16 text-[#0F766E] dark:text-[#2DD4BF]',
                },
              ] as const
            ).map((item) => {
              const isCurrent = (isRunning || elapsedMs > 0) && !completed && phaseState.key === item.key;
              return (
                <div
                  key={item.key}
                  className={`rounded-xl border px-2.5 py-2 text-center transition-colors ${
                    isCurrent
                      ? item.activeCls
                      : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  <p className="font-mono tabular-nums text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                    {item.sec}s
                  </p>
                  <p className="text-[11px] font-semibold truncate">{item.label}</p>
                </div>
              );
            })}
          </div>

          {/* Action Controls */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleToggleRun}
              data-testid="breathing-start-pause-btn"
              className="flex-1 min-w-[150px] min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
            >
              {isRunning ? (
                <>
                  <Pause className="w-4 h-4 shrink-0" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span>
                    {completed
                      ? 'Phir Se Shuru Karo'
                      : elapsedMs > 0
                        ? 'Resume Breathing'
                        : `Start ${Math.round(totalSec / 60)}-Min Breathing`}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReset}
              aria-label="Reset breathing warm-up timer"
              className="min-h-[48px] min-w-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {onReadyToRecord && (
              <button
                type="button"
                onClick={onReadyToRecord}
                className="min-h-[48px] px-3.5 rounded-xl border border-[#1E5B45]/35 dark:border-[#4CA683]/40 bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs sm:text-sm font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/12 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Mic className="w-4 h-4 shrink-0" />
                <span>Ab Record Karo →</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
