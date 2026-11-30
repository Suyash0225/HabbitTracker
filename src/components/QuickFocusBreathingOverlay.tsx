import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { audioEngine } from '../utils/audio';
import { M3_SPRING_SHEET, M3_SPRING_SNAPPY } from '../utils/motion';
import { formatSecondsClock, getBreathingPhase } from '../utils/voiceMastery';

interface QuickFocusBreathingOverlayProps {
  onClose: () => void;
}

const DURATION_OPTIONS = [1, 2, 3, 5] as const;
const MIN_DURATION_MIN = 1;
const MAX_DURATION_MIN = 60;

const CYCLE_MS = 12_000; // 4s inhale + 2s hold + 6s exhale

function easeInOutSine(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return -(Math.cos(Math.PI * clamped) - 1) / 2;
}

function getOrbScale(elapsedMs: number, hasStarted: boolean, isCompleted: boolean): number {
  if (isCompleted) return 0.78;
  if (!hasStarted) return 0.62;

  const cyclePosMs = elapsedMs % CYCLE_MS;
  if (cyclePosMs < 4000) {
    // 4s inhale: expand 0.58 -> 1.0
    return 0.58 + 0.42 * easeInOutSine(cyclePosMs / 4000);
  }
  if (cyclePosMs < 6000) {
    // 2s hold: remain full
    return 1.0;
  }
  // 6s exhale: release 1.0 -> 0.58
  return 1.0 - 0.42 * easeInOutSine((cyclePosMs - 6000) / 6000);
}

export const QuickFocusBreathingOverlay: React.FC<QuickFocusBreathingOverlayProps> = ({
  onClose,
}) => {
  const [durationMin, setDurationMin] = useState<number>(2);
  const [customMinText, setCustomMinText] = useState<string>('2');
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isCompleted, setIsCompleted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const accumulatedMsRef = useRef(0);
  const startedAtMsRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const totalMs = durationMin * 60 * 1000;

  // Lock body scroll and support Escape dismissal
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  // Smooth wall-clock breathing timer
  useEffect(() => {
    if (!isRunning) return;

    startedAtMsRef.current = Date.now();
    const intervalId = window.setInterval(() => {
      const startedAt = startedAtMsRef.current;
      if (startedAt === null) return;
      const nextElapsed = accumulatedMsRef.current + (Date.now() - startedAt);

      if (nextElapsed >= totalMs) {
        accumulatedMsRef.current = totalMs;
        startedAtMsRef.current = null;
        setElapsedMs(totalMs);
        setIsRunning(false);
        setIsCompleted(true);
        if (soundEnabledRef.current) {
          audioEngine.playToneOnce('soft-pulse', false);
        }
        return;
      }

      setElapsedMs(nextElapsed);
    }, 60);

    return () => {
      window.clearInterval(intervalId);
      if (startedAtMsRef.current !== null) {
        accumulatedMsRef.current = Math.min(
          totalMs,
          accumulatedMsRef.current + (Date.now() - startedAtMsRef.current)
        );
        startedAtMsRef.current = null;
      }
    };
  }, [isRunning, totalMs]);

  const handleSelectDuration = (mins: number) => {
    const safeMins = Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, Math.round(mins)));
    setIsRunning(false);
    setIsCompleted(false);
    accumulatedMsRef.current = 0;
    startedAtMsRef.current = null;
    setElapsedMs(0);
    setDurationMin(safeMins);
    setCustomMinText(String(safeMins));
  };

  const handleToggleRun = () => {
    audioEngine.unlock();
    if (isCompleted) {
      accumulatedMsRef.current = 0;
      startedAtMsRef.current = null;
      setElapsedMs(0);
      setIsCompleted(false);
      setIsRunning(true);
      return;
    }

    if (isRunning) {
      if (startedAtMsRef.current !== null) {
        accumulatedMsRef.current = Math.min(
          totalMs,
          accumulatedMsRef.current + (Date.now() - startedAtMsRef.current)
        );
        startedAtMsRef.current = null;
        setElapsedMs(accumulatedMsRef.current);
      }
      setIsRunning(false);
    } else {
      setIsRunning(true);
    }
  };

  const handleReset = () => {
    setIsRunning(false);
    setIsCompleted(false);
    accumulatedMsRef.current = 0;
    startedAtMsRef.current = null;
    setElapsedMs(0);
  };

  const hasStarted = isRunning || elapsedMs > 0;
  const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const completedCycles = Math.floor(elapsedMs / CYCLE_MS);
  const phase = getBreathingPhase(elapsedSec);
  const progressFraction = totalMs > 0 ? Math.min(1, elapsedMs / totalMs) : 0;

  const orbScale = getOrbScale(elapsedMs, hasStarted, isCompleted);
  const ringRadius = 104;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressFraction);

  const phaseTitle = isCompleted
    ? 'Session complete'
    : !hasStarted
      ? 'Ready to breathe'
      : phase.label === 'Inhale deeply (belly)'
        ? 'Inhale deeply'
        : phase.label;

  const phaseSubtext = isCompleted
    ? `${durationMin} min calm reset · ${completedCycles} full breath ${completedCycles === 1 ? 'cycle' : 'cycles'}`
    : !hasStarted
      ? 'Relax your shoulders and unclench your jaw'
      : phase.accent === 'inhale'
        ? `Breathe into your belly · ${phase.secondsRemaining}s`
        : phase.accent === 'hold'
          ? `Soft pause at the top · ${phase.secondsRemaining}s`
          : `Release tension slowly · ${phase.secondsRemaining}s`;

  const orbToneClass = isCompleted
    ? 'bg-[#1E5B45]/18 dark:bg-[#4CA683]/22 border-[#1E5B45]/40 dark:border-[#4CA683]/45'
    : phase.accent === 'hold' && hasStarted
      ? 'bg-[#B45309]/14 dark:bg-[#F59E0B]/18 border-[#B45309]/35 dark:border-[#F59E0B]/40'
      : 'bg-[#1E5B45]/14 dark:bg-[#4CA683]/18 border-[#1E5B45]/35 dark:border-[#4CA683]/40';

  const haloToneClass =
    phase.accent === 'hold' && hasStarted && !isCompleted
      ? 'bg-[#B45309]/8 dark:bg-[#F59E0B]/10'
      : 'bg-[#1E5B45]/8 dark:bg-[#4CA683]/10';

  const ringStrokeClass =
    phase.accent === 'hold' && hasStarted && !isCompleted
      ? 'stroke-[#B45309] dark:stroke-[#F59E0B]'
      : 'stroke-[#1E5B45] dark:stroke-[#4CA683]';

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-focus-title"
      initial={{ opacity: 0, scale: 0.96, y: 18 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96, y: 14 }}
      transition={M3_SPRING_SHEET}
      className="fixed inset-0 z-50 bg-[#FAF8F5]/96 dark:bg-[#121110]/96 backdrop-blur-xl pt-safe-top pb-safe-sheet overflow-y-auto"
    >
      <div className="min-h-full w-full max-w-md mx-auto px-5 py-4 flex flex-col justify-between gap-6">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
              <h2
                id="quick-focus-title"
                className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC] truncate"
              >
                Quick Focus
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
              4s inhale · 2s hold · 6s exhale
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Mute finish chime' : 'Enable finish chime'}
              aria-pressed={soundEnabled}
              className="min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors cursor-pointer"
            >
              {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Quick Focus"
              className="min-h-[48px] min-w-[48px] -mr-2 rounded-xl flex items-center justify-center text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Centerpiece Breathing Visualizer */}
        <div className="flex flex-col items-center text-center my-auto">
          {/* Duration Presets + Custom Editable Minutes (1–60 min) */}
          <div className="flex flex-col items-center gap-2.5 w-full">
            <div
              role="group"
              aria-label="Session length presets"
              className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#F2EFE9] dark:bg-[#1C1B19] border border-[#E7E3DC] dark:border-[#2E2C28]"
            >
              {DURATION_OPTIONS.map((mins) => {
                const active = durationMin === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleSelectDuration(mins)}
                    aria-pressed={active}
                    className={`relative min-h-[42px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'text-[#1C1917] dark:text-[#F4F1EC]'
                        : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="quick-focus-duration-pill"
                        transition={M3_SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl bg-[#FFFFFF] dark:bg-[#2E2C28] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{mins} min</span>
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-1">
              <button
                type="button"
                onClick={() => handleSelectDuration(durationMin - 1)}
                disabled={durationMin <= MIN_DURATION_MIN}
                aria-label="Decrease focus minutes"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <label className="inline-flex items-center gap-1 px-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="Custom focus minutes"
                  value={customMinText}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^\d]/g, '').slice(0, 2);
                    setCustomMinText(digits);
                    const parsed = parseInt(digits, 10);
                    if (Number.isFinite(parsed) && parsed >= MIN_DURATION_MIN) {
                      const clamped = Math.min(MAX_DURATION_MIN, parsed);
                      setIsRunning(false);
                      setIsCompleted(false);
                      accumulatedMsRef.current = 0;
                      startedAtMsRef.current = null;
                      setElapsedMs(0);
                      setDurationMin(clamped);
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(customMinText, 10);
                    if (!Number.isFinite(parsed) || parsed < MIN_DURATION_MIN) {
                      setCustomMinText(String(durationMin));
                    } else {
                      handleSelectDuration(parsed);
                    }
                  }}
                  className="w-10 text-center font-mono tabular-nums text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC] bg-[#FAF8F5] dark:bg-[#121110] rounded-lg py-1 border border-[#E7E3DC] dark:border-[#2E2C28] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
                />
                <span className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">min</span>
              </label>
              <button
                type="button"
                onClick={() => handleSelectDuration(durationMin + 1)}
                disabled={durationMin >= MAX_DURATION_MIN}
                aria-label="Increase focus minutes"
                className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Animated Orb + SVG Progress Ring */}
          <div className="relative mt-7 w-60 h-60 sm:w-64 sm:h-64 flex items-center justify-center">
            <svg
              className="absolute inset-0 w-full h-full -rotate-90"
              viewBox="0 0 232 232"
              aria-hidden="true"
            >
              <circle
                cx="116"
                cy="116"
                r={ringRadius}
                fill="none"
                className="stroke-[#E7E3DC] dark:stroke-[#2E2C28]"
                strokeWidth="4"
              />
              <circle
                cx="116"
                cy="116"
                r={ringRadius}
                fill="none"
                className={`${ringStrokeClass} transition-colors duration-300`}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
              />
            </svg>

            {/* Outer soft breathing halo */}
            <div
              aria-hidden="true"
              className={`absolute w-48 h-48 rounded-full ${haloToneClass} transition-colors duration-300 motion-reduce:transition-none`}
              style={{
                transform: `scale(${Math.min(1.06, orbScale + 0.08)})`,
                opacity: hasStarted ? 0.9 : 0.45,
              }}
            />

            {/* Primary breathing sphere */}
            <div
              aria-hidden="true"
              className={`absolute w-40 h-40 rounded-full border ${orbToneClass} transition-colors duration-300 motion-reduce:transition-none`}
              style={{
                transform: `scale(${orbScale})`,
              }}
            />

            {/* Crisp centered timer readout */}
            <div className="relative z-10 flex flex-col items-center justify-center">
              {isCompleted ? (
                <div className="w-12 h-12 rounded-full bg-[#1E5B45] dark:bg-[#4CA683] text-white dark:text-[#0E1A15] flex items-center justify-center mb-1.5">
                  <Check className="w-6 h-6" />
                </div>
              ) : null}
              <span
                className="font-mono tabular-nums text-4xl sm:text-[42px] font-bold tracking-tight text-[#1C1917] dark:text-[#F4F1EC]"
                aria-live="off"
              >
                {formatSecondsClock(remainingSec)}
              </span>
              {hasStarted && !isCompleted && (
                <span className="mt-1 font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93]">
                  Cycle {completedCycles + 1}
                </span>
              )}
            </div>
          </div>

          {/* Live Phase Guidance */}
          <div className="mt-6 min-h-[56px] max-w-xs" aria-live="polite">
            <p className="text-xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
              {phaseTitle}
            </p>
            <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
              {phaseSubtext}
            </p>
          </div>
        </div>

        {/* Bottom Thumb-Zone Controls */}
        <div className="space-y-2.5 pt-2">
          {isCompleted ? (
            <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
              <button
                type="button"
                onClick={handleToggleRun}
                className="flex-1 min-h-[50px] px-5 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Breathe Again</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[50px] px-5 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Back to Today</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleToggleRun}
                className="flex-1 min-h-[52px] px-5 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                {isRunning ? (
                  <>
                    <Pause className="w-4 h-4 fill-current shrink-0" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>{elapsedMs > 0 ? 'Resume' : 'Start Breathing'}</span>
                  </>
                )}
              </button>

              {elapsedMs > 0 && (
                <button
                  type="button"
                  onClick={handleReset}
                  aria-label="Reset breathing timer"
                  className="min-h-[52px] min-w-[52px] px-4 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <p className="text-center text-xs text-[#6B655E] dark:text-[#A39D93]">
            {soundEnabled ? 'Soft chime when finished' : 'Silent mode'} · Press Esc to exit
          </p>
        </div>
      </div>
    </motion.div>
  );
};
