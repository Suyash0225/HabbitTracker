import {
  AdaptiveWarmupDrill,
  AdaptiveWarmupPlan,
  FocusTimeSlot,
  Goal,
  PersistedState,
  PhoneDetoxDailyLog,
  PhoneDetoxState,
  PhoneFreeSession,
  RealSpeakingAttemptFeedback,
  RealSpeakingCategoryId,
  RealSpeakingCheckItem,
  RealSpeakingComparison,
  RealSpeakingSession,
  UrgePauseEntry,
  VoiceCoachFeedback,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoiceMasteryState,
  VoicePracticeScript,
  WakeUpChallengeMode,
  WarmupLevel,
} from '../types';
import { todayKey } from '../utils/date';
import {
  createDefaultPhoneDetoxState,
  DEFAULT_DAILY_BUDGET_MINUTES,
  DEFAULT_DIGITAL_SUNSET_MESSAGE,
  DEFAULT_DIGITAL_SUNSET_TIME,
} from '../utils/phoneDetox';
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
            ...(typeof entry.tailoredReason === 'string' && entry.tailoredReason.trim()
              ? { tailoredReason: entry.tailoredReason.trim().slice(0, 200) }
              : {}),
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

  const validCategories = new Set<RealSpeakingCategoryId>([
    'qa-standup',
    'bug-explanation',
    'interview',
    'kwik-klin-demo',
  ]);

  const sanitizeCheckItem = (rawItem: unknown): RealSpeakingCheckItem => {
    const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
    const verdict =
      item.verdict === 'yes' || item.verdict === 'partial' || item.verdict === 'no'
        ? item.verdict
        : 'partial';
    return {
      verdict,
      explanation: typeof item.explanation === 'string' ? item.explanation.slice(0, 400) : '',
      ...(typeof item.quotedPhrase === 'string' && item.quotedPhrase.trim()
        ? { quotedPhrase: item.quotedPhrase.trim().slice(0, 220) }
        : {}),
    };
  };

  const sanitizeAttemptFeedback = (rawFb: unknown): RealSpeakingAttemptFeedback | undefined => {
    if (!rawFb || typeof rawFb !== 'object' || Array.isArray(rawFb)) return undefined;
    const fb = rawFb as Record<string, unknown>;
    return {
      mainPointEarly: sanitizeCheckItem(fb.mainPointEarly),
      supportingDetailClear: sanitizeCheckItem(fb.supportingDetailClear),
      strongEnding: sanitizeCheckItem(fb.strongEnding),
      oneFocusChange: typeof fb.oneFocusChange === 'string' ? fb.oneFocusChange.slice(0, 400) : '',
      deliveryNote: typeof fb.deliveryNote === 'string' ? fb.deliveryNote.slice(0, 500) : '',
      grammarNotes: typeof fb.grammarNotes === 'string' ? fb.grammarNotes.slice(0, 1000) : '',
      conversationalRewrite:
        typeof fb.conversationalRewrite === 'string' ? fb.conversationalRewrite.slice(0, 2500) : '',
      naturalSampleAnswer:
        typeof fb.naturalSampleAnswer === 'string' ? fb.naturalSampleAnswer.slice(0, 2500) : '',
      createdAt: typeof fb.createdAt === 'string' ? fb.createdAt : new Date().toISOString(),
    };
  };

  const sanitizeComparison = (rawComp: unknown): RealSpeakingComparison | undefined => {
    if (!rawComp || typeof rawComp !== 'object' || Array.isArray(rawComp)) return undefined;
    const c = rawComp as Record<string, unknown>;
    return {
      concreteImprovement:
        typeof c.concreteImprovement === 'string' ? c.concreteImprovement.slice(0, 500) : '',
      remainingPracticePoint:
        typeof c.remainingPracticePoint === 'string' ? c.remainingPracticePoint.slice(0, 500) : '',
      deliveryComparison:
        typeof c.deliveryComparison === 'string' ? c.deliveryComparison.slice(0, 500) : '',
      coachingSummary: typeof c.coachingSummary === 'string' ? c.coachingSummary.slice(0, 400) : '',
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
    };
  };

  const realSpeakingSessions: RealSpeakingSession[] = [];
  if (Array.isArray(obj.realSpeakingSessions)) {
    const seen = new Set<string>();
    for (const rawSess of obj.realSpeakingSessions) {
      if (!rawSess || typeof rawSess !== 'object' || Array.isArray(rawSess)) continue;
      const s = rawSess as Record<string, unknown>;
      const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 80) : '';
      const dateKey = typeof s.dateKey === 'string' ? s.dateKey.trim().slice(0, 20) : '';
      const category = s.category as RealSpeakingCategoryId;
      if (!id || seen.has(id) || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !validCategories.has(category)) {
        continue;
      }
      seen.add(id);
      realSpeakingSessions.push({
        id,
        dateKey,
        category,
        categoryLabel:
          typeof s.categoryLabel === 'string' && s.categoryLabel.trim()
            ? s.categoryLabel.trim().slice(0, 40)
            : category,
        promptId: typeof s.promptId === 'string' ? s.promptId.slice(0, 60) : '',
        promptQuestion: typeof s.promptQuestion === 'string' ? s.promptQuestion.slice(0, 400) : '',
        promptOutline: typeof s.promptOutline === 'string' ? s.promptOutline.slice(0, 240) : '',
        attemptCount: s.attemptCount === 2 ? 2 : 1,
        attempt1DurationSec:
          typeof s.attempt1DurationSec === 'number' && Number.isFinite(s.attempt1DurationSec)
            ? Math.max(0, Math.round(s.attempt1DurationSec))
            : undefined,
        attempt2DurationSec:
          typeof s.attempt2DurationSec === 'number' && Number.isFinite(s.attempt2DurationSec)
            ? Math.max(0, Math.round(s.attempt2DurationSec))
            : undefined,
        attempt1Transcript:
          typeof s.attempt1Transcript === 'string' ? s.attempt1Transcript.slice(0, 4000) : undefined,
        attempt2Transcript:
          typeof s.attempt2Transcript === 'string' ? s.attempt2Transcript.slice(0, 4000) : undefined,
        coachingSummary:
          typeof s.coachingSummary === 'string' ? s.coachingSummary.slice(0, 500) : '',
        attempt1Feedback: sanitizeAttemptFeedback(s.attempt1Feedback),
        comparison: sanitizeComparison(s.comparison),
        createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
        updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
      });
      if (realSpeakingSessions.length >= 250) break;
    }
  }

  let adaptiveWarmup: AdaptiveWarmupPlan | undefined;
  if (obj.adaptiveWarmup && typeof obj.adaptiveWarmup === 'object' && !Array.isArray(obj.adaptiveWarmup)) {
    const aw = obj.adaptiveWarmup as Record<string, unknown>;
    const rawBreathing =
      aw.breathing && typeof aw.breathing === 'object' && !Array.isArray(aw.breathing)
        ? (aw.breathing as Record<string, unknown>)
        : null;
    const rawDrills = Array.isArray(aw.drills) ? aw.drills : [];
    const drills: AdaptiveWarmupDrill[] = [];
    for (let i = 0; i < rawDrills.length && drills.length < 8; i++) {
      const d = rawDrills[i];
      if (!d || typeof d !== 'object' || Array.isArray(d)) continue;
      const item = d as Record<string, unknown>;
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '';
      const instruction =
        typeof item.instruction === 'string' ? item.instruction.trim().slice(0, 400) : '';
      if (!title || !instruction) continue;
      const practiceLines = Array.isArray(item.practiceLines)
        ? item.practiceLines
            .filter((line): line is string => typeof line === 'string' && line.trim().length > 0)
            .slice(0, 5)
            .map((line) => line.trim().slice(0, 220))
        : undefined;
      drills.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim().slice(0, 40)
            : `drill-${drills.length + 1}`,
        stepNumber: drills.length + 1,
        shortTitle:
          typeof item.shortTitle === 'string' && item.shortTitle.trim()
            ? item.shortTitle.trim().slice(0, 32)
            : `Step ${drills.length + 1}`,
        title,
        benefit: typeof item.benefit === 'string' ? item.benefit.trim().slice(0, 140) : '',
        instruction,
        cue: typeof item.cue === 'string' ? item.cue.trim().slice(0, 240) : '',
        ...(practiceLines && practiceLines.length > 0 ? { practiceLines } : {}),
      });
    }

    if (rawBreathing && drills.length >= 3) {
      const levelRaw = Number(aw.level);
      const level: WarmupLevel = levelRaw === 3 ? 3 : levelRaw === 2 ? 2 : 1;
      adaptiveWarmup = {
        level,
        levelName:
          typeof aw.levelName === 'string' && aw.levelName.trim()
            ? aw.levelName.trim().slice(0, 80)
            : `Level ${level} Custom Warm-up`,
        focusReason:
          typeof aw.focusReason === 'string' ? aw.focusReason.trim().slice(0, 240) : '',
        breathing: {
          inhaleSec: clampInt(rawBreathing.inhaleSec, 4, 2, 8),
          holdSec: clampInt(rawBreathing.holdSec, 2, 0, 8),
          exhaleSec: clampInt(rawBreathing.exhaleSec, 6, 3, 12),
          label:
            typeof rawBreathing.label === 'string' && rawBreathing.label.trim()
              ? rawBreathing.label.trim().slice(0, 80)
              : 'Guided Belly Breathing',
          hinglishTip:
            typeof rawBreathing.hinglishTip === 'string'
              ? rawBreathing.hinglishTip.trim().slice(0, 240)
              : '',
        },
        drills,
        generatedAt: typeof aw.generatedAt === 'string' ? aw.generatedAt : new Date().toISOString(),
        source: aw.source === 'ai' ? 'ai' : 'progress',
      };
    }
  }

  return {
    durations,
    dailyChecks,
    dailyScripts,
    feedbackHistory,
    realSpeakingSessions,
    ...(adaptiveWarmup ? { adaptiveWarmup } : {}),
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

export function createDefaultFocusTimes(): FocusTimeSlot[] {
  return [
    {
      id: 'focus-morning',
      label: 'Morning Deep Focus',
      timeHHMM: '09:00',
      enabled: true,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      goalIds: [],
    },
    {
      id: 'focus-evening',
      label: 'Evening Peak Session',
      timeHHMM: '19:00',
      enabled: true,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      goalIds: [],
    },
  ];
}

function sanitizeFocusTimes(raw: unknown): FocusTimeSlot[] {
  if (!Array.isArray(raw)) {
    return createDefaultFocusTimes();
  }
  const seenIds = new Set<string>();
  const cleaned: FocusTimeSlot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const rawTime = typeof obj.timeHHMM === 'string' ? obj.timeHHMM.trim() : '';
    if (!/^\d{2}:\d{2}$/.test(rawTime)) continue;
    const [h, m] = rawTime.split(':').map(Number);
    if (h < 0 || h > 23 || m < 0 || m > 59) continue;

    const id =
      typeof obj.id === 'string' && obj.id.trim().length > 0 && !seenIds.has(obj.id.trim())
        ? obj.id.trim().slice(0, 64)
        : `focus-${cleaned.length + 1}`;
    seenIds.add(id);

    const label =
      typeof obj.label === 'string' && obj.label.trim().length > 0
        ? obj.label.trim().slice(0, 60)
        : 'Focus Window';

    const rawDays = Array.isArray(obj.weekdays)
      ? Array.from(
          new Set(
            obj.weekdays
              .map((d) => Number(d))
              .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
          )
        ).sort((a, b) => a - b)
      : [0, 1, 2, 3, 4, 5, 6];

    const goalIds = Array.isArray(obj.goalIds)
      ? Array.from(
          new Set(
            obj.goalIds
              .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
              .map((g) => g.trim())
          )
        )
      : [];

    cleaned.push({
      id,
      label,
      timeHHMM: rawTime,
      enabled: obj.enabled !== false,
      weekdays: rawDays.length > 0 ? rawDays : [0, 1, 2, 3, 4, 5, 6],
      goalIds,
    });
    if (cleaned.length >= 8) break;
  }
  return cleaned;
}

function sanitizePhoneDetox(raw: unknown): PhoneDetoxState {
  const defaults = createDefaultPhoneDetoxState();
  if (!raw || typeof raw !== 'object') return defaults;
  const src = raw as Partial<PhoneDetoxState>;

  const dailyBudgetMinutes = clampInt(
    src.dailyBudgetMinutes,
    15,
    480,
    DEFAULT_DAILY_BUDGET_MINUTES
  );
  const digitalSunsetEnabled = src.digitalSunsetEnabled !== false;
  const rawSunsetTime =
    typeof src.digitalSunsetTimeHHMM === 'string' &&
    /^\d{2}:\d{2}$/.test(src.digitalSunsetTimeHHMM)
      ? src.digitalSunsetTimeHHMM
      : DEFAULT_DIGITAL_SUNSET_TIME;
  const digitalSunsetMessage =
    typeof src.digitalSunsetMessage === 'string' && src.digitalSunsetMessage.trim().length > 0
      ? src.digitalSunsetMessage.trim().slice(0, 160)
      : DEFAULT_DIGITAL_SUNSET_MESSAGE;

  const dailyLogs: Record<string, PhoneDetoxDailyLog> = {};
  if (src.dailyLogs && typeof src.dailyLogs === 'object') {
    for (const [key, val] of Object.entries(src.dailyLogs)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !val || typeof val !== 'object') continue;
      const obj = val as Partial<PhoneDetoxDailyLog>;
      const screenTimeMinutes =
        typeof obj.screenTimeMinutes === 'number' && Number.isFinite(obj.screenTimeMinutes)
          ? Math.max(0, Math.min(1440, Math.round(obj.screenTimeMinutes)))
          : null;
      dailyLogs[key] = {
        dateKey: key,
        screenTimeMinutes,
        topDistractingApp:
          typeof obj.topDistractingApp === 'string' && obj.topDistractingApp.trim().length > 0
            ? obj.topDistractingApp.trim().slice(0, 40)
            : undefined,
        focusMinutes: clampInt(obj.focusMinutes, 0, 1440, 0),
        cleanFocusSessions: clampInt(obj.cleanFocusSessions, 0, 100, 0),
        distractionSlips: clampInt(obj.distractionSlips, 0, 500, 0),
        urgesResisted: clampInt(obj.urgesResisted, 0, 500, 0),
        digitalSunsetKept: Boolean(obj.digitalSunsetKept),
        updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
      };
    }
  }

  const recentFocusSessions: PhoneFreeSession[] = [];
  if (Array.isArray(src.recentFocusSessions)) {
    for (const item of src.recentFocusSessions) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<PhoneFreeSession>;
      if (typeof obj.id !== 'string' || typeof obj.dateKey !== 'string') continue;
      recentFocusSessions.push({
        id: obj.id,
        dateKey: obj.dateKey,
        targetMinutes: clampInt(obj.targetMinutes, 1, 300, 30),
        actualSeconds: clampInt(obj.actualSeconds, 0, 28800, 0),
        slips: clampInt(obj.slips, 0, 200, 0),
        completedClean: Boolean(obj.completedClean),
        endedAt: typeof obj.endedAt === 'string' ? obj.endedAt : new Date().toISOString(),
      });
      if (recentFocusSessions.length >= 40) break;
    }
  }

  const recentUrgePauses: UrgePauseEntry[] = [];
  if (Array.isArray(src.recentUrgePauses)) {
    for (const item of src.recentUrgePauses) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<UrgePauseEntry>;
      if (typeof obj.id !== 'string' || typeof obj.dateKey !== 'string') continue;
      recentUrgePauses.push({
        id: obj.id,
        dateKey: obj.dateKey,
        trigger: typeof obj.trigger === 'string' ? obj.trigger.slice(0, 80) : 'Habit',
        redirectAction:
          typeof obj.redirectAction === 'string' ? obj.redirectAction.slice(0, 80) : 'Paused',
        completedAt:
          typeof obj.completedAt === 'string' ? obj.completedAt : new Date().toISOString(),
      });
      if (recentUrgePauses.length >= 40) break;
    }
  }

  return {
    dailyBudgetMinutes,
    digitalSunsetEnabled,
    digitalSunsetTimeHHMM: rawSunsetTime,
    digitalSunsetMessage,
    dailyLogs,
    recentFocusSessions,
    recentUrgePauses,
  };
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
      focusNotificationsEnabled: true,
      focusTimes: createDefaultFocusTimes(),
    },
    voiceMastery: createDefaultVoiceMasteryState(),
    phoneDetox: createDefaultPhoneDetoxState(),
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
        focusNotificationsEnabled: parsed.preferences?.focusNotificationsEnabled ?? true,
        focusTimes: sanitizeFocusTimes(parsed.preferences?.focusTimes),
      },
      voiceMastery: sanitizeVoiceMastery(parsed.voiceMastery),
      phoneDetox: sanitizePhoneDetox(parsed.phoneDetox),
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
        focusNotificationsEnabled: parsed.preferences?.focusNotificationsEnabled ?? true,
        focusTimes: sanitizeFocusTimes(parsed.preferences?.focusTimes),
      },
      voiceMastery: sanitizeVoiceMastery(parsed.voiceMastery),
      phoneDetox: sanitizePhoneDetox(parsed.phoneDetox),
    };
  } catch {
    return null;
  }
}
