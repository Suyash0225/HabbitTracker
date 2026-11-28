export type GoalCategory = 'Morning Routine' | 'Study' | 'Exercise' | 'Custom';

export type TargetType = 'done' | 'count' | 'duration';

export type ScheduleType = 'one-time' | 'daily' | 'weekdays';

export type GoalStatus = 'active' | 'paused' | 'archived';

export type ToneId = 'sunrise' | 'chime' | 'classic-alarm' | 'soft-pulse' | 'custom';

export type TimerMode = 'stopwatch' | 'countdown';

export type AppScreen = 'today' | 'goals' | 'voice' | 'progress';

export interface ScheduleConfig {
  type: ScheduleType;
  oneTimeDate?: string; // YYYY-MM-DD
  weekdays?: number[]; // 0=Sun .. 6=Sat
}

export interface GoalScheduleSnapshot {
  effectiveFrom: string; // YYYY-MM-DD
  schedule: ScheduleConfig;
  targetType: TargetType;
  targetValue: number;
  unitLabel: string;
  status: GoalStatus;
}

export interface StudyTopic {
  id: string;
  title: string;
  completed: boolean;
  completedDate?: string; // YYYY-MM-DD
  loggedSeconds: number;
}

export interface ReminderConfig {
  enabled: boolean;
  timeHHMM: string; // "06:30"
  isWakeUpAlarm: boolean;
  toneId: ToneId;
}

export interface Goal {
  id: string;
  name: string;
  category: GoalCategory;
  customCategoryName?: string;
  targetType: TargetType;
  targetValue: number; // 1 for done, N for count, minutes for duration
  unitLabel: string; // e.g. "glass", "rep", "min"
  schedule: ScheduleConfig;
  status: GoalStatus;
  createdDate: string; // YYYY-MM-DD
  pausedAtDate?: string;
  archivedAtDate?: string;
  reminder: ReminderConfig;
  studySubject?: string;
  topics: StudyTopic[];
  scheduleHistory: GoalScheduleSnapshot[];
}

export interface TimerSession {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  topicId?: string;
  mode: TimerMode;
}

export interface DailyLog {
  dateKey: string; // YYYY-MM-DD
  goalId: string;
  completed: boolean;
  countValue: number;
  durationSeconds: number;
  sessions: TimerSession[];
  missedReason?: string;
  updatedAt: string;
}

export interface LastStudyContext {
  goalId: string;
  topicId?: string;
  updatedAt: string;
}

export interface ActiveTimerState {
  goalId: string;
  dateKey: string;
  topicId?: string;
  mode: TimerMode;
  targetSeconds: number;
  status: 'running' | 'paused';
  accumulatedSeconds: number;
  startedAtEpochMs?: number;
  countdownCompletedNotified?: boolean;
}

export type WakeUpChallengeMode = 'mantra' | 'math' | 'tap-game' | 'none';

export interface AppPreferences {
  theme: 'light' | 'dark';
  defaultToneId: ToneId;
  customToneName?: string;
  vibrationEnabled: boolean;
  wakeUpChallengeMode: WakeUpChallengeMode;
  wakeUpMantra: string;
}

export interface VoiceMasteryDurations {
  warmupMin: number;
  speakingMin: number;
  readingMin: number;
  recordingMaxSec: number;
  guidedStepSec: number;
}

export interface VoiceDailyChecklist {
  warmup: boolean;
  speaking: boolean;
  reading: boolean;
}

export interface VoicePracticeScript {
  markedSentence: string;
  spokenText: string;
  contextLabel: string;
  deliveryTip: string;
  generatedAt: string;
}

export interface VoiceCoachFeedback {
  prompt: string;
  mode: 'audio' | 'text';
  userText?: string;
  rawFeedback: string;
  createdAt: string;
}

export interface VoiceMasteryState {
  durations: VoiceMasteryDurations;
  dailyChecks: Record<string, VoiceDailyChecklist>; // key: dateKey (YYYY-MM-DD)
  dailyScripts: Record<string, VoicePracticeScript>; // key: dateKey (YYYY-MM-DD)
  feedbackHistory: Record<string, VoiceCoachFeedback>; // key: dateKey (YYYY-MM-DD)
}

export interface PersistedState {
  version: number;
  goals: Goal[];
  logs: Record<string, DailyLog>; // key: `${dateKey}::${goalId}`
  dailyNotes: Record<string, string>; // key: dateKey (YYYY-MM-DD)
  activeTimer: ActiveTimerState | null;
  lastStudyContext: LastStudyContext | null;
  preferences: AppPreferences;
  voiceMastery: VoiceMasteryState;
}

export interface ActiveAlarmAlert {
  id: string;
  goalId?: string;
  title: string;
  subtitle: string;
  timeHHMM: string;
  isWakeUpAlarm: boolean;
  toneId: ToneId;
  isTest?: boolean;
  snoozedUntilMs?: number;
}
