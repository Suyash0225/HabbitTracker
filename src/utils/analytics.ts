import { DailyLog, Goal, GoalScheduleSnapshot, ScheduleConfig } from '../types';
import { addDays, getWeekday, todayKey } from './date';

export function makeLogKey(dateKey: string, goalId: string): string {
  return `${dateKey}::${goalId}`;
}

export function getEffectiveSnapshot(goal: Goal, dateKey: string): GoalScheduleSnapshot | null {
  if (!goal.scheduleHistory || goal.scheduleHistory.length === 0) {
    if (dateKey < goal.createdDate) return null;
    return {
      effectiveFrom: goal.createdDate,
      schedule: goal.schedule,
      targetType: goal.targetType,
      targetValue: goal.targetValue,
      unitLabel: goal.unitLabel,
      status: goal.status,
    };
  }

  let matched: GoalScheduleSnapshot | null = null;
  for (const snap of goal.scheduleHistory) {
    if (snap.effectiveFrom <= dateKey) {
      if (!matched || snap.effectiveFrom >= matched.effectiveFrom) {
        matched = snap;
      }
    }
  }
  return matched;
}

export function matchesSchedule(schedule: ScheduleConfig, dateKey: string): boolean {
  if (schedule.type === 'daily') return true;
  if (schedule.type === 'one-time') {
    return schedule.oneTimeDate === dateKey;
  }
  if (schedule.type === 'weekdays') {
    const wd = getWeekday(dateKey);
    return (schedule.weekdays ?? []).includes(wd);
  }
  return false;
}

export function isLogComplete(
  log: DailyLog | undefined,
  targetType: Goal['targetType'],
  targetValue: number
): boolean {
  if (!log) return false;
  if (targetType === 'done') return Boolean(log.completed);
  if (targetType === 'count') return log.countValue >= targetValue;
  if (targetType === 'duration') return log.durationSeconds >= targetValue * 60;
  return false;
}

export function getGoalProgressFraction(
  log: DailyLog | undefined,
  targetType: Goal['targetType'],
  targetValue: number
): number {
  if (!log) return 0;
  if (targetType === 'done') return log.completed ? 1 : 0;
  if (targetType === 'count') {
    if (targetValue <= 0) return 1;
    return Math.min(1, log.countValue / targetValue);
  }
  if (targetType === 'duration') {
    const targetSeconds = targetValue * 60;
    if (targetSeconds <= 0) return 1;
    return Math.min(1, log.durationSeconds / targetSeconds);
  }
  return 0;
}

export interface ScheduledGoalEvaluation {
  goal: Goal;
  snapshot: GoalScheduleSnapshot;
  log?: DailyLog;
  isComplete: boolean;
  progressFraction: number;
}

/**
 * Evaluates all goals due on a specific dateKey.
 * Preserves historical completed records even if a goal was later paused, archived, or rescheduled.
 */
export function evaluateDayGoals(
  goals: Goal[],
  logs: Record<string, DailyLog>,
  dateKey: string
): ScheduledGoalEvaluation[] {
  const results: ScheduledGoalEvaluation[] = [];

  for (const goal of goals) {
    const log = logs[makeLogKey(dateKey, goal.id)];
    const snap = getEffectiveSnapshot(goal, dateKey);

    if (snap) {
      const scheduledToday = matchesSchedule(snap.schedule, dateKey);
      const complete = isLogComplete(log, snap.targetType, snap.targetValue);

      // Include if active and scheduled, OR if a historical log already exists for this date
      const hasLoggedProgress = Boolean(
        log && (log.completed || log.countValue > 0 || log.durationSeconds > 0)
      );

      if (snap.status === 'active' && scheduledToday) {
        results.push({
          goal,
          snapshot: snap,
          log,
          isComplete: complete,
          progressFraction: getGoalProgressFraction(log, snap.targetType, snap.targetValue),
        });
      } else if (hasLoggedProgress && scheduledToday) {
        // Goal was paused/archived after user already logged progress on this date; preserve record.
        results.push({
          goal,
          snapshot: snap,
          log,
          isComplete: complete,
          progressFraction: getGoalProgressFraction(log, snap.targetType, snap.targetValue),
        });
      }
    } else if (log && (log.completed || log.countValue > 0 || log.durationSeconds > 0)) {
      // Retroactive log entered on a date prior to createdDate
      const fallbackSnap: GoalScheduleSnapshot = {
        effectiveFrom: dateKey,
        schedule: goal.schedule,
        targetType: goal.targetType,
        targetValue: goal.targetValue,
        unitLabel: goal.unitLabel,
        status: goal.status,
      };
      results.push({
        goal,
        snapshot: fallbackSnap,
        log,
        isComplete: isLogComplete(log, fallbackSnap.targetType, fallbackSnap.targetValue),
        progressFraction: getGoalProgressFraction(log, fallbackSnap.targetType, fallbackSnap.targetValue),
      });
    }
  }

  return results;
}

export interface DayChartPoint {
  dateKey: string;
  due: number;
  completed: number;
  isFuture: boolean;
  isRestDay: boolean;
  ratio: number;
}

export interface GoalPeriodBreakdown {
  goal: Goal;
  dueCount: number;
  completedCount: number;
  consistencyPct: number | null;
  totalDurationSeconds: number;
  totalCount: number;
}

export interface MissedReasonSummary {
  reason: string;
  count: number;
  goals: string[];
}

export interface PeriodAnalytics {
  dueTotal: number;
  completedTotal: number;
  consistencyPct: number | null; // null => "No tasks due yet"
  ratingOutOf10: number | null;
  totalFocusedSeconds: number;
  studySeconds: number;
  exerciseSeconds: number;
  completedTopicsInPeriod: Array<{ goalName: string; subject: string; topicTitle: string; completedDate?: string }>;
  totalCompletedTopicsAllTime: number;
  totalTopicsAllTime: number;
  dailyPoints: DayChartPoint[];
  goalBreakdown: GoalPeriodBreakdown[];
  missedReasons: MissedReasonSummary[];
}

export function computePeriodAnalytics(
  goals: Goal[],
  logs: Record<string, DailyLog>,
  dateKeys: string[],
  currentTodayKey: string = todayKey()
): PeriodAnalytics {
  let dueTotal = 0;
  let completedTotal = 0;
  let totalFocusedSeconds = 0;
  let studySeconds = 0;
  let exerciseSeconds = 0;

  const perGoalMap = new Map<
    string,
    { dueCount: number; completedCount: number; totalDurationSeconds: number; totalCount: number }
  >();

  for (const g of goals) {
    perGoalMap.set(g.id, {
      dueCount: 0,
      completedCount: 0,
      totalDurationSeconds: 0,
      totalCount: 0,
    });
  }

  const missedReasonMap = new Map<string, { label: string; count: number; goals: Set<string> }>();

  const dailyPoints: DayChartPoint[] = dateKeys.map((dateKey) => {
    const isFuture = dateKey > currentTodayKey;
    if (isFuture) {
      return {
        dateKey,
        due: 0,
        completed: 0,
        isFuture: true,
        isRestDay: false,
        ratio: 0,
      };
    }

    const evals = evaluateDayGoals(goals, logs, dateKey);
    const due = evals.length;
    const completed = evals.filter((e) => e.isComplete).length;

    dueTotal += due;
    completedTotal += completed;

    for (const ev of evals) {
      const entry = perGoalMap.get(ev.goal.id);
      if (entry) {
        entry.dueCount += 1;
        if (ev.isComplete) entry.completedCount += 1;
        entry.totalDurationSeconds += ev.log?.durationSeconds ?? 0;
        entry.totalCount += ev.log?.countValue ?? 0;
      }
      const loggedSec = ev.log?.durationSeconds ?? 0;
      totalFocusedSeconds += loggedSec;
      if (ev.goal.category === 'Study') {
        studySeconds += loggedSec;
      } else if (ev.goal.category === 'Exercise') {
        exerciseSeconds += loggedSec;
      }

      // Collect optional missed-task reason (purely informational; never alters score)
      const rawReason = ev.log?.missedReason?.trim();
      if (!ev.isComplete && rawReason) {
        const key = rawReason.toLowerCase();
        const existing = missedReasonMap.get(key);
        if (existing) {
          existing.count += 1;
          existing.goals.add(ev.goal.name);
        } else {
          missedReasonMap.set(key, {
            label: rawReason,
            count: 1,
            goals: new Set([ev.goal.name]),
          });
        }
      }
    }

    return {
      dateKey,
      due,
      completed,
      isFuture: false,
      isRestDay: due === 0,
      ratio: due > 0 ? completed / due : 0,
    };
  });

  const dateSet = new Set(dateKeys.filter((d) => d <= currentTodayKey));
  const completedTopicsInPeriod: PeriodAnalytics['completedTopicsInPeriod'] = [];
  let totalCompletedTopicsAllTime = 0;
  let totalTopicsAllTime = 0;

  for (const goal of goals) {
    for (const topic of goal.topics) {
      totalTopicsAllTime += 1;
      if (topic.completed) {
        totalCompletedTopicsAllTime += 1;
        if (topic.completedDate && dateSet.has(topic.completedDate)) {
          completedTopicsInPeriod.push({
            goalName: goal.name,
            subject: goal.studySubject || goal.name,
            topicTitle: topic.title,
            completedDate: topic.completedDate,
          });
        }
      }
    }
  }

  const consistencyPct = dueTotal > 0 ? (completedTotal / dueTotal) * 100 : null;
  const ratingOutOf10 = consistencyPct !== null ? consistencyPct / 10 : null;

  const goalBreakdown: GoalPeriodBreakdown[] = goals
    .map((goal) => {
      const stats = perGoalMap.get(goal.id)!;
      return {
        goal,
        dueCount: stats.dueCount,
        completedCount: stats.completedCount,
        consistencyPct: stats.dueCount > 0 ? (stats.completedCount / stats.dueCount) * 100 : null,
        totalDurationSeconds: stats.totalDurationSeconds,
        totalCount: stats.totalCount,
      };
    })
    .filter((item) => item.dueCount > 0 || item.goal.status === 'active');

  const missedReasons: MissedReasonSummary[] = Array.from(missedReasonMap.values())
    .map((item) => ({
      reason: item.label,
      count: item.count,
      goals: Array.from(item.goals),
    }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

  return {
    dueTotal,
    completedTotal,
    consistencyPct,
    ratingOutOf10,
    totalFocusedSeconds,
    studySeconds,
    exerciseSeconds,
    completedTopicsInPeriod,
    totalCompletedTopicsAllTime,
    totalTopicsAllTime,
    dailyPoints,
    goalBreakdown,
    missedReasons,
  };
}

/**
 * Counts consecutive scheduled days on which all planned tasks were completed,
 * skipping rest days (days with 0 scheduled tasks).
 * If today has scheduled tasks that are still in progress, streak continues from yesterday
 * without prematurely zeroing out until the day passes incomplete.
 */
export function computeCurrentStreak(
  goals: Goal[],
  logs: Record<string, DailyLog>,
  currentTodayKey: string = todayKey()
): number {
  if (goals.length === 0) return 0;

  const earliestCreated = goals.reduce(
    (min, g) => (g.createdDate < min ? g.createdDate : min),
    currentTodayKey
  );

  // Also check earliest log date in case user logged retroactively
  let earliest = earliestCreated;
  for (const log of Object.values(logs)) {
    if (log.dateKey < earliest) earliest = log.dateKey;
  }

  let streak = 0;
  let cursor = currentTodayKey;
  let safetyCounter = 0;

  while (cursor >= earliest && safetyCounter < 400) {
    safetyCounter += 1;
    const evals = evaluateDayGoals(goals, logs, cursor);
    const due = evals.length;

    if (due === 0) {
      // Rest day: skip without breaking streak
      cursor = addDays(cursor, -1);
      continue;
    }

    const completed = evals.filter((e) => e.isComplete).length;
    if (completed === due) {
      streak += 1;
      cursor = addDays(cursor, -1);
      continue;
    }

    // Today is still in progress: don't count today yet, check yesterday onward
    if (cursor === currentTodayKey) {
      cursor = addDays(cursor, -1);
      continue;
    }

    // Past scheduled day was incomplete -> streak ends
    break;
  }

  return streak;
}

export interface HabitStreakStats {
  currentStreak: number;
  bestStreak: number;
  milestoneDates: Record<number, string>;
}

/**
 * Computes current streak, longest-ever streak, and first date each streak milestone
 * was reached across scheduled habit days (skipping rest days with 0 scheduled tasks).
 */
export function computeHabitStreakStats(
  goals: Goal[],
  logs: Record<string, DailyLog>,
  currentTodayKey: string = todayKey(),
  thresholds: number[] = [3, 7, 14, 30]
): HabitStreakStats {
  const currentStreak = computeCurrentStreak(goals, logs, currentTodayKey);
  if (goals.length === 0) {
    return { currentStreak: 0, bestStreak: 0, milestoneDates: {} };
  }

  let earliest = goals.reduce(
    (min, g) => (g.createdDate < min ? g.createdDate : min),
    currentTodayKey
  );
  for (const log of Object.values(logs)) {
    if (log.dateKey < earliest) earliest = log.dateKey;
  }

  // Clamp scan window to at most 400 days back for performance safety
  const floorDate = addDays(currentTodayKey, -400);
  if (earliest < floorDate) earliest = floorDate;

  let bestStreak = currentStreak;
  let running = 0;
  const milestoneDates: Record<number, string> = {};
  let cursor = earliest;
  let safetyCounter = 0;

  while (cursor <= currentTodayKey && safetyCounter < 410) {
    safetyCounter += 1;
    const evals = evaluateDayGoals(goals, logs, cursor);
    const due = evals.length;

    if (due === 0) {
      // Rest day does not increment or break streak
      cursor = addDays(cursor, 1);
      continue;
    }

    const completed = evals.filter((e) => e.isComplete).length;
    if (completed === due) {
      running += 1;
      if (running > bestStreak) {
        bestStreak = running;
      }
      for (const target of thresholds) {
        if (running >= target && !milestoneDates[target]) {
          milestoneDates[target] = cursor;
        }
      }
    } else if (cursor < currentTodayKey) {
      running = 0;
    }

    cursor = addDays(cursor, 1);
  }

  return {
    currentStreak,
    bestStreak,
    milestoneDates,
  };
}

