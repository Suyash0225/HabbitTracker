import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronLeft, ChevronRight, Clock, Dumbbell, Flame } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DailyLog, Goal, PhoneDetoxState, VoiceMasteryState } from '../types';
import { computeCurrentStreak, computePeriodAnalytics, DayChartPoint } from '../utils/analytics';
import {
  addDays,
  formatDurationShort,
  formatMonthLabel,
  formatReadableDate,
  formatWeekRange,
  getMonthDates,
  getStartOfWeekMonday,
  getWeekDates,
  parseDateKey,
  pluralizeUnit,
  todayKey,
  WEEKDAY_SHORT,
} from '../utils/date';
import { M3_SPRING_GENTLE, M3_SPRING_SNAPPY, M3ScrollReveal } from '../utils/motion';
import { DetoxTrend30DayCard } from './DetoxTrend30DayCard';
import { MilestoneBadgesCard } from './MilestoneBadgesCard';
import { VoiceConsistency30DayCard } from './VoiceConsistency30DayCard';

interface ProgressScreenProps {
  goals: Goal[];
  logs: Record<string, DailyLog>;
  voiceMastery?: VoiceMasteryState;
  phoneDetox?: PhoneDetoxState;
  isDark?: boolean;
  onOpenVoiceScreen?: () => void;
  onOpenDetoxScreen?: () => void;
}

export const ProgressScreen: React.FC<ProgressScreenProps> = ({
  goals,
  logs,
  voiceMastery,
  phoneDetox,
  isDark = false,
  onOpenVoiceScreen,
  onOpenDetoxScreen,
}) => {
  const today = todayKey();
  const todayDate = parseDateKey(today);

  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [weekStart, setWeekStart] = useState<string>(() => getStartOfWeekMonday(today));
  const [monthCursor, setMonthCursor] = useState<{ year: number; month: number }>({
    year: todayDate.getFullYear(),
    month: todayDate.getMonth(),
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const dateKeys = useMemo(() => {
    if (viewMode === 'week') {
      return getWeekDates(weekStart);
    }
    return getMonthDates(monthCursor.year, monthCursor.month);
  }, [monthCursor.month, monthCursor.year, viewMode, weekStart]);

  const currentWeekStart = useMemo(() => getStartOfWeekMonday(today), [today]);
  const isCurrentSelectedWeek = weekStart >= currentWeekStart;
  const selectedWeekDates = useMemo(() => getWeekDates(weekStart), [weekStart]);
  const selectedWeekAnalytics = useMemo(
    () => computePeriodAnalytics(goals, logs, selectedWeekDates, today),
    [goals, logs, selectedWeekDates, today]
  );

  const analytics = useMemo(
    () => computePeriodAnalytics(goals, logs, dateKeys, today),
    [goals, logs, dateKeys, today]
  );

  const streak = useMemo(() => computeCurrentStreak(goals, logs, today), [goals, logs, today]);
  const selectedWeekStreak = useMemo(() => {
    if (isCurrentSelectedWeek) return streak;
    const weekEnd = addDays(weekStart, 6);
    return computeCurrentStreak(goals, logs, weekEnd < today ? weekEnd : today);
  }, [goals, isCurrentSelectedWeek, logs, streak, today, weekStart]);

  const periodLabel =
    viewMode === 'week'
      ? formatWeekRange(weekStart)
      : formatMonthLabel(monthCursor.year, monthCursor.month);

  const isCurrentPeriod =
    viewMode === 'week'
      ? weekStart >= currentWeekStart
      : monthCursor.year > todayDate.getFullYear() ||
        (monthCursor.year === todayDate.getFullYear() &&
          monthCursor.month >= todayDate.getMonth());

  const handlePrevPeriod = () => {
    setSelectedDayKey(null);
    if (viewMode === 'week') {
      setWeekStart((prev) => addDays(prev, -7));
    } else {
      setMonthCursor((prev) =>
        prev.month === 0
          ? { year: prev.year - 1, month: 11 }
          : { year: prev.year, month: prev.month - 1 }
      );
    }
  };

  const handleNextPeriod = () => {
    if (isCurrentPeriod) return;
    setSelectedDayKey(null);
    if (viewMode === 'week') {
      setWeekStart((prev) => addDays(prev, 7));
    } else {
      setMonthCursor((prev) =>
        prev.month === 11
          ? { year: prev.year + 1, month: 0 }
          : { year: prev.year, month: prev.month + 1 }
      );
    }
  };

  const selectedPoint: DayChartPoint | undefined = analytics.dailyPoints.find(
    (p) => p.dateKey === selectedDayKey
  );

  return (
    <div className="space-y-6">
      {/* Header + Week / Month Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
            Progress
          </h1>
          <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93]">
            Consistency excludes future dates, rest days, and tasks paused before due.
          </p>
        </div>

        <div className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320] self-start">
          <button
            type="button"
            onClick={() => {
              setViewMode('week');
              setSelectedDayKey(null);
            }}
            className={`relative min-h-[48px] px-4 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              viewMode === 'week'
                ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                : 'text-[#6B655E] dark:text-[#A39D93]'
            }`}
          >
            {viewMode === 'week' && (
              <motion.span
                layoutId="progress-view-pill"
                transition={M3_SPRING_SNAPPY}
                className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
              />
            )}
            <span className="relative z-10">Week</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('month');
              setSelectedDayKey(null);
            }}
            className={`relative min-h-[48px] px-4 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              viewMode === 'month'
                ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                : 'text-[#6B655E] dark:text-[#A39D93]'
            }`}
          >
            {viewMode === 'month' && (
              <motion.span
                layoutId="progress-view-pill"
                transition={M3_SPRING_SNAPPY}
                className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
              />
            )}
            <span className="relative z-10">Month</span>
          </button>
        </div>
      </div>

      {/* Period Navigator */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-2 py-1.5">
        <button
          type="button"
          onClick={handlePrevPeriod}
          className="min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] shrink-0 cursor-pointer"
          aria-label={`Previous ${viewMode}`}
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={periodLabel}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.14 }}
            className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] tabular-nums text-center truncate"
          >
            {periodLabel}
          </motion.span>
        </AnimatePresence>
        <button
          type="button"
          onClick={handleNextPeriod}
          disabled={isCurrentPeriod}
          className="min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 disabled:cursor-not-allowed shrink-0 cursor-pointer"
          aria-label={`Next ${viewMode}`}
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Selected Week Summary Cards */}
      <section aria-label="Selected week summary" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-0.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B655E] dark:text-[#A39D93]">
            {isCurrentSelectedWeek ? 'This week summary' : 'Selected week summary'}
          </h2>
          <span className="text-xs font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
            {formatWeekRange(weekStart)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          {/* Card 1: Consistency Score */}
          <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 flex items-center justify-between gap-3 sm:flex-col sm:items-start sm:justify-between min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <span className="truncate">Consistency Score</span>
              </div>
              <p className="mt-1 sm:hidden text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {selectedWeekAnalytics.consistencyPct === null
                  ? 'No tasks due yet'
                  : `${selectedWeekAnalytics.ratingOutOf10!.toFixed(1)}/10 · ${selectedWeekAnalytics.completedTotal}/${selectedWeekAnalytics.dueTotal} tasks`}
              </p>
            </div>
            <div className="text-right sm:text-left shrink-0 sm:w-full">
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#1E5B45] dark:text-[#4CA683] leading-none">
                {selectedWeekAnalytics.consistencyPct === null
                  ? '—'
                  : `${Math.round(selectedWeekAnalytics.consistencyPct)}%`}
              </p>
              <p className="hidden sm:block mt-2 text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {selectedWeekAnalytics.consistencyPct === null
                  ? 'No tasks due yet'
                  : `${selectedWeekAnalytics.ratingOutOf10!.toFixed(1)}/10 · ${selectedWeekAnalytics.completedTotal}/${selectedWeekAnalytics.dueTotal} tasks`}
              </p>
            </div>
          </article>

          {/* Card 2: Total Time Focused */}
          <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 flex items-center justify-between gap-3 sm:flex-col sm:items-start sm:justify-between min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                <Clock className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <span className="truncate">Total Time Focused</span>
              </div>
              <p className="mt-1 sm:hidden text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {selectedWeekAnalytics.studySeconds > 0 || selectedWeekAnalytics.exerciseSeconds > 0
                  ? `Study ${formatDurationShort(selectedWeekAnalytics.studySeconds)} · Exercise ${formatDurationShort(selectedWeekAnalytics.exerciseSeconds)}`
                  : isCurrentSelectedWeek
                    ? 'Logged focus this week'
                    : 'Logged focus that week'}
              </p>
            </div>
            <div className="text-right sm:text-left shrink-0 sm:w-full">
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-none">
                {formatDurationShort(selectedWeekAnalytics.totalFocusedSeconds)}
              </p>
              <p className="hidden sm:block mt-2 text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {selectedWeekAnalytics.studySeconds > 0 || selectedWeekAnalytics.exerciseSeconds > 0
                  ? `Study ${formatDurationShort(selectedWeekAnalytics.studySeconds)} · Exercise ${formatDurationShort(selectedWeekAnalytics.exerciseSeconds)}`
                  : isCurrentSelectedWeek
                    ? 'Logged focus this week'
                    : 'Logged focus that week'}
              </p>
            </div>
          </article>

          {/* Card 3: Current Streak */}
          <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 flex items-center justify-between gap-3 sm:flex-col sm:items-start sm:justify-between min-w-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                <Flame className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
                <span className="truncate">Current Streak</span>
              </div>
              <p className="mt-1 sm:hidden text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {isCurrentSelectedWeek ? 'Consecutive scheduled days' : 'Streak at end of week'}
              </p>
            </div>
            <div className="text-right sm:text-left shrink-0 sm:w-full">
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-none inline-flex items-baseline gap-1.5">
                <span>{selectedWeekStreak}</span>
                <span className="text-sm font-sans font-medium text-[#6B655E] dark:text-[#A39D93]">
                  {selectedWeekStreak === 1 ? 'day' : 'days'}
                </span>
              </p>
              <p className="hidden sm:block mt-2 text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {isCurrentSelectedWeek ? 'Consecutive scheduled days' : 'Streak at end of week'}
              </p>
            </div>
          </article>
        </div>
      </section>

      {/* Two-Column Analytics Grid on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Rating Hero + Chart */}
        <div className="lg:col-span-7 space-y-6">
          {/* Score & Streak Summary */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-6">
            {analytics.consistencyPct === null ? (
              <div className="py-4">
                <p className="text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                  No tasks due yet
                </p>
                <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93]">
                  There are no active scheduled tasks due in this {viewMode} so far.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 sm:gap-6">
                <div className="min-w-0">
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">Consistency</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl sm:text-4xl font-bold text-[#1E5B45] dark:text-[#4CA683]">
                    {Math.round(analytics.consistencyPct)}%
                  </p>
                  <p className="mt-1 text-xs font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                    {analytics.completedTotal} / {analytics.dueTotal} tasks
                  </p>
                </div>

                <div className="min-w-0">
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">Rating</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl sm:text-4xl font-bold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap">
                    {analytics.ratingOutOf10!.toFixed(1)}
                    <span className="text-base sm:text-lg font-medium text-[#6B655E] dark:text-[#A39D93]">
                      {' '}
                      / 10
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
                    {viewMode === 'week' ? 'Weekly score' : 'Monthly score'}
                  </p>
                </div>

                <div className="col-span-2 sm:col-span-1 pt-4 sm:pt-0 border-t sm:border-t-0 sm:border-l border-[#E7E3DC] dark:border-[#2E2C28] sm:pl-6 min-w-0">
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">Current streak</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl sm:text-4xl font-bold text-[#1C1917] dark:text-[#F4F1EC] flex items-baseline gap-1.5">
                    <span>{streak}</span>
                    <span className="text-sm font-sans font-medium text-[#6B655E] dark:text-[#A39D93]">
                      {streak === 1 ? 'day' : 'days'}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-[#6B655E] dark:text-[#A39D93] flex items-center gap-1">
                    <Flame className="w-3.5 h-3.5 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
                    <span>Skips rest days</span>
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Daily Progress Bar Chart */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                  Daily progress
                </h2>
                <p className="text-xs text-[#6B655E] dark:text-[#A39D93] mt-0.5">
                  {selectedPoint
                    ? `${formatReadableDate(selectedPoint.dateKey)}: ${
                        selectedPoint.isFuture
                          ? 'Future date (excluded)'
                          : selectedPoint.isRestDay
                            ? 'Rest day (excluded)'
                            : `${selectedPoint.completed}/${selectedPoint.due} completed (${Math.round(selectedPoint.ratio * 100)}%)`
                      }`
                    : 'Tap any bar to inspect a specific day'}
                </p>
              </div>
            </div>

            <div
              className={`h-44 flex items-end pt-4 ${
                viewMode === 'month' ? 'gap-[2px] sm:gap-1' : 'gap-1.5 sm:gap-2'
              }`}
            >
              {analytics.dailyPoints.map((pt, barIdx) => {
                const dt = parseDateKey(pt.dateKey);
                const isSelected = selectedDayKey === pt.dateKey;
                const barHeightPct = pt.isFuture
                  ? 8
                  : pt.isRestDay
                    ? 10
                    : Math.max(12, Math.round(pt.ratio * 100));

                const barColor = pt.isFuture
                  ? 'bg-[#F2EFE9] dark:bg-[#252320] opacity-50'
                  : pt.isRestDay
                    ? 'bg-[#E7E3DC] dark:bg-[#2E2C28]'
                    : pt.ratio >= 1
                      ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                      : pt.ratio > 0
                        ? 'bg-[#1E5B45]/55 dark:bg-[#4CA683]/55'
                        : 'bg-[#E7E3DC] dark:bg-[#2E2C28]';

                return (
                  <button
                    key={pt.dateKey}
                    type="button"
                    onClick={() =>
                      setSelectedDayKey((prev) => (prev === pt.dateKey ? null : pt.dateKey))
                    }
                    className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer focus:outline-none"
                    aria-label={`${pt.dateKey}: ${pt.completed} of ${pt.due} completed`}
                  >
                    <div className="w-full flex-1 flex items-end justify-center">
                      <motion.div
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{
                          ...M3_SPRING_GENTLE,
                          delay: Math.min(barIdx * 0.015, 0.2),
                        }}
                        className={`w-full max-w-[32px] origin-bottom rounded-t-md ${barColor} ${
                          isSelected ? 'ring-2 ring-[#1C1917] dark:ring-[#F4F1EC] ring-offset-1 ring-offset-white dark:ring-offset-[#1C1B19]' : ''
                        }`}
                        style={{ height: `${barHeightPct}%` }}
                      />
                    </div>
                    <span
                      className={`font-mono tabular-nums text-[10px] leading-none ${
                        pt.dateKey === today
                          ? 'font-bold text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      {viewMode === 'week'
                        ? WEEKDAY_SHORT[dt.getDay()].slice(0, 2)
                        : dt.getDate() === 1 || dt.getDate() % 5 === 0
                          ? dt.getDate()
                          : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Weekly Review: Recurring Missed-Task Reasons */}
          {viewMode === 'week' && (
            <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                    Weekly missed-task reasons
                  </h2>
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93] mt-0.5">
                    Recurring blockers noted this week (informational only; rating unchanged)
                  </p>
                </div>
                {analytics.missedReasons.length > 0 && (
                  <span className="font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93] shrink-0">
                    {analytics.missedReasons.reduce((sum, r) => sum + r.count, 0)} logged
                  </span>
                )}
              </div>

              {analytics.missedReasons.length === 0 ? (
                <p className="mt-3 text-xs text-[#6B655E] dark:text-[#A39D93]">
                  No missed-task reasons recorded this week. Tap any incomplete task on Today to add an optional note.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[#E7E3DC] dark:divide-[#2E2C28]">
                  {analytics.missedReasons.map((item) => (
                    <li
                      key={item.reason}
                      className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC]">
                          {item.reason}
                          {item.count >= 2 && (
                            <span className="ml-2 text-xs font-normal text-[#B45309] dark:text-[#F59E0B]">
                              · Recurring
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                          {item.goals.join(', ')}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] shrink-0">
                        {item.count}×
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        {/* Right Column: Study & Exercise Totals, Study Topics, Goal Breakdown */}
        <div className="lg:col-span-5 space-y-6">
          {/* Study & Exercise Time Cards */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3.5 sm:p-4 min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                <BookOpen className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <span className="truncate">Study time</span>
              </div>
              <p className="mt-2 font-mono tabular-nums text-xl sm:text-2xl font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                {formatDurationShort(analytics.studySeconds)}
              </p>
              <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                This {viewMode}
              </p>
            </div>

            <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3.5 sm:p-4 min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                <Dumbbell className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <span className="truncate">Exercise time</span>
              </div>
              <p className="mt-2 font-mono tabular-nums text-xl sm:text-2xl font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                {formatDurationShort(analytics.exerciseSeconds)}
              </p>
              <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                This {viewMode}
              </p>
            </div>
          </div>

          {/* Completed Study Topics */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                Completed study topics
              </h2>
              <span className="font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93]">
                {analytics.totalCompletedTopicsAllTime} / {analytics.totalTopicsAllTime} overall
              </span>
            </div>

            {analytics.completedTopicsInPeriod.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                No study topics marked completed in this {viewMode} yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[#E7E3DC] dark:divide-[#2E2C28]">
                {analytics.completedTopicsInPeriod.map((item, idx) => (
                  <li
                    key={`${item.goalName}-${item.topicTitle}-${idx}`}
                    className="py-2 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#1C1917] dark:text-[#F4F1EC] truncate">
                        {item.topicTitle}
                      </p>
                      <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                        {item.subject}
                      </p>
                    </div>
                    {item.completedDate && (
                      <span className="font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93] shrink-0">
                        {item.completedDate}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Breakdown by Goal */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5">
            <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] mb-3">
              Breakdown by goal
            </h2>

            {analytics.goalBreakdown.length === 0 ? (
              <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                No goals due in this {viewMode}.
              </p>
            ) : (
              <div className="divide-y divide-[#E7E3DC] dark:divide-[#2E2C28]">
                {analytics.goalBreakdown.map((item) => (
                  <div key={item.goal.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] truncate">
                          {item.goal.name}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                          <span className="font-mono tabular-nums">
                            {item.completedCount}/{item.dueCount}
                          </span>{' '}
                          due
                          {item.goal.targetType === 'duration' && item.totalDurationSeconds > 0 && (
                            <>
                              {' · '}
                              <span className="font-mono tabular-nums">
                                {formatDurationShort(item.totalDurationSeconds)}
                              </span>{' '}
                              total
                            </>
                          )}
                          {item.goal.targetType === 'count' && item.totalCount > 0 && (
                            <>
                              {' · '}
                              <span className="font-mono tabular-nums">
                                {item.totalCount}{' '}
                                {pluralizeUnit(item.goal.unitLabel, item.totalCount)}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] shrink-0">
                        {item.consistencyPct === null
                          ? '—'
                          : `${Math.round(item.consistencyPct)}%`}
                      </span>
                    </div>
                    {item.consistencyPct !== null && (
                      <div className="mt-2 h-1.5 w-full rounded-full bg-[#F2EFE9] dark:bg-[#252320] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683]"
                          style={{ width: `${Math.round(item.consistencyPct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Voice Consistency (Last 30 Days — Recharts Visualization) */}
      {voiceMastery && (
        <M3ScrollReveal>
          <VoiceConsistency30DayCard
            voiceMastery={voiceMastery}
            logs={logs}
            isDark={isDark}
            onOpenVoiceScreen={onOpenVoiceScreen}
          />
        </M3ScrollReveal>
      )}

      {/* Screen Time & Phone Detox (Last 30 Days — Recharts Visualization) */}
      {phoneDetox && (
        <M3ScrollReveal delay={0.04}>
          <DetoxTrend30DayCard
            phoneDetox={phoneDetox}
            isDark={isDark}
            onOpenDetoxScreen={onOpenDetoxScreen}
          />
        </M3ScrollReveal>
      )}

      {/* Milestone Badges (Unlockable Streak Rewards for Habits, Voice & Phone Detox) */}
      <M3ScrollReveal delay={0.06}>
        <MilestoneBadgesCard
          goals={goals}
          logs={logs}
          voiceMastery={voiceMastery}
          phoneDetox={phoneDetox}
          onOpenVoiceScreen={onOpenVoiceScreen}
          onOpenDetoxScreen={onOpenDetoxScreen}
        />
      </M3ScrollReveal>
    </div>
  );
};
