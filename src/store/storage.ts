import {
  Goal,
  PersistedState,
  VoiceCoachFeedback,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoiceMasteryState,
  VoicePracticeScript,
  WakeUpChallengeMode,
} from '../types';
import { todayKey } from '../utils/date';
import {
  createDefaultVoiceMasteryState,
  createVoiceMasteryGoal,
  DEFAULT_VOICE_DURATIONS,
  VOICE_MASTERY_GOAL_ID,
} from '../utils/voiceMastery';
import { DEFAULT_WAKEUP_MANTRA } from '../utils/wakeupChallenge';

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

  const voiceMasteryGoal = createVoiceMasteryGoal(createdDate);

  return [wakeUp, voiceMasteryGoal, water, playwright, exercise];
}

function ensureVoiceMasteryGoal(goals: Goal[]): Goal[] {
  if (goals.some((g) => g.id === VOICE_MASTERY_GOAL_ID)) {
    return goals;
  }
  return [...goals, createVoiceMasteryGoal(todayKey())];
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function sanitizeVoiceMastery(raw: unknown): VoiceMasteryState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultVoiceMasteryState();
  }
  const obj = raw as Record<string, unknown>;
  const rawDur = (obj.durations && typeof obj.durations === 'object'
    ? obj.durations
    : {}) as Record<string, unknown>;

  const durations: VoiceMasteryDurations = {
    warmupMin: clampInt(rawDur.warmupMin, DEFAULT_VOICE_DURATIONS.warmupMin, 1, 30),
    speakingMin: clampInt(rawDur.speakingMin, DEFAULT_VOICE_DURATIONS.speakingMin, 1, 30),
    readingMin: clampInt(rawDur.readingMin, DEFAULT_VOICE_DURATIONS.readingMin, 1, 60),
    recordingMaxSec: clampInt(rawDur.recordingMaxSec, DEFAULT_VOICE_DURATIONS.recordingMaxSec, 15, 180),
    guidedStepSec: clampInt(rawDur.guidedStepSec, DEFAULT_VOICE_DURATIONS.guidedStepSec, 15, 180),
  };

  const dailyChecks: Record<string, VoiceDailyChecklist> = {};
  if (obj.dailyChecks && typeof obj.dailyChecks === 'object' && !Array.isArray(obj.dailyChecks)) {
    for (const [k, v] of Object.entries(obj.dailyChecks as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const entry = v as Record<string, unknown>;
        dailyChecks[k] = {
          warmup: Boolean(entry.warmup),
          speaking: Boolean(entry.speaking),
          reading: Boolean(entry.reading),
        };
      }
    }
  }

  const dailyScripts: Record<string, VoicePracticeScript> = {};
  if (obj.dailyScripts && typeof obj.dailyScripts === 'object' && !Array.isArray(obj.dailyScripts)) {
    for (const [k, v] of Object.entries(obj.dailyScripts as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const entry = v as Record<string, unknown>;
        if (typeof entry.markedSentence === 'string' && typeof entry.spokenText === 'string') {
          dailyScripts[k] = {
            markedSentence: entry.markedSentence.slice(0, 1000),
            spokenText: entry.spokenText.slice(0, 1000),
            contextLabel: typeof entry.contextLabel === 'string' ? entry.contextLabel.slice(0, 80) : 'Interview Authority',
            deliveryTip: typeof entry.deliveryTip === 'string' ? entry.deliveryTip.slice(0, 300) : '',
            generatedAt: typeof entry.generatedAt === 'string' ? entry.generatedAt : new Date().toISOString(),
          };
        }
      }
    }
  }

  const feedbackHistory: Record<string, VoiceCoachFeedback> = {};
  if (obj.feedbackHistory && typeof obj.feedbackHistory === 'object' && !Array.isArray(obj.feedbackHistory)) {
    for (const [k, v] of Object.entries(obj.feedbackHistory as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const entry = v as Record<string, unknown>;
        if (typeof entry.rawFeedback === 'string' && entry.rawFeedback.trim().length > 0) {
          feedbackHistory[k] = {
            prompt: typeof entry.prompt === 'string' ? entry.prompt.slice(0, 500) : '',
            mode: entry.mode === 'audio' ? 'audio' : 'text',
            userText: typeof entry.userText === 'string' ? entry.userText.slice(0, 4000) : undefined,
            rawFeedback: entry.rawFeedback.slice(0, 10000),
            createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
          };
        }
      }
    }
  }

  return {
    durations,
    dailyChecks,
    dailyScripts,
    feedbackHistory,
  };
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

function sanitizeChallengeMode(raw: unknown): WakeUpChallengeMode {
  if (raw === 'mantra' || raw === 'math' || raw === 'tap-game' || raw === 'none') {
    return raw;
  }
  return 'mantra';
}

function sanitizeMantra(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().slice(0, 4000);
  }
  return DEFAULT_WAKEUP_MANTRA;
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
      wakeUpChallengeMode: 'mantra',
      wakeUpMantra: DEFAULT_WAKEUP_MANTRA,
    },
    voiceMastery: createDefaultVoiceMasteryState(),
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
      goals: ensureVoiceMasteryGoal(parsed.goals),
      logs: parsed.logs && typeof parsed.logs === 'object' ? parsed.logs : {},
      dailyNotes: sanitizeDailyNotes(parsed.dailyNotes),
      activeTimer: parsed.activeTimer ?? null,
      lastStudyContext: parsed.lastStudyContext ?? null,
      preferences: {
        theme: parsed.preferences?.theme === 'dark' ? 'dark' : 'light',
        defaultToneId: parsed.preferences?.defaultToneId ?? 'sunrise',
        customToneName:
          typeof parsed.preferences?.customToneName === 'string' &&
          parsed.preferences.customToneName.trim().length > 0
            ? parsed.preferences.customToneName.trim().slice(0, 120)
            : undefined,
        vibrationEnabled: parsed.preferences?.vibrationEnabled ?? true,
        wakeUpChallengeMode: sanitizeChallengeMode(parsed.preferences?.wakeUpChallengeMode),
        wakeUpMantra: sanitizeMantra(parsed.preferences?.wakeUpMantra),
      },
      voiceMastery: sanitizeVoiceMastery(parsed.voiceMastery),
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
      goals: ensureVoiceMasteryGoal(parsed.goals),
      logs: parsed.logs ?? {},
      dailyNotes: sanitizeDailyNotes(parsed.dailyNotes),
      activeTimer: null,
      lastStudyContext: parsed.lastStudyContext ?? null,
      preferences: {
        theme: parsed.preferences?.theme === 'dark' ? 'dark' : 'light',
        defaultToneId: parsed.preferences?.defaultToneId ?? 'sunrise',
        customToneName:
          typeof parsed.preferences?.customToneName === 'string' &&
          parsed.preferences.customToneName.trim().length > 0
            ? parsed.preferences.customToneName.trim().slice(0, 120)
            : undefined,
        vibrationEnabled: parsed.preferences?.vibrationEnabled ?? true,
        wakeUpChallengeMode: sanitizeChallengeMode(parsed.preferences?.wakeUpChallengeMode),
        wakeUpMantra: sanitizeMantra(parsed.preferences?.wakeUpMantra),
      },
      voiceMastery: sanitizeVoiceMastery(parsed.voiceMastery),
    };
  } catch {
    return null;
  }
}
