import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Droplets, Mic, Target, Wind, X } from 'lucide-react';
import { motion } from 'motion/react';
import { audioEngine } from '../utils/audio';
import { M3_SPRING_SHEET } from '../utils/motion';
import { URGE_TRIGGERS } from '../utils/phoneDetox';

interface UrgePauseModalProps {
  onComplete: (trigger: string, redirectAction: string) => void;
  onRedirectVoice: (trigger: string) => void;
  onRedirectToday: (trigger: string) => void;
  onClose: () => void;
}

const TOTAL_SECONDS = 60;
const PHASE_SEC = 4; // 4s Inhale, 4s Exhale

function easeInOutSine(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return -(Math.cos(Math.PI * c) - 1) / 2;
}

export const UrgePauseModal: React.FC<UrgePauseModalProps> = ({
  onComplete,
  onRedirectVoice,
  onRedirectToday,
  onClose,
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [selectedTrigger, setSelectedTrigger] = useState<string>(URGE_TRIGGERS[1].label);
  const startedAtRef = useRef<number>(performance.now());
  const rafRef = useRef<number | null>(null);
  const chimePlayedRef = useRef(false);

  useEffect(() => {
    startedAtRef.current = performance.now();
    const tick = (now: number) => {
      const next = Math.min(TOTAL_SECONDS * 1000, now - startedAtRef.current);
      setElapsedMs(next);
      if (next >= TOTAL_SECONDS * 1000) {
        if (!chimePlayedRef.current) {
          chimePlayedRef.current = true;
          audioEngine.playToneOnce('chime', false);
        }
        return;
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const elapsedSec = elapsedMs / 1000;
  const remainingSec = Math.max(0, Math.ceil(TOTAL_SECONDS - elapsedSec));
  const finished = remainingSec === 0;
  const canClaimEarly = elapsedSec >= 10;

  const cyclePos = elapsedSec % (PHASE_SEC * 2);
  const isInhale = cyclePos < PHASE_SEC;
  const phaseProgress = isInhale ? cyclePos / PHASE_SEC : (cyclePos - PHASE_SEC) / PHASE_SEC;
  const orbScale = isInhale
    ? 0.72 + 0.32 * easeInOutSine(phaseProgress)
    : 1.04 - 0.32 * easeInOutSine(phaseProgress);

  const ringRadius = 64;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.min(1, elapsedMs / (TOTAL_SECONDS * 1000)));

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="60-second Urge Pause"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 pt-safe-top pb-safe-nav bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      <motion.div
        initial={{ opacity: 0, y: 48, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 36, scale: 0.96 }}
        transition={M3_SPRING_SHEET}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5 sm:p-6 shadow-2xl space-y-5 max-h-[92dvh] overflow-y-auto"
      >
        <div className="w-10 h-1.5 rounded-full bg-[#E7E3DC] dark:bg-[#2E2C28] mx-auto -mt-1 sm:hidden" />
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
              <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                Scroll Rok · 60s Urge Pause
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
              Reels ya social media kholne se pehle bas 1 minute ruko — urge apne aap kam ho jayega.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Urge Pause"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 rounded-xl flex items-center justify-center text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Visual Breathing Ring + Reflection Question */}
        <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 flex flex-col items-center text-center space-y-3">
          <div className="relative w-[152px] h-[152px] flex items-center justify-center select-none">
            <svg
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
              viewBox="0 0 152 152"
              aria-hidden="true"
            >
              <circle
                cx="76"
                cy="76"
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth="4"
                className="text-[#E7E3DC] dark:text-[#2E2C28]"
              />
              <circle
                cx="76"
                cy="76"
                r={ringRadius}
                fill="none"
                stroke="#1E5B45"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="dark:stroke-[#4CA683]"
              />
            </svg>

            <div
              className="w-24 h-24 rounded-full border-2 border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/12 dark:bg-[#4CA683]/18 flex flex-col items-center justify-center"
              style={{ transform: `scale(${orbScale.toFixed(4)})` }}
            >
              {finished ? (
                <CheckCircle2 className="w-8 h-8 text-[#1E5B45] dark:text-[#4CA683]" />
              ) : (
                <>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#1E5B45] dark:text-[#4CA683]">
                    {isInhale ? 'Saans Lo' : 'Chhodo'}
                  </span>
                  <span className="font-mono tabular-nums text-2xl font-extrabold text-[#1C1917] dark:text-[#F4F1EC] leading-none mt-0.5">
                    {remainingSec}s
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="space-y-1 max-w-sm">
            <p className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              {finished
                ? '60 seconds poore! Urge wave nikal chuki hai.'
                : 'Abhi sach mein kya zaroori hai — ya sirf habit se phone uthaya?'}
            </p>
            <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
              {finished
                ? 'Ab ek healthy next step choose karo aur apna +1 Urge Resisted save karo.'
                : isInhale
                  ? 'Naak se gehri saans lo — kandhe relax karo.'
                  : 'Dheere saans chhodo — screen par jaldi tap mat karo.'}
            </p>
          </div>
        </div>

        {/* Trigger Selector */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            Kis wajah se phone uthaya?
          </p>
          <div className="grid grid-cols-2 gap-2">
            {URGE_TRIGGERS.map((item) => {
              const active = selectedTrigger === item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedTrigger(item.label)}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                      : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Tap Healthy Redirects */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            Scroll ki jagah ye 1 healthy step lo:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onRedirectVoice(selectedTrigger)}
              className="min-h-[46px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
              <span className="truncate">Voice Warm-up</span>
            </button>
            <button
              type="button"
              onClick={() => onRedirectToday(selectedTrigger)}
              className="min-h-[46px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Target className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
              <span className="truncate">Today&apos;s Goals</span>
            </button>
            <button
              type="button"
              onClick={() => onComplete(selectedTrigger, 'Paani piyo / Phone side rakho')}
              className="min-h-[46px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Droplets className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
              <span className="truncate">Phone Side Rakho</span>
            </button>
          </div>
        </div>

        {/* Primary Confirm CTA */}
        <button
          type="button"
          disabled={!canClaimEarly}
          onClick={() => onComplete(selectedTrigger, '60s Urge Pause complete')}
          className="w-full min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {finished
            ? 'Urge Beat Ho Gaya · Save (+1)'
            : canClaimEarly
              ? `Urge Control Ho Gaya · Save (${remainingSec}s left)`
              : `10 second ruko... (${Math.max(1, Math.ceil(10 - elapsedSec))}s)`}
        </button>
      </motion.div>
    </motion.div>
  );
};
