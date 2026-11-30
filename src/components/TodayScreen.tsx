import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Flame,
  Mic,
  Minus,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  StickyNote,
  Wind,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { QuickFocusBreathingOverlay } from './QuickFocusBreathingOverlay';
import { M3_SPRING_GENTLE, M3_SPRING_SHEET, M3_SPRING_SNAPPY } from '../utils/motion';
import {
  androidAlarms,
  AndroidAlarmPermissionStatus,
  computeNextAlarmEpochMs,
} from '../native/androidAlarms';
import {
  ActiveTimerState,
  DailyLog,
  Goal,
  LastStudyContext,
  VoiceMasteryState,
} from '../types';
import { evaluateDayGoals, ScheduledGoalEvaluation } from '../utils/analytics';
import {
  computeVoiceMasteryStats,
  countVoiceChecks,
  VOICE_MASTERY_GOAL_ID,
} from '../utils/voiceMastery';
import {
  addDays,
  formatDurationShort,
  formatReadableDate,
  formatTime12h,
  parseDateKey,
  pluralizeUnit,
  toDateKey,
  todayKey,
  WEEKDAY_MINI,
} from '../utils/date';

const PRESET_MISSED_REASONS = [
  'Ran out of time',
  'Low energy',
  'Schedule changed',
  'Forgot',
  'Not feeling well',
] as const;

interface ConfettiParticle {
  tx: string;
  ty: string;
  rot: string;
  colorClass: string;
  shapeClass: string;
  delayMs: number;
}

const CELEBRATION_CONFETTI: ConfettiParticle[] = [
  { tx: '-34px', ty: '-28px', rot: '-42deg', colorClass: 'bg-[#1E5B45] dark:bg-[#4CA683]', shapeClass: 'w-2 h-1 rounded-full', delayMs: 0 },
  { tx: '-18px', ty: '-40px', rot: '28deg', colorClass: 'bg-[#D97706] dark:bg-[#F59E0B]', shapeClass: 'w-1.5 h-1.5 rounded-full', delayMs: 25 },
  { tx: '2px', ty: '-42px', rot: '-18deg', colorClass: 'bg-[#34D399] dark:bg-[#6EE7B7]', shapeClass: 'w-2 h-1 rounded-full', delayMs: 10 },
  { tx: '20px', ty: '-36px', rot: '46deg', colorClass: 'bg-[#1E5B45] dark:bg-[#4CA683]', shapeClass: 'w-1.5 h-1.5 rounded-xs', delayMs: 35 },
  { tx: '36px', ty: '-24px', rot: '64deg', colorClass: 'bg-[#B45309] dark:bg-[#FBBF24]', shapeClass: 'w-2 h-1 rounded-full', delayMs: 15 },
  { tx: '40px', ty: '-4px', rot: '22deg', colorClass: 'bg-[#34D399] dark:bg-[#6EE7B7]', shapeClass: 'w-1.5 h-1.5 rounded-full', delayMs: 40 },
  { tx: '28px', ty: '16px', rot: '-35deg', colorClass: 'bg-[#D6CFC4] dark:bg-[#A39D93]', shapeClass: 'w-2 h-1 rounded-full', delayMs: 20 },
  { tx: '-26px', ty: '14px', rot: '50deg', colorClass: 'bg-[#D97706] dark:bg-[#F59E0B]', shapeClass: 'w-1.5 h-1.5 rounded-xs', delayMs: 30 },
  { tx: '-40px', ty: '-6px', rot: '-58deg', colorClass: 'bg-[#34D399] dark:bg-[#6EE7B7]', shapeClass: 'w-1.5 h-1.5 rounded-full', delayMs: 15 },
  { tx: '8px', ty: '20px', rot: '30deg', colorClass: 'bg-[#1E5B45] dark:bg-[#4CA683]', shapeClass: 'w-1.5 h-1.5 rounded-full', delayMs: 45 },
];

interface TodayScreenProps {
  goals: Goal[];
  logs: Record<string, DailyLog>;
  dailyNote: string;
  activeTimer: ActiveTimerState | null;
  lastStudyContext: LastStudyContext | null;
  nowMs: number;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  onToggleDone: (dateKey: string, goalId: string) => void;
  onAdjustCount: (dateKey: string, goalId: string, delta: number) => void;
  onSetCountValue: (dateKey: string, goalId: string, value: number) => void;
  onSetDurationMinutes: (dateKey: string, goalId: string, minutes: number) => void;
  onSetMissedReason: (dateKey: string, goalId: string, reason: string) => void;
  onSetDailyNote: (dateKey: string, text: string) => void;
  onToggleTopic: (goalId: string, topicId: string, dateKey: string) => void;
  onOpenTimer: (goal: Goal, dateKey: string, topicId?: string) => void;
  onOpenNewGoal: () => void;
  onOpenSettings: () => void;
  settingsOpen: boolean;
  onEditGoal: (goal: Goal) => void;
  voiceMastery: VoiceMasteryState;
  onOpenVoiceScreen: () => void;
}

function getCategoryLabel(goal: Goal): string {
  return goal.category === 'Custom' ? goal.customCategoryName || 'Custom' : goal.category;
}

export const TodayScreen: React.FC<TodayScreenProps> = ({
  goals,
  logs,
  dailyNote,
  activeTimer,
  lastStudyContext,
  nowMs,
  selectedDate,
  onSelectDate,
  onToggleDone,
  onAdjustCount,
  onSetCountValue,
  onSetDurationMinutes,
  onSetMissedReason,
  onSetDailyNote,
  onToggleTopic,
  onOpenTimer,
  onOpenNewGoal,
  onOpenSettings,
  settingsOpen,
  onEditGoal,
  voiceMastery,
  onOpenVoiceScreen,
}) => {
  const [inspectGoalId, setInspectGoalId] = useState<string | null>(null);
  const [showRetroactivePicker, setShowRetroactivePicker] = useState(false);
  const [showMobileDateStrip, setShowMobileDateStrip] = useState(false);
  const [showQuickFocus, setShowQuickFocus] = useState(false);
  const [celebratingGoals, setCelebratingGoals] = useState<Record<string, number>>({});
  const [customReasonDraft, setCustomReasonDraft] = useState('');
  const prevCompletionRef = useRef<{ dateKey: string; map: Record<string, boolean> } | null>(null);
  const celebrationTimersRef = useRef<Record<string, number>>({});
  const [permStatus, setPermStatus] = useState<AndroidAlarmPermissionStatus>({
    platform: androidAlarms.isNativeAndroid() ? 'android' : 'web',
    notifications: 'prompt',
    microphone: 'prompt',
    exactAlarms: false,
    batteryOptimizationIgnored: false,
  });

  useEffect(() => {
    const syncPerms = async () => {
      const status = await androidAlarms.checkPermissions();
      setPermStatus(status);
    };
    void syncPerms();
    window.addEventListener('focus', syncPerms);
    document.addEventListener('visibilitychange', syncPerms);
    return () => {
      window.removeEventListener('focus', syncPerms);
      document.removeEventListener('visibilitychange', syncPerms);
    };
  }, [settingsOpen]);

  const today = todayKey();
  const isToday = selectedDate === today;

  // Build 14-day horizontal strip ending at today
  const recentDates = useMemo(() => {
    return Array.from({ length: 14 }, (_, idx) => addDays(today, idx - 13));
  }, [today]);

  const evaluations = useMemo(
    () => evaluateDayGoals(goals, logs, selectedDate),
    [goals, logs, selectedDate]
  );

  // Detect newly completed goals on the active date to trigger subtle celebration animation
  useEffect(() => {
    const nextMap: Record<string, boolean> = {};
    for (const ev of evaluations) {
      nextMap[ev.goal.id] = ev.isComplete;
    }

    const prev = prevCompletionRef.current;
    if (prev && prev.dateKey === selectedDate) {
      const newlyCompletedIds: string[] = [];
      for (const ev of evaluations) {
        if (ev.isComplete && prev.map[ev.goal.id] === false) {
          newlyCompletedIds.push(ev.goal.id);
        }
      }

      if (newlyCompletedIds.length > 0) {
        const stamp = Date.now();
        setCelebratingGoals((current) => {
          const updated = { ...current };
          for (const id of newlyCompletedIds) {
            updated[id] = stamp;
          }
          return updated;
        });

        try {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(16);
          }
        } catch {
          // Ignore unsupported vibration
        }

        for (const id of newlyCompletedIds) {
          const existingTimer = celebrationTimersRef.current[id];
          if (existingTimer) {
            window.clearTimeout(existingTimer);
          }
          celebrationTimersRef.current[id] = window.setTimeout(() => {
            setCelebratingGoals((current) => {
              if (current[id] !== stamp) return current;
              const copy = { ...current };
              delete copy[id];
              return copy;
            });
            delete celebrationTimersRef.current[id];
          }, 820);
        }
      }
    } else if (prev && prev.dateKey !== selectedDate) {
      // Clear any active bursts when switching dates
      Object.values(celebrationTimersRef.current).forEach((timerId) =>
        window.clearTimeout(timerId)
      );
      celebrationTimersRef.current = {};
      setCelebratingGoals({});
    }

    prevCompletionRef.current = { dateKey: selectedDate, map: nextMap };
  }, [evaluations, selectedDate]);

  useEffect(() => {
    return () => {
      Object.values(celebrationTimersRef.current).forEach((timerId) =>
        window.clearTimeout(timerId)
      );
    };
  }, []);

  const { timedTasks, unscheduledTasks } = useMemo(() => {
    const timed: ScheduledGoalEvaluation[] = [];
    const unscheduled: ScheduledGoalEvaluation[] = [];

    for (const ev of evaluations) {
      // Rendered inside its dedicated Voice & English Mastery module card above
      if (ev.goal.id === VOICE_MASTERY_GOAL_ID) continue;
      if (ev.goal.reminder.enabled && ev.goal.reminder.timeHHMM) {
        timed.push(ev);
      } else {
        unscheduled.push(ev);
      }
    }

    timed.sort((a, b) => a.goal.reminder.timeHHMM.localeCompare(b.goal.reminder.timeHHMM));
    return { timedTasks: timed, unscheduledTasks: unscheduled };
  }, [evaluations]);

  const completedCount = evaluations.filter((e) => e.isComplete).length;
  const totalCount = evaluations.length;
  const completionPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const ringRadius = 25;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - (totalCount > 0 ? completedCount / totalCount : 0));

  const inspectedEval = useMemo(() => {
    if (!inspectGoalId) return null;
    const found = evaluations.find((e) => e.goal.id === inspectGoalId);
    if (found) return found;
    const goal = goals.find((g) => g.id === inspectGoalId);
    if (!goal) return null;
    return {
      goal,
      snapshot: {
        effectiveFrom: selectedDate,
        schedule: goal.schedule,
        targetType: goal.targetType,
        targetValue: goal.targetValue,
        unitLabel: goal.unitLabel,
        status: goal.status,
      },
      log: logs[`${selectedDate}::${goal.id}`],
      isComplete: false,
      progressFraction: 0,
    } as ScheduledGoalEvaluation;
  }, [evaluations, goals, inspectGoalId, logs, selectedDate]);

  // Sync custom reason input whenever the user opens a different task sheet
  useEffect(() => {
    setCustomReasonDraft(inspectedEval?.log?.missedReason ?? '');
  }, [inspectedEval?.goal.id, inspectedEval?.log?.missedReason, selectedDate]);

  // Resolve "Continue Studying" target (last active topic -> fallback to first active study goal)
  const continueStudyTarget = useMemo(() => {
    const activeStudyGoals = goals.filter(
      (g) => g.status === 'active' && (g.category === 'Study' || g.topics.length > 0)
    );
    if (activeStudyGoals.length === 0) return null;

    if (lastStudyContext) {
      const matchedGoal = activeStudyGoals.find((g) => g.id === lastStudyContext.goalId);
      if (matchedGoal) {
        const matchedTopic =
          matchedGoal.topics.find((t) => t.id === lastStudyContext.topicId) ??
          matchedGoal.topics.find((t) => !t.completed) ??
          matchedGoal.topics[0];
        return { goal: matchedGoal, topic: matchedTopic, isFromHistory: true };
      }
    }

    const fallbackGoal = activeStudyGoals[0];
    const fallbackTopic =
      fallbackGoal.topics.find((t) => !t.completed) ?? fallbackGoal.topics[0];
    return { goal: fallbackGoal, topic: fallbackTopic, isFromHistory: false };
  }, [goals, lastStudyContext]);

  // Compute earliest next scheduled alarm across all active goals
  const nextScheduledAlarm = useMemo(() => {
    let best: { goal: Goal; triggerAtMs: number } | null = null;
    for (const goal of goals) {
      const nextMs = computeNextAlarmEpochMs(goal, nowMs);
      if (nextMs === null) continue;
      if (!best || nextMs < best.triggerAtMs) {
        best = { goal, triggerAtMs: nextMs };
      }
    }
    if (!best) return null;
    const triggerDate = new Date(best.triggerAtMs);
    const triggerKey = toDateKey(triggerDate);
    const tomorrowKey = addDays(today, 1);
    const dayLabel =
      triggerKey === today
        ? 'Today'
        : triggerKey === tomorrowKey
          ? 'Tomorrow'
          : triggerDate.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            });
    return {
      goal: best.goal,
      dayLabel,
      timeLabel: formatTime12h(best.goal.reminder.timeHHMM),
      isWakeUpAlarm: best.goal.reminder.isWakeUpAlarm,
    };
  }, [goals, nowMs, today]);

  const permissionsReady =
    permStatus.platform === 'android'
      ? permStatus.notifications === 'granted' && permStatus.exactAlarms
      : permStatus.notifications === 'granted';

  const permissionShortLabel =
    permStatus.platform === 'android'
      ? permissionsReady
        ? 'Alarms ready'
        : permStatus.notifications !== 'granted'
          ? 'Allow alerts'
          : 'Allow alarms'
      : permStatus.notifications === 'granted'
        ? 'Alerts on'
        : 'Alarms';

  const renderContinueStudyingCard = (mobileLayout: boolean) => {
    if (!continueStudyTarget) return null;
    return (
      <section
        className={`rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 flex flex-col gap-3 ${
          mobileLayout ? 'lg:hidden' : 'hidden lg:flex'
        }`}
      >
        <div className="min-w-0">
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] inline-flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <span>
              {continueStudyTarget.isFromHistory ? 'Last active topic' : 'Up next to study'}
            </span>
          </p>
          <p className="mt-1 text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate">
            {continueStudyTarget.topic
              ? `${continueStudyTarget.goal.studySubject || continueStudyTarget.goal.name} · ${continueStudyTarget.topic.title}`
              : continueStudyTarget.goal.name}
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onOpenTimer(continueStudyTarget.goal, today, continueStudyTarget.topic?.id)
          }
          className="w-full min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current shrink-0" />
          <span>Continue Studying</span>
        </button>
      </section>
    );
  };

  const renderQuickNoteCard = (mobileLayout: boolean) => {
    const inputId = mobileLayout ? 'quick-note-mobile' : 'quick-note-desktop';
    const hasNote = dailyNote.length > 0;
    return (
      <section
        className={`rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 space-y-2.5 ${
          mobileLayout ? 'lg:hidden' : 'hidden lg:block'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={inputId}
            className="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 cursor-pointer"
          >
            <StickyNote className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <span className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              Quick Note
            </span>
            <span aria-hidden="true" className="text-xs text-[#6B655E] dark:text-[#A39D93]">
              ·
            </span>
            <span className="text-xs text-[#6B655E] dark:text-[#A39D93]">
              {isToday ? 'Saved for today' : `Saved for ${formatReadableDate(selectedDate)}`}
            </span>
          </label>
          {hasNote && (
            <button
              type="button"
              onClick={() => onSetDailyNote(selectedDate, '')}
              className="min-h-[48px] -my-3 -mr-2 px-2.5 rounded-xl text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
        <textarea
          id={inputId}
          rows={3}
          value={dailyNote}
          onChange={(e) => onSetDailyNote(selectedDate, e.target.value)}
          placeholder={
            isToday
              ? "Jot down thoughts, blockers, or context for today's tasks..."
              : 'Add a note or context for this day...'
          }
          className="w-full min-h-[88px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 dark:placeholder:text-[#A39D93]/60 focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y transition-colors"
        />
      </section>
    );
  };

  const renderTaskCard = (ev: ScheduledGoalEvaluation, idx: number) => {
    const { goal, snapshot, log, isComplete, progressFraction } = ev;
    const isTimerRunningForThis = activeTimer?.goalId === goal.id;
    const celebrationKey = celebratingGoals[goal.id];
    const isCelebrating = Boolean(celebrationKey);
    const currentCount = log?.countValue ?? 0;
    const currentSeconds = log?.durationSeconds ?? 0;
    const completedTopics = goal.topics.filter((t) => t.completed).length;

    const unitCapitalized =
      (snapshot.unitLabel || 'unit').charAt(0).toUpperCase() +
      (snapshot.unitLabel || 'unit').slice(1);

    return (
      <motion.article
        key={goal.id}
        layout="position"
        initial={{ opacity: 0, y: 12, scale: 0.99 }}
        whileInView={{ opacity: 1, y: 0, scale: 1 }}
        viewport={{ once: true, amount: 'some' }}
        transition={{
          ...M3_SPRING_GENTLE,
          delay: Math.min(idx * 0.035, 0.18),
        }}
        data-celebrating={isCelebrating ? 'true' : undefined}
        className={`m3-card-interactive relative rounded-2xl border transition-colors bg-[#FFFFFF] dark:bg-[#1C1B19] ${
          isCelebrating
            ? 'border-[#1E5B45] dark:border-[#4CA683] animate-daymark-card-settle'
            : isTimerRunningForThis
              ? 'border-[#1E5B45] dark:border-[#4CA683]'
              : 'border-[#E7E3DC] dark:border-[#2E2C28]'
        }`}
      >
        {/* Subtle emerald completion sheen inside the card */}
        {isCelebrating && (
          <div
            key={`wash-${celebrationKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-2xl bg-[#1E5B45]/[0.07] dark:bg-[#4CA683]/[0.11] animate-daymark-card-wash"
          />
        )}

        <div className="relative p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          {/* Task Title, Single-Line Time & Metadata/Progress Below (tappable for details/corrections) */}
          <button
            type="button"
            onClick={() => setInspectGoalId(goal.id)}
            className="w-full sm:flex-1 min-w-0 min-h-[48px] text-left group cursor-pointer"
          >
            {/* Row 1: Title gets most of the card width; time stays on one line */}
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2 flex-1 min-w-0">
                {isComplete && (
                  <span
                    key={celebrationKey ? `badge-${celebrationKey}` : 'badge-static'}
                    aria-hidden="true"
                    className={`mt-0.5 w-5 h-5 rounded-full bg-[#1E5B45]/14 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center justify-center shrink-0 ${
                      isCelebrating ? 'animate-daymark-check-pop' : ''
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                )}
                <h3
                  className={`flex-1 min-w-0 text-[16px] font-semibold leading-snug break-words transition-colors ${
                    isComplete
                      ? 'line-through text-[#6B655E] dark:text-[#A39D93]'
                      : 'text-[#1C1917] dark:text-[#F4F1EC] group-hover:text-[#1E5B45] dark:group-hover:text-[#4CA683]'
                  }`}
                >
                  {goal.name}
                </h3>
              </div>

              {goal.reminder.enabled && goal.reminder.timeHHMM && (
                <span className="inline-flex items-center gap-1 pt-0.5 font-mono tabular-nums text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0">
                  {goal.reminder.isWakeUpAlarm ? (
                    <AlarmClock className="w-3.5 h-3.5 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
                  ) : (
                    <Bell className="w-3.5 h-3.5 text-[#6B655E] dark:text-[#A39D93] shrink-0" />
                  )}
                  <span>{formatTime12h(goal.reminder.timeHHMM)}</span>
                </span>
              )}
            </div>

            {/* Row 2: Category, topic count, and progress below the title */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
              <span>{getCategoryLabel(goal)}</span>
              {goal.topics.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {completedTopics}/{goal.topics.length} topics
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              {snapshot.targetType === 'done' && (
                <span className="whitespace-nowrap">
                  {isComplete ? 'Completed' : 'Not completed yet'}
                </span>
              )}
              {snapshot.targetType === 'count' && (
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {currentCount} / {snapshot.targetValue}{' '}
                  {pluralizeUnit(snapshot.unitLabel, snapshot.targetValue)}
                </span>
              )}
              {snapshot.targetType === 'duration' && (
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {formatDurationShort(currentSeconds)} / {snapshot.targetValue}m
                </span>
              )}
              <span
                aria-hidden="true"
                className="ml-auto inline-flex items-center gap-0.5 text-[#6B655E] dark:text-[#A39D93] sm:ml-0"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>

            {/* Inline partial progress bar for count & duration */}
            {snapshot.targetType !== 'done' && (
              <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#F2EFE9] dark:bg-[#252320] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683] transition-all duration-200"
                  style={{ width: `${Math.round(progressFraction * 100)}%` }}
                />
              </div>
            )}

            {/* Recorded missed-task reason (informational only) */}
            {!isComplete && log?.missedReason && (
              <p className="mt-2 text-xs text-[#B45309] dark:text-[#F59E0B] truncate">
                Missed note: {log.missedReason}
              </p>
            )}
          </button>

          {/* Primary Action Button — below title & progress on narrow screens, right side on sm+ */}
          <div className="relative w-full sm:w-auto shrink-0 flex items-center">
            {/* Subtle celebratory confetti burst + ripple anchored on the action button */}
            {isCelebrating && (
              <div
                key={`confetti-${celebrationKey}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible z-20"
              >
                <span className="absolute w-10 h-10 rounded-full border-2 border-[#1E5B45]/50 dark:border-[#4CA683]/60 animate-daymark-ring-ripple" />
                {CELEBRATION_CONFETTI.map((particle, idx) => (
                  <span
                    key={idx}
                    className={`absolute ${particle.shapeClass} ${particle.colorClass} animate-daymark-confetti`}
                    style={
                      {
                        '--tx': particle.tx,
                        '--ty': particle.ty,
                        '--rot': particle.rot,
                        animationDelay: `${particle.delayMs}ms`,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}

            {snapshot.targetType === 'done' && (
              <button
                type="button"
                onClick={() => onToggleDone(selectedDate, goal.id)}
                className={`w-full sm:w-auto min-h-[48px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isComplete
                    ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                    : 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] hover:bg-[#164635] dark:hover:bg-[#5BB894]'
                }`}
              >
                <Check
                  className={`w-4 h-4 shrink-0 ${
                    isCelebrating ? 'animate-daymark-check-pop stroke-[2.75]' : ''
                  }`}
                />
                <span>{isComplete ? 'Done' : 'Mark Done'}</span>
              </button>
            )}

            {snapshot.targetType === 'count' && (
              <button
                type="button"
                onClick={() => onAdjustCount(selectedDate, goal.id, 1)}
                className={`w-full sm:w-auto min-h-[48px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isComplete
                    ? 'border border-[#1E5B45]/30 dark:border-[#4CA683]/40 bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                    : 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] hover:bg-[#164635] dark:hover:bg-[#5BB894]'
                }`}
              >
                {isCelebrating ? (
                  <Check className="w-4 h-4 shrink-0 animate-daymark-check-pop stroke-[2.75]" />
                ) : (
                  <Plus className="w-4 h-4 shrink-0" />
                )}
                <span>+1 {unitCapitalized}</span>
              </button>
            )}

            {snapshot.targetType === 'duration' && (
              <button
                type="button"
                onClick={() => onOpenTimer(goal, selectedDate)}
                className={`w-full sm:w-auto min-h-[48px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isTimerRunningForThis
                    ? 'bg-[#B45309] text-white dark:bg-[#F59E0B] dark:text-[#121110]'
                    : isComplete
                      ? 'border border-[#1E5B45]/30 dark:border-[#4CA683]/40 bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                      : 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] hover:bg-[#164635] dark:hover:bg-[#5BB894]'
                }`}
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span>
                  {isTimerRunningForThis
                    ? 'Running'
                    : isComplete
                      ? 'Log More'
                      : 'Start Timer'}
                </span>
              </button>
            )}
          </div>
        </div>
      </motion.article>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
      {/* Compact Top Summary (Mobile) & Sidebar (Desktop) */}
      <div className="lg:col-span-4 space-y-3 lg:space-y-4">
        {/* Compact Summary Card: Today's Completion Count + Next Alarm + Permission Status */}
        <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-4 py-3 lg:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93] truncate">
                {formatReadableDate(selectedDate)}
              </p>
              <h1 className="mt-0.5 text-lg sm:text-xl lg:text-2xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC] tabular-nums leading-snug">
                {totalCount > 0 ? `${completedCount} of ${totalCount} complete` : 'Rest day'}
              </h1>
              <p className="hidden lg:block mt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
                {totalCount === 0
                  ? 'No scheduled goals on this date.'
                  : completedCount === totalCount
                    ? 'All planned goals finished for the day.'
                    : `${totalCount - completedCount} remaining to hit 100%`}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative w-12 h-12 lg:w-16 lg:h-16 shrink-0 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 64 64">
                  <circle
                    cx="32"
                    cy="32"
                    r={ringRadius}
                    fill="none"
                    className="stroke-[#F2EFE9] dark:stroke-[#252320]"
                    strokeWidth="6"
                  />
                  <motion.circle
                    cx="32"
                    cy="32"
                    r={ringRadius}
                    fill="none"
                    className="stroke-[#1E5B45] dark:stroke-[#4CA683]"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    initial={false}
                    animate={{ strokeDashoffset: ringOffset }}
                    transition={M3_SPRING_GENTLE}
                  />
                </svg>
                <span className="absolute font-mono tabular-nums text-[11px] lg:text-xs font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                  {completionPct}%
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowMobileDateStrip((v) => !v)}
                aria-expanded={showMobileDateStrip}
                aria-label="Jump to earlier day"
                className={`lg:hidden min-h-[48px] min-w-[48px] -mr-2 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                  showMobileDateStrip || !isToday
                    ? 'bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                    : 'text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                }`}
              >
                <Calendar className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Inline Next Scheduled Alarm & Permission Row */}
          <div className="mt-2.5 pt-2.5 border-t border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-xs">
              {nextScheduledAlarm ? (
                <>
                  <AlarmClock
                    className={`w-3.5 h-3.5 shrink-0 ${
                      nextScheduledAlarm.isWakeUpAlarm
                        ? 'text-[#B45309] dark:text-[#F59E0B]'
                        : 'text-[#1E5B45] dark:text-[#4CA683]'
                    }`}
                  />
                  <span className="text-[#6B655E] dark:text-[#A39D93] truncate">
                    Next alarm{' '}
                    <span className="font-mono tabular-nums font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap">
                      {nextScheduledAlarm.timeLabel}
                    </span>
                    <span className="hidden sm:inline"> · {nextScheduledAlarm.dayLabel}</span>
                  </span>
                </>
              ) : (
                <>
                  <Bell className="w-3.5 h-3.5 shrink-0 text-[#6B655E] dark:text-[#A39D93]" />
                  <span className="text-[#6B655E] dark:text-[#A39D93] truncate">
                    No alarm scheduled
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className="min-h-[48px] -my-3 -mr-2 px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
            >
              {permissionsReady ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
              )}
              <span
                className={
                  permissionsReady
                    ? 'text-[#1E5B45] dark:text-[#4CA683]'
                    : 'text-[#B45309] dark:text-[#F59E0B]'
                }
              >
                {permissionShortLabel}
              </span>
            </button>
          </div>

          {/* Quick Focus 1–3 Min Deep Breathing Trigger */}
          <div className="mt-2.5 pt-2.5 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
            <button
              type="button"
              onClick={() => setShowQuickFocus(true)}
              aria-label="Open Quick Focus breathing timer"
              className="w-[calc(100%+1rem)] min-h-[44px] -my-2 -mx-2 px-2 rounded-xl flex items-center justify-between gap-2 text-left hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <span className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0">
                  Quick Focus
                </span>
                <span aria-hidden="true" className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                  ·
                </span>
                <span className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                  1–3 min breathing
                </span>
              </div>
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] whitespace-nowrap shrink-0">
                <span>Breathe</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </span>
            </button>
          </div>

          {!isToday && (
            <div className="mt-2.5 pt-2.5 border-t border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-between gap-2">
              <span className="text-xs text-[#B45309] dark:text-[#F59E0B] font-medium truncate">
                Earlier day — tap a task to edit
              </span>
              <button
                type="button"
                onClick={() => onSelectDate(today)}
                className="min-h-[48px] -my-3 -mr-2 px-2.5 rounded-xl text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Today</span>
              </button>
            </div>
          )}
        </section>

        {/* Horizontal Date Strip (Collapsible on Mobile so first task stays near top; always open on Desktop) */}
        <section
          className={`${
            showMobileDateStrip ? 'block' : 'hidden lg:block'
          } rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4`}
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
              Jump to earlier day
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] cursor-pointer min-h-[48px] -my-2.5 -mr-2 px-2.5 rounded-xl hover:bg-[#F2EFE9] dark:hover:bg-[#252320]">
              <Calendar className="w-3.5 h-3.5" />
              <span>Pick date</span>
              <input
                type="date"
                max={today}
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value && e.target.value <= today) {
                    onSelectDate(e.target.value);
                  }
                }}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar m3-scroll-x pb-0.5">
            {recentDates.map((dKey) => {
              const dt = parseDateKey(dKey);
              const selected = dKey === selectedDate;
              const isDayToday = dKey === today;
              const dayEvals = evaluateDayGoals(goals, logs, dKey);
              const dayDone = dayEvals.length > 0 && dayEvals.every((e) => e.isComplete);
              return (
                <button
                  key={dKey}
                  type="button"
                  onClick={() => onSelectDate(dKey)}
                  className={`relative min-w-[48px] min-h-[56px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors shrink-0 cursor-pointer ${
                    selected
                      ? 'text-white dark:text-[#0E1A15]'
                      : 'bg-[#FAF8F5] dark:bg-[#121110] text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="today-active-date-pill"
                      transition={M3_SPRING_SNAPPY}
                      className="absolute inset-0 rounded-xl bg-[#1E5B45] dark:bg-[#4CA683] shadow-xs"
                    />
                  )}
                  <span
                    className={`relative z-10 text-[10px] font-medium ${
                      selected
                        ? 'text-white/85 dark:text-[#0E1A15]/85'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    {WEEKDAY_MINI[dt.getDay()]}
                  </span>
                  <span className="relative z-10 font-mono tabular-nums text-sm font-semibold">
                    {dt.getDate()}
                  </span>
                  <span className="relative z-10 h-1 flex items-center justify-center">
                    {dayDone ? (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          selected ? 'bg-white dark:bg-[#0E1A15]' : 'bg-[#1E5B45] dark:bg-[#4CA683]'
                        }`}
                      />
                    ) : isDayToday ? (
                      <span
                        className={`w-1 h-1 rounded-full ${
                          selected ? 'bg-white/60 dark:bg-[#0E1A15]/60' : 'bg-[#6B655E]/50'
                        }`}
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Desktop Sidebar: Continue Studying & Quick Note */}
        {renderContinueStudyingCard(false)}
        {renderQuickNoteCard(false)}
      </div>

      {/* Right Column on Desktop / Immediately Below Compact Summary on Mobile */}
      <div className="lg:col-span-8 space-y-5">
        {/* Compact Quick-Launch Card for Dedicated Voice & English Tab */}
        {(() => {
          const vChecks = voiceMastery.dailyChecks[selectedDate];
          const vDone = countVoiceChecks(vChecks);
          const vComplete = vDone === 3;
          const vStats = computeVoiceMasteryStats(voiceMastery.dailyChecks, today);
          const vTotalMin =
            voiceMastery.durations.warmupMin +
            voiceMastery.durations.speakingMin +
            voiceMastery.durations.readingMin;
          const todayRealSessions = (voiceMastery.realSpeakingSessions ?? []).filter(
            (s) => s.dateKey === selectedDate
          );
          return (
            <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Mic className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                  <h3
                    className={`text-[16px] font-semibold leading-snug truncate ${
                      vComplete
                        ? 'line-through text-[#6B655E] dark:text-[#A39D93]'
                        : 'text-[#1C1917] dark:text-[#F4F1EC]'
                    }`}
                  >
                    Voice &amp; English Mastery
                  </h3>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                  <span className="font-mono tabular-nums">
                    {vDone}/3 drills · {vTotalMin}m
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#B45309] dark:text-[#F59E0B] font-medium">
                    <Flame className="w-3.5 h-3.5 shrink-0" />
                    {vStats.currentStreak}d streak ({vStats.totalCompletedDays}/90)
                  </span>
                  {todayRealSessions.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#1E5B45] dark:text-[#4CA683] font-medium">
                        {todayRealSessions.length}{' '}
                        {todayRealSessions.length === 1 ? 'speaking session' : 'speaking sessions'} (
                        {todayRealSessions[0].categoryLabel})
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#F2EFE9] dark:bg-[#252320] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683] transition-all duration-200"
                    style={{ width: `${Math.round((vDone / 3) * 100)}%` }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenVoiceScreen}
                className={`w-full sm:w-auto min-h-[48px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  vComplete
                    ? 'border border-[#1E5B45]/30 dark:border-[#4CA683]/40 bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                    : 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] hover:bg-[#164635] dark:hover:bg-[#5BB894]'
                }`}
              >
                <span>{vComplete ? 'Done · Review' : 'Open Practice'}</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            </article>
          );
        })()}

        {timedTasks.length === 0 && unscheduledTasks.length === 0 ? (
          <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-6 sm:p-8 text-center">
            <h2 className="text-base font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              {isToday
                ? 'No tasks scheduled for today'
                : `No tasks scheduled for ${formatReadableDate(selectedDate)}`}
            </h2>
            <p className="mt-1.5 text-sm text-[#6B655E] dark:text-[#A39D93] max-w-md mx-auto">
              {isToday
                ? 'Tap + Add Goal below to add a daily habit, study plan, or workout.'
                : 'Rest days do not hurt your consistency score or streak. Need to log a missed past entry?'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {isToday ? (
                <button
                  type="button"
                  onClick={onOpenNewGoal}
                  className="min-h-[48px] px-5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Goal</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowRetroactivePicker((v) => !v)}
                  className="min-h-[48px] px-4 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-2 cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Log an entry for this date</span>
                </button>
              )}
            </div>

            {showRetroactivePicker && !isToday && (
              <div className="mt-5 pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28] text-left space-y-2">
                <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                  Select a goal to record progress on {formatReadableDate(selectedDate)}:
                </p>
                {goals
                  .filter((g) => g.status !== 'archived')
                  .map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setInspectGoalId(g.id);
                        setShowRetroactivePicker(false);
                      }}
                      className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-between text-sm text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#FAF8F5] dark:hover:bg-[#252320] cursor-pointer"
                    >
                      <span className="truncate">{g.name}</span>
                      <ChevronRight className="w-4 h-4 text-[#6B655E] shrink-0" />
                    </button>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {timedTasks.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-2.5 px-0.5">
                  <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                    Scheduled by time
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                    {timedTasks.filter((t) => t.isComplete).length}/{timedTasks.length}
                  </span>
                </div>
                <div className="space-y-3">{timedTasks.map((ev, i) => renderTaskCard(ev, i))}</div>
              </section>
            )}

            {unscheduledTasks.length > 0 && (
              <section>
                <div className="flex items-center justify-between mb-2.5 px-0.5">
                  <h2 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                    Anytime {isToday ? 'today' : 'that day'}
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                    {unscheduledTasks.filter((t) => t.isComplete).length}/{unscheduledTasks.length}
                  </span>
                </div>
                <div className="space-y-3">{unscheduledTasks.map((ev, i) => renderTaskCard(ev, i))}</div>
              </section>
            )}
          </>
        )}

        {/* Mobile Thumb-Zone: Quick Note & Continue Studying below tasks */}
        {renderQuickNoteCard(true)}
        {renderContinueStudyingCard(true)}
      </div>

      {/* Entry Correction & Study Topics Sheet */}
      <AnimatePresence>
        {inspectedEval && (
          <motion.div
            key="inspect-task-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="inspect-task-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setInspectGoalId(null);
            }}
            className="fixed inset-0 z-50 pt-safe-top flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 48, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 36, scale: 0.96 }}
              transition={M3_SPRING_SHEET}
              className="w-full sm:max-w-md max-h-full sm:max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5 sm:p-6 pb-safe-sheet shadow-2xl"
            >
            <div className="w-10 h-1.5 rounded-full bg-[#E7E3DC] dark:bg-[#2E2C28] mx-auto mb-3 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                  {formatReadableDate(selectedDate)} · {getCategoryLabel(inspectedEval.goal)}
                </p>
                <h2
                  id="inspect-task-title"
                  className="mt-0.5 text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]"
                >
                  {inspectedEval.goal.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectGoalId(null)}
                className="min-h-[48px] min-w-[48px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer shrink-0"
                aria-label="Close task details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Correction Controls */}
            <div className="mt-4 pt-4 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
              <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93] mb-3">
                Adjust or correct logged entry
              </p>

              {inspectedEval.snapshot.targetType === 'done' && (
                <button
                  type="button"
                  onClick={() => onToggleDone(selectedDate, inspectedEval.goal.id)}
                  className={`w-full min-h-[48px] rounded-2xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    inspectedEval.isComplete
                      ? 'border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC]'
                      : 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>{inspectedEval.isComplete ? 'Undo Completion' : 'Mark Completed'}</span>
                </button>
              )}

              {inspectedEval.snapshot.targetType === 'count' && (
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onAdjustCount(selectedDate, inspectedEval.goal.id, -1)}
                    className="min-h-[48px] min-w-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                    aria-label="Decrease count by 1"
                  >
                    <Minus className="w-5 h-5" />
                  </button>
                  <div className="flex-1 flex flex-col items-center">
                    <input
                      type="number"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      min={0}
                      max={999}
                      value={inspectedEval.log?.countValue ?? 0}
                      onChange={(e) =>
                        onSetCountValue(selectedDate, inspectedEval.goal.id, Number(e.target.value))
                      }
                      className="w-24 text-center min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] font-mono tabular-nums text-lg font-bold text-[#1C1917] dark:text-[#F4F1EC]"
                    />
                    <span className="mt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
                      Target: {inspectedEval.snapshot.targetValue}{' '}
                      {pluralizeUnit(
                        inspectedEval.snapshot.unitLabel,
                        inspectedEval.snapshot.targetValue
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAdjustCount(selectedDate, inspectedEval.goal.id, 1)}
                    className="min-h-[48px] min-w-[48px] rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] flex items-center justify-center cursor-pointer"
                    aria-label="Increase count by 1"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              )}

              {inspectedEval.snapshot.targetType === 'duration' && (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                    <div className="flex-1">
                      <label className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1">
                        Logged minutes (correct manually)
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        min={0}
                        max={600}
                        value={Math.round((inspectedEval.log?.durationSeconds ?? 0) / 60)}
                        onChange={(e) =>
                          onSetDurationMinutes(
                            selectedDate,
                            inspectedEval.goal.id,
                            Number(e.target.value)
                          )
                        }
                        className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 font-mono tabular-nums text-base font-semibold text-[#1C1917] dark:text-[#F4F1EC]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const targetGoal = inspectedEval.goal;
                        setInspectGoalId(null);
                        onOpenTimer(targetGoal, selectedDate);
                      }}
                      className="w-full sm:w-auto min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Open Timer</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                    Exact logged time:{' '}
                    <span className="font-mono tabular-nums">
                      {formatDurationShort(inspectedEval.log?.durationSeconds ?? 0)}
                    </span>{' '}
                    / {inspectedEval.snapshot.targetValue}m target
                  </p>
                </div>
              )}
            </div>

            {/* Optional Missed-Task Reason (shown when task is not complete; never affects rating) */}
            {!inspectedEval.isComplete && (
              <div className="mt-5 pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                    Reason if missed (optional)
                  </p>
                  {inspectedEval.log?.missedReason && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomReasonDraft('');
                        onSetMissedReason(selectedDate, inspectedEval.goal.id, '');
                      }}
                      className="min-h-[48px] -my-3 px-2 text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 mb-3">
                  {PRESET_MISSED_REASONS.map((preset) => {
                    const active =
                      (inspectedEval.log?.missedReason ?? '').toLowerCase() ===
                      preset.toLowerCase();
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setCustomReasonDraft(preset);
                          onSetMissedReason(selectedDate, inspectedEval.goal.id, preset);
                        }}
                        className={`min-h-[48px] px-3.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                            : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={customReasonDraft}
                    onChange={(e) => setCustomReasonDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        onSetMissedReason(selectedDate, inspectedEval.goal.id, customReasonDraft);
                      }
                    }}
                    placeholder="Or type your own note..."
                    className="flex-1 min-w-0 min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base text-[#1C1917] dark:text-[#F4F1EC]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onSetMissedReason(selectedDate, inspectedEval.goal.id, customReasonDraft)
                    }
                    className="min-h-[48px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Save note
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                  Shown in your weekly review only. Does not change your consistency score.
                </p>
              </div>
            )}

            {/* Study Topics Checklist */}
            {inspectedEval.goal.topics.length > 0 && (
              <div className="mt-5 pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
                <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93] mb-2.5">
                  Study topics{' '}
                  {inspectedEval.goal.studySubject ? `· ${inspectedEval.goal.studySubject}` : ''}
                </p>
                <ul className="divide-y divide-[#E7E3DC] dark:divide-[#2E2C28] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110]">
                  {inspectedEval.goal.topics.map((topic) => (
                    <li key={topic.id}>
                      <label className="flex items-center justify-between gap-3 px-3.5 py-3 min-h-[48px] cursor-pointer">
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={topic.completed}
                            onChange={() =>
                              onToggleTopic(inspectedEval.goal.id, topic.id, selectedDate)
                            }
                            className="w-5 h-5 rounded accent-[#1E5B45] dark:accent-[#4CA683]"
                          />
                          <span
                            className={`text-sm truncate ${
                              topic.completed
                                ? 'line-through text-[#6B655E] dark:text-[#A39D93]'
                                : 'text-[#1C1917] dark:text-[#F4F1EC]'
                            }`}
                          >
                            {topic.title}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93] shrink-0">
                          {formatDurationShort(topic.loggedSeconds)}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-6 pt-4 border-t border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  const g = inspectedEval.goal;
                  setInspectGoalId(null);
                  onEditGoal(g);
                }}
                className="min-h-[48px] px-3 rounded-xl text-sm font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] cursor-pointer"
              >
                Edit goal settings
              </button>
              <button
                type="button"
                onClick={() => setInspectGoalId(null)}
                className="min-h-[48px] px-5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Quick Focus Breathing Overlay */}
      <AnimatePresence>
        {showQuickFocus && (
          <QuickFocusBreathingOverlay
            key="quick-focus-overlay"
            onClose={() => setShowQuickFocus(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
