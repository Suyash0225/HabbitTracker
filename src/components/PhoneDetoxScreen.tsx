import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Minus,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wind,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { PhoneDetoxState, PhoneFreeSession, UrgePauseEntry } from '../types';
import { audioEngine } from '../utils/audio';
import { formatClock, formatDurationShort, formatTime12h, todayKey } from '../utils/date';
import { M3_SPRING_SNAPPY, M3ScrollReveal } from '../utils/motion';
import {
  computeDetoxStats,
  DISTRACTING_APP_OPTIONS,
  FOCUS_SHIELD_PRESETS,
  getOrCreateDetoxDailyLog,
} from '../utils/phoneDetox';
import { UrgePauseModal } from './UrgePauseModal';

interface PhoneDetoxScreenProps {
  phoneDetox: PhoneDetoxState;
  vibrationEnabled: boolean;
  onUpdateSettings: (
    patch: Partial<
      Pick<
        PhoneDetoxState,
        | 'dailyBudgetMinutes'
        | 'digitalSunsetEnabled'
        | 'digitalSunsetTimeHHMM'
        | 'digitalSunsetMessage'
      >
    >
  ) => void;
  onLogScreenTime: (dateKey: string, minutes: number | null, topDistractingApp?: string) => void;
  onSaveFocusSession: (session: Omit<PhoneFreeSession, 'id' | 'endedAt'>) => void;
  onLogUrgePause: (entry: Omit<UrgePauseEntry, 'id' | 'completedAt'>) => void;
  onToggleDigitalSunsetKept: (dateKey: string) => void;
  onTestDigitalSunset: () => void;
  onNavigateVoice: () => void;
  onNavigateToday: () => void;
}

const SCREEN_TIME_PRESETS = [30, 60, 90, 120, 180] as const;

export const PhoneDetoxScreen: React.FC<PhoneDetoxScreenProps> = ({
  phoneDetox,
  vibrationEnabled,
  onUpdateSettings,
  onLogScreenTime,
  onSaveFocusSession,
  onLogUrgePause,
  onToggleDigitalSunsetKept,
  onTestDigitalSunset,
  onNavigateVoice,
  onNavigateToday,
}) => {
  const today = todayKey();
  const todayLog = useMemo(
    () => getOrCreateDetoxDailyLog(phoneDetox, today),
    [phoneDetox, today]
  );
  const detoxStats = useMemo(() => computeDetoxStats(phoneDetox, today), [phoneDetox, today]);

  // --- Feature 1: Phone-Free Focus Shield + Distraction / App-Leave Detector ---
  const [targetMinutes, setTargetMinutes] = useState<number>(30);
  const [shieldStatus, setShieldStatus] = useState<'idle' | 'running' | 'paused' | 'finished'>(
    'idle'
  );
  const [accumulatedSec, setAccumulatedSec] = useState<number>(0);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [sessionSlips, setSessionSlips] = useState<number>(0);
  const [slipNotice, setSlipNotice] = useState<string | null>(null);

  const hiddenAtRef = useRef<number | null>(null);
  const finishHandledRef = useRef<boolean>(false);

  // --- Feature 2: 60-Second Urge Pause Modal ---
  const [urgeModalOpen, setUrgeModalOpen] = useState<boolean>(false);

  // --- Feature 4: Quick Screen Time Input State ---
  const [draftScreenMinutes, setDraftScreenMinutes] = useState<number>(
    todayLog.screenTimeMinutes ?? 60
  );
  const [draftTopApp, setDraftTopApp] = useState<string>(todayLog.topDistractingApp ?? 'Instagram');

  useEffect(() => {
    if (todayLog.screenTimeMinutes !== null) {
      setDraftScreenMinutes(todayLog.screenTimeMinutes);
    }
    if (todayLog.topDistractingApp) {
      setDraftTopApp(todayLog.topDistractingApp);
    }
  }, [todayLog.screenTimeMinutes, todayLog.topDistractingApp]);

  const elapsedSec = useMemo(() => {
    if (shieldStatus === 'running' && startedAtMs !== null) {
      return accumulatedSec + Math.max(0, (nowMs - startedAtMs) / 1000);
    }
    return accumulatedSec;
  }, [accumulatedSec, nowMs, shieldStatus, startedAtMs]);

  const targetSec = targetMinutes * 60;
  const remainingSec = Math.max(0, Math.ceil(targetSec - elapsedSec));
  const shieldProgressPct = Math.min(100, Math.round((elapsedSec / Math.max(1, targetSec)) * 100));

  useEffect(() => {
    if (shieldStatus !== 'running') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [shieldStatus]);

  // Detect leaving the app while Focus Shield is active (> 1.5s hidden = 1 slip)
  useEffect(() => {
    if (shieldStatus !== 'running') {
      hiddenAtRef.current = null;
      return;
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
      } else if (hiddenAtRef.current !== null) {
        const awayMs = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        setNowMs(Date.now());
        if (awayMs >= 1500) {
          setSessionSlips((prev) => prev + 1);
          setSlipNotice(
            `App se ${Math.round(awayMs / 1000)}s bahar gaye the — 1 slip count hua. Koi baat nahi, phone side rakho aur wapas focus karo!`
          );
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [shieldStatus]);

  // Auto-complete Focus Shield when countdown reaches 0
  useEffect(() => {
    if (shieldStatus !== 'running') return;
    if (elapsedSec >= targetSec && !finishHandledRef.current) {
      finishHandledRef.current = true;
      setShieldStatus('finished');
      setAccumulatedSec(targetSec);
      setStartedAtMs(null);
      audioEngine.playToneOnce('chime', vibrationEnabled);
      onSaveFocusSession({
        dateKey: today,
        targetMinutes,
        actualSeconds: targetSec,
        slips: sessionSlips,
        completedClean: sessionSlips === 0,
      });
    }
  }, [
    elapsedSec,
    onSaveFocusSession,
    sessionSlips,
    shieldStatus,
    targetMinutes,
    targetSec,
    today,
    vibrationEnabled,
  ]);

  const handleStartOrResumeShield = () => {
    audioEngine.unlock();
    if (shieldStatus === 'finished') {
      finishHandledRef.current = false;
      setAccumulatedSec(0);
      setSessionSlips(0);
      setSlipNotice(null);
      setStartedAtMs(Date.now());
      setNowMs(Date.now());
      setShieldStatus('running');
      return;
    }
    if (shieldStatus === 'running') {
      const currentElapsed =
        startedAtMs !== null
          ? accumulatedSec + Math.max(0, (Date.now() - startedAtMs) / 1000)
          : accumulatedSec;
      setAccumulatedSec(currentElapsed);
      setStartedAtMs(null);
      setShieldStatus('paused');
      return;
    }
    finishHandledRef.current = false;
    setSlipNotice(null);
    setStartedAtMs(Date.now());
    setNowMs(Date.now());
    setShieldStatus('running');
  };

  const handleFinishEarlyAndSave = () => {
    const finalSec = Math.round(elapsedSec);
    if (finalSec >= 60) {
      onSaveFocusSession({
        dateKey: today,
        targetMinutes,
        actualSeconds: finalSec,
        slips: sessionSlips,
        completedClean: sessionSlips === 0 && finalSec >= targetSec * 0.8,
      });
    }
    finishHandledRef.current = false;
    setShieldStatus('idle');
    setAccumulatedSec(0);
    setStartedAtMs(null);
    setSessionSlips(0);
    setSlipNotice(null);
  };

  const handleResetShield = () => {
    finishHandledRef.current = false;
    setShieldStatus('idle');
    setAccumulatedSec(0);
    setStartedAtMs(null);
    setSessionSlips(0);
    setSlipNotice(null);
  };

  const isOverBudget =
    todayLog.screenTimeMinutes !== null &&
    todayLog.screenTimeMinutes > phoneDetox.dailyBudgetMinutes;
  const budgetUsagePct =
    todayLog.screenTimeMinutes !== null
      ? Math.min(
          100,
          Math.round(
            (todayLog.screenTimeMinutes / Math.max(15, phoneDetox.dailyBudgetMinutes)) * 100
          )
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* Header + Primary 1-Tap Scroll Breaker Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
            Phone Detox
          </h1>
          <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93]">
            Mindless scrolling roko, phone-free focus banao, aur raat ko time par screen band karo.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            audioEngine.unlock();
            setUrgeModalOpen(true);
          }}
          data-testid="urge-pause-trigger"
          className="w-full sm:w-auto min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Wind className="w-4 h-4 shrink-0" />
          <span>Scroll Rok · 60s Urge Pause</span>
        </button>
      </div>

      {/* Today's 4-Metric Snapshot Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Phone-Free Today</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#1E5B45] dark:text-[#4CA683] leading-tight">
            {formatDurationShort(todayLog.focusMinutes * 60)}
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {todayLog.cleanFocusSessions} clean · {todayLog.distractionSlips} slips
          </p>
        </article>

        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Urges Resisted</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#B45309] dark:text-[#F59E0B] leading-tight">
            {todayLog.urgesResisted}
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {detoxStats.totalUrgesResisted} total beat
          </p>
        </article>

        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Screen Time Today</p>
          <p
            className={`mt-1 font-mono tabular-nums text-2xl font-bold leading-tight ${
              todayLog.screenTimeMinutes === null
                ? 'text-[#1C1917] dark:text-[#F4F1EC]'
                : isOverBudget
                  ? 'text-[#B45309] dark:text-[#F59E0B]'
                  : 'text-[#1E5B45] dark:text-[#4CA683]'
            }`}
          >
            {todayLog.screenTimeMinutes !== null ? `${todayLog.screenTimeMinutes}m` : '—'}
          </p>
          <p className="mt-0.5 font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            Limit: {phoneDetox.dailyBudgetMinutes}m/day
          </p>
        </article>

        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">Sunset Streak</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-tight">
            {detoxStats.sunsetCurrentStreak}{' '}
            <span className="text-xs font-sans font-medium text-[#6B655E] dark:text-[#A39D93]">
              {detoxStats.sunsetCurrentStreak === 1 ? 'night' : 'nights'}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {phoneDetox.digitalSunsetEnabled
              ? `Cutoff ${formatTime12h(phoneDetox.digitalSunsetTimeHHMM)}`
              : 'Cutoff paused'}
          </p>
        </article>
      </div>

      {/* Main Two-Column Detox Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7 cols): Phone-Free Focus Shield + Daily Screen-Time Limit Log */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. PHONE-FREE FOCUS SHIELD */}
          <section
            aria-label="Phone-Free Focus Shield"
            data-testid="phone-free-focus-shield"
            className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                  <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                    Phone-Free Focus Shield
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                  Timer chala kar phone side rakh do — beech mein dusre app par gaye toh slip automatically count hoga.
                </p>
              </div>

              {/* Duration Presets */}
              <div
                role="group"
                aria-label="Focus shield duration"
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320] self-start shrink-0"
              >
                {FOCUS_SHIELD_PRESETS.map((min) => {
                  const active = targetMinutes === min;
                  return (
                    <button
                      key={min}
                      type="button"
                      disabled={shieldStatus === 'running' || shieldStatus === 'paused'}
                      onClick={() => setTargetMinutes(min)}
                      className={`relative min-h-[36px] px-2.5 rounded-lg font-mono tabular-nums text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 ${
                        active
                          ? 'text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="detox-shield-preset-pill"
                          transition={M3_SPRING_SNAPPY}
                          className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-2xs"
                        />
                      )}
                      <span className="relative z-10">{min}m</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Countdown Box */}
            <div
              className={`relative overflow-hidden rounded-2xl border bg-[#FAF8F5] dark:bg-[#121110] p-5 text-center space-y-3 transition-colors ${
                shieldStatus === 'running'
                  ? 'border-[#1E5B45]/45 dark:border-[#4CA683]/50'
                  : 'border-[#E7E3DC] dark:border-[#2E2C28]'
              }`}
            >
              {shieldStatus === 'running' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-2xl bg-[#1E5B45]/[0.05] dark:bg-[#4CA683]/[0.08] m3-shield-pulse"
                />
              )}
              <p className="relative text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                {shieldStatus === 'running'
                  ? 'Shield active — phone side rakho aur app mat chhodo'
                  : shieldStatus === 'paused'
                    ? 'Shield paused'
                    : shieldStatus === 'finished'
                      ? 'Shabaash! Phone-Free session complete hua!'
                      : `Ready for ${targetMinutes}-min phone-free deep focus`}
              </p>

              <p className="relative font-mono tabular-nums text-4xl sm:text-5xl font-extrabold text-[#1C1917] dark:text-[#F4F1EC] tracking-tight">
                {formatClock(remainingSec)}
              </p>

              {/* Progress Bar */}
              <div className="relative h-2 w-full rounded-full bg-[#E7E3DC] dark:bg-[#2E2C28] overflow-hidden max-w-md mx-auto">
                <div
                  className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683] transition-all duration-300"
                  style={{ width: `${shieldProgressPct}%` }}
                />
              </div>

              <div className="relative flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
                <span className="font-mono tabular-nums">
                  Slips this session:{' '}
                  <strong
                    className={
                      sessionSlips > 0
                        ? 'text-[#B45309] dark:text-[#F59E0B]'
                        : 'text-[#1E5B45] dark:text-[#4CA683]'
                    }
                  >
                    {sessionSlips}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {sessionSlips === 0 ? 'Clean streak intact' : 'Stay in Daymark to finish clean'}
                </span>
              </div>
            </div>

            {/* Gentle Welcome-Back Slip Banner */}
            <AnimatePresence>
              {slipNotice && (
                <motion.div
                  key="slip-notice"
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={M3_SPRING_SNAPPY}
                  className="rounded-xl border border-[#B45309]/35 dark:border-[#F59E0B]/40 bg-[#B45309]/8 dark:bg-[#F59E0B]/12 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#1C1917] dark:text-[#F4F1EC]"
                >
                  <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                  <span>{slipNotice}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Shield Action Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleStartOrResumeShield}
                className="flex-1 min-w-[160px] min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
              >
                {shieldStatus === 'running' ? (
                  <>
                    <Pause className="w-4 h-4 shrink-0" />
                    <span>Pause Shield</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>
                      {shieldStatus === 'paused'
                        ? 'Resume Shield'
                        : shieldStatus === 'finished'
                          ? 'Start New Session'
                          : `Start ${targetMinutes}m Focus Shield`}
                    </span>
                  </>
                )}
              </button>

              {(shieldStatus === 'running' || shieldStatus === 'paused') && elapsedSec >= 60 && (
                <button
                  type="button"
                  onClick={handleFinishEarlyAndSave}
                  className="min-h-[48px] px-3.5 rounded-xl border border-[#1E5B45]/40 dark:border-[#4CA683]/45 bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap cursor-pointer"
                >
                  Finish &amp; Save
                </button>
              )}

              {shieldStatus !== 'idle' && (
                <button
                  type="button"
                  onClick={handleResetShield}
                  aria-label="Reset Focus Shield"
                  className="min-h-[48px] min-w-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          </section>

          {/* 4. DAILY SCREEN-TIME BUDGET & 5-SEC LOG */}
          <M3ScrollReveal>
          <section
            aria-label="Daily Screen-Time Limit and Quick Log"
            data-testid="daily-screen-time-card"
            className="m3-card-interactive rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                  <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                    Daily Screen-Time Limit &amp; 5-Sec Log
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                  Apna leisure phone limit set karo aur roz raat 5 second mein screen time log karo — 30-day trend Progress tab mein dikhega.
                </p>
              </div>

              {/* Editable Daily Limit Stepper */}
              <div className="inline-flex items-center gap-1 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-1 self-start shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      dailyBudgetMinutes: Math.max(30, phoneDetox.dailyBudgetMinutes - 15),
                    })
                  }
                  aria-label="Decrease daily screen time limit"
                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono tabular-nums text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap">
                  Limit {phoneDetox.dailyBudgetMinutes}m
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      dailyBudgetMinutes: Math.min(300, phoneDetox.dailyBudgetMinutes + 15),
                    })
                  }
                  aria-label="Increase daily screen time limit"
                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Live Budget Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#6B655E] dark:text-[#A39D93]">Today&apos;s leisure usage</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    todayLog.screenTimeMinutes === null
                      ? 'text-[#6B655E] dark:text-[#A39D93]'
                      : isOverBudget
                        ? 'text-[#B45309] dark:text-[#F59E0B]'
                        : 'text-[#1E5B45] dark:text-[#4CA683]'
                  }`}
                >
                  {todayLog.screenTimeMinutes === null
                    ? 'Not logged yet'
                    : isOverBudget
                      ? `${todayLog.screenTimeMinutes}m · ${todayLog.screenTimeMinutes - phoneDetox.dailyBudgetMinutes}m over limit`
                      : `${todayLog.screenTimeMinutes}m / ${phoneDetox.dailyBudgetMinutes}m · Under limit`}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#F2EFE9] dark:bg-[#252320] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isOverBudget
                      ? 'bg-[#B45309] dark:bg-[#F59E0B]'
                      : 'bg-[#1E5B45] dark:bg-[#4CA683]'
                  }`}
                  style={{ width: `${budgetUsagePct}%` }}
                />
              </div>
            </div>

            {/* Quick Presets + Fine Adjuster */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                {SCREEN_TIME_PRESETS.map((preset) => {
                  const selected = draftScreenMinutes === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDraftScreenMinutes(preset)}
                      className={`min-h-[40px] px-3 rounded-xl border font-mono tabular-nums text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      {preset}m
                    </button>
                  );
                })}

                <div className="inline-flex items-center gap-1 ml-auto rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-0.5">
                  <button
                    type="button"
                    onClick={() => setDraftScreenMinutes((m) => Math.max(0, m - 10))}
                    aria-label="Subtract 10 minutes"
                    className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="min-w-[46px] text-center font-mono tabular-nums text-xs font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                    {draftScreenMinutes}m
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftScreenMinutes((m) => Math.min(720, m + 10))}
                    aria-label="Add 10 minutes"
                    className="min-h-[38px] min-w-[38px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Top Distracting App Selector */}
              <div className="space-y-1.5">
                <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                  Sabse zyada time kis app par gaya?
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DISTRACTING_APP_OPTIONS.map((app) => {
                    const active = draftTopApp === app;
                    return (
                      <button
                        key={app}
                        type="button"
                        onClick={() => setDraftTopApp(app)}
                        className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1C1917] dark:border-[#F4F1EC] bg-[#1C1917] text-[#FAF8F5] dark:bg-[#F4F1EC] dark:text-[#121110]'
                            : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                        }`}
                      >
                        {app}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onLogScreenTime(today, draftScreenMinutes, draftTopApp)}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
              >
                Save Today&apos;s Screen Time ({draftScreenMinutes}m · {draftTopApp})
              </button>
            </div>
          </section>
          </M3ScrollReveal>
        </div>

        {/* RIGHT COLUMN (5 cols): Night Digital Sunset + Recent Activity */}
        <div className="lg:col-span-5 space-y-6">
          {/* 3. NIGHT DIGITAL SUNSET (BEDTIME CUTOFF) */}
          <M3ScrollReveal delay={0.05}>
          <section
            aria-label="Night Digital Sunset"
            data-testid="digital-sunset-card"
            className="m3-card-interactive rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Moon className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
                  <h2 className="text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                    Night Digital Sunset
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                  Raat ko fixed time par reminder — bed par phone scroll band karo.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={phoneDetox.digitalSunsetEnabled}
                onClick={() =>
                  onUpdateSettings({ digitalSunsetEnabled: !phoneDetox.digitalSunsetEnabled })
                }
                className={`min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  phoneDetox.digitalSunsetEnabled
                    ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                {phoneDetox.digitalSunsetEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Bedtime Cutoff Time + Note */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="digital-sunset-time"
                  className="text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5 text-[#6B655E] dark:text-[#A39D93]" />
                  <span>Bedtime cutoff</span>
                </label>
                <input
                  id="digital-sunset-time"
                  type="time"
                  value={phoneDetox.digitalSunsetTimeHHMM}
                  onChange={(e) => {
                    if (e.target.value) {
                      onUpdateSettings({ digitalSunsetTimeHHMM: e.target.value });
                    }
                  }}
                  className="min-h-[42px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] font-mono tabular-nums text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="digital-sunset-note"
                  className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]"
                >
                  Wind-down reminder note
                </label>
                <input
                  id="digital-sunset-note"
                  type="text"
                  maxLength={140}
                  value={phoneDetox.digitalSunsetMessage}
                  onChange={(e) => onUpdateSettings({ digitalSunsetMessage: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs text-[#1C1917] dark:text-[#F4F1EC]"
                />
              </div>

              <button
                type="button"
                onClick={onTestDigitalSunset}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5 text-[#B45309] dark:text-[#F59E0B]" />
                <span>Test Sunset Reminder</span>
              </button>
            </div>

            {/* 1-Tap Phone-Free Night Check-In */}
            <div className="pt-3 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
              <button
                type="button"
                role="checkbox"
                aria-checked={todayLog.digitalSunsetKept}
                onClick={() => onToggleDigitalSunsetKept(today)}
                className={`w-full min-h-[54px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-3 transition-colors cursor-pointer ${
                  todayLog.digitalSunsetKept
                    ? 'border-[#1E5B45]/40 dark:border-[#4CA683]/45 bg-[#1E5B45]/8 dark:bg-[#4CA683]/12'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                    todayLog.digitalSunsetKept
                      ? 'border-[#1E5B45] bg-[#1E5B45] dark:border-[#4CA683] dark:bg-[#4CA683] text-white dark:text-[#0E1A15]'
                      : 'border-[#C8C1B6] dark:border-[#4A4640] bg-[#FFFFFF] dark:bg-[#1C1B19]'
                  }`}
                >
                  {todayLog.digitalSunsetKept && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                    Phone-Free Night Check-in
                  </span>
                  <span className="block text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                    {todayLog.digitalSunsetKept
                      ? 'Marked done — counts toward 7-Night Digital Sunset badge'
                      : `Tap after putting phone away by ${formatTime12h(phoneDetox.digitalSunsetTimeHHMM)}`}
                  </span>
                </span>
              </button>
            </div>
          </section>
          </M3ScrollReveal>

          {/* Recent Urges Resisted & Clean Sessions */}
          <M3ScrollReveal delay={0.08}>
          <section className="m3-card-interactive rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                Recent Wins
              </h2>
              <span className="font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93]">
                {detoxStats.totalCleanSessions} clean sessions
              </span>
            </div>

            {phoneDetox.recentUrgePauses.length === 0 &&
            phoneDetox.recentFocusSessions.length === 0 ? (
              <p className="text-xs text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
                Abhi koi session logged nahi hai. Upar se <strong>60s Urge Pause</strong> ya{' '}
                <strong>Focus Shield</strong> try karo — har chhota win yahan record hoga.
              </p>
            ) : (
              <ul className="divide-y divide-[#E7E3DC] dark:divide-[#2E2C28]">
                {phoneDetox.recentUrgePauses.slice(0, 4).map((u) => (
                  <li key={u.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate">
                        Urge beat · {u.trigger}
                      </p>
                      <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93] truncate">
                        Next step: {u.redirectAction}
                      </p>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                  </li>
                ))}
                {phoneDetox.recentFocusSessions.slice(0, 3).map((s) => (
                  <li key={s.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate">
                        Phone-Free Focus · {formatDurationShort(s.actualSeconds)}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                        {s.completedClean ? 'Clean (0 slips)' : `${s.slips} ${s.slips === 1 ? 'slip' : 'slips'}`}
                      </p>
                    </div>
                    <ShieldCheck
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        s.completedClean
                          ? 'text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#B45309] dark:text-[#F59E0B]'
                      }`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
          </M3ScrollReveal>
        </div>
      </div>

      {/* 60-Second Urge Pause Modal */}
      <AnimatePresence>
        {urgeModalOpen && (
          <UrgePauseModal
            key="urge-pause-modal"
            onComplete={(trigger, redirectAction) => {
              onLogUrgePause({ dateKey: today, trigger, redirectAction });
              setUrgeModalOpen(false);
            }}
            onRedirectVoice={(trigger) => {
              onLogUrgePause({ dateKey: today, trigger, redirectAction: 'Voice Warm-up' });
              setUrgeModalOpen(false);
              onNavigateVoice();
            }}
            onRedirectToday={(trigger) => {
              onLogUrgePause({ dateKey: today, trigger, redirectAction: "Today's Goals" });
              setUrgeModalOpen(false);
              onNavigateToday();
            }}
            onClose={() => setUrgeModalOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
