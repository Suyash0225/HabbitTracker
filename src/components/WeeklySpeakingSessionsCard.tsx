import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MessageSquareText,
  TrendingUp,
} from 'lucide-react';
import { RealSpeakingSession } from '../types';
import {
  addDays,
  formatReadableDate,
  formatWeekRange,
  getStartOfWeekMonday,
  getWeekDates,
  todayKey,
} from '../utils/date';
import { formatSecondsClock } from '../utils/voiceMastery';

interface WeeklySpeakingSessionsCardProps {
  sessions: RealSpeakingSession[];
  selectedDate: string;
}

export const WeeklySpeakingSessionsCard: React.FC<WeeklySpeakingSessionsCardProps> = ({
  sessions,
  selectedDate,
}) => {
  const today = todayKey();
  const currentWeekStart = useMemo(() => getStartOfWeekMonday(today), [today]);

  const [weekStart, setWeekStart] = useState<string>(() =>
    getStartOfWeekMonday(selectedDate <= today ? selectedDate : today)
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const weekDateSet = useMemo(() => new Set(getWeekDates(weekStart)), [weekStart]);
  const isCurrentWeek = weekStart >= currentWeekStart;

  const weekSessions = useMemo(() => {
    return sessions
      .filter((s) => weekDateSet.has(s.dateKey))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [sessions, weekDateSet]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of weekSessions) {
      map[s.categoryLabel] = (map[s.categoryLabel] ?? 0) + 1;
    }
    return Object.entries(map);
  }, [weekSessions]);

  return (
    <section
      aria-label="Weekly Real Speaking sessions log"
      data-testid="weekly-speaking-sessions-card"
      className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Week Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h2 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              Weekly Speaking Sessions &amp; Feedback
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
            <span className="font-mono tabular-nums font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              {weekSessions.length}
            </span>{' '}
            {weekSessions.length === 1 ? 'session' : 'sessions'} this week (Attempt 1 + Attempt 2 = 1 session)
            {categoryCounts.length > 0 && (
              <>
                {' · '}
                {categoryCounts.map(([label, count]) => `${label} (${count})`).join(', ')}
              </>
            )}
          </p>
        </div>

        <div className="inline-flex items-center justify-between sm:justify-end gap-1 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setExpandedId(null);
              setWeekStart((prev) => addDays(prev, -7));
            }}
            aria-label="Previous speaking sessions week"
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
              setExpandedId(null);
              setWeekStart((prev) => addDays(prev, 7));
            }}
            disabled={isCurrentWeek}
            aria-label="Next speaking sessions week"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sessions List */}
      {weekSessions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D6D0C5] dark:border-[#34312C] bg-[#FAF8F5] dark:bg-[#121110] p-4 text-xs text-[#6B655E] dark:text-[#A39D93]">
          No Real Speaking sessions logged for {formatWeekRange(weekStart)} yet. Record a QA
          Stand-up, Bug Explanation, Interview, or Kwik Klin Demo in the Practice tab to log your
          first session.
        </div>
      ) : (
        <div className="space-y-2.5">
          {weekSessions.map((session) => {
            const isExpanded = expandedId === session.id;
            return (
              <article
                key={session.id}
                className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-2.5"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId((prev) => (prev === session.id ? null : session.id))}
                  aria-expanded={isExpanded}
                  className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                      <span className="font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                        {session.categoryLabel}
                      </span>
                      <span aria-hidden="true" className="text-[#6B655E] dark:text-[#A39D93]">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                        {formatReadableDate(session.dateKey)}
                      </span>
                      <span aria-hidden="true" className="text-[#6B655E] dark:text-[#A39D93]">
                        ·
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-[#B45309] dark:text-[#F59E0B]">
                        {session.attemptCount === 2 ? '2 attempts (1 session)' : '1 attempt'}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
                      {session.promptQuestion}
                    </p>

                    {session.coachingSummary && (
                      <p className="text-xs text-[#3F3A34] dark:text-[#D5CFC6] leading-relaxed">
                        {session.coachingSummary}
                      </p>
                    )}
                  </div>

                  <span className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#6B655E] dark:text-[#A39D93] shrink-0">
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </span>
                </button>

                {isExpanded && (
                  <div className="pt-2.5 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-2.5 text-xs">
                    {session.comparison && (
                      <div className="rounded-xl border border-[#1E5B45]/25 dark:border-[#4CA683]/30 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1.5">
                        <p className="font-bold text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center gap-1.5">
                          <TrendingUp className="w-3.5 h-3.5" />
                          <span>Attempt 1 → Attempt 2 Progress</span>
                        </p>
                        <p className="text-[#1C1917] dark:text-[#F4F1EC] leading-relaxed">
                          <strong>Improved:</strong> {session.comparison.concreteImprovement}
                        </p>
                        <p className="text-[#3F3A34] dark:text-[#D5CFC6] leading-relaxed">
                          <strong>Next practice point:</strong>{' '}
                          {session.comparison.remainingPracticePoint}
                        </p>
                      </div>
                    )}

                    {session.attempt1Feedback && (
                      <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-2">
                        <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                          Focus after Attempt 1:{' '}
                          <span className="font-normal text-[#3F3A34] dark:text-[#D5CFC6]">
                            {session.attempt1Feedback.oneFocusChange}
                          </span>
                        </p>
                        {session.attempt1Feedback.conversationalRewrite && (
                          <p className="text-[#3F3A34] dark:text-[#D5CFC6] leading-relaxed">
                            <strong className="text-[#1C1917] dark:text-[#F4F1EC]">
                              Conversational rewrite:
                            </strong>{' '}
                            {session.attempt1Feedback.conversationalRewrite}
                          </p>
                        )}
                        {session.attempt1Feedback.naturalSampleAnswer && (
                          <p className="text-[#3F3A34] dark:text-[#D5CFC6] leading-relaxed">
                            <strong className="text-[#1C1917] dark:text-[#F4F1EC]">
                              Sample answer:
                            </strong>{' '}
                            {session.attempt1Feedback.naturalSampleAnswer}
                          </p>
                        )}
                      </div>
                    )}

                    {(session.attempt1DurationSec || session.attempt2DurationSec) && (
                      <p className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                        {session.attempt1DurationSec
                          ? `Attempt 1: ${formatSecondsClock(session.attempt1DurationSec)}`
                          : ''}
                        {session.attempt1DurationSec && session.attempt2DurationSec ? ' · ' : ''}
                        {session.attempt2DurationSec
                          ? `Attempt 2: ${formatSecondsClock(session.attempt2DurationSec)}`
                          : ''}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
