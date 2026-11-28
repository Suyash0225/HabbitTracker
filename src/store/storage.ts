import { Goal, PersistedState } from '../types';
import { todayKey } from '../utils/date';

const STORAGE_KEY = 'daymark.offline.state.v1';

export function createStarterGoals(createdDate: string = todayKey()): Goal[] {
  const wakeUp: Goal = {
    id: 'goal-wakeup-630',
    name: 'Wake up at 6:30 AM',
    category: 'Morning Routine',
    targetType: 'done',
    targetValue: 1,
    unitLabel: 'time',
    schedule: { type: 'daily' },
    status: 'active',
    createdDate,
    reminder: {
      enabled: true,
      timeHHMM: '06:30',
      isWakeUpAlarm: true,
      toneId: 'classic-alarm',
    },
    topics: [],
    scheduleHistory: [
      {
        effectiveFrom: createdDate,
        schedule: { type: 'daily' },
        targetType: 'done',
        targetValue: 1,
        unitLabel: 'time',
        status: 'active',
      },
    ],
  };

  const water: Goal = {
    id: 'goal-water-8',
    name: 'Drink 8 glasses of water',
    category: 'Custom',
    customCategoryName: 'Hydration',
    targetType: 'count',
    targetValue: 8,
    unitLabel: 'glass',
    schedule: { type: 'daily' },
    status: 'active',
    createdDate,
    reminder: {
      enabled: false,
      timeHHMM: '10:00',
      isWakeUpAlarm: false,
      toneId: 'chime',
    },
    topics: [],
    scheduleHistory: [
      {
        effectiveFrom: createdDate,
        schedule: { type: 'daily' },
        targetType: 'count',
        targetValue: 8,
        unitLabel: 'glass',
        status: 'active',
      },
    ],
  };

  const playwright: Goal = {
    id: 'goal-study-playwright',
    name: 'Study Playwright for 45 minutes',
    category: 'Study',
    targetType: 'duration',
    targetValue: 45,
    unitLabel: 'min',
    schedule: { type: 'daily' },
    status: 'active',
    createdDate,
    reminder: {
      enabled: true,
      timeHHMM: '19:30',
      isWakeUpAlarm: false,
      toneId: 'sunrise',
    },
    studySubject: 'Playwright',
    topics: [
      { id: 'topic-pw-locators', title: 'Locators', completed: false, loggedSeconds: 0 },
      { id: 'topic-pw-assertions', title: 'Assertions', completed: false, loggedSeconds: 0 },
      { id: 'topic-pw-fixtures', title: 'Fixtures', completed: false, loggedSeconds: 0 },
    ],
    scheduleHistory: [
      {
        effectiveFrom: createdDate,
        schedule: { type: 'daily' },
        targetType: 'duration',
        targetValue: 45,
        unitLabel: 'min',
        status: 'active',
      },
    ],
  };

  const exercise: Goal = {
    id: 'goal-exercise-30',
    name: 'Exercise for 30 minutes',
    category: 'Exercise',
    targetType: 'duration',
    targetValue: 30,
    unitLabel: 'min',
    schedule: { type: 'weekdays', weekdays: [1, 3, 5] },
    status: 'active',
    createdDate,
    reminder: {
      enabled: true,
      timeHHMM: '18:00',
      isWakeUpAlarm: false,
      toneId: 'soft-pulse',
    },
    topics: [],
    scheduleHistory: [
      {
        effectiveFrom: createdDate,
        schedule: { type: 'weekdays', weekdays: [1, 3, 5] },
        targetType: 'duration',
        targetValue: 30,
        unitLabel: 'min',
        status: 'active',
      },
    ],
  };

  return [wakeUp, water, playwright, exercise];
}

function sanitizeDailyNotes(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value.length > 0) {
      result[key] = value;
    }
  }
  return result;
}

export function createInitialState(): PersistedState {
  return {
    version: 1,
    goals: createStarterGoals(todayKey()),
    logs: {},
    dailyNotes: {},
    activeTimer: null,
    lastStudyContext: null,
    preferences: {
      theme: 'light',
      defaultToneId: 'sunrise',
      vibrationEnabled: true,
    },
  };
}

export function loadPersistedState(): PersistedState {
  if (typeof window === 'undefined') {
    return createInitialState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialState();
      savePersistedState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed || !Array.isArray(parsed.goals)) {
      const initial = createInitialState();
      savePersistedState(initial);
      return initial;
    }
    return {
      version: parsed.version ?? 1,
      goals: parsed.goals,
      logs: parsed.logs && typeof parsed.logs === 'object' ? parsed.logs : {},
      dailyNotes: sanitizeDailyNotes(parsed.dailyNotes),
      activeTimer: parsed.activeTimer ?? null,
      lastStudyContext: parsed.lastStudyContext ?? null,
      preferences: {
        theme: parsed.preferences?.theme === 'dark' ? 'dark' : 'light',
        defaultToneId: parsed.preferences?.defaultToneId ?? 'sunrise',
        vibrationEnabled: parsed.preferences?.vibrationEnabled ?? true,
      },
    };
  } catch {
    return createInitialState();
  }
}

export function savePersistedState(state: PersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Handle storage quota silently
  }
}

export function validateImportedState(jsonText: string): PersistedState | null {
  try {
    const parsed = JSON.parse(jsonText) as Partial<PersistedState>;
    if (!parsed || !Array.isArray(parsed.goals) || typeof parsed.logs !== 'object') {
      return null;
    }
    return {
      version: 1,
      goals: parsed.goals,
      logs: parsed.logs ?? {},
      dailyNotes: sanitizeDailyNotes(parsed.dailyNotes),
      activeTimer: null,
      lastStudyContext: parsed.lastStudyContext ?? null,
      preferences: {
        theme: parsed.preferences?.theme === 'dark' ? 'dark' : 'light',
        defaultToneId: parsed.preferences?.defaultToneId ?? 'sunrise',
        vibrationEnabled: parsed.preferences?.vibrationEnabled ?? true,
      },
    };
  } catch {
    return null;
  }
}
