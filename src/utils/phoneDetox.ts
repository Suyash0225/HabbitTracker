import {
  PhoneDetoxDailyLog,
  PhoneDetoxState,
} from '../types';
import { addDays, MONTH_NAMES, parseDateKey, todayKey } from './date';

export const DEFAULT_DAILY_BUDGET_MINUTES = 90;
export const DEFAULT_DIGITAL_SUNSET_TIME = '22:30';
export const DEFAULT_DIGITAL_SUNSET_MESSAGE =
  'Phone charging par rakho — kal subah fresh uthna hai.';

export const DISTRACTING_APP_OPTIONS = [
  'Instagram',
  'YouTube',
  'WhatsApp',
  'X / Reddit',
  'Games',
  'Other',
] as const;

export const URGE_TRIGGERS = [
  { id: 'boredom', label: 'Boredom / Khaali time' },
  { id: 'reels', label: 'Bas 2 min reels dekhni thi' },
  { id: 'stress', label: 'Thakaan / Stress' },
  { id: 'habit', label: 'Bina soche phone utha liya' },
] as const;

export const FOCUS_SHIELD_PRESETS = [15, 30, 45, 60] as const;

export function createDefaultPhoneDetoxState(): PhoneDetoxState {
  return {
    dailyBudgetMinutes: DEFAULT_DAILY_BUDGET_MINUTES,
    digitalSunsetEnabled: true,
    digitalSunsetTimeHHMM: DEFAULT_DIGITAL_SUNSET_TIME,
    digitalSunsetMessage: DEFAULT_DIGITAL_SUNSET_MESSAGE,
    dailyLogs: {},
    recentFocusSessions: [],
    recentUrgePauses: [],
  };
}

export function getOrCreateDetoxDailyLog(
  detox: PhoneDetoxState,
  dateKey: string
): PhoneDetoxDailyLog {
  const existing = detox.dailyLogs[dateKey];
  if (existing) return existing;
  return {
    dateKey,
    screenTimeMinutes: null,
    focusMinutes: 0,
    cleanFocusSessions: 0,
    distractionSlips: 0,
    urgesResisted: 0,
    digitalSunsetKept: false,
    updatedAt: new Date().toISOString(),
  };
}

export interface DetoxStreakMetrics {
  underLimitCurrentStreak: number;
  underLimitBestStreak: number;
  underLimitMilestoneDates: Record<number, string>;
  sunsetCurrentStreak: number;
  sunsetBestStreak: number;
  sunsetMilestoneDates: Record<number, string>;
  totalUrgesResisted: number;
  totalFocusMinutes: number;
  totalCleanSessions: number;
}

function computeDateSetStreaks(
  dateSet: Set<string>,
  referenceToday: string,
  thresholds: number[]
): { current: number; best: number; milestoneDates: Record<number, string> } {
  const sorted = Array.from(dateSet)
    .filter((d) => d <= referenceToday)
    .sort();
  if (sorted.length === 0) {
    return { current: 0, best: 0, milestoneDates: {} };
  }

  let current = 0;
  let cursor = dateSet.has(referenceToday) ? referenceToday : addDays(referenceToday, -1);
  while (dateSet.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  let best = 0;
  let running = 0;
  let prev: string | null = null;
  const milestoneDates: Record<number, string> = {};

  for (const d of sorted) {
    if (prev && addDays(prev, 1) === d) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > best) best = running;
    for (const target of thresholds) {
      if (running >= target && !milestoneDates[target]) {
        milestoneDates[target] = d;
      }
    }
    prev = d;
  }

  return { current, best, milestoneDates };
}

export function computeDetoxStats(
  detox: PhoneDetoxState | undefined,
  referenceToday: string = todayKey()
): DetoxStreakMetrics {
  if (!detox) {
    return {
      underLimitCurrentStreak: 0,
      underLimitBestStreak: 0,
      underLimitMilestoneDates: {},
      sunsetCurrentStreak: 0,
      sunsetBestStreak: 0,
      sunsetMilestoneDates: {},
      totalUrgesResisted: 0,
      totalFocusMinutes: 0,
      totalCleanSessions: 0,
    };
  }

  const underLimitDates = new Set<string>();
  const sunsetDates = new Set<string>();
  let totalUrgesResisted = 0;
  let totalFocusMinutes = 0;
  let totalCleanSessions = 0;

  for (const [dateKey, entry] of Object.entries(detox.dailyLogs ?? {})) {
    if (dateKey > referenceToday) continue;
    if (
      typeof entry.screenTimeMinutes === 'number' &&
      entry.screenTimeMinutes <= detox.dailyBudgetMinutes
    ) {
      underLimitDates.add(dateKey);
    }
    if (entry.digitalSunsetKept) {
      sunsetDates.add(dateKey);
    }
    totalUrgesResisted += Math.max(0, entry.urgesResisted || 0);
    totalFocusMinutes += Math.max(0, entry.focusMinutes || 0);
    totalCleanSessions += Math.max(0, entry.cleanFocusSessions || 0);
  }

  const underLimit = computeDateSetStreaks(underLimitDates, referenceToday, [3, 7, 14, 30]);
  const sunset = computeDateSetStreaks(sunsetDates, referenceToday, [3, 7, 14, 30]);

  return {
    underLimitCurrentStreak: underLimit.current,
    underLimitBestStreak: underLimit.best,
    underLimitMilestoneDates: underLimit.milestoneDates,
    sunsetCurrentStreak: sunset.current,
    sunsetBestStreak: sunset.best,
    sunsetMilestoneDates: sunset.milestoneDates,
    totalUrgesResisted,
    totalFocusMinutes: Math.round(totalFocusMinutes),
    totalCleanSessions,
  };
}

export interface Detox30DayPoint {
  dateKey: string;
  shortLabel: string;
  screenTimeMinutes: number | null;
  screenTimeBarValue: number;
  overBudget: boolean;
  focusMinutes: number;
  urgesResisted: number;
  distractionSlips: number;
  digitalSunsetKept: boolean;
  topDistractingApp?: string;
  isToday: boolean;
}

export interface Detox30DaySummary {
  points: Detox30DayPoint[];
  budgetMinutes: number;
  loggedDays: number;
  underBudgetDays: number;
  averageScreenMinutes: number | null;
  totalFocusMinutes30d: number;
  totalUrgesResisted30d: number;
  sunsetKeptDays30d: number;
  maxMinutes: number;
}

export function buildDetox30DayTrend(
  detox: PhoneDetoxState,
  referenceToday: string = todayKey()
): Detox30DaySummary {
  const budget = Math.max(15, detox.dailyBudgetMinutes || DEFAULT_DAILY_BUDGET_MINUTES);
  const points: Detox30DayPoint[] = [];

  let loggedDays = 0;
  let underBudgetDays = 0;
  let sumScreenMinutes = 0;
  let totalFocusMinutes30d = 0;
  let totalUrgesResisted30d = 0;
  let sunsetKeptDays30d = 0;
  let maxMinutes = budget;

  for (let offset = -29; offset <= 0; offset++) {
    const dateKey = addDays(referenceToday, offset);
    const dt = parseDateKey(dateKey);
    const shortLabel = `${MONTH_NAMES[dt.getMonth()].slice(0, 3)} ${dt.getDate()}`;
    const entry = detox.dailyLogs?.[dateKey];

    const screenTimeMinutes =
      typeof entry?.screenTimeMinutes === 'number' && Number.isFinite(entry.screenTimeMinutes)
        ? Math.max(0, Math.round(entry.screenTimeMinutes))
        : null;
    const focusMinutes = Math.max(0, Math.round(entry?.focusMinutes ?? 0));
    const urgesResisted = Math.max(0, Math.round(entry?.urgesResisted ?? 0));
    const distractionSlips = Math.max(0, Math.round(entry?.distractionSlips ?? 0));
    const digitalSunsetKept = Boolean(entry?.digitalSunsetKept);

    const overBudget = screenTimeMinutes !== null && screenTimeMinutes > budget;

    if (screenTimeMinutes !== null) {
      loggedDays += 1;
      sumScreenMinutes += screenTimeMinutes;
      if (!overBudget) underBudgetDays += 1;
      if (screenTimeMinutes > maxMinutes) maxMinutes = screenTimeMinutes;
    }
    if (focusMinutes > maxMinutes) maxMinutes = focusMinutes;

    totalFocusMinutes30d += focusMinutes;
    totalUrgesResisted30d += urgesResisted;
    if (digitalSunsetKept) sunsetKeptDays30d += 1;

    points.push({
      dateKey,
      shortLabel,
      screenTimeMinutes,
      screenTimeBarValue: screenTimeMinutes ?? 0,
      overBudget,
      focusMinutes,
      urgesResisted,
      distractionSlips,
      digitalSunsetKept,
      topDistractingApp: entry?.topDistractingApp,
      isToday: offset === 0,
    });
  }

  return {
    points,
    budgetMinutes: budget,
    loggedDays,
    underBudgetDays,
    averageScreenMinutes: loggedDays > 0 ? Math.round(sumScreenMinutes / loggedDays) : null,
    totalFocusMinutes30d,
    totalUrgesResisted30d,
    sunsetKeptDays30d,
    maxMinutes,
  };
}
