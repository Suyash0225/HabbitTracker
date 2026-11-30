import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { AnimatePresence, motion } from 'motion/react';
import { M3_EASE_EMPHASIZED_DECEL, M3_SPRING_SNAPPY } from '../utils/motion';
import {
  BarChart3,
  BookOpen,
  Check,
  Flame,
  Loader2,
  Mic,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Target,
  Trash2,
  Volume2,
  Wand2,
  Wind,
} from 'lucide-react';
import {
  AdaptiveWarmupPlan,
  Goal,
  RealSpeakingAttemptFeedback,
  RealSpeakingAudioMetrics,
  RealSpeakingCategoryId,
  RealSpeakingComparison,
  RealSpeakingSession,
  VoiceCoachFeedback,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoiceMasteryState,
  VoicePracticeScript,
  WarmupLevel,
} from '../types';
import { audioEngine } from '../utils/audio';
import { androidAlarms } from '../native/androidAlarms';
import { formatReadableDate, todayKey } from '../utils/date';
import {
  buildProgressiveWarmupPlan,
  computeVoiceMasteryStats,
  computeWarmupProgressMeta,
  countVoiceChecks,
  formatSecondsClock,
  getBreathingPhase,
  parseMarkedScriptTokens,
} from '../utils/voiceMastery';
import {
  getRealSpeakingCategory,
  getRealSpeakingPrompt,
  measureRecordedAudioMetrics,
  REAL_SPEAKING_CATEGORIES,
} from '../utils/realSpeaking';
import { VoiceConsistencyChart } from './VoiceConsistencyChart';
import { VoiceFeedbackCards } from './VoiceFeedbackCards';
import { VoiceHistoryCalendar } from './VoiceHistoryCalendar';
import { MicPrePermissionModal } from './MicPrePermissionModal';
import { AudioWaveformIndicator } from './AudioWaveformIndicator';
import { RecordedAudioPlayer } from './RecordedAudioPlayer';
import { RealSpeakingFeedbackPanel } from './RealSpeakingFeedbackPanel';
import { WeeklySpeakingSessionsCard } from './WeeklySpeakingSessionsCard';
import { BreathingWarmupCard } from './BreathingWarmupCard';
import {
  countTranscriptWords,
  createSpeechTranscriptionController,
  isWebSpeechRecognitionSupported,
  speakWithCoachVoice,
  SpeechFallbackEvent,
  SpeechRecognitionStatus,
  SpeechTranscriptionController,
  SpeechTranscriptionResult,
  stopCoachSpeech,
} from '../utils/webSpeech';

const DEFAULT_NATIVE_API_BASE_URL = 'https://daymark-5255.ai.studio';
const MIC_PREPERM_ACK_KEY = 'daymark_mic_preperm_ack_v1';

type VoiceWorkspaceTab = 'practice' | 'warmup' | 'progress';
type RecordingState = 'idle' | 'recording' | 'paused';

async function isMicPermissionAlreadyGranted(): Promise<boolean> {
  if (androidAlarms.isNativeAndroid()) {
    try {
      const perms = await androidAlarms.checkPermissions();
      return perms.microphone === 'granted';
    } catch {
      return false;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const result = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      return result.state === 'granted';
    } catch {
      return false;
    }
  }
  return false;
}

function hasAcknowledgedMicPrePermission(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MIC_PREPERM_ACK_KEY) === '1';
  } catch {
    return false;
  }
}

function markMicPrePermissionAcknowledged(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MIC_PREPERM_ACK_KEY, '1');
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function resolveApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (raw && /^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      return parsed.origin + parsed.pathname.replace(/\/+$/, '');
    } catch {
      // Fall through
    }
  }
  if (Capacitor.isNativePlatform()) {
    return DEFAULT_NATIVE_API_BASE_URL;
  }
  return '';
}

const API_BASE_URL = resolveApiBaseUrl();

function buildApiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

async function safeParseJson<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

interface RecordedClipState {
  blob: Blob | null;
  url: string | null;
  mime: string;
  durationSec: number;
  metrics: RealSpeakingAudioMetrics | null;
}

function createRealSessionId(): string {
  return `rs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface VoiceMasteryCardProps {
  selectedDate: string;
  onSelectDate?: (dateKey: string) => void;
  goals?: Goal[];
  voiceMastery: VoiceMasteryState;
  onToggleCheck: (dateKey: string, field: keyof VoiceDailyChecklist) => void;
  onSetCheck: (dateKey: string, field: keyof VoiceDailyChecklist, value: boolean) => void;
  onUpdateDurations: (patch: Partial<VoiceMasteryDurations>) => void;
  onSaveScript: (dateKey: string, script: VoicePracticeScript) => void;
  onSaveFeedback: (dateKey: string, feedback: VoiceCoachFeedback) => void;
  onSaveRealSpeakingSession?: (session: RealSpeakingSession, silentToast?: boolean) => void;
  onSaveAdaptiveWarmup?: (plan: AdaptiveWarmupPlan | null) => void;
}

const RECORDING_LIMIT_OPTIONS = [30, 45, 60, 90, 120] as const;

function pickSupportedRecorderMime(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore unsupported check
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export const VoiceMasteryCard: React.FC<VoiceMasteryCardProps> = ({
  selectedDate,
  onSelectDate,
  goals = [],
  voiceMastery,
  onToggleCheck,
  onSetCheck,
  onUpdateDurations,
  onSaveScript,
  onSaveFeedback,
  onSaveRealSpeakingSession,
  onSaveAdaptiveWarmup,
}) => {
  const { durations, dailyChecks, dailyScripts, feedbackHistory } = voiceMastery;
  const realSpeakingSessions = voiceMastery.realSpeakingSessions ?? [];
  const checks: VoiceDailyChecklist = dailyChecks[selectedDate] ?? {
    warmup: false,
    speaking: false,
    reading: false,
  };
  const checkedCount = countVoiceChecks(checks);
  const totalDailyMinutes = durations.warmupMin + durations.speakingMin + durations.readingMin;

  const stats = useMemo(
    () => computeVoiceMasteryStats(dailyChecks, todayKey()),
    [dailyChecks]
  );

  // Active workspace tab (defaults to Practice Studio so recording & script are immediately above the fold)
  const [activeTab, setActiveTab] = useState<VoiceWorkspaceTab>('practice');

  const recorderSectionRef = useRef<HTMLDivElement | null>(null);
  const feedbackSectionRef = useRef<HTMLDivElement | null>(null);

  // --- Adaptive Hinglish Warm-up Progression & AI Upgrade State ---
  const warmupMeta = useMemo(() => computeWarmupProgressMeta(voiceMastery), [voiceMastery]);
  const [manualWarmupLevel, setManualWarmupLevel] = useState<WarmupLevel | null>(null);
  const [warmupShuffleOffset, setWarmupShuffleOffset] = useState<number>(0);
  const [warmupAdaptLoading, setWarmupAdaptLoading] = useState<boolean>(false);
  const [warmupAdaptError, setWarmupAdaptError] = useState<string | null>(null);

  const effectiveWarmupLevel: WarmupLevel = manualWarmupLevel ?? warmupMeta.autoLevel;
  const progressiveWarmupPlan = useMemo(
    () => buildProgressiveWarmupPlan(effectiveWarmupLevel, selectedDate, warmupShuffleOffset),
    [effectiveWarmupLevel, selectedDate, warmupShuffleOffset]
  );

  const activeWarmupPlan: AdaptiveWarmupPlan =
    manualWarmupLevel === null &&
    warmupShuffleOffset === 0 &&
    voiceMastery.adaptiveWarmup &&
    voiceMastery.adaptiveWarmup.drills.length >= 3
      ? voiceMastery.adaptiveWarmup
      : progressiveWarmupPlan;

  const activeWarmupDrills = activeWarmupPlan.drills;

  // --- Guided 6-Step Vocal Warm-up Timer State ---
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);
  const [stepCompleted, setStepCompleted] = useState<boolean[]>(() =>
    activeWarmupDrills.map(() => false)
  );
  const [stepRemainingSec, setStepRemainingSec] = useState<number>(durations.guidedStepSec);
  const [stepRunning, setStepRunning] = useState(false);
  const [speakingWarmupLine, setSpeakingWarmupLine] = useState<string | null>(null);

  useEffect(() => {
    setActiveStepIdx((prev) => Math.min(prev, Math.max(0, activeWarmupDrills.length - 1)));
    setStepCompleted((prev) => {
      if (prev.length === activeWarmupDrills.length) return prev;
      return activeWarmupDrills.map((_, i) => Boolean(prev[i]));
    });
  }, [activeWarmupDrills.length]);

  useEffect(() => {
    if (!stepRunning) {
      setStepRemainingSec(durations.guidedStepSec);
    }
  }, [durations.guidedStepSec, activeStepIdx, stepRunning]);

  useEffect(() => {
    if (!stepRunning) return;
    const id = window.setInterval(() => {
      setStepRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stepRunning]);

  useEffect(() => {
    if (stepRunning && stepRemainingSec === 0) {
      setStepRunning(false);
      audioEngine.playToneOnce('soft-pulse', false);
      setStepCompleted((prev) => {
        const next = [...prev];
        next[activeStepIdx] = true;
        if (next.filter(Boolean).length >= 3) {
          onSetCheck(selectedDate, 'warmup', true);
        }
        return next;
      });
      if (activeStepIdx < activeWarmupDrills.length - 1) {
        setActiveStepIdx((idx) => idx + 1);
      } else {
        onSetCheck(selectedDate, 'warmup', true);
      }
    }
  }, [activeStepIdx, activeWarmupDrills.length, onSetCheck, selectedDate, stepRemainingSec, stepRunning]);

  const activeGuidedStep = activeWarmupDrills[activeStepIdx] ?? activeWarmupDrills[0];
  const stepElapsedSec = Math.max(0, durations.guidedStepSec - stepRemainingSec);
  const breathingPhase =
    activeGuidedStep?.id === 'breathing'
      ? getBreathingPhase(stepElapsedSec, activeWarmupPlan.breathing)
      : null;
  const sssCyclePos = activeGuidedStep?.id === 'sss-sustain' ? stepElapsedSec % 15 : 0;
  const completedWarmupStepsCount = stepCompleted.filter(Boolean).length;

  const stopWarmupSpeech = () => {
    if (speakingWarmupLine !== null) {
      stopCoachSpeech();
      setSpeakingWarmupLine(null);
    }
  };

  const handleUpgradeWarmupWithAi = async () => {
    setWarmupAdaptError(null);
    setWarmupAdaptLoading(true);
    stopWarmupSpeech();
    setStepRunning(false);
    try {
      const recentFocusPoints = realSpeakingSessions
        .slice(0, 5)
        .flatMap((s) => [
          s.comparison?.remainingPracticePoint,
          s.attempt1Feedback?.oneFocusChange,
          s.attempt1Feedback?.deliveryNote,
        ])
        .filter((x): x is string => Boolean(x && x.trim()))
        .slice(0, 5);

      const previousTitles = activeWarmupDrills.map((d) => d.title);

      const res = await fetch(buildApiUrl('/api/warmup-adapt'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentLevel: effectiveWarmupLevel,
          completedWarmupDays: warmupMeta.completedWarmupDays,
          realSessionsCount: warmupMeta.realSessionsCount,
          currentStreak: stats.currentStreak,
          recentFocusPoints,
          previousTitles,
        }),
      });

      const data = await safeParseJson<{ plan?: AdaptiveWarmupPlan; error?: string }>(res);
      if (!res.ok || !data?.plan) {
        throw new Error(
          data?.error || `Naya warm-up generate nahi ho paaya (HTTP ${res.status}).`
        );
      }

      setManualWarmupLevel(null);
      setWarmupShuffleOffset(0);
      setActiveStepIdx(0);
      setStepCompleted(data.plan.drills.map(() => false));
      onSaveAdaptiveWarmup?.(data.plan);
    } catch (err) {
      setWarmupAdaptError(
        err instanceof Error
          ? err.message
          : 'AI warm-up upgrade abhi nahi ho paaya. Internet check karke dubara try karo.'
      );
    } finally {
      setWarmupAdaptLoading(false);
    }
  };

  const handleToggleWarmupLineSpeech = (line: string) => {
    if (speakingWarmupLine === line) {
      stopCoachSpeech();
      setSpeakingWarmupLine(null);
      return;
    }
    stopSpeechReference();
    speakWithCoachVoice(line, {
      rate: 0.85,
      pitch: 0.92,
      lang: 'en-US',
      onStart: () => setSpeakingWarmupLine(line),
      onEnd: () => setSpeakingWarmupLine(null),
      onFallback: () => setSpeakingWarmupLine(null),
    });
  };

  // --- Quick Inline Reading Countdown Timer ---
  const [readingTimerOpen, setReadingTimerOpen] = useState(false);
  const [readingRunning, setReadingRunning] = useState(false);
  const [readingRemainingSec, setReadingRemainingSec] = useState(durations.readingMin * 60);

  useEffect(() => {
    if (!readingRunning) {
      setReadingRemainingSec(durations.readingMin * 60);
    }
  }, [durations.readingMin, readingRunning]);

  useEffect(() => {
    if (!readingRunning) return;
    const id = window.setInterval(() => {
      setReadingRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [readingRunning]);

  useEffect(() => {
    if (readingRunning && readingRemainingSec === 0) {
      setReadingRunning(false);
      audioEngine.playToneOnce('chime', false);
      onSetCheck(selectedDate, 'reading', true);
    }
  }, [onSetCheck, readingRemainingSec, readingRunning, selectedDate]);

  // --- AI Pronunciation & Tone Coach ("Script & Listen to Reference") ---
  const todayScript = dailyScripts[selectedDate] ?? null;
  const [scriptLoadingMode, setScriptLoadingMode] = useState<'general' | 'tailored' | null>(null);
  const scriptLoading = scriptLoadingMode !== null;
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [isSpeakingRef, setIsSpeakingRef] = useState(false);
  const [refSpeed, setRefSpeed] = useState<0.85 | 1>(0.85);
  const [practiceUsingScript, setPracticeUsingScript] = useState<boolean>(false);

  // Build active goals + previously completed voice task context for Gemini script suggestions
  const personalizedContext = useMemo(() => {
    const activeGoals = goals
      .filter((g) => g.status === 'active')
      .slice(0, 8)
      .map((g) => {
        const category =
          g.category === 'Custom' && g.customCategoryName?.trim()
            ? g.customCategoryName.trim()
            : g.category;
        const targetSummary =
          g.targetType === 'done'
            ? 'daily completion'
            : `${g.targetValue} ${g.unitLabel || (g.targetType === 'duration' ? 'min' : 'times')}`;
        const pendingTopics = g.topics.filter((t) => !t.completed).map((t) => t.title);
        const completedTopics = g.topics.filter((t) => t.completed).map((t) => t.title);
        const topics = [...pendingTopics, ...completedTopics].slice(0, 5);
        return {
          name: g.name,
          category,
          subject: g.studySubject?.trim() || undefined,
          targetSummary,
          topics,
        };
      });

    const todayCompletedTasks: string[] = [];
    if (checks.warmup) todayCompletedTasks.push(`${durations.warmupMin}-min vocal warm-up`);
    if (checks.speaking) todayCompletedTasks.push(`${durations.speakingMin}-min audio speaking practice`);
    if (checks.reading) todayCompletedTasks.push(`${durations.readingMin}-min loud reading`);

    const recentDateKeys = Object.keys(dailyChecks).sort().slice(-14);
    const recentCompletedCounts = { warmup: 0, speaking: 0, reading: 0 };
    for (const key of recentDateKeys) {
      const entry = dailyChecks[key];
      if (!entry) continue;
      if (entry.warmup) recentCompletedCounts.warmup += 1;
      if (entry.speaking) recentCompletedCounts.speaking += 1;
      if (entry.reading) recentCompletedCounts.reading += 1;
    }

    const recentScripts = Object.entries(dailyScripts)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 6)
      .map(([, script]) => script);

    const recentThemes = Array.from(
      new Set(recentScripts.map((s) => s.contextLabel).filter(Boolean))
    ).slice(0, 6);

    const recentAvoidSentences = Array.from(
      new Set(
        [todayScript?.spokenText, ...recentScripts.map((s) => s.spokenText)].filter(
          (s): s is string => Boolean(s && s.trim())
        )
      )
    ).slice(0, 8);

    const recentFeedbackFocus = Object.entries(feedbackHistory)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 3)
      .map(([, fb]) => {
        const firstUsefulLine = fb.rawFeedback
          .split('\n')
          .map((line) => line.replace(/[*#]/g, '').trim())
          .find((line) => line.length > 24);
        return firstUsefulLine ? `${fb.prompt.slice(0, 70)} — ${firstUsefulLine.slice(0, 100)}` : fb.prompt.slice(0, 140);
      });

    const totalRecentTasks =
      recentCompletedCounts.warmup +
      recentCompletedCounts.speaking +
      recentCompletedCounts.reading;

    return {
      activeGoals,
      voiceHistory: {
        currentStreak: stats.currentStreak,
        totalCompletedDays: stats.totalCompletedDays,
        todayCompletedTasks,
        recentCompletedCounts,
        recentThemes,
        recentFeedbackFocus,
      },
      recentAvoidSentences,
      activeGoalCount: activeGoals.length,
      totalRecentTasks,
    };
  }, [
    checks.reading,
    checks.speaking,
    checks.warmup,
    dailyChecks,
    dailyScripts,
    durations.readingMin,
    durations.speakingMin,
    durations.warmupMin,
    feedbackHistory,
    goals,
    stats.currentStreak,
    stats.totalCompletedDays,
    todayScript?.spokenText,
  ]);

  useEffect(() => {
    if (!todayScript && practiceUsingScript) {
      setPracticeUsingScript(false);
    }
  }, [todayScript, practiceUsingScript]);

  const stopSpeechReference = () => {
    stopCoachSpeech();
    setIsSpeakingRef(false);
  };

  useEffect(() => {
    return () => {
      stopSpeechReference();
    };
  }, []);

  const playReferenceAtRate = (rate: 0.85 | 1) => {
    if (!todayScript) return;
    setScriptError(null);
    speakWithCoachVoice(todayScript.spokenText, {
      rate,
      pitch: rate === 0.85 ? 0.8 : 0.9,
      lang: 'en-US',
      onStart: () => setIsSpeakingRef(true),
      onEnd: () => setIsSpeakingRef(false),
      onFallback: (event) => {
        setIsSpeakingRef(false);
        setScriptError(event.message);
      },
    });
  };

  const handleGenerateScript = async (mode: 'general' | 'tailored' = 'general') => {
    setScriptLoadingMode(mode);
    setScriptError(null);
    stopSpeechReference();
    try {
      const avoidSentences =
        mode === 'tailored'
          ? personalizedContext.recentAvoidSentences
          : todayScript
            ? [todayScript.spokenText]
            : [];

      const requestBody =
        mode === 'tailored'
          ? {
              dateKey: selectedDate,
              mode: 'tailored',
              avoidSentences,
              goalContext: personalizedContext.activeGoals,
              voiceHistory: personalizedContext.voiceHistory,
            }
          : {
              dateKey: selectedDate,
              mode: 'general',
              avoidSentences,
            };

      const res = await fetch(buildApiUrl('/api/voice-script'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const data = await safeParseJson<{
        script?: VoicePracticeScript;
        error?: string;
      }>(res);
      if (!res.ok || !data?.script) {
        throw new Error(
          data?.error || `Could not generate practice script right now (HTTP ${res.status}).`
        );
      }
      onSaveScript(selectedDate, data.script);
      setPracticeUsingScript(true);
    } catch (err) {
      setScriptError(
        err instanceof Error
          ? err.message
          : 'Could not reach AI Coach. Check your internet connection and try again.'
      );
    } finally {
      setScriptLoadingMode(null);
    }
  };

  const handleListenReference = () => {
    if (!todayScript) return;
    if (isSpeakingRef) {
      stopSpeechReference();
      return;
    }
    playReferenceAtRate(refSpeed);
  };

  const handleSelectRefSpeed = (nextSpeed: 0.85 | 1) => {
    setRefSpeed(nextSpeed);
    if (isSpeakingRef && todayScript) {
      stopCoachSpeech();
      playReferenceAtRate(nextSpeed);
    }
  };

  const parsedScriptTokens = useMemo(
    () => (todayScript ? parseMarkedScriptTokens(todayScript.markedSentence) : []),
    [todayScript]
  );

  // --- Real Speaking Practice State (under Speaking Prompt) ---
  const isRealSpeakingMode = !practiceUsingScript || !todayScript;
  const [realCategory, setRealCategory] = useState<RealSpeakingCategoryId>('qa-standup');
  const [realPromptOffset, setRealPromptOffset] = useState(0);
  const [realSessionId, setRealSessionId] = useState<string>(() => createRealSessionId());
  const [activeAttempt, setActiveAttempt] = useState<1 | 2>(1);
  const [attempt1Clip, setAttempt1Clip] = useState<RecordedClipState | null>(null);
  const [attempt1Transcript, setAttempt1Transcript] = useState('');
  const [attempt1Feedback, setAttempt1Feedback] = useState<RealSpeakingAttemptFeedback | null>(null);
  const [attempt2Clip, setAttempt2Clip] = useState<RecordedClipState | null>(null);
  const [attempt2Transcript, setAttempt2Transcript] = useState('');
  const [attemptComparison, setAttemptComparison] = useState<RealSpeakingComparison | null>(null);
  const [realCoachLoading, setRealCoachLoading] = useState<'attempt1' | 'compare' | null>(null);
  const [realCoachError, setRealCoachError] = useState<string | null>(null);

  const activeRealCategory = useMemo(() => getRealSpeakingCategory(realCategory), [realCategory]);
  const activeRealPrompt = useMemo(
    () => getRealSpeakingPrompt(realCategory, realPromptOffset),
    [realCategory, realPromptOffset]
  );

  const activePracticePrompt =
    practiceUsingScript && todayScript
      ? `Read aloud with deep resonance & pauses: "${todayScript.spokenText}"`
      : activeRealPrompt.question;

  const [inputMode, setInputMode] = useState<'audio' | 'text'>('audio');
  const [textDraft, setTextDraft] = useState('');
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState<string>('audio/webm');
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const isAnyCoachLoading = coachLoading || realCoachLoading !== null;
  const isSessionActive = recordingState !== 'idle';
  const isRecording = recordingState === 'recording';
  const isPaused = recordingState === 'paused';

  // Web Speech API live transcription & fallback state
  const speechRecognitionSupported = useMemo(() => isWebSpeechRecognitionSupported(), []);
  const [speechStatus, setSpeechStatus] = useState<SpeechRecognitionStatus>('idle');
  const [liveTranscript, setLiveTranscript] = useState<SpeechTranscriptionResult | null>(null);
  const [speechFallback, setSpeechFallback] = useState<SpeechFallbackEvent | null>(null);
  const [dictationTarget, setDictationTarget] = useState<'audio' | 'text' | null>(null);
  const [pendingMicPrePerm, setPendingMicPrePerm] = useState<'record' | 'dictate' | null>(null);

  const speechControllerRef = useRef<SpeechTranscriptionController | null>(null);
  const dictationTargetRef = useRef<'audio' | 'text' | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const attempt1TranscriptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const attempt2TranscriptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const liveTranscriptRef = useRef<SpeechTranscriptionResult | null>(null);
  const isRealSpeakingModeRef = useRef<boolean>(isRealSpeakingMode);
  const activeAttemptRef = useRef<1 | 2>(activeAttempt);
  const attempt1UrlRef = useRef<string | null>(null);
  const attempt2UrlRef = useRef<string | null>(null);

  const [activeMediaStream, setActiveMediaStream] = useState<MediaStream | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordIntervalRef = useRef<number | null>(null);
  const accumulatedRecordMsRef = useRef<number>(0);
  const segmentStartedAtRef = useRef<number>(0);
  const discardOnStopRef = useRef<boolean>(false);
  const recordedUrlRef = useRef<string | null>(null);
  const recordingStateRef = useRef<RecordingState>('idle');

  useEffect(() => {
    dictationTargetRef.current = dictationTarget;
  }, [dictationTarget]);

  useEffect(() => {
    liveTranscriptRef.current = liveTranscript;
  }, [liveTranscript]);

  useEffect(() => {
    recordingStateRef.current = recordingState;
  }, [recordingState]);

  useEffect(() => {
    isRealSpeakingModeRef.current = isRealSpeakingMode;
  }, [isRealSpeakingMode]);

  useEffect(() => {
    activeAttemptRef.current = activeAttempt;
  }, [activeAttempt]);

  const stopSpeechTranscription = () => {
    speechControllerRef.current?.stop();
    setDictationTarget(null);
    dictationTargetRef.current = null;
  };

  const ensureSpeechController = (initialText = ''): SpeechTranscriptionController => {
    if (!speechControllerRef.current) {
      speechControllerRef.current = createSpeechTranscriptionController({
        lang: 'en-US',
        continuous: true,
        interimResults: true,
        initialTranscript: initialText,
        onTranscript: (result) => {
          setLiveTranscript(result);
          if (dictationTargetRef.current === 'text') {
            if (isRealSpeakingModeRef.current) {
              if (activeAttemptRef.current === 2) {
                setAttempt2Transcript(result.combinedTranscript);
              } else {
                setAttempt1Transcript(result.combinedTranscript);
              }
            } else {
              setTextDraft(result.combinedTranscript);
            }
          }
        },
        onStatusChange: (nextStatus) => {
          setSpeechStatus(nextStatus);
          if (nextStatus === 'stopped' || nextStatus === 'idle' || nextStatus === 'fallback') {
            setDictationTarget(null);
            dictationTargetRef.current = null;
          }
        },
        onFallback: (event) => {
          setSpeechFallback(event);
          setDictationTarget(null);
          dictationTargetRef.current = null;
        },
      });
    } else {
      speechControllerRef.current.reset(initialText);
    }
    return speechControllerRef.current;
  };

  const performTextDictationStart = async () => {
    setCoachError(null);
    stopSpeechReference();

    if (androidAlarms.isNativeAndroid()) {
      const micGranted = await androidAlarms.requestMicrophonePermission();
      if (!micGranted) {
        setSpeechFallback({
          reason: 'permission-denied',
          title: 'Microphone access denied',
          message:
            'Allow Microphone permission for Daymark in Android Settings to use voice dictation, or type your response below.',
          canFallbackToText: true,
          canRetry: true,
          originalErrorCode: 'android-record-audio-denied',
        });
        textInputRef.current?.focus();
        return;
      }
    }

    setSpeechFallback(null);
    setDictationTarget('text');
    dictationTargetRef.current = 'text';
    const initialDraft = isRealSpeakingModeRef.current
      ? activeAttemptRef.current === 2
        ? attempt2Transcript
        : attempt1Transcript
      : textDraft;
    const controller = ensureSpeechController(initialDraft);
    const started = controller.start();
    if (!started) {
      setDictationTarget(null);
      dictationTargetRef.current = null;
      const targetInput = isRealSpeakingModeRef.current
        ? activeAttemptRef.current === 2
          ? attempt2TranscriptInputRef.current
          : attempt1TranscriptInputRef.current
        : textInputRef.current;
      targetInput?.focus();
    }
  };

  const handleToggleTextDictation = async () => {
    setCoachError(null);
    stopSpeechReference();

    if (speechStatus === 'listening' && dictationTarget === 'text') {
      stopSpeechTranscription();
      return;
    }

    if (speechRecognitionSupported && !hasAcknowledgedMicPrePermission()) {
      const alreadyGranted = await isMicPermissionAlreadyGranted();
      if (!alreadyGranted) {
        setPendingMicPrePerm('dictate');
        return;
      }
    }

    await performTextDictationStart();
  };

  const stopTimerInterval = () => {
    if (recordIntervalRef.current !== null) {
      window.clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }
  };

  const cleanupRecordingHandles = () => {
    stopTimerInterval();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setActiveMediaStream(null);
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      speechControllerRef.current?.destroy();
      speechControllerRef.current = null;
      cleanupRecordingHandles();
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }
      if (attempt1UrlRef.current) {
        URL.revokeObjectURL(attempt1UrlRef.current);
        attempt1UrlRef.current = null;
      }
      if (attempt2UrlRef.current) {
        URL.revokeObjectURL(attempt2UrlRef.current);
        attempt2UrlRef.current = null;
      }
    };
  }, []);

  const replaceRecordedUrl = (nextUrl: string | null) => {
    if (recordedUrlRef.current && recordedUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(recordedUrlRef.current);
    }
    recordedUrlRef.current = nextUrl;
    setRecordedUrl(nextUrl);
  };

  const replaceAttemptClip = (attempt: 1 | 2, nextClip: RecordedClipState | null) => {
    if (attempt === 1) {
      if (attempt1UrlRef.current && attempt1UrlRef.current !== nextClip?.url) {
        URL.revokeObjectURL(attempt1UrlRef.current);
      }
      attempt1UrlRef.current = nextClip?.url ?? null;
      setAttempt1Clip(nextClip);
    } else {
      if (attempt2UrlRef.current && attempt2UrlRef.current !== nextClip?.url) {
        URL.revokeObjectURL(attempt2UrlRef.current);
      }
      attempt2UrlRef.current = nextClip?.url ?? null;
      setAttempt2Clip(nextClip);
    }
  };

  const resetRealSpeakingSession = (
    nextCategory?: RealSpeakingCategoryId,
    nextOffset?: number
  ) => {
    if (isSessionActive) {
      discardActiveRecording();
    }
    if (speechStatus === 'listening') {
      stopSpeechTranscription();
    }
    if (nextCategory !== undefined) {
      setRealCategory(nextCategory);
    }
    if (nextOffset !== undefined) {
      setRealPromptOffset(nextOffset);
    }
    replaceAttemptClip(1, null);
    replaceAttemptClip(2, null);
    setAttempt1Transcript('');
    setAttempt2Transcript('');
    setAttempt1Feedback(null);
    setAttemptComparison(null);
    setActiveAttempt(1);
    activeAttemptRef.current = 1;
    setRealSessionId(createRealSessionId());
    setRealCoachError(null);
    setCoachError(null);
    setLiveTranscript(null);
    setRecordingSec(0);
    accumulatedRecordMsRef.current = 0;
  };

  const startElapsedClock = (maxSec: number) => {
    stopTimerInterval();
    segmentStartedAtRef.current = Date.now();
    recordIntervalRef.current = window.setInterval(() => {
      const elapsedMs = accumulatedRecordMsRef.current + (Date.now() - segmentStartedAtRef.current);
      const elapsedSec = Math.floor(elapsedMs / 1000);
      setRecordingSec(elapsedSec);
      if (elapsedSec >= maxSec) {
        stopRecording();
      }
    }, 200);
  };

  const stopRecording = () => {
    if (dictationTargetRef.current === 'audio') {
      stopSpeechTranscription();
    }
    if (recordingStateRef.current === 'recording' && segmentStartedAtRef.current > 0) {
      accumulatedRecordMsRef.current += Date.now() - segmentStartedAtRef.current;
      segmentStartedAtRef.current = 0;
      setRecordingSec(Math.max(1, Math.round(accumulatedRecordMsRef.current / 1000)));
    }
    stopTimerInterval();
    discardOnStopRef.current = false;

    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupRecordingHandles();
        setRecordingState('idle');
      }
    } else {
      cleanupRecordingHandles();
      setRecordingState('idle');
    }
  };

  const pauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state !== 'recording') return;

    if (typeof rec.pause !== 'function') {
      setCoachError(
        'Pause is not supported on this browser version. Tap Stop & Listen to review your clip.'
      );
      return;
    }

    try {
      rec.pause();
      if (segmentStartedAtRef.current > 0) {
        accumulatedRecordMsRef.current += Date.now() - segmentStartedAtRef.current;
        segmentStartedAtRef.current = 0;
        setRecordingSec(Math.floor(accumulatedRecordMsRef.current / 1000));
      }
      stopTimerInterval();
      if (dictationTargetRef.current === 'audio') {
        stopSpeechTranscription();
      }
      setRecordingState('paused');
    } catch {
      setCoachError(
        'Could not pause recording on this device. Tap Stop & Listen when finished.'
      );
    }
  };

  const resumeRecording = () => {
    const rec = mediaRecorderRef.current;
    if (!rec || rec.state !== 'paused') return;

    setCoachError(null);
    try {
      rec.resume();
      setRecordingState('recording');
      startElapsedClock(durations.recordingMaxSec);

      if (speechRecognitionSupported) {
        const preservedText = liveTranscriptRef.current?.combinedTranscript ?? '';
        setDictationTarget('audio');
        dictationTargetRef.current = 'audio';
        const controller = ensureSpeechController(preservedText);
        controller.start();
      }
    } catch {
      setCoachError('Could not resume recording. Tap Finish & Listen to save what you recorded.');
    }
  };

  const discardActiveRecording = () => {
    if (dictationTargetRef.current === 'audio') {
      stopSpeechTranscription();
    }
    stopTimerInterval();
    discardOnStopRef.current = true;
    accumulatedRecordMsRef.current = 0;
    segmentStartedAtRef.current = 0;
    setRecordingSec(0);
    setLiveTranscript(null);
    setCoachError(null);

    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupRecordingHandles();
        setRecordingState('idle');
      }
    } else {
      cleanupRecordingHandles();
      setRecordingState('idle');
    }
  };

  const performStartRecording = async () => {
    setCoachError(null);
    setSpeechFallback(null);
    stopSpeechReference();

    if (androidAlarms.isNativeAndroid()) {
      const micGranted = await androidAlarms.requestMicrophonePermission();
      if (!micGranted) {
        setCoachError(
          'Microphone permission is off for Daymark. Tap "Open App Settings" below → Permissions → Microphone → Allow, or switch to Type.'
        );
        return;
      }
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setCoachError(
        'Microphone recording is not available in this browser. Switch to Type to get AI feedback.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      setActiveMediaStream(stream);

      const chosenMime = pickSupportedRecorderMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      discardOnStopRef.current = false;
      accumulatedRecordMsRef.current = 0;
      segmentStartedAtRef.current = 0;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (discardOnStopRef.current) {
          discardOnStopRef.current = false;
          chunksRef.current = [];
          cleanupRecordingHandles();
          setRecordingState('idle');
          return;
        }

        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const nextUrl = URL.createObjectURL(blob);
        const durationSec = Math.max(1, Math.round(accumulatedRecordMsRef.current / 1000));
        const capturedText = liveTranscriptRef.current?.combinedTranscript.trim() ?? '';

        if (isRealSpeakingModeRef.current) {
          const targetAttempt = activeAttemptRef.current;
          const initialClip: RecordedClipState = {
            blob,
            url: nextUrl,
            mime: mimeType,
            durationSec,
            metrics: {
              durationSec,
              wordCount: countTranscriptWords(capturedText),
              estimatedWpm:
                durationSec >= 5 && countTranscriptWords(capturedText) >= 6
                  ? Math.round((countTranscriptWords(capturedText) / durationSec) * 60)
                  : null,
              pauseCount: null,
              speakingRatio: null,
              hasAudio: blob.size > 0,
            },
          };
          replaceAttemptClip(targetAttempt, initialClip);
          if (targetAttempt === 1) {
            if (capturedText) {
              setAttempt1Transcript(capturedText);
            }
          } else {
            if (capturedText) {
              setAttempt2Transcript(capturedText);
            }
          }

          void measureRecordedAudioMetrics(blob, durationSec, capturedText).then((measured) => {
            if (targetAttempt === 1) {
              setAttempt1Clip((prev) =>
                prev && prev.url === nextUrl
                  ? { ...prev, durationSec: measured.durationSec, metrics: measured }
                  : prev
              );
            } else {
              setAttempt2Clip((prev) =>
                prev && prev.url === nextUrl
                  ? { ...prev, durationSec: measured.durationSec, metrics: measured }
                  : prev
              );
            }
          });
        } else {
          setRecordedBlob(blob);
          setRecordedMime(mimeType);
          replaceRecordedUrl(nextUrl);
        }

        cleanupRecordingHandles();
        setRecordingState('idle');
      };

      recorder.onerror = () => {
        cleanupRecordingHandles();
        setRecordingState('idle');
        setCoachError('Recording stopped unexpectedly. Please try again.');
      };

      if (isRealSpeakingModeRef.current) {
        // Only clear the active attempt's clip so Attempt 1 always stays safe while recording Attempt 2!
        replaceAttemptClip(activeAttemptRef.current, null);
        setRealCoachError(null);
      } else {
        replaceRecordedUrl(null);
        setRecordedBlob(null);
      }
      setLiveTranscript(null);
      setRecordingSec(0);
      setRecordingState('recording');
      recorder.start(250);

      if (speechRecognitionSupported) {
        setDictationTarget('audio');
        dictationTargetRef.current = 'audio';
        const controller = ensureSpeechController('');
        controller.start();
      }

      startElapsedClock(durations.recordingMaxSec);
    } catch (err) {
      cleanupRecordingHandles();
      setRecordingState('idle');
      const msg = err instanceof Error ? err.message : '';
      if (/denied|permission|notallowed/i.test(msg)) {
        setCoachError(
          'Microphone permission was denied. Allow mic access in your browser or switch to Type.'
        );
      } else {
        setCoachError('Could not access microphone. Please check your device mic or use Type.');
      }
    }
  };

  const startRecording = async () => {
    audioEngine.unlock();
    setCoachError(null);
    setSpeechFallback(null);
    stopSpeechReference();

    if (!hasAcknowledgedMicPrePermission()) {
      const alreadyGranted = await isMicPermissionAlreadyGranted();
      if (!alreadyGranted) {
        setPendingMicPrePerm('record');
        return;
      }
    }

    await performStartRecording();
  };

  const handleConfirmMicPrePermission = () => {
    audioEngine.unlock();
    const action = pendingMicPrePerm;
    markMicPrePermissionAcknowledged();
    setPendingMicPrePerm(null);
    if (action === 'record') {
      void performStartRecording();
    } else if (action === 'dictate') {
      void performTextDictationStart();
    }
  };

  const handleMicPrePermissionTextFallback = () => {
    setPendingMicPrePerm(null);
    setInputMode('text');
    window.setTimeout(() => textInputRef.current?.focus(), 40);
  };

  const clearRecording = () => {
    if (dictationTargetRef.current === 'audio') {
      stopSpeechTranscription();
    }
    replaceRecordedUrl(null);
    setRecordedBlob(null);
    setLiveTranscript(null);
    setSpeechFallback(null);
    setRecordingSec(0);
    accumulatedRecordMsRef.current = 0;
  };

  const handleRequestFeedback = async () => {
    setCoachError(null);
    if (speechStatus === 'listening') {
      stopSpeechTranscription();
    }

    if (inputMode === 'audio' && !recordedBlob) {
      setCoachError('Record your voice first, or switch to Type.');
      return;
    }
    if (inputMode === 'text' && textDraft.trim().length < 5) {
      setCoachError('Please enter at least one sentence for AI coaching feedback.');
      return;
    }

    setCoachLoading(true);
    try {
      let payload: Record<string, string>;
      if (inputMode === 'audio' && recordedBlob) {
        const audioBase64 = await blobToBase64(recordedBlob);
        payload = {
          prompt: activePracticePrompt,
          audioBase64,
          mimeType: recordedMime,
        };
        const transcriptText = liveTranscript?.combinedTranscript.trim();
        if (transcriptText) {
          payload.text = transcriptText;
        }
      } else {
        payload = {
          prompt: activePracticePrompt,
          text: textDraft.trim(),
        };
      }

      const res = await fetch(buildApiUrl('/api/voice-coach'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{ feedback?: string; error?: string }>(res);
      if (!res.ok || !data?.feedback) {
        throw new Error(
          data?.error || `AI Coach could not analyze your response (HTTP ${res.status}).`
        );
      }

      onSaveFeedback(selectedDate, {
        prompt: activePracticePrompt,
        mode: inputMode,
        userText: inputMode === 'text' ? textDraft.trim() : undefined,
        rawFeedback: data.feedback,
        createdAt: new Date().toISOString(),
      });

      window.setTimeout(() => {
        feedbackSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      setCoachError(
        err instanceof Error
          ? err.message
          : 'Could not reach AI Coach. Please check your connection and try again.'
      );
    } finally {
      setCoachLoading(false);
    }
  };

  // --- Real Speaking Practice AI Coaching & Attempt 1 -> 2 Comparison Handlers ---
  const buildUpdatedMetrics = (
    clip: RecordedClipState | null,
    transcriptText: string
  ): RealSpeakingAudioMetrics | null => {
    const words = countTranscriptWords(transcriptText);
    if (!clip) {
      if (words === 0) return null;
      return {
        durationSec: 0,
        wordCount: words,
        estimatedWpm: null,
        pauseCount: null,
        speakingRatio: null,
        hasAudio: false,
      };
    }
    const base = clip.metrics;
    const durationSec = Math.max(1, base?.durationSec ?? clip.durationSec);
    return {
      durationSec,
      wordCount: words,
      estimatedWpm: durationSec >= 5 && words >= 6 ? Math.round((words / durationSec) * 60) : null,
      pauseCount: base?.pauseCount ?? null,
      speakingRatio: base?.speakingRatio ?? null,
      hasAudio: Boolean(clip.blob && clip.blob.size > 0),
    };
  };

  const handleRequestRealAttempt1Feedback = async () => {
    setRealCoachError(null);
    setCoachError(null);
    if (speechStatus === 'listening') {
      stopSpeechTranscription();
    }

    const trimmedTranscript = attempt1Transcript.trim();
    const hasAudio = Boolean(attempt1Clip?.blob && attempt1Clip.blob.size > 0);

    if (!hasAudio && trimmedTranscript.length < 5) {
      setRealCoachError(
        'Record Attempt 1 first, or type/dictate at least one sentence in the transcript box.'
      );
      return;
    }

    const effectiveMetrics = buildUpdatedMetrics(attempt1Clip, trimmedTranscript);
    setRealCoachLoading('attempt1');

    try {
      const payload: Record<string, unknown> = {
        categoryLabel: activeRealCategory.label,
        promptQuestion: activeRealPrompt.question,
        promptOutline: activeRealPrompt.outline,
        transcript: trimmedTranscript,
        audioMetrics: effectiveMetrics,
      };

      if (hasAudio && attempt1Clip?.blob) {
        payload.audioBase64 = await blobToBase64(attempt1Clip.blob);
        payload.mimeType = attempt1Clip.mime;
      }

      const res = await fetch(buildApiUrl('/api/real-speaking-coach'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{
        feedback?: RealSpeakingAttemptFeedback;
        error?: string;
      }>(res);

      if (!res.ok || !data?.feedback) {
        throw new Error(
          data?.error || `AI Coach could not analyze Attempt 1 (HTTP ${res.status}).`
        );
      }

      const nextFeedback = data.feedback;
      setAttempt1Feedback(nextFeedback);

      const nowIso = new Date().toISOString();
      const summary =
        attemptComparison?.coachingSummary ||
        `Focus: ${nextFeedback.oneFocusChange}`.slice(0, 180);

      onSaveRealSpeakingSession?.({
        id: realSessionId,
        dateKey: selectedDate,
        category: activeRealCategory.id,
        categoryLabel: activeRealCategory.label,
        promptId: activeRealPrompt.id,
        promptQuestion: activeRealPrompt.question,
        promptOutline: activeRealPrompt.outline,
        attemptCount: attemptComparison ? 2 : 1,
        attempt1Transcript: trimmedTranscript,
        attempt2Transcript: attempt2Transcript.trim() || undefined,
        attempt1DurationSec: effectiveMetrics?.durationSec || undefined,
        attempt2DurationSec: attempt2Clip?.durationSec || undefined,
        attempt1Feedback: nextFeedback,
        comparison: attemptComparison ?? undefined,
        coachingSummary: summary,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      window.setTimeout(() => {
        feedbackSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      // IMPORTANT: Never clear attempt1Clip or attempt1Transcript on failure!
      setRealCoachError(
        err instanceof Error
          ? err.message
          : 'Could not reach AI Coach right now. Your recording and transcript are safe — tap Retry.'
      );
    } finally {
      setRealCoachLoading(null);
    }
  };

  const handleStartRetryAttempt2 = () => {
    setRealCoachError(null);
    setCoachError(null);
    setActiveAttempt(2);
    activeAttemptRef.current = 2;
    setLiveTranscript(null);
    setRecordingSec(0);
    accumulatedRecordMsRef.current = 0;
    window.setTimeout(() => {
      recorderSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleCompareRealAttempts = async () => {
    setRealCoachError(null);
    setCoachError(null);
    if (speechStatus === 'listening') {
      stopSpeechTranscription();
    }

    const trimmed2 = attempt2Transcript.trim();
    const hasAudio2 = Boolean(attempt2Clip?.blob && attempt2Clip.blob.size > 0);
    if (!hasAudio2 && trimmed2.length < 5) {
      setRealCoachError(
        'Record Attempt 2 first, or enter/edit Attempt 2 transcript before comparing.'
      );
      return;
    }

    const metrics1 = buildUpdatedMetrics(attempt1Clip, attempt1Transcript.trim());
    const metrics2 = buildUpdatedMetrics(attempt2Clip, trimmed2);

    setRealCoachLoading('compare');
    try {
      const payload: Record<string, unknown> = {
        categoryLabel: activeRealCategory.label,
        promptQuestion: activeRealPrompt.question,
        promptOutline: activeRealPrompt.outline,
        attempt1Transcript: attempt1Transcript.trim(),
        attempt2Transcript: trimmed2,
        attempt1FocusChange: attempt1Feedback?.oneFocusChange ?? '',
        attempt1Metrics: metrics1,
        attempt2Metrics: metrics2,
      };

      if (hasAudio2 && attempt2Clip?.blob) {
        payload.attempt2AudioBase64 = await blobToBase64(attempt2Clip.blob);
        payload.attempt2MimeType = attempt2Clip.mime;
      }

      const res = await fetch(buildApiUrl('/api/real-speaking-compare'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<{
        comparison?: RealSpeakingComparison;
        error?: string;
      }>(res);

      if (!res.ok || !data?.comparison) {
        throw new Error(
          data?.error || `AI Coach could not compare Attempt 1 & 2 (HTTP ${res.status}).`
        );
      }

      const nextComparison = data.comparison;
      setAttemptComparison(nextComparison);

      const nowIso = new Date().toISOString();
      onSaveRealSpeakingSession?.({
        id: realSessionId,
        dateKey: selectedDate,
        category: activeRealCategory.id,
        categoryLabel: activeRealCategory.label,
        promptId: activeRealPrompt.id,
        promptQuestion: activeRealPrompt.question,
        promptOutline: activeRealPrompt.outline,
        attemptCount: 2,
        attempt1Transcript: attempt1Transcript.trim(),
        attempt2Transcript: trimmed2,
        attempt1DurationSec: metrics1?.durationSec || undefined,
        attempt2DurationSec: metrics2?.durationSec || undefined,
        attempt1Feedback: attempt1Feedback ?? undefined,
        comparison: nextComparison,
        coachingSummary:
          nextComparison.coachingSummary ||
          `Improved: ${nextComparison.concreteImprovement}`.slice(0, 180),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      window.setTimeout(() => {
        feedbackSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } catch (err) {
      // IMPORTANT: Never clear either recording or transcript on failure!
      setRealCoachError(
        err instanceof Error
          ? err.message
          : 'Could not compare attempts right now. Both recordings and transcripts are safe — tap Retry.'
      );
    } finally {
      setRealCoachLoading(null);
    }
  };

  const savedFeedback = feedbackHistory[selectedDate] ?? null;
  const selectedDayRealSessions = useMemo(
    () => realSpeakingSessions.filter((s) => s.dateKey === selectedDate),
    [realSpeakingSessions, selectedDate]
  );

  const renderMarkedScript = (compact = false) => (
    <p
      className={`${
        compact ? 'text-sm leading-relaxed' : 'text-[15px] sm:text-base leading-relaxed'
      } text-[#1C1917] dark:text-[#F4F1EC]`}
    >
      {parsedScriptTokens.map((tok, i) => {
        if (tok.type === 'pause') {
          return (
            <span
              key={i}
              className="inline-flex items-center mx-1 px-1.5 py-0.5 rounded bg-[#B45309]/12 dark:bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B] font-mono text-[10px] font-bold align-middle"
            >
              PAUSE
            </span>
          );
        }
        if (tok.type === 'stress') {
          return (
            <span
              key={i}
              className="inline-block mx-0.5 px-1.5 py-0.5 rounded bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683] font-bold"
            >
              {tok.value}
            </span>
          );
        }
        return <React.Fragment key={i}>{tok.value}</React.Fragment>;
      })}
    </p>
  );

  return (
    <div aria-label="Voice & English Mastery" className="space-y-4">
      {/* Compact Header + Unboxed 90-Day Summary Strip */}
      <header className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC] tracking-tight">
              Voice Practice Studio
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
              <span className="inline-flex items-center gap-1 font-semibold text-[#1C1917] dark:text-[#F4F1EC] font-mono tabular-nums">
                <Flame className="w-3.5 h-3.5 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
                {stats.currentStreak}d streak
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                <strong className="text-[#1C1917] dark:text-[#F4F1EC]">
                  {stats.totalCompletedDays}
                </strong>
                /{stats.goalDays} days
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-semibold text-[#1E5B45] dark:text-[#4CA683]">
                {checkedCount}/3 today
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{totalDailyMinutes}m plan</span>
            </div>
          </div>

          {onSelectDate && selectedDate !== todayKey() && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-[#B45309]/30 dark:border-[#F59E0B]/35 bg-[#B45309]/8 dark:bg-[#F59E0B]/12 px-3 py-1.5 text-xs self-start sm:self-auto">
              <span className="font-medium text-[#B45309] dark:text-[#F59E0B]">
                Viewing {formatReadableDate(selectedDate)}
              </span>
              <button
                type="button"
                onClick={() => onSelectDate(todayKey())}
                className="font-bold text-[#1E5B45] dark:text-[#4CA683] hover:underline whitespace-nowrap cursor-pointer"
              >
                Back to Today
              </button>
            </div>
          )}
        </div>

        {/* Sleek 2px 90-day progress rail */}
        <div
          className="h-1.5 w-full rounded-full bg-[#E7E3DC]/80 dark:bg-[#2E2C28] overflow-hidden"
          role="progressbar"
          aria-valuenow={stats.totalCompletedDays}
          aria-valuemin={0}
          aria-valuemax={stats.goalDays}
          aria-label="90-day Voice and English consistency progress"
        >
          <div
            className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683] transition-all duration-300"
            style={{
              width: `${Math.max(stats.progressPercent, stats.totalCompletedDays > 0 ? 3 : 0)}%`,
            }}
          />
        </div>
      </header>

      {/* Clean 3-Tab Segmented Workspace Bar */}
      <div
        role="tablist"
        aria-label="Voice studio sections"
        className="grid grid-cols-3 gap-1 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#F2EFE9]/80 dark:bg-[#191816] p-1"
      >
        {(
          [
            { id: 'practice' as const, label: 'Practice', icon: Mic },
            { id: 'warmup' as const, label: 'Warm-up', icon: Wind },
            { id: 'progress' as const, label: '90-Day Log', icon: BarChart3 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative min-h-[44px] px-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'text-[#1E5B45] dark:text-[#4CA683]'
                  : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="voice-workspace-pill"
                  aria-hidden="true"
                  transition={M3_SPRING_SNAPPY}
                  className="absolute inset-0 rounded-xl bg-[#FFFFFF] dark:bg-[#252320] shadow-xs border border-[#E7E3DC]/70 dark:border-[#34312C]"
                />
              )}
              <Icon className="relative z-10 w-4 h-4 shrink-0" />
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
      {/* ================================================================= */}
      {/* TAB 1: PRACTICE STUDIO (Script + Reference + Record + AI Coach)   */}
      {/* ================================================================= */}
      {activeTab === 'practice' && (
        <motion.div
          key="voice-tab-practice"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: M3_EASE_EMPHASIZED_DECEL }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
        >
          {/* LEFT / STEP 1: Script Generation & Listen to Reference */}
          <section className="lg:col-span-5 lg:sticky lg:top-4 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#1E5B45] dark:text-[#4CA683]">
                  Step 1 · Script &amp; Reference
                </p>
                <h2 className="mt-0.5 text-base font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                  Listen &amp; Shadow Script
                </h2>
              </div>

              {todayScript && (
                <button
                  type="button"
                  onClick={() => void handleGenerateScript('general')}
                  disabled={scriptLoading}
                  aria-label="Generate a new general practice script"
                  className="min-h-[40px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {scriptLoadingMode === 'general' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                  )}
                  <span>New Script</span>
                </button>
              )}
            </div>

            {!todayScript ? (
              <div className="rounded-2xl border border-dashed border-[#D6D0C5] dark:border-[#34312C] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-3">
                <p className="text-sm text-[#3F3A34] dark:text-[#D5CFC6] leading-relaxed">
                  Let Gemini craft a daily speaking script with{' '}
                  <strong className="text-[#1C1917] dark:text-[#F4F1EC]">PAUSE</strong> and{' '}
                  <strong className="text-[#1C1917] dark:text-[#F4F1EC]">DEEP TONE</strong> cues
                  tailored to your active goals and completed voice practice.
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => void handleGenerateScript('tailored')}
                    disabled={scriptLoading}
                    data-testid="suggest-tailored-script-btn"
                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {scriptLoadingMode === 'tailored' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>Suggesting Tailored Script...</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-4 h-4 shrink-0" />
                        <span>Suggest Script for My Goals</span>
                      </>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                    <span>
                      Uses {personalizedContext.activeGoalCount}{' '}
                      {personalizedContext.activeGoalCount === 1 ? 'active goal' : 'active goals'} ·{' '}
                      {personalizedContext.totalRecentTasks} recent voice{' '}
                      {personalizedContext.totalRecentTasks === 1 ? 'task' : 'tasks'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleGenerateScript('general')}
                      disabled={scriptLoading}
                      className="font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:underline whitespace-nowrap disabled:opacity-50 cursor-pointer"
                    >
                      {scriptLoadingMode === 'general' ? 'Generating...' : 'General script instead'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Script Context + Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold uppercase tracking-wide text-[#6B655E] dark:text-[#A39D93]">
                    {todayScript.contextLabel}
                  </span>
                  <div className="flex items-center gap-2 font-mono text-[10px] font-semibold">
                    <span className="text-[#B45309] dark:text-[#F59E0B]">■ PAUSE</span>
                    <span className="text-[#1E5B45] dark:text-[#4CA683]">■ DEEP TONE</span>
                  </div>
                </div>

                {/* Marked Script Reading Surface */}
                <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-2.5">
                  {renderMarkedScript(false)}

                  {todayScript.deliveryTip && (
                    <p className="text-xs text-[#6B655E] dark:text-[#A39D93] border-t border-[#E7E3DC] dark:border-[#2E2C28] pt-2.5 leading-relaxed">
                      <strong className="text-[#1C1917] dark:text-[#F4F1EC]">Coach Cue:</strong>{' '}
                      {todayScript.deliveryTip}
                    </p>
                  )}

                  {todayScript.tailoredReason && (
                    <p className="text-[11px] text-[#1E5B45] dark:text-[#4CA683] leading-relaxed flex items-start gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{todayScript.tailoredReason}</span>
                    </p>
                  )}
                </div>

                {/* Listen to Reference + Speed Toggle */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleListenReference}
                    className={`flex-1 min-w-[165px] min-h-[46px] px-4 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                      isSpeakingRef
                        ? 'border-[#B45309] dark:border-[#F59E0B] bg-[#B45309]/12 dark:bg-[#F59E0B]/18 text-[#B45309] dark:text-[#F59E0B]'
                        : 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#1E5B45]/15 dark:hover:bg-[#4CA683]/22'
                    }`}
                  >
                    {isSpeakingRef ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Stop Reference</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 shrink-0" />
                        <span>Listen to Reference</span>
                      </>
                    )}
                  </button>

                  {/* Speed selector (0.85x Slow vs 1.0x Normal) */}
                  <div
                    role="group"
                    aria-label="Reference speech speed"
                    className="inline-flex rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-0.5 shrink-0"
                  >
                    {(
                      [
                        { value: 0.85 as const, label: '0.85×' },
                        { value: 1 as const, label: '1.0×' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectRefSpeed(opt.value)}
                        aria-pressed={refSpeed === opt.value}
                        className={`min-h-[40px] px-2.5 rounded-lg font-mono tabular-nums text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          refSpeed === opt.value
                            ? 'bg-[#FFFFFF] dark:bg-[#252320] text-[#1E5B45] dark:text-[#4CA683] shadow-2xs'
                            : 'text-[#6B655E] dark:text-[#A39D93]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* AI Tailored Script Suggestion Button based on goals + completed voice tasks */}
                <button
                  type="button"
                  onClick={() => void handleGenerateScript('tailored')}
                  disabled={scriptLoading}
                  data-testid="suggest-tailored-script-btn"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#1E5B45]/30 dark:border-[#4CA683]/35 bg-[#FAF8F5] dark:bg-[#121110] text-xs sm:text-sm font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/12 inline-flex items-center justify-center gap-2 disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {scriptLoadingMode === 'tailored' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Tailoring Script to Goals &amp; History...</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-4 h-4 shrink-0" />
                      <span>Suggest Script for My Goals &amp; Progress</span>
                    </>
                  )}
                </button>

                {/* Quick jump into recorder with script active */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                    {practiceUsingScript
                      ? 'Synced with your recorder'
                      : 'Want to record this script?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPracticeUsingScript(true);
                      setInputMode('audio');
                      recorderSectionRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                    }}
                    className="min-h-[36px] px-2.5 -mr-2 rounded-lg text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap cursor-pointer"
                  >
                    {practiceUsingScript ? 'Go to Recorder →' : 'Practice this script →'}
                  </button>
                </div>
              </div>
            )}

            {scriptError && (
              <p
                role="alert"
                className="text-xs text-[#B91C1C] dark:text-[#F87171] bg-[#FEE2E2]/70 dark:bg-[#7F1D1D]/25 px-3 py-2.5 rounded-xl"
              >
                {scriptError}
              </p>
            )}
          </section>

          {/* RIGHT / STEP 2 & 3: Audio Recorder Studio + AI Coach Feedback */}
          <div className="lg:col-span-7 space-y-4">
            <section
              ref={recorderSectionRef}
              className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
            >
              {/* Header + Record / Type Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#1E5B45] dark:text-[#4CA683]">
                    Step 2 · Speak, Listen &amp; Coach
                  </p>
                  <h2 className="mt-0.5 text-base font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                    Audio Practice Studio
                  </h2>
                </div>

                <div
                  role="tablist"
                  aria-label="Practice input mode"
                  className="inline-flex rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-0.5 shrink-0"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'audio'}
                    onClick={() => {
                      if (speechStatus === 'listening') stopSpeechTranscription();
                      setSpeechFallback(null);
                      setInputMode('audio');
                    }}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      inputMode === 'audio'
                        ? 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    Record Voice
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={inputMode === 'text'}
                    onClick={() => {
                      if (isSessionActive) stopRecording();
                      if (speechStatus === 'listening') stopSpeechTranscription();
                      setSpeechFallback(null);
                      setInputMode('text');
                    }}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      inputMode === 'text'
                        ? 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    Type / Dictate
                  </button>
                </div>
              </div>

              {/* Pre-Recording Quick Launcher to 3-Min Breathing Warm-up */}
              {!checks.warmup && (
                <div className="rounded-xl border border-[#1E5B45]/25 dark:border-[#4CA683]/30 bg-[#1E5B45]/6 dark:bg-[#4CA683]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                    <p className="text-xs text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
                      Record se pehle ghabrahat kam aur awaaz steady karne ke liye 3-min breathing karein.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('warmup')}
                    className="min-h-[36px] px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#1E5B45]/30 dark:border-[#4CA683]/35 text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Breathing Warm-up →
                  </button>
                </div>
              )}

              {/* Teleprompter Prompt Switcher (Today's Script vs Real Speaking Prompt) */}
              <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#E7E3DC] dark:border-[#2E2C28] p-0.5">
                    {todayScript && (
                      <button
                        type="button"
                        onClick={() => setPracticeUsingScript(true)}
                        className={`min-h-[32px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          practiceUsingScript
                            ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                            : 'text-[#6B655E] dark:text-[#A39D93]'
                        }`}
                      >
                        Today&apos;s Script
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPracticeUsingScript(false)}
                      className={`min-h-[32px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isRealSpeakingMode
                          ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      Speaking Prompt
                    </button>
                  </div>

                  {isRealSpeakingMode ? (
                    <button
                      type="button"
                      onClick={() => resetRealSpeakingSession(realCategory, realPromptOffset + 1)}
                      disabled={isAnyCoachLoading}
                      data-testid="real-speaking-new-prompt-btn"
                      className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>New Prompt</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleListenReference}
                      className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {isSpeakingRef ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>Stop Ref</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Hear Ref ({refSpeed}×)</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {practiceUsingScript && todayScript ? (
                  renderMarkedScript(true)
                ) : (
                  <div className="space-y-2.5">
                    {/* 4 Real Speaking Prompt Categories */}
                    <div
                      role="group"
                      aria-label="Real Speaking categories"
                      className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
                    >
                      {REAL_SPEAKING_CATEGORIES.map((cat) => {
                        const selected = cat.id === realCategory;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            disabled={isSessionActive || isAnyCoachLoading}
                            onClick={() => {
                              if (cat.id !== realCategory) {
                                resetRealSpeakingSession(cat.id, 0);
                              }
                            }}
                            data-testid={`real-cat-${cat.id}`}
                            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold transition-colors truncate cursor-pointer disabled:opacity-50 ${
                              selected
                                ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                                : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#3F3A34] dark:text-[#D5CFC6] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                            }`}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Question + Short Outline (no sample answer before Attempt 1) */}
                    <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                          Real Speaking · {activeRealCategory.label}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-[#6B655E] dark:text-[#A39D93]">
                          {activeAttempt === 2
                            ? 'Attempt 2 · Retry Same Prompt'
                            : 'Attempt 1 · Unscripted'}
                        </span>
                      </div>
                      <p className="text-sm sm:text-[15px] font-semibold text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
                        &ldquo;{activeRealPrompt.question}&rdquo;
                      </p>
                      <p className="text-xs text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
                        <strong className="text-[#1C1917] dark:text-[#F4F1EC]">Outline:</strong>{' '}
                        {activeRealPrompt.outline}
                      </p>
                    </div>

                    {/* Attempt 2 Focus Reminder Banner */}
                    {activeAttempt === 2 && attempt1Feedback && (
                      <div className="rounded-xl border border-[#B45309]/30 dark:border-[#F59E0B]/35 bg-[#B45309]/8 dark:bg-[#F59E0B]/12 px-3 py-2.5 flex items-start gap-2">
                        <Target className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                        <p className="text-xs leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                          <strong className="text-[#B45309] dark:text-[#F59E0B]">
                            Attempt 2 Focus:
                          </strong>{' '}
                          {attempt1Feedback.oneFocusChange}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {inputMode === 'audio' ? (
                <div className="space-y-3.5">
                  {/* Compact Recording Limit Selector (defaults to 60s) */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                      Max clip length
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {RECORDING_LIMIT_OPTIONS.map((sec) => {
                        const active = durations.recordingMaxSec === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            disabled={isSessionActive}
                            onClick={() => onUpdateDurations({ recordingMaxSec: sec })}
                            className={`min-h-[34px] px-2.5 rounded-lg font-mono tabular-nums text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-45 ${
                              active
                                ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                                : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
                            }`}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Keep Attempt 1 Recording Playable whenever on Attempt 2 */}
                  {isRealSpeakingMode && activeAttempt === 2 && attempt1Clip?.url && (
                    <RecordedAudioPlayer
                      url={attempt1Clip.url}
                      fallbackDurationSec={Math.max(1, attempt1Clip.durationSec)}
                      label="Attempt 1 Recording (Saved)"
                      disabled={isAnyCoachLoading}
                    />
                  )}

                  {/* Live / Paused Audio Waveform Indicator */}
                  {isSessionActive && (
                    <AudioWaveformIndicator
                      stream={activeMediaStream}
                      isActive={isSessionActive}
                      isPaused={isPaused}
                      elapsedSec={recordingSec}
                      maxSec={durations.recordingMaxSec}
                    />
                  )}

                  {/* Recording Lifecycle Controls: Idle -> Recording -> Paused */}
                  {recordingState === 'idle' &&
                    (isRealSpeakingMode
                      ? activeAttempt === 1
                        ? !attempt1Clip?.url
                        : !attempt2Clip?.url
                      : !recordedUrl) && (
                      <button
                        type="button"
                        onClick={startRecording}
                        disabled={isAnyCoachLoading}
                        data-testid={
                          isRealSpeakingMode
                            ? `record-real-attempt-${activeAttempt}-btn`
                            : 'record-script-btn'
                        }
                        className="w-full min-h-[52px] px-5 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] active:scale-[0.99] disabled:opacity-60 transition-all cursor-pointer"
                      >
                        <Mic className="w-5 h-5 shrink-0" />
                        <span>
                          {isRealSpeakingMode
                            ? activeAttempt === 2
                              ? 'Record Attempt 2'
                              : 'Record Attempt 1'
                            : 'Tap to Record Voice'}
                        </span>
                        <span className="font-mono tabular-nums text-xs opacity-80">
                          ({durations.recordingMaxSec}s)
                        </span>
                      </button>
                    )}

                  {isRecording && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={pauseRecording}
                        className="min-h-[48px] px-4 rounded-xl border border-[#B45309]/40 dark:border-[#F59E0B]/40 bg-[#B45309]/10 dark:bg-[#F59E0B]/15 text-[#B45309] dark:text-[#F59E0B] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#B45309]/16 dark:hover:bg-[#F59E0B]/22 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Pause className="w-4 h-4 shrink-0" />
                        <span>Pause</span>
                      </button>

                      <button
                        type="button"
                        onClick={stopRecording}
                        className="flex-1 min-w-[170px] min-h-[48px] px-4 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#991B1B] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Square className="w-4 h-4 fill-current shrink-0" />
                        <span>Stop &amp; Listen</span>
                      </button>
                    </div>
                  )}

                  {isPaused && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={resumeRecording}
                        className="flex-1 min-w-[130px] min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current shrink-0" />
                        <span>Resume</span>
                      </button>

                      <button
                        type="button"
                        onClick={stopRecording}
                        className="flex-1 min-w-[135px] min-h-[48px] px-4 rounded-xl border border-[#1C1917] dark:border-[#F4F1EC] bg-[#1C1917] dark:bg-[#F4F1EC] text-white dark:text-[#1C1917] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Finish &amp; Listen</span>
                      </button>

                      <button
                        type="button"
                        onClick={discardActiveRecording}
                        aria-label="Discard paused recording"
                        className="min-h-[48px] min-w-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93] hover:text-[#B91C1C] dark:hover:text-[#F87171] inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* REAL SPEAKING PLAYBACK + EDITABLE TRANSCRIPT + AI COACHING (Attempt 1 & Attempt 2) */}
                  {isRealSpeakingMode && recordingState === 'idle' && (
                    <>
                      {/* Attempt 1 Recorded Panel */}
                      {activeAttempt === 1 && attempt1Clip?.url && (
                        <div className="space-y-3">
                          <RecordedAudioPlayer
                            url={attempt1Clip.url}
                            fallbackDurationSec={Math.max(1, attempt1Clip.durationSec)}
                            label="Attempt 1 Recording"
                            onDiscard={() => {
                              replaceAttemptClip(1, null);
                              setAttempt1Transcript('');
                              setAttempt1Feedback(null);
                              setRealCoachError(null);
                            }}
                            disabled={isAnyCoachLoading}
                          />

                          {/* Editable Transcript BEFORE generating grammar & rewrite */}
                          <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor="attempt1-transcript-editor"
                                className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]"
                              >
                                Attempt 1 Transcript (correct any words before coaching)
                              </label>
                              <span className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                                {countTranscriptWords(attempt1Transcript)} words
                              </span>
                            </div>
                            <textarea
                              id="attempt1-transcript-editor"
                              ref={attempt1TranscriptInputRef}
                              rows={3}
                              value={attempt1Transcript}
                              onChange={(e) => setAttempt1Transcript(e.target.value)}
                              maxLength={4000}
                              placeholder="Review or type what you said so grammar & rewrite stay true to your exact words..."
                              className="w-full min-h-[84px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 py-2 text-base sm:text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 dark:placeholder:text-[#A39D93]/60 focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y"
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => void handleRequestRealAttempt1Feedback()}
                              disabled={isAnyCoachLoading}
                              data-testid="real-speaking-coach-btn"
                              className="flex-1 min-h-[50px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
                            >
                              {realCoachLoading === 'attempt1' ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                                  <span>Coaching Attempt 1...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-4 h-4 shrink-0" />
                                  <span>
                                    {attempt1Feedback
                                      ? 'Update Coaching & Rewrite'
                                      : 'Get Attempt 1 Coaching'}
                                  </span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={startRecording}
                              disabled={isAnyCoachLoading}
                              className="min-h-[48px] px-4 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-55 transition-colors cursor-pointer"
                            >
                              <Mic className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                              <span>Re-record</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Attempt 2 Recorded Panel (Attempt 1 player is kept right above!) */}
                      {activeAttempt === 2 && attempt2Clip?.url && (
                        <div className="space-y-3">
                          <RecordedAudioPlayer
                            url={attempt2Clip.url}
                            fallbackDurationSec={Math.max(1, attempt2Clip.durationSec)}
                            label="Attempt 2 Recording"
                            onDiscard={() => {
                              replaceAttemptClip(2, null);
                              setAttempt2Transcript('');
                              setAttemptComparison(null);
                              setRealCoachError(null);
                            }}
                            disabled={isAnyCoachLoading}
                          />

                          {/* Editable Attempt 2 Transcript */}
                          <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor="attempt2-transcript-editor"
                                className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]"
                              >
                                Attempt 2 Transcript (review or fix before comparing)
                              </label>
                              <span className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                                {countTranscriptWords(attempt2Transcript)} words
                              </span>
                            </div>
                            <textarea
                              id="attempt2-transcript-editor"
                              ref={attempt2TranscriptInputRef}
                              rows={3}
                              value={attempt2Transcript}
                              onChange={(e) => setAttempt2Transcript(e.target.value)}
                              maxLength={4000}
                              placeholder="Review or edit what you said in Attempt 2 so the comparison stays tied to your actual words..."
                              className="w-full min-h-[84px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 py-2 text-base sm:text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 dark:placeholder:text-[#A39D93]/60 focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y"
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => void handleCompareRealAttempts()}
                              disabled={isAnyCoachLoading}
                              data-testid="real-speaking-compare-btn"
                              className="flex-1 min-h-[50px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
                            >
                              {realCoachLoading === 'compare' ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                                  <span>Comparing Attempt 1 &amp; 2...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-4 h-4 shrink-0" />
                                  <span>
                                    {attemptComparison
                                      ? 'Update Comparison'
                                      : 'Compare Attempt 1 vs Attempt 2'}
                                  </span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={startRecording}
                              disabled={isAnyCoachLoading}
                              className="min-h-[48px] px-4 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-55 transition-colors cursor-pointer"
                            >
                              <Mic className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                              <span>Re-record #2</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* TODAY'S SCRIPT PLAYBACK + AI COACH CTA (unchanged) */}
                  {!isRealSpeakingMode && recordedUrl && recordingState === 'idle' && (
                    <div className="space-y-3">
                      <RecordedAudioPlayer
                        url={recordedUrl}
                        fallbackDurationSec={Math.max(1, recordingSec)}
                        onDiscard={clearRecording}
                        disabled={coachLoading}
                      />

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                        <button
                          type="button"
                          onClick={handleRequestFeedback}
                          disabled={coachLoading}
                          className="flex-1 min-h-[50px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          {coachLoading ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                              <span>Analyzing Voice &amp; English...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4 shrink-0" />
                              <span>Get AI Coach Feedback</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={startRecording}
                          disabled={coachLoading}
                          className="min-h-[48px] px-4 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-55 transition-colors cursor-pointer"
                        >
                          <Mic className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                          <span>Record Again</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Live Web Speech Transcript Preview while recording / paused (or in Script mode) */}
                  {(isSessionActive ||
                    (!isRealSpeakingMode && liveTranscript?.combinedTranscript)) && (
                    <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                        <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                          {isRecording && speechStatus === 'listening'
                            ? 'Live transcript'
                            : isPaused
                              ? 'Transcript (paused)'
                              : 'Captured transcript'}
                        </span>
                        <span className="font-mono tabular-nums">
                          {liveTranscript
                            ? `${liveTranscript.wordCount} words`
                            : isPaused
                              ? 'Paused'
                              : 'Listening...'}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                        {liveTranscript?.finalTranscript}
                        {liveTranscript?.interimTranscript ? (
                          <span className="text-[#6B655E] dark:text-[#A39D93]">
                            {liveTranscript.finalTranscript ? ' ' : ''}
                            {liveTranscript.interimTranscript}
                          </span>
                        ) : !liveTranscript?.finalTranscript ? (
                          <span className="text-[#6B655E] dark:text-[#A39D93]">
                            {speechRecognitionSupported
                              ? 'Speak clearly — your words will appear here live.'
                              : 'Audio is recording normally (you can edit or add your transcript after stopping).'}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Show Attempt 1 saved audio player even in Type/Dictate mode when retrying */}
                  {isRealSpeakingMode && activeAttempt === 2 && attempt1Clip?.url && (
                    <RecordedAudioPlayer
                      url={attempt1Clip.url}
                      fallbackDurationSec={Math.max(1, attempt1Clip.durationSec)}
                      label="Attempt 1 Recording (Saved)"
                      disabled={isAnyCoachLoading}
                    />
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-[#6B655E] dark:text-[#A39D93] font-mono tabular-nums">
                      {countTranscriptWords(
                        isRealSpeakingMode
                          ? activeAttempt === 2
                            ? attempt2Transcript
                            : attempt1Transcript
                          : textDraft
                      )}{' '}
                      words
                      {speechStatus === 'listening' && dictationTarget === 'text'
                        ? ' · Listening...'
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleTextDictation}
                      disabled={isAnyCoachLoading}
                      aria-pressed={speechStatus === 'listening' && dictationTarget === 'text'}
                      className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 ${
                        speechStatus === 'listening' && dictationTarget === 'text'
                          ? 'border-[#B91C1C] bg-[#B91C1C] text-white hover:bg-[#991B1B]'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                      }`}
                    >
                      {speechStatus === 'listening' && dictationTarget === 'text' ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                          <span>Stop Dictation</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                          <span>Dictate Voice</span>
                        </>
                      )}
                    </button>
                  </div>

                  {speechStatus === 'listening' && dictationTarget === 'text' && (
                    <AudioWaveformIndicator stream={null} isActive compact />
                  )}

                  {isRealSpeakingMode ? (
                    <>
                      <textarea
                        ref={
                          activeAttempt === 2
                            ? attempt2TranscriptInputRef
                            : attempt1TranscriptInputRef
                        }
                        rows={4}
                        value={activeAttempt === 2 ? attempt2Transcript : attempt1Transcript}
                        onChange={(e) => {
                          if (activeAttempt === 2) {
                            setAttempt2Transcript(e.target.value);
                          } else {
                            setAttempt1Transcript(e.target.value);
                          }
                          if (speechStatus !== 'listening') {
                            speechControllerRef.current?.reset(e.target.value);
                          }
                        }}
                        maxLength={4000}
                        placeholder={
                          activeAttempt === 2
                            ? 'Type or dictate your Attempt 2 answer following the focus change...'
                            : 'Type or dictate your unscripted Attempt 1 answer...'
                        }
                        className="w-full min-h-[104px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 dark:placeholder:text-[#A39D93]/60 focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          activeAttempt === 2
                            ? void handleCompareRealAttempts()
                            : void handleRequestRealAttempt1Feedback()
                        }
                        disabled={
                          isAnyCoachLoading ||
                          (activeAttempt === 2
                            ? attempt2Transcript.trim().length < 5
                            : attempt1Transcript.trim().length < 5)
                        }
                        className="w-full min-h-[50px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-55 transition-colors cursor-pointer"
                      >
                        {realCoachLoading === 'attempt1' ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span>Coaching Attempt 1...</span>
                          </>
                        ) : realCoachLoading === 'compare' ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span>Comparing Attempt 1 &amp; 2...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 shrink-0" />
                            <span>
                              {activeAttempt === 2
                                ? 'Compare Attempt 1 vs Attempt 2'
                                : attempt1Feedback
                                  ? 'Update Coaching & Rewrite'
                                  : 'Get Attempt 1 Coaching'}
                            </span>
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <>
                      <textarea
                        ref={textInputRef}
                        rows={4}
                        value={textDraft}
                        onChange={(e) => {
                          setTextDraft(e.target.value);
                          if (speechStatus !== 'listening') {
                            speechControllerRef.current?.reset(e.target.value);
                          }
                        }}
                        maxLength={4000}
                        placeholder="Type or dictate what you would say for today's speaking practice..."
                        className="w-full min-h-[104px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 dark:placeholder:text-[#A39D93]/60 focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y"
                      />

                      <button
                        type="button"
                        onClick={handleRequestFeedback}
                        disabled={coachLoading || textDraft.trim().length < 5}
                        className="w-full min-h-[50px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-55 transition-colors cursor-pointer"
                      >
                        {coachLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            <span>Getting AI Coach Feedback...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 shrink-0" />
                            <span>Get AI Coach Feedback</span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Graceful Web Speech API Fallback Notice */}
              {speechFallback && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border border-[#B45309]/30 dark:border-[#F59E0B]/35 bg-[#B45309]/8 dark:bg-[#F59E0B]/12 px-3.5 py-2.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#B45309] dark:text-[#F59E0B]">
                        {speechFallback.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
                        {speechFallback.message}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSpeechFallback(null)}
                      className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {androidAlarms.isNativeAndroid() &&
                      speechFallback.reason === 'permission-denied' && (
                        <button
                          type="button"
                          onClick={() => void androidAlarms.openAppSettings()}
                          className="min-h-[38px] px-3 rounded-lg bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold cursor-pointer"
                        >
                          Open App Settings
                        </button>
                      )}

                    {speechFallback.canFallbackToText && inputMode !== 'text' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isSessionActive) stopRecording();
                          setInputMode('text');
                          setSpeechFallback(null);
                          window.setTimeout(() => {
                            const target = isRealSpeakingMode
                              ? activeAttempt === 2
                                ? attempt2TranscriptInputRef.current
                                : attempt1TranscriptInputRef.current
                              : textInputRef.current;
                            target?.focus();
                          }, 40);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                      >
                        Switch to Type
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Real Speaking AI Coach Error with 1-tap Retry (never loses recordings or transcripts!) */}
              {isRealSpeakingMode && realCoachError && (
                <div
                  role="alert"
                  data-testid="real-speaking-error-alert"
                  className="text-xs text-[#B91C1C] dark:text-[#F87171] bg-[#FEE2E2]/70 dark:bg-[#7F1D1D]/25 px-3.5 py-3 rounded-xl space-y-2"
                >
                  <p className="font-semibold">{realCoachError}</p>
                  <p className="text-[11px] opacity-90">
                    Your recording and transcript are saved safely — retry whenever ready.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isAnyCoachLoading}
                      onClick={() =>
                        activeAttempt === 2
                          ? void handleCompareRealAttempts()
                          : void handleRequestRealAttempt1Feedback()
                      }
                      className="min-h-[38px] px-3.5 rounded-lg bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>
                        {activeAttempt === 2 ? 'Retry Comparison' : 'Retry AI Coach'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRealCoachError(null)}
                      className="min-h-[38px] px-2.5 rounded-lg text-xs font-semibold underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Recorder / Mic Permission Error with Settings + Type Fallback */}
              {coachError && (
                <div
                  role="alert"
                  className="text-xs text-[#B91C1C] dark:text-[#F87171] bg-[#FEE2E2]/70 dark:bg-[#7F1D1D]/25 px-3 py-2.5 rounded-xl space-y-2"
                >
                  <p>{coachError}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {androidAlarms.isNativeAndroid() && /microphone|permission/i.test(coachError) && (
                      <button
                        type="button"
                        onClick={() => void androidAlarms.openAppSettings()}
                        className="min-h-[38px] px-3 rounded-lg bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold cursor-pointer"
                      >
                        Open App Settings
                      </button>
                    )}
                    {inputMode !== 'text' && /microphone|permission/i.test(coachError) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCoachError(null);
                          setInputMode('text');
                          window.setTimeout(() => {
                            const target = isRealSpeakingMode
                              ? activeAttempt === 2
                                ? attempt2TranscriptInputRef.current
                                : attempt1TranscriptInputRef.current
                              : textInputRef.current;
                            target?.focus();
                          }, 40);
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] cursor-pointer"
                      >
                        Switch to Type
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* STEP 3: Real Speaking Structured Feedback + Retry Same Prompt CTA */}
            {isRealSpeakingMode && attempt1Feedback && (
              <section
                ref={feedbackSectionRef}
                className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-4"
              >
                <RealSpeakingFeedbackPanel
                  feedback={attempt1Feedback}
                  attempt1Metrics={buildUpdatedMetrics(attempt1Clip, attempt1Transcript)}
                  comparison={attemptComparison}
                  onFocusTranscriptEdit={() => {
                    setActiveAttempt(1);
                    activeAttemptRef.current = 1;
                    window.setTimeout(() => {
                      attempt1TranscriptInputRef.current?.focus();
                      recorderSectionRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                    }, 60);
                  }}
                />

                {/* Retry Same Prompt (Attempt 2) or Start Fresh Prompt CTA */}
                <div className="pt-2 border-t border-[#E7E3DC] dark:border-[#2E2C28] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  {activeAttempt === 1 ? (
                    <button
                      type="button"
                      onClick={handleStartRetryAttempt2}
                      data-testid="retry-same-prompt-btn"
                      className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
                    >
                      <Repeat className="w-4 h-4 shrink-0" />
                      <span>Retry Same Prompt (Attempt 2)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => resetRealSpeakingSession(realCategory, realPromptOffset + 1)}
                      className="flex-1 min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      <span>Practice Next Prompt</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setActiveTab('progress')}
                    className="min-h-[46px] px-4 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-xs sm:text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap cursor-pointer"
                  >
                    View Weekly Log →
                  </button>
                </div>
              </section>
            )}

            {/* STEP 3 (Today's Script Mode): Classic AI Coach Feedback Cards */}
            {!isRealSpeakingMode && savedFeedback && (
              <section
                ref={feedbackSectionRef}
                className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5"
              >
                <VoiceFeedbackCards feedback={savedFeedback} />
              </section>
            )}
          </div>
        </motion.div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: BREATHING WARM-UP, ADAPTIVE HINGLISH DRILLS & CHECKLIST    */}
      {/* ================================================================= */}
      {activeTab === 'warmup' && (
        <motion.div
          key="voice-tab-warmup"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: M3_EASE_EMPHASIZED_DECEL }}
          className="space-y-4"
        >
          {/* Interactive Visual-Guided 3-Minute Diaphragmatic Breathing Section */}
          <BreathingWarmupCard
            pattern={activeWarmupPlan.breathing}
            levelName={activeWarmupPlan.levelName}
            onComplete={() => onSetCheck(selectedDate, 'warmup', true)}
            onReadyToRecord={() => {
              setActiveTab('practice');
              window.setTimeout(() => {
                recorderSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 80);
            }}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Progressive Hinglish 6-Step Vocal Warm-up */}
            <section className="lg:col-span-6 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                    <h2 className="text-base font-bold text-[#1C1917] dark:text-[#F4F1EC] truncate">
                      Progressive Hinglish Warm-up
                    </h2>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                    <span className="font-mono tabular-nums font-semibold text-[#1E5B45] dark:text-[#4CA683]">
                      {completedWarmupStepsCount}/{activeWarmupDrills.length}
                    </span>{' '}
                    drills done · {activeWarmupPlan.levelName}
                    {activeWarmupPlan.source === 'ai' ? ' (AI Upgraded)' : ''}
                  </p>
                </div>

                {/* Adjustable Step Time (-15s / +15s) */}
                <div className="inline-flex items-center gap-1 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-1 py-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setStepRunning(false);
                      onUpdateDurations({ guidedStepSec: durations.guidedStepSec - 15 });
                    }}
                    disabled={durations.guidedStepSec <= 15}
                    aria-label="Decrease warm-up step seconds"
                    className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-40 cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-1.5 font-mono tabular-nums text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap">
                    {durations.guidedStepSec}s / step
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStepRunning(false);
                      onUpdateDurations({ guidedStepSec: durations.guidedStepSec + 15 });
                    }}
                    disabled={durations.guidedStepSec >= 180}
                    aria-label="Increase warm-up step seconds"
                    className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Adaptive Progression Bar: Level Switcher + Shuffle + AI Upgrade */}
              <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Warm-up difficulty level"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-0.5"
                  >
                    {([1, 2, 3] as const).map((lvl) => {
                      const active = effectiveWarmupLevel === lvl && activeWarmupPlan.source !== 'ai';
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => {
                            stopWarmupSpeech();
                            setStepRunning(false);
                            setManualWarmupLevel(lvl);
                            setWarmupShuffleOffset(0);
                            setActiveStepIdx(0);
                          }}
                          className={`min-h-[32px] px-2.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                              : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
                          }`}
                        >
                          Level {lvl}
                          {warmupMeta.autoLevel === lvl ? ' ★' : ''}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      stopWarmupSpeech();
                      setStepRunning(false);
                      setWarmupShuffleOffset((n) => n + 1);
                      if (activeWarmupPlan.source === 'ai') {
                        setManualWarmupLevel(effectiveWarmupLevel);
                      }
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[11px] font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Lines Badlo</span>
                  </button>
                </div>

                <p className="text-[11px] leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
                  {activeWarmupPlan.source === 'ai'
                    ? activeWarmupPlan.focusReason
                    : warmupMeta.nextLevelAt !== null
                      ? `Jaise-jaise aap improve karoge, warm-up khud upgrade hoga — Level ${warmupMeta.autoLevel + 1} auto-unlock me ${warmupMeta.remainingForNextLevel} aur sessions baaki hain.`
                      : 'Top Level unlocked! Naye challenges ke liye AI Upgrade dabao.'}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleUpgradeWarmupWithAi()}
                    disabled={warmupAdaptLoading}
                    data-testid="upgrade-warmup-ai-btn"
                    className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-xl border border-[#1E5B45]/35 dark:border-[#4CA683]/40 bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/12 inline-flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors cursor-pointer"
                  >
                    {warmupAdaptLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>Progress ke hisaab se naya warm-up ban raha hai...</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Progress ke Hisaab se Naya Warm-up Banao (AI)</span>
                      </>
                    )}
                  </button>

                  {voiceMastery.adaptiveWarmup && activeWarmupPlan.source === 'ai' && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualWarmupLevel(null);
                        setWarmupShuffleOffset(0);
                        onSaveAdaptiveWarmup?.(null);
                      }}
                      className="min-h-[40px] px-2.5 rounded-xl text-[11px] font-semibold text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] whitespace-nowrap cursor-pointer"
                    >
                      Auto Level Par Jao
                    </button>
                  )}
                </div>

                {warmupAdaptError && (
                  <p role="alert" className="text-[11px] text-[#B91C1C] dark:text-[#F87171]">
                    {warmupAdaptError}
                  </p>
                )}
              </div>

              {/* 6 Voice-Building Warm-up Selector Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {activeWarmupDrills.map((step, idx) => {
                  const isActive = idx === activeStepIdx;
                  const isDone = Boolean(stepCompleted[idx]);
                  return (
                    <button
                      key={`${step.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        stopWarmupSpeech();
                        setStepRunning(false);
                        setActiveStepIdx(idx);
                        setStepRemainingSec(durations.guidedStepSec);
                      }}
                      className={`min-h-[54px] px-2.5 py-2 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-center ${
                        isActive
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] font-bold">
                          Step {step.stepNumber}
                        </span>
                        {isDone && (
                          <Check className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                        )}
                      </div>
                      <span className="text-xs font-semibold truncate text-[#1C1917] dark:text-[#F4F1EC]">
                        {step.shortTitle}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Active Guided Step Details + Live Countdown (Hinglish) */}
              {activeGuidedStep && (
                <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                        Fayda: {activeGuidedStep.benefit}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                        Step {activeGuidedStep.stepNumber}: {activeGuidedStep.title}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
                        {activeGuidedStep.instruction}
                      </p>
                      <p className="mt-1 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                        <strong className="text-[#1C1917] dark:text-[#F4F1EC]">Dhyan rakhein:</strong>{' '}
                        {activeGuidedStep.cue}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums text-2xl font-extrabold text-[#1E5B45] dark:text-[#4CA683] leading-none">
                        {formatSecondsClock(stepRemainingSec)}
                      </div>
                      <span className="mt-1 block text-[10px] text-[#6B655E] dark:text-[#A39D93]">
                        of {formatSecondsClock(durations.guidedStepSec)}
                      </span>
                    </div>
                  </div>

                  {/* Live Breathing Cue on Step 1 (synced with active level's rhythm) */}
                  {breathingPhase && (
                    <div
                      className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                        stepRunning
                          ? breathingPhase.accent === 'inhale'
                            ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                            : breathingPhase.accent === 'hold'
                              ? 'bg-[#B45309]/12 dark:bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B]'
                              : 'bg-[#F2EFE9] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC]'
                          : 'bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      <span>
                        {stepRunning
                          ? breathingPhase.label
                          : `${activeWarmupPlan.breathing.inhaleSec}s Saans Lo · ${activeWarmupPlan.breathing.holdSec}s Roko · ${activeWarmupPlan.breathing.exhaleSec}s Chhodo`}
                      </span>
                      <span className="font-mono tabular-nums">
                        {stepRunning ? `${breathingPhase.secondsRemaining}s` : 'Ready'}
                      </span>
                    </div>
                  )}

                  {/* Live Steady "Ssssss" Breath Control Cue on Step 4 */}
                  {activeGuidedStep.id === 'sss-sustain' && (
                    <div
                      className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                        stepRunning
                          ? sssCyclePos < 3
                            ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                            : 'bg-[#F2EFE9] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC]'
                          : 'bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      <span>
                        {stepRunning
                          ? sssCyclePos < 3
                            ? 'Aaram se pet me saans bharo'
                            : 'Ek jaisi smooth "Sssssssss" nikalo'
                          : '3s Pet me Saans · 12s Smooth "Ssssss"'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {stepRunning
                          ? sssCyclePos < 3
                            ? `${3 - sssCyclePos}s`
                            : `${15 - sssCyclePos}s`
                          : 'Ready'}
                      </span>
                    </div>
                  )}

                  {/* Crisp Speech Practice Lines + Slow Audio Shadowing on Step 6 */}
                  {activeGuidedStep.practiceLines && activeGuidedStep.practiceLines.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-[11px] font-semibold text-[#6B655E] dark:text-[#A39D93]">
                        Zor se aur saaf bolo (Listen dabakar 0.85× slow suno aur repeat karo):
                      </p>
                      {activeGuidedStep.practiceLines.map((line) => {
                        const isPlayingLine = speakingWarmupLine === line;
                        return (
                          <div
                            key={line}
                            className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 py-2 flex items-center justify-between gap-2.5"
                          >
                            <p className="text-xs sm:text-sm text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
                              &ldquo;{line}&rdquo;
                            </p>
                            <button
                              type="button"
                              onClick={() => handleToggleWarmupLineSpeech(line)}
                              className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                                isPlayingLine
                                  ? 'border-[#B45309] dark:border-[#F59E0B] bg-[#B45309]/10 dark:bg-[#F59E0B]/15 text-[#B45309] dark:text-[#F59E0B]'
                                  : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#1E5B45] dark:text-[#4CA683]'
                              }`}
                            >
                              {isPlayingLine ? (
                                <>
                                  <Square className="w-3 h-3 fill-current" />
                                  <span>Stop</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3.5 h-3.5" />
                                  <span>Listen</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Warm-up Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.unlock();
                        if (stepRemainingSec === 0) {
                          setStepRemainingSec(durations.guidedStepSec);
                        }
                        setStepRunning((r) => !r);
                      }}
                      className="flex-1 min-w-[130px] min-h-[46px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
                    >
                      {stepRunning ? (
                        <>
                          <Pause className="w-4 h-4 shrink-0" />
                          <span>Pause Step</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current shrink-0" />
                          <span>
                            {stepRemainingSec < durations.guidedStepSec && stepRemainingSec > 0
                              ? 'Resume Step'
                              : `Start Step ${activeGuidedStep.stepNumber}`}
                          </span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setStepRunning(false);
                        setStepRemainingSec(durations.guidedStepSec);
                      }}
                      aria-label="Reset warm-up step timer"
                      className="min-h-[46px] min-w-[46px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        stopWarmupSpeech();
                        setStepRunning(false);
                        setStepCompleted((prev) => {
                          const next = [...prev];
                          next[activeStepIdx] = true;
                          if (next.filter(Boolean).length >= 3) {
                            onSetCheck(selectedDate, 'warmup', true);
                          }
                          return next;
                        });
                        if (activeStepIdx < activeWarmupDrills.length - 1) {
                          setActiveStepIdx(activeStepIdx + 1);
                          setStepRemainingSec(durations.guidedStepSec);
                        } else {
                          onSetCheck(selectedDate, 'warmup', true);
                        }
                      }}
                      className="min-h-[46px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap cursor-pointer"
                    >
                      {activeStepIdx < activeWarmupDrills.length - 1
                        ? 'Next Step'
                        : 'Finish Warm-up'}
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Daily 3-Habit Checklist (Adjustable Minutes + Loud Reading Timer) */}
            <section className="lg:col-span-6 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                  Daily Practice Checklist
                </h2>
                <span className="text-[11px] font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93]">
                  {checkedCount}/3 · {totalDailyMinutes}m
                </span>
              </div>

              <div className="space-y-2.5">
                {(
                  [
                    {
                      field: 'warmup' as const,
                      durKey: 'warmupMin' as const,
                      minutes: durations.warmupMin,
                      minLimit: 1,
                      maxLimit: 30,
                      title: `${durations.warmupMin}-Min Vocal Warm-up`,
                      subtitle: '3-min pet se saans + progressive Hinglish voice drills',
                    },
                    {
                      field: 'speaking' as const,
                      durKey: 'speakingMin' as const,
                      minutes: durations.speakingMin,
                      minLimit: 1,
                      maxLimit: 30,
                      title: `${durations.speakingMin}-Min Audio Speaking Practice`,
                      subtitle: 'Record karo, suno aur AI Coach se feedback lo',
                    },
                    {
                      field: 'reading' as const,
                      durKey: 'readingMin' as const,
                      minutes: durations.readingMin,
                      minLimit: 1,
                      maxLimit: 60,
                      title: `${durations.readingMin}-Min Loud Reading`,
                      subtitle: 'Dheere, saaf aur comfortable natural voice me padho',
                    },
                  ] as const
                ).map((item) => {
                const isDone = checks[item.field];
                return (
                  <div
                    key={item.field}
                    className={`rounded-xl border transition-colors p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${
                      isDone
                        ? 'border-[#1E5B45]/35 dark:border-[#4CA683]/40 bg-[#1E5B45]/6 dark:bg-[#4CA683]/10'
                        : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110]'
                    }`}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={isDone}
                      onClick={() => onToggleCheck(selectedDate, item.field)}
                      className="flex items-start gap-3 text-left min-w-0 flex-1 min-h-[44px] py-0.5 cursor-pointer"
                    >
                      <span
                        className={`mt-0.5 w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                          isDone
                            ? 'border-[#1E5B45] bg-[#1E5B45] dark:border-[#4CA683] dark:bg-[#4CA683] text-white dark:text-[#0E1A15]'
                            : 'border-[#C8C1B6] dark:border-[#4A4640] bg-[#FFFFFF] dark:bg-[#1C1B19]'
                        }`}
                      >
                        {isDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-sm font-semibold leading-snug ${
                            isDone
                              ? 'line-through text-[#6B655E] dark:text-[#A39D93]'
                              : 'text-[#1C1917] dark:text-[#F4F1EC]'
                          }`}
                        >
                          {item.title}
                        </span>
                        <span className="block text-xs text-[#6B655E] dark:text-[#A39D93]">
                          {item.subtitle}
                        </span>
                      </span>
                    </button>

                    <div className="flex items-center justify-between sm:justify-end gap-2 pl-9 sm:pl-0 shrink-0">
                      {item.field === 'reading' && (
                        <button
                          type="button"
                          onClick={() => setReadingTimerOpen((v) => !v)}
                          className="min-h-[38px] px-2.5 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[11px] font-semibold text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center gap-1 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>
                            {readingRunning ? formatSecondsClock(readingRemainingSec) : 'Timer'}
                          </span>
                        </button>
                      )}

                      <div className="inline-flex items-center gap-0.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-0.5 py-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDurations({ [item.durKey]: item.minutes - 1 })
                          }
                          disabled={item.minutes <= item.minLimit}
                          aria-label={`Decrease ${item.field} minutes`}
                          className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="min-w-[40px] text-center font-mono tabular-nums text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                          {item.minutes}m
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDurations({ [item.durKey]: item.minutes + 1 })
                          }
                          disabled={item.minutes >= item.maxLimit}
                          aria-label={`Increase ${item.field} minutes`}
                          className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] disabled:opacity-35 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {readingTimerOpen && (
                <div className="rounded-xl border border-[#1E5B45]/30 dark:border-[#4CA683]/35 bg-[#FAF8F5] dark:bg-[#121110] p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                      Loud Reading Timer ({durations.readingMin} min)
                    </p>
                    <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                      Read aloud slowly from your chest — auto-checks when done.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums text-lg font-bold text-[#1E5B45] dark:text-[#4CA683]">
                      {formatSecondsClock(readingRemainingSec)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.unlock();
                        if (readingRemainingSec === 0) {
                          setReadingRemainingSec(durations.readingMin * 60);
                        }
                        setReadingRunning((r) => !r);
                      }}
                      className="min-h-[42px] px-3.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {readingRunning ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span>{readingRunning ? 'Pause' : 'Start'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReadingRunning(false);
                        setReadingRemainingSec(durations.readingMin * 60);
                      }}
                      aria-label="Reset reading timer"
                      className="min-h-[42px] min-w-[42px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
          </div>
        </motion.div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: 90-DAY CONSISTENCY & WEEKLY REAL SPEAKING LOG              */}
      {/* ================================================================= */}
      {activeTab === 'progress' && (
        <motion.div
          key="voice-tab-progress"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: M3_EASE_EMPHASIZED_DECEL }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-6">
              <VoiceConsistencyChart dailyChecks={dailyChecks} selectedDate={selectedDate} />
            </div>
            <div className="lg:col-span-6">
              <VoiceHistoryCalendar
                dailyChecks={dailyChecks}
                feedbackHistory={feedbackHistory}
                realSpeakingSessions={realSpeakingSessions}
                selectedDate={selectedDate}
                onSelectDate={onSelectDate}
              />
            </div>
          </div>

          {/* Weekly View of Completed Real Speaking Sessions & Feedback */}
          <WeeklySpeakingSessionsCard
            sessions={realSpeakingSessions}
            selectedDate={selectedDate}
          />

          {/* Selected Day Snapshot with 1-tap open in Practice Studio */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                {formatReadableDate(selectedDate)}
              </p>
              <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
                {checkedCount}/3 daily checks ·{' '}
                {selectedDayRealSessions.length > 0
                  ? `${selectedDayRealSessions.length} Real Speaking ${selectedDayRealSessions.length === 1 ? 'session' : 'sessions'}`
                  : 'No Real Speaking session yet'}{' '}
                · {todayScript ? 'Script saved' : 'No script yet'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('practice')}
              className="min-h-[42px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {savedFeedback || todayScript || selectedDayRealSessions.length > 0
                ? 'Open Session in Studio'
                : 'Practice Now'}
            </button>
          </section>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Custom Pre-Permission Explainer Modal before system microphone prompt */}
      {pendingMicPrePerm && (
        <MicPrePermissionModal
          mode={pendingMicPrePerm}
          onContinue={handleConfirmMicPrePermission}
          onUseTextFallback={handleMicPrePermissionTextFallback}
          onClose={() => setPendingMicPrePerm(null)}
        />
      )}
    </div>
  );
};
