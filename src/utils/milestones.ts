import { DailyLog, Goal, PhoneDetoxState, VoiceMasteryState } from '../types';
import { computeHabitStreakStats } from './analytics';
import { addDays, todayKey } from './date';
import { computeDetoxStats } from './phoneDetox';
import { countVoiceChecks, VOICE_MASTERY_GOAL_ID } from './voiceMastery';

export type MilestoneCategory = 'habits' | 'voice' | 'detox';

export type MilestoneIconId =
  | 'flame'
  | 'calendar-check'
  | 'shield'
  | 'trophy'
  | 'wind'
  | 'mic'
  | 'audio-lines'
  | 'award'
  | 'smartphone-off'
  | 'moon'
  | 'pause-circle'
  | 'shield-check';

export interface MilestoneBadgeStatus {
  id: string;
  category: MilestoneCategory;
  title: string;
  description: string;
  targetValue: number;
  unitShort: string;
  unitLabel: string;
  icon: MilestoneIconId;
  unlocked: boolean;
  unlockedDateKey: string | null;
  currentValue: number;
  bestValue: number;
  progressValue: number;
  progressPct: number;
  remainingValue: number;
}

export interface MilestoneOverview {
  badges: MilestoneBadgeStatus[];
  unlockedCount: number;
  totalCount: number;
  habitCurrentStreak: number;
  habitBestStreak: number;
  voiceCurrentStreak: number;
  voiceBestStreak: number;
  detoxSunsetStreak: number;
  detoxUnderLimitStreak: number;
  nextMilestone: MilestoneBadgeStatus | null;
}

interface VoiceActivityStreakStats {
  currentStreak: number;
  bestStreak: number;
  milestoneDates: Record<number, string>;
}

const STREAK_THRESHOLDS = [3, 7, 14, 30];

export function computeVoiceActivityStreakStats(
  voiceMastery: VoiceMasteryState | undefined,
  logs: Record<string, DailyLog>,
  referenceToday: string = todayKey()
): VoiceActivityStreakStats {
  const activeDateSet = new Set<string>();

  if (voiceMastery) {
    for (const [dateKey, check] of Object.entries(voiceMastery.dailyChecks ?? {})) {
      if (dateKey <= referenceToday && countVoiceChecks(check) > 0) {
        activeDateSet.add(dateKey);
      }
    }
    for (const session of voiceMastery.realSpeakingSessions ?? []) {
      if (session.dateKey <= referenceToday) {
        activeDateSet.add(session.dateKey);
      }
    }
  }

  for (const log of Object.values(logs)) {
    if (
      log.goalId === VOICE_MASTERY_GOAL_ID &&
      log.dateKey <= referenceToday &&
      (log.completed || log.durationSeconds > 0 || log.countValue > 0)
    ) {
      activeDateSet.add(log.dateKey);
    }
  }

  const activeDates = Array.from(activeDateSet).sort();
  if (activeDates.length === 0) {
    return { currentStreak: 0, bestStreak: 0, milestoneDates: {} };
  }

  let currentStreak = 0;
  let cursor = activeDateSet.has(referenceToday)
    ? referenceToday
    : addDays(referenceToday, -1);

  while (activeDateSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  let bestStreak = 0;
  let running = 0;
  let prevDate: string | null = null;
  const milestoneDates: Record<number, string> = {};

  for (const dateKey of activeDates) {
    if (prevDate && addDays(prevDate, 1) === dateKey) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) {
      bestStreak = running;
    }
    for (const target of STREAK_THRESHOLDS) {
      if (running >= target && !milestoneDates[target]) {
        milestoneDates[target] = dateKey;
      }
    }
    prevDate = dateKey;
  }

  return {
    currentStreak,
    bestStreak,
    milestoneDates,
  };
}

interface MilestoneDefinition {
  id: string;
  category: MilestoneCategory;
  title: string;
  description: string;
  targetValue: number;
  unitShort: string;
  unitLabel: string;
  icon: MilestoneIconId;
  metricKey:
    | 'habit-streak'
    | 'voice-streak'
    | 'detox-under-limit'
    | 'detox-sunset'
    | 'detox-urges'
    | 'detox-focus-min';
}

const MILESTONE_DEFINITIONS: MilestoneDefinition[] = [
  // Habits streak track
  {
    id: 'habit-streak-3',
    category: 'habits',
    title: '3-Day Spark',
    description: 'Complete all scheduled habits 3 consecutive days.',
    targetValue: 3,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'flame',
    metricKey: 'habit-streak',
  },
  {
    id: 'habit-streak-7',
    category: 'habits',
    title: 'Weekly Rhythm',
    description: 'Hold a 7-day consecutive habit completion streak.',
    targetValue: 7,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'calendar-check',
    metricKey: 'habit-streak',
  },
  {
    id: 'habit-streak-14',
    category: 'habits',
    title: 'Fortnight Focus',
    description: 'Stay consistent across 14 consecutive habit days.',
    targetValue: 14,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'shield',
    metricKey: 'habit-streak',
  },
  {
    id: 'habit-streak-30',
    category: 'habits',
    title: '30-Day Iron Habit',
    description: 'Complete 30 consecutive scheduled habit days.',
    targetValue: 30,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'trophy',
    metricKey: 'habit-streak',
  },
  // Voice practice streak track
  {
    id: 'voice-streak-3',
    category: 'voice',
    title: 'Warm-up Ignition',
    description: 'Practice voice warm-ups or speaking 3 days in a row.',
    targetValue: 3,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'wind',
    metricKey: 'voice-streak',
  },
  {
    id: 'voice-streak-7',
    category: 'voice',
    title: 'Steady Speaker',
    description: 'Maintain a 7-day consecutive voice practice streak.',
    targetValue: 7,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'mic',
    metricKey: 'voice-streak',
  },
  {
    id: 'voice-streak-14',
    category: 'voice',
    title: 'Resonance Builder',
    description: 'Log 14 consecutive days of daily voice practice.',
    targetValue: 14,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'audio-lines',
    metricKey: 'voice-streak',
  },
  {
    id: 'voice-streak-30',
    category: 'voice',
    title: '30-Day Vocal Mastery',
    description: 'Sustain a 30-day consecutive voice training streak.',
    targetValue: 30,
    unitShort: 'd',
    unitLabel: 'day streak',
    icon: 'award',
    metricKey: 'voice-streak',
  },
  // Phone Detox & Focus Shield milestones
  {
    id: 'detox-under-limit-3',
    category: 'detox',
    title: '3-Day Screen Control',
    description: 'Stay within your daily screen-time budget 3 consecutive days.',
    targetValue: 3,
    unitShort: 'd',
    unitLabel: 'days under limit',
    icon: 'smartphone-off',
    metricKey: 'detox-under-limit',
  },
  {
    id: 'detox-sunset-7',
    category: 'detox',
    title: '7-Night Digital Sunset',
    description: 'Put your phone away on time for 7 consecutive nights.',
    targetValue: 7,
    unitShort: 'n',
    unitLabel: 'nights kept',
    icon: 'moon',
    metricKey: 'detox-sunset',
  },
  {
    id: 'detox-urges-10',
    category: 'detox',
    title: 'Scroll Breaker',
    description: 'Beat 10 mindless scrolling urges using the 60s Urge Pause.',
    targetValue: 10,
    unitShort: '',
    unitLabel: 'urges resisted',
    icon: 'pause-circle',
    metricKey: 'detox-urges',
  },
  {
    id: 'detox-focus-180',
    category: 'detox',
    title: 'Focus Shield Pro',
    description: 'Accumulate 180 minutes (3h) of Phone-Free Focus Shield sessions.',
    targetValue: 180,
    unitShort: 'm',
    unitLabel: 'min phone-free',
    icon: 'shield-check',
    metricKey: 'detox-focus-min',
  },
];

export function evaluateMilestoneBadges(
  goals: Goal[],
  logs: Record<string, DailyLog>,
  voiceMastery?: VoiceMasteryState,
  phoneDetox?: PhoneDetoxState,
  referenceToday: string = todayKey()
): MilestoneOverview {
  const habitStats = computeHabitStreakStats(goals, logs, referenceToday, STREAK_THRESHOLDS);
  const voiceStats = computeVoiceActivityStreakStats(voiceMastery, logs, referenceToday);
  const detoxStats = computeDetoxStats(phoneDetox, referenceToday);

  const badges: MilestoneBadgeStatus[] = MILESTONE_DEFINITIONS.map((def) => {
    let currentValue = 0;
    let bestValue = 0;
    let unlockedDateKey: string | null = null;

    switch (def.metricKey) {
      case 'habit-streak':
        currentValue = habitStats.currentStreak;
        bestValue = habitStats.bestStreak;
        unlockedDateKey = habitStats.milestoneDates[def.targetValue] ?? null;
        break;
      case 'voice-streak':
        currentValue = voiceStats.currentStreak;
        bestValue = voiceStats.bestStreak;
        unlockedDateKey = voiceStats.milestoneDates[def.targetValue] ?? null;
        break;
      case 'detox-under-limit':
        currentValue = detoxStats.underLimitCurrentStreak;
        bestValue = detoxStats.underLimitBestStreak;
        unlockedDateKey = detoxStats.underLimitMilestoneDates[def.targetValue] ?? null;
        break;
      case 'detox-sunset':
        currentValue = detoxStats.sunsetCurrentStreak;
        bestValue = detoxStats.sunsetBestStreak;
        unlockedDateKey = detoxStats.sunsetMilestoneDates[def.targetValue] ?? null;
        break;
      case 'detox-urges':
        currentValue = detoxStats.totalUrgesResisted;
        bestValue = detoxStats.totalUrgesResisted;
        break;
      case 'detox-focus-min':
        currentValue = detoxStats.totalFocusMinutes;
        bestValue = detoxStats.totalFocusMinutes;
        break;
    }

    const unlocked = bestValue >= def.targetValue;
    const progressValue = unlocked
      ? def.targetValue
      : Math.min(def.targetValue, Math.max(currentValue, bestValue));
    const progressPct = Math.min(100, Math.round((progressValue / def.targetValue) * 100));
    const remainingValue = unlocked ? 0 : Math.max(1, def.targetValue - currentValue);

    return {
      id: def.id,
      category: def.category,
      title: def.title,
      description: def.description,
      targetValue: def.targetValue,
      unitShort: def.unitShort,
      unitLabel: def.unitLabel,
      icon: def.icon,
      unlocked,
      unlockedDateKey: unlocked ? unlockedDateKey : null,
      currentValue,
      bestValue,
      progressValue,
      progressPct,
      remainingValue,
    };
  });

  const unlockedCount = badges.filter((b) => b.unlocked).length;

  const locked = badges.filter((b) => !b.unlocked);
  locked.sort((a, b) => {
    const aRatio = a.progressValue / a.targetValue;
    const bRatio = b.progressValue / b.targetValue;
    return bRatio - aRatio || a.remainingValue - b.remainingValue;
  });
  const nextMilestone = locked[0] ?? null;

  return {
    badges,
    unlockedCount,
    totalCount: badges.length,
    habitCurrentStreak: habitStats.currentStreak,
    habitBestStreak: habitStats.bestStreak,
    voiceCurrentStreak: voiceStats.currentStreak,
    voiceBestStreak: voiceStats.bestStreak,
    detoxSunsetStreak: detoxStats.sunsetCurrentStreak,
    detoxUnderLimitStreak: detoxStats.underLimitCurrentStreak,
    nextMilestone,
  };
}
