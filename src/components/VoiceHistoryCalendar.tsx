import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Mic,
  Minus,
  Sparkles,
} from 'lucide-react';
import { RealSpeakingSession, VoiceCoachFeedback, VoiceDailyChecklist } from '../types';
import {
  formatMonthLabel,
  formatReadableDate,
  getMonthDates,
  parseDateKey,
  todayKey,
} from '../utils/date';
import { countVoiceChecks } from '../utils/voiceMastery';

interface VoiceHistoryCalendarProps {
  dailyChecks: Record<string, VoiceDailyChecklist>;
  feedbackHistory: Record<string, VoiceCoachFeedback>;
  realSpeakingSessions?: RealSpeakingSession[];
  selectedDate: string;
  onSelectDate?: (dateKey: string) => void;
}

const MONDAY_FIRST_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const VoiceHistoryCalendar: React.FC<VoiceHistoryCalendarProps> = ({
  dailyChecks,
  feedbackHistory,
  realSpeakingSessions = [],
  selectedDate,
  onSelectDate,
}) => {
  const today = todayKey();
  const todayDt = useMemo(() => parseDateKey(today), [today]);

  const [monthCursor, setMonthCursor] = useState<{ year: number; month: number }>(() => {
    const initialDt = parseDateKey(selectedDate <= today ? selectedDate : today);
    return {
      year: initialDt.getFullYear(),
      month: initialDt.getMonth(),
    };
  });

  const [inspectedDateKey, setInspectedDateKey] = useState<string>(
    selectedDate <= today ? selectedDate : today
  );

  const monthDates = useMemo(
    () => getMonthDates(monthCursor.year, monthCursor.month),
    [monthCursor.month, monthCursor.year]
  );

  // Leading blank cells so column 0 = Monday .. column 6 = Sunday
  const leadingBlanks = useMemo(() => {
    if (monthDates.length === 0) return 0;
    const firstDayOfWeek = parseDateKey(monthDates[0]).getDay(); // 0=Sun..6=Sat
    return firstDayOfWeek === 0 ? 6 : firstDayOfWeek - 1;
  }, [monthDates]);

  const isCurrentMonth =
    monthCursor.year > todayDt.getFullYear() ||
    (monthCursor.year === todayDt.getFullYear() && monthCursor.month >= todayDt.getMonth());

  const sessionsByDate = useMemo(() => {
    const map: Record<string, RealSpeakingSession[]> = {};
    for (const s of realSpeakingSessions) {
      if (!map[s.dateKey]) map[s.dateKey] = [];
      map[s.dateKey].push(s);
    }
    return map;
  }, [realSpeakingSessions]);

  const monthStats = useMemo(() => {
    let speakingSessions = 0;
    let fullMasteryDays = 0;
    let aiFeedbackSessions = 0;

    for (const dKey of monthDates) {
      if (dKey > today) continue;
      const check = dailyChecks[dKey];
      const hasFeedback = Boolean(feedbackHistory[dKey]);
      const dayRealSessions = sessionsByDate[dKey] ?? [];
      const hasSpeaking = Boolean(check?.speaking || hasFeedback || dayRealSessions.length > 0);
      if (hasSpeaking) speakingSessions += 1;
      if (countVoiceChecks(check) === 3) fullMasteryDays += 1;
      if (hasFeedback || dayRealSessions.length > 0) aiFeedbackSessions += 1;
    }

    return { speakingSessions, fullMasteryDays, aiFeedbackSessions };
  }, [dailyChecks, feedbackHistory, monthDates, sessionsByDate, today]);

  const handlePrevMonth = () => {
    setMonthCursor((prev) =>
      prev.month === 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: prev.month - 1 }
    );
  };

  const handleNextMonth = () => {
    if (isCurrentMonth) return;
    setMonthCursor((prev) =>
      prev.month === 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: prev.month + 1 }
    );
  };

  const inspectedCheck = dailyChecks[inspectedDateKey];
  const inspectedFeedback = feedbackHistory[inspectedDateKey];
  const inspectedRealSessions = sessionsByDate[inspectedDateKey] ?? [];
  const inspectedHasSpeaking = Boolean(
    inspectedCheck?.speaking || inspectedFeedback || inspectedRealSessions.length > 0
  );
  const inspectedCount = countVoiceChecks(inspectedCheck);

  return (
    <section
      aria-label="Speaking practice history calendar"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Month Navigator */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h2 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              Speaking History Calendar
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
            <span className="font-mono tabular-nums font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              {monthStats.speakingSessions}
            </span>{' '}
            speaking {monthStats.speakingSessions === 1 ? 'session' : 'sessions'} ·{' '}
            <span className="font-mono tabular-nums font-semibold text-[#1E5B45] dark:text-[#4CA683]">
              {monthStats.fullMasteryDays}
            </span>{' '}
            full 3/3 {monthStats.fullMasteryDays === 1 ? 'day' : 'days'} this month
          </p>
        </div>

        {/* Month Switcher */}
        <div className="inline-flex items-center justify-between sm:justify-end gap-1 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={handlePrevMonth}
            aria-label="Previous month"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 font-mono tabular-nums text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap">
            {formatMonthLabel(monthCursor.year, monthCursor.month)}
          </span>
          <button
            type="button"
            onClick={handleNextMonth}
            disabled={isCurrentMonth}
            aria-label="Next month"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Calendar Grid */}
      <div>
        <div className="grid grid-cols-7 gap-1 mb-1.5">
          {MONDAY_FIRST_HEADERS.map((wd) => (
            <div
              key={wd}
              className="text-center text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93] py-0.5"
            >
              {wd}
            </div>
          ))}
        </div>

        <div
          className="grid grid-cols-7 gap-1"
          role="grid"
          aria-label={`Speaking practice calendar for ${formatMonthLabel(monthCursor.year, monthCursor.month)}`}
        >
          {Array.from({ length: leadingBlanks }).map((_, idx) => (
            <div key={`blank-${idx}`} aria-hidden="true" className="aspect-square" />
          ))}

          {monthDates.map((dKey) => {
            const dt = parseDateKey(dKey);
            const isFuture = dKey > today;
            const isToday = dKey === today;
            const isInspected = dKey === inspectedDateKey;

            const check = dailyChecks[dKey];
            const feedback = feedbackHistory[dKey];
            const dayRealSessions = sessionsByDate[dKey] ?? [];
            const doneCount = countVoiceChecks(check);
            const speakingDone = Boolean(check?.speaking || feedback || dayRealSessions.length > 0);
            const isFullDay = doneCount === 3;

            let tileStyle =
              'bg-[#FAF8F5] dark:bg-[#121110] text-[#1C1917] dark:text-[#F4F1EC] border-transparent hover:bg-[#F2EFE9] dark:hover:bg-[#252320]';

            if (isFuture) {
              tileStyle =
                'bg-transparent text-[#6B655E]/40 dark:text-[#A39D93]/35 border-transparent cursor-default';
            } else if (isFullDay) {
              tileStyle =
                'bg-[#1E5B45] dark:bg-[#4CA683] text-white dark:text-[#0E1A15] border-[#1E5B45] dark:border-[#4CA683] font-bold';
            } else if (speakingDone) {
              tileStyle =
                'bg-[#B45309]/14 dark:bg-[#F59E0B]/20 text-[#92400E] dark:text-[#FBBF24] border-[#B45309]/35 dark:border-[#F59E0B]/40 font-semibold';
            } else if (doneCount > 0) {
              tileStyle =
                'bg-[#1E5B45]/12 dark:bg-[#4CA683]/18 text-[#1E5B45] dark:text-[#4CA683] border-[#1E5B45]/25 dark:border-[#4CA683]/30 font-semibold';
            }

            return (
              <button
                key={dKey}
                type="button"
                disabled={isFuture}
                onClick={() => setInspectedDateKey(dKey)}
                aria-pressed={isInspected}
                aria-label={`${formatReadableDate(dKey)}: ${
                  isFuture
                    ? 'Future date'
                    : isFullDay
                      ? 'All 3 drills completed including speaking practice'
                      : speakingDone
                        ? 'Speaking practice session completed'
                        : doneCount > 0
                          ? `${doneCount} of 3 drills completed`
                          : 'No practice logged'
                }`}
                className={`relative aspect-square rounded-xl border flex flex-col items-center justify-center transition-all text-xs font-mono tabular-nums ${tileStyle} ${
                  !isFuture ? 'cursor-pointer' : ''
                } ${
                  isInspected
                    ? 'ring-2 ring-[#1C1917] dark:ring-[#F4F1EC] ring-offset-1 ring-offset-[#FFFFFF] dark:ring-offset-[#1C1B19]'
                    : isToday
                      ? 'ring-1.5 ring-[#B45309] dark:ring-[#F59E0B]'
                      : ''
                }`}
              >
                <span className="leading-none">{dt.getDate()}</span>

                {/* Speaking Practice / AI Coach Indicator Dot */}
                {!isFuture && (speakingDone || doneCount > 0) && (
                  <span className="mt-1 flex items-center gap-0.5">
                    {speakingDone && (
                      <Mic
                        className={`w-2.5 h-2.5 ${
                          isFullDay
                            ? 'text-white/95 dark:text-[#0E1A15]'
                            : 'text-[#B45309] dark:text-[#F59E0B]'
                        }`}
                      />
                    )}
                    {feedback && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isFullDay
                            ? 'bg-[#FDE68A] dark:bg-[#0E1A15]'
                            : 'bg-[#1E5B45] dark:bg-[#4CA683]'
                        }`}
                        title="AI Coach feedback saved"
                      />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-[#1E5B45] dark:bg-[#4CA683]" />
          Full Day (3/3)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-[#B45309]/18 dark:bg-[#F59E0B]/25 border border-[#B45309]/40 dark:border-[#F59E0B]/45" />
          Speaking Done
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-[#1E5B45]/14 dark:bg-[#4CA683]/20 border border-[#1E5B45]/25" />
          Warm-up / Reading
        </span>
      </div>

      {/* Selected Calendar Day Session Inspector */}
      <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              {formatReadableDate(inspectedDateKey)}
            </p>
            <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
              {inspectedCount === 3
                ? 'Full daily mastery completed (3/3 drills)'
                : inspectedHasSpeaking
                  ? 'Speaking practice session completed'
                  : inspectedCount > 0
                    ? `${inspectedCount}/3 drills logged`
                    : 'No voice practice logged on this day'}
            </p>
          </div>

          {onSelectDate && inspectedDateKey !== selectedDate && inspectedDateKey <= today && (
            <button
              type="button"
              onClick={() => onSelectDate(inspectedDateKey)}
              className="min-h-[34px] px-3 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap cursor-pointer"
            >
              Open Day
            </button>
          )}
        </div>

        {/* 3 Drill Badges */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              { label: 'Warm-up', done: Boolean(inspectedCheck?.warmup) },
              { label: 'Speaking Practice', done: inspectedHasSpeaking },
              { label: 'Loud Reading', done: Boolean(inspectedCheck?.reading) },
            ] as const
          ).map((item) => (
            <span
              key={item.label}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium ${
                item.done
                  ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                  : 'bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93] border border-[#E7E3DC] dark:border-[#2E2C28]'
              }`}
            >
              {item.done ? (
                <Check className="w-3 h-3 stroke-[2.5]" />
              ) : (
                <Minus className="w-3 h-3 opacity-60" />
              )}
              <span>{item.label}</span>
            </span>
          ))}
        </div>

        {/* Saved Real Speaking Session(s) Highlight */}
        {inspectedRealSessions.length > 0 && (
          <div className="pt-2 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-2">
            {inspectedRealSessions.map((sess) => (
              <div key={sess.id} className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#1E5B45] dark:text-[#4CA683]">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Real Speaking · {sess.categoryLabel} ({sess.attemptCount}{' '}
                    {sess.attemptCount === 1 ? 'attempt' : 'attempts'})
                  </span>
                </div>
                <p className="text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] line-clamp-2">
                  {sess.promptQuestion}
                </p>
                {sess.coachingSummary && (
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93] line-clamp-2">
                    {sess.coachingSummary}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Saved AI Speaking Session Highlight */}
        {inspectedFeedback && (
          <div className="pt-2 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1E5B45] dark:text-[#4CA683]">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                AI Coach Session Saved ({inspectedFeedback.mode === 'audio' ? 'Voice Recording' : 'Text'})
              </span>
            </div>
            {inspectedFeedback.prompt && (
              <p className="text-xs text-[#3F3A34] dark:text-[#D5CFC6] line-clamp-2">
                Prompt: &ldquo;{inspectedFeedback.prompt}&rdquo;
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
