import React, { useMemo, useState } from 'react';
import { BarChart3, Check, ChevronLeft, ChevronRight, Minus } from 'lucide-react';
import { VoiceDailyChecklist } from '../types';
import {
  addDays,
  formatReadableDate,
  formatWeekRange,
  getStartOfWeekMonday,
  getWeekDates,
  parseDateKey,
  todayKey,
  WEEKDAY_SHORT,
} from '../utils/date';
import {
  buildVoice90DayTimeline,
  computeVoiceWeeklySummary,
  VoiceWeeklyDayPoint,
} from '../utils/voiceMastery';

interface VoiceConsistencyChartProps {
  dailyChecks: Record<string, VoiceDailyChecklist>;
  selectedDate: string;
}

export const VoiceConsistencyChart: React.FC<VoiceConsistencyChartProps> = ({
  dailyChecks,
  selectedDate,
}) => {
  const today = todayKey();
  const currentWeekStart = useMemo(() => getStartOfWeekMonday(today), [today]);

  const [weekStart, setWeekStart] = useState<string>(() =>
    getStartOfWeekMonday(selectedDate <= today ? selectedDate : today)
  );
  const [inspectedDateKey, setInspectedDateKey] = useState<string | null>(null);
  const [inspected90DateKey, setInspected90DateKey] = useState<string | null>(null);

  const weekDates = useMemo(() => getWeekDates(weekStart), [weekStart]);
  const weekly = useMemo(
    () => computeVoiceWeeklySummary(dailyChecks, weekDates, today),
    [dailyChecks, weekDates, today]
  );

  const timeline90 = useMemo(
    () => buildVoice90DayTimeline(dailyChecks, today),
    [dailyChecks, today]
  );

  const isCurrentWeek = weekStart >= currentWeekStart;

  const inspectedDay: VoiceWeeklyDayPoint | undefined = weekly.days.find(
    (d) => d.dateKey === inspectedDateKey
  );

  const inspected90Cell = inspected90DateKey
    ? timeline90.find((c) => c.dateKey === inspected90DateKey)
    : null;

  return (
    <section
      aria-label="Weekly voice consistency chart"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Week Navigator */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h2 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              Weekly Consistency Chart
            </h2>
            {weekly.consistencyPct !== null && (
              <span className="font-mono tabular-nums text-xs font-bold px-2 py-0.5 rounded-lg bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]">
                {weekly.consistencyPct}%
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
            Vocal warm-ups, speaking drills, and loud reading tracked day by day
          </p>
        </div>

        {/* Week Range Switcher */}
        <div className="inline-flex items-center justify-between sm:justify-end gap-1 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setInspectedDateKey(null);
              setWeekStart((prev) => addDays(prev, -7));
            }}
            aria-label="Previous week"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 font-mono tabular-nums text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap">
            {formatWeekRange(weekStart)}
          </span>
          <button
            type="button"
            onClick={() => {
              if (isCurrentWeek) return;
              setInspectedDateKey(null);
              setWeekStart((prev) => addDays(prev, 7));
            }}
            disabled={isCurrentWeek}
            aria-label="Next week"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Drill Breakdown Mini Summary Row */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-[#FAF8F5] dark:bg-[#121110] border border-[#E7E3DC] dark:border-[#2E2C28] px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#1E5B45] dark:bg-[#4CA683] shrink-0" />
            <span className="text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93] truncate">
              Warm-up
            </span>
          </div>
          <p className="mt-1 font-mono tabular-nums text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
            {weekly.warmupDoneDays}/{Math.max(1, weekly.elapsedDays)}d
          </p>
        </div>

        <div className="rounded-xl bg-[#FAF8F5] dark:bg-[#121110] border border-[#E7E3DC] dark:border-[#2E2C28] px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#B45309] dark:bg-[#F59E0B] shrink-0" />
            <span className="text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93] truncate">
              Speaking
            </span>
          </div>
          <p className="mt-1 font-mono tabular-nums text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
            {weekly.speakingDoneDays}/{Math.max(1, weekly.elapsedDays)}d
          </p>
        </div>

        <div className="rounded-xl bg-[#FAF8F5] dark:bg-[#121110] border border-[#E7E3DC] dark:border-[#2E2C28] px-2.5 py-2">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E] dark:bg-[#2DD4BF] shrink-0" />
            <span className="text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93] truncate">
              Reading
            </span>
          </div>
          <p className="mt-1 font-mono tabular-nums text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
            {weekly.readingDoneDays}/{Math.max(1, weekly.elapsedDays)}d
          </p>
        </div>
      </div>

      {/* Stacked 7-Day Bar Chart (Warm-up + Speaking + Reading segments) */}
      <div>
        <div
          className="grid grid-cols-7 gap-2 sm:gap-3 pt-2"
          role="list"
          aria-label="Daily vocal and speaking drills for selected week"
        >
          {weekly.days.map((day) => {
            const dt = parseDateKey(day.dateKey);
            const weekdayLabel = WEEKDAY_SHORT[dt.getDay()];
            const isSelected = inspectedDateKey === day.dateKey;

            return (
              <button
                key={day.dateKey}
                type="button"
                role="listitem"
                onClick={() =>
                  setInspectedDateKey((prev) => (prev === day.dateKey ? null : day.dateKey))
                }
                aria-label={`${formatReadableDate(day.dateKey)}: ${
                  day.isFuture ? 'Upcoming day' : `${day.completedCount} of 3 drills completed`
                }`}
                className={`group flex flex-col items-center gap-1.5 rounded-xl py-1.5 px-0.5 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#F2EFE9] dark:bg-[#252320] ring-1 ring-[#1E5B45] dark:ring-[#4CA683]'
                    : 'hover:bg-[#FAF8F5] dark:hover:bg-[#252320]/60'
                }`}
              >
                {/* Count badge above bar */}
                <span
                  className={`font-mono tabular-nums text-[10px] font-semibold ${
                    day.isFuture
                      ? 'text-[#6B655E]/40 dark:text-[#A39D93]/40'
                      : day.completedCount === 3
                        ? 'text-[#1E5B45] dark:text-[#4CA683]'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  {day.isFuture ? '·' : `${day.completedCount}/3`}
                </span>

                {/* 3 Stacked Drill Segments (Top=Reading, Middle=Speaking, Bottom=Warm-up) */}
                <div className="w-full max-w-[36px] h-28 flex flex-col justify-end gap-1 px-0.5">
                  <div
                    className={`w-full h-8 rounded-t-md rounded-b-xs transition-all duration-200 ${
                      day.isFuture
                        ? 'border border-dashed border-[#E7E3DC] dark:border-[#2E2C28] bg-transparent'
                        : day.reading
                          ? 'bg-[#0F766E] dark:bg-[#2DD4BF]'
                          : 'bg-[#F2EFE9] dark:bg-[#252320]'
                    }`}
                    title="Loud Reading"
                  />
                  <div
                    className={`w-full h-8 rounded-xs transition-all duration-200 ${
                      day.isFuture
                        ? 'border border-dashed border-[#E7E3DC] dark:border-[#2E2C28] bg-transparent'
                        : day.speaking
                          ? 'bg-[#B45309] dark:bg-[#F59E0B]'
                          : 'bg-[#F2EFE9] dark:bg-[#252320]'
                    }`}
                    title="Audio Speaking Practice"
                  />
                  <div
                    className={`w-full h-8 rounded-b-md rounded-t-xs transition-all duration-200 ${
                      day.isFuture
                        ? 'border border-dashed border-[#E7E3DC] dark:border-[#2E2C28] bg-transparent'
                        : day.warmup
                          ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                          : 'bg-[#F2EFE9] dark:bg-[#252320]'
                    }`}
                    title="Vocal Warm-up"
                  />
                </div>

                {/* Weekday + Day Number */}
                <div className="text-center leading-tight">
                  <span
                    className={`block text-[11px] font-medium ${
                      day.isToday
                        ? 'text-[#1E5B45] dark:text-[#4CA683] font-bold'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    {weekdayLabel}
                  </span>
                  <span className="block font-mono tabular-nums text-[10px] text-[#6B655E] dark:text-[#A39D93]">
                    {dt.getDate()}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Day Drill Inspector */}
        <div className="mt-3 rounded-xl bg-[#FAF8F5] dark:bg-[#121110] border border-[#E7E3DC] dark:border-[#2E2C28] px-3 py-2.5 text-xs">
          {inspectedDay ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                {formatReadableDate(inspectedDay.dateKey)}
              </span>
              {inspectedDay.isFuture ? (
                <span className="text-[#6B655E] dark:text-[#A39D93]">
                  Upcoming day (excluded from score)
                </span>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  {(
                    [
                      { label: 'Warm-up', done: inspectedDay.warmup },
                      { label: 'Speaking', done: inspectedDay.speaking },
                      { label: 'Reading', done: inspectedDay.reading },
                    ] as const
                  ).map((item) => (
                    <span
                      key={item.label}
                      className={`inline-flex items-center gap-1 font-medium ${
                        item.done
                          ? 'text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      {item.done ? (
                        <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      ) : (
                        <Minus className="w-3 h-3 opacity-60" />
                      )}
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[#6B655E] dark:text-[#A39D93]">
              Tap any day bar above to inspect completed warm-ups, speaking drills, and reading.
            </p>
          )}
        </div>
      </div>

      {/* 90-Day Visual Progress Map */}
      <div className="pt-3 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            90-Day Consistency Map
          </span>
          <div className="flex items-center gap-2 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#F2EFE9] dark:bg-[#252320] border border-[#E7E3DC] dark:border-[#2E2C28]" />
              0
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#1E5B45]/35 dark:bg-[#4CA683]/40" />
              1–2
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-[3px] bg-[#1E5B45] dark:bg-[#4CA683]" />
              3/3
            </span>
          </div>
        </div>

        <div
          className="grid grid-cols-15 sm:grid-cols-18 gap-1"
          role="grid"
          aria-label="90-day voice mastery consistency grid"
        >
          {timeline90.map((cell) => {
            const colorClass =
              cell.completedCount === 3
                ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                : cell.completedCount > 0
                  ? 'bg-[#1E5B45]/35 dark:bg-[#4CA683]/40'
                  : 'bg-[#F2EFE9] dark:bg-[#252320]';

            return (
              <button
                key={cell.dateKey}
                type="button"
                onClick={() =>
                  setInspected90DateKey((prev) => (prev === cell.dateKey ? null : cell.dateKey))
                }
                title={`${formatReadableDate(cell.dateKey)}: ${cell.completedCount}/3 drills`}
                aria-label={`${formatReadableDate(cell.dateKey)}: ${cell.completedCount} of 3 drills`}
                className={`aspect-square w-full rounded-[3px] transition-transform hover:scale-110 cursor-pointer ${colorClass} ${
                  cell.isToday
                    ? 'ring-1.5 ring-[#B45309] dark:ring-[#F59E0B] ring-offset-1 ring-offset-[#FFFFFF] dark:ring-offset-[#1C1B19]'
                    : ''
                }`}
              />
            );
          })}
        </div>

        {inspected90Cell && (
          <p className="text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
            {formatReadableDate(inspected90Cell.dateKey)} ·{' '}
            <strong className="text-[#1C1917] dark:text-[#F4F1EC]">
              {inspected90Cell.completedCount}/3 drills completed
            </strong>
          </p>
        )}
      </div>
    </section>
  );
};
