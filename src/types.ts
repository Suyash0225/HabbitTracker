export type GoalCategory = 'Morning Routine' | 'Study' | 'Exercise' | 'Custom';

export type TargetType = 'done' | 'count' | 'duration';

export type ScheduleType = 'one-time' | 'daily' | 'weekdays';

export type GoalStatus = 'active' | 'paused' | 'archived';

export type ToneId = 'sunrise' | 'chime' | 'classic-alarm' | 'soft-pulse' | 'custom';

export type TimerMode = 'stopwatch' | 'countdown';

export type AppScreen = 'today' | 'goals' | 'voice' | 'detox' | 'progress';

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

export interface FocusTimeSlot {
  id: string;
  label: string;
  timeHHMM: string; // "09:00"
  enabled: boolean;
  weekdays: number[]; // 0=Sun .. 6=Sat
  goalIds: string[]; // Empty array targets all active scheduled goals
}

export interface AppPreferences {
  theme: 'light' | 'dark';
  defaultToneId: ToneId;
  customToneName?: string;
  vibrationEnabled: boolean;
  wakeUpChallengeMode: WakeUpChallengeMode;
  wakeUpMantra: string;
  focusNotificationsEnabled: boolean;
  focusTimes: FocusTimeSlot[];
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
  tailoredReason?: string;
  generatedAt: string;
}

export interface VoiceCoachFeedback {
  prompt: string;
  mode: 'audio' | 'text';
  userText?: string;
  rawFeedback: string;
  createdAt: string;
}

export type RealSpeakingCategoryId =
  | 'qa-standup'
  | 'bug-explanation'
  | 'interview'
  | 'kwik-klin-demo';

export interface RealSpeakingAudioMetrics {
  durationSec: number;
  wordCount: number;
  estimatedWpm: number | null;
  pauseCount: number | null;
  speakingRatio: number | null;
  hasAudio: boolean;
}

export interface RealSpeakingCheckItem {
  verdict: 'yes' | 'partial' | 'no';
  explanation: string;
  quotedPhrase?: string;
}

export interface RealSpeakingAttemptFeedback {
  mainPointEarly: RealSpeakingCheckItem;
  supportingDetailClear: RealSpeakingCheckItem;
  strongEnding: RealSpeakingCheckItem;
  oneFocusChange: string;
  deliveryNote: string;
  grammarNotes: string;
  conversationalRewrite: string;
  naturalSampleAnswer: string;
  createdAt: string;
}

export interface RealSpeakingComparison {
  concreteImprovement: string;
  remainingPracticePoint: string;
  deliveryComparison: string;
  coachingSummary: string;
  createdAt: string;
}

export interface RealSpeakingSession {
  id: string;
  dateKey: string; // YYYY-MM-DD
  category: RealSpeakingCategoryId;
  categoryLabel: string;
  promptId: string;
  promptQuestion: string;
  promptOutline: string;
  attemptCount: 1 | 2;
  attempt1DurationSec?: number;
  attempt2DurationSec?: number;
  attempt1Transcript?: string;
  attempt2Transcript?: string;
  coachingSummary: string;
  attempt1Feedback?: RealSpeakingAttemptFeedback;
  comparison?: RealSpeakingComparison;
  createdAt: string;
  updatedAt: string;
}

export type WarmupLevel = 1 | 2 | 3;

export interface BreathingPattern {
  inhaleSec: number;
  holdSec: number;
  exhaleSec: number;
  label: string;
  hinglishTip: string;
}

export interface AdaptiveWarmupDrill {
  id: string;
  stepNumber: number;
  shortTitle: string;
  title: string;
  benefit: string;
  instruction: string;
  cue: string;
  practiceLines?: string[];
}

export interface AdaptiveWarmupPlan {
  level: WarmupLevel;
  levelName: string;
  focusReason: string;
  breathing: BreathingPattern;
  drills: AdaptiveWarmupDrill[];
  generatedAt: string;
  source: 'progress' | 'ai';
}

export interface VoiceMasteryState {
  durations: VoiceMasteryDurations;
  dailyChecks: Record<string, VoiceDailyChecklist>; // key: dateKey (YYYY-MM-DD)
  dailyScripts: Record<string, VoicePracticeScript>; // key: dateKey (YYYY-MM-DD)
  feedbackHistory: Record<string, VoiceCoachFeedback>; // key: dateKey (YYYY-MM-DD)
  realSpeakingSessions: RealSpeakingSession[];
  adaptiveWarmup?: AdaptiveWarmupPlan;
}

export interface PhoneFreeSession {
  id: string;
  dateKey: string; // YYYY-MM-DD
  targetMinutes: number;
  actualSeconds: number;
  slips: number;
  completedClean: boolean;
  endedAt: string;
}

export interface UrgePauseEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD
  trigger: string;
  redirectAction: string;
  completedAt: string;
}

export interface PhoneDetoxDailyLog {
  dateKey: string; // YYYY-MM-DD
  screenTimeMinutes: number | null;
  topDistractingApp?: string;
  focusMinutes: number;
  cleanFocusSessions: number;
  distractionSlips: number;
  urgesResisted: number;
  digitalSunsetKept: boolean;
  updatedAt: string;
}

export interface PhoneDetoxState {
  dailyBudgetMinutes: number;
  digitalSunsetEnabled: boolean;
  digitalSunsetTimeHHMM: string; // "22:30"
  digitalSunsetMessage: string;
  dailyLogs: Record<string, PhoneDetoxDailyLog>; // key: dateKey (YYYY-MM-DD)
  recentFocusSessions: PhoneFreeSession[];
  recentUrgePauses: UrgePauseEntry[];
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
  phoneDetox: PhoneDetoxState;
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
