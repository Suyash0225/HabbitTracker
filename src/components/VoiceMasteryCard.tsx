import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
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
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  Wind,
} from 'lucide-react';
import {
  VoiceCoachFeedback,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoiceMasteryState,
  VoicePracticeScript,
} from '../types';
import { audioEngine } from '../utils/audio';
import { formatReadableDate, todayKey } from '../utils/date';
import {
  computeVoiceMasteryStats,
  countVoiceChecks,
  formatSecondsClock,
  getBreathingPhase,
  getDailyVoicePrompt,
  GUIDED_WARMUP_STEPS,
  parseMarkedScriptTokens,
} from '../utils/voiceMastery';
import { VoiceConsistencyChart } from './VoiceConsistencyChart';
import { VoiceFeedbackCards } from './VoiceFeedbackCards';
import { VoiceHistoryCalendar } from './VoiceHistoryCalendar';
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

interface VoiceMasteryCardProps {
  selectedDate: string;
  onSelectDate?: (dateKey: string) => void;
  voiceMastery: VoiceMasteryState;
  onToggleCheck: (dateKey: string, field: keyof VoiceDailyChecklist) => void;
  onSetCheck: (dateKey: string, field: keyof VoiceDailyChecklist, value: boolean) => void;
  onUpdateDurations: (patch: Partial<VoiceMasteryDurations>) => void;
  onSaveScript: (dateKey: string, script: VoicePracticeScript) => void;
  onSaveFeedback: (dateKey: string, feedback: VoiceCoachFeedback) => void;
}

const RECORDING_LIMIT_OPTIONS = [30, 45, 60, 90, 120] as const;

function pickSupportedRecorderMime(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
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
  voiceMastery,
  onToggleCheck,
  onSetCheck,
  onUpdateDurations,
  onSaveScript,
  onSaveFeedback,
}) => {
  const { durations, dailyChecks, dailyScripts, feedbackHistory } = voiceMastery;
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

  // --- Guided 3-Step Warm-up Timer State ---
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);
  const [stepCompleted, setStepCompleted] = useState<[boolean, boolean, boolean]>([
    false,
    false,
    false,
  ]);
  const [stepRemainingSec, setStepRemainingSec] = useState<number>(durations.guidedStepSec);
  const [stepRunning, setStepRunning] = useState(false);

  // Sync stepRemainingSec when user adjusts guidedStepSec while paused at full/reset
  useEffect(() => {
    if (!stepRunning) {
      setStepRemainingSec(durations.guidedStepSec);
    }
  }, [durations.guidedStepSec, activeStepIdx, stepRunning]);

  // Countdown tick for guided warm-up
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

  // Handle guided warm-up step completion
  useEffect(() => {
    if (stepRunning && stepRemainingSec === 0) {
      setStepRunning(false);
      audioEngine.playToneOnce('soft-pulse', false);
      setStepCompleted((prev) => {
        const next: [boolean, boolean, boolean] = [...prev] as [boolean, boolean, boolean];
        next[activeStepIdx] = true;
        if (next[0] && next[1] && next[2]) {
          onSetCheck(selectedDate, 'warmup', true);
        }
        return next;
      });
      if (activeStepIdx < GUIDED_WARMUP_STEPS.length - 1) {
        setActiveStepIdx((idx) => idx + 1);
      } else {
        onSetCheck(selectedDate, 'warmup', true);
      }
    }
  }, [activeStepIdx, onSetCheck, selectedDate, stepRemainingSec, stepRunning]);

  const activeGuidedStep = GUIDED_WARMUP_STEPS[activeStepIdx];
  const stepElapsedSec = Math.max(0, durations.guidedStepSec - stepRemainingSec);
  const breathingPhase =
    activeStepIdx === 0 ? getBreathingPhase(stepElapsedSec) : null;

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

  // --- AI Pronunciation & Tone Coach ("Listen & Repeat") ---
  const todayScript = dailyScripts[selectedDate] ?? null;
  const [scriptLoading, setScriptLoading] = useState(false);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [isSpeakingRef, setIsSpeakingRef] = useState(false);
  const [practiceUsingScript, setPracticeUsingScript] = useState(false);

  const stopSpeechReference = () => {
    stopCoachSpeech();
    setIsSpeakingRef(false);
  };

  useEffect(() => {
    return () => {
      stopSpeechReference();
    };
  }, []);

  const handleGenerateScript = async () => {
    setScriptLoading(true);
    setScriptError(null);
    stopSpeechReference();
    try {
      const avoidSentences = todayScript ? [todayScript.spokenText] : [];
      const res = await fetch(buildApiUrl('/api/voice-script'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: selectedDate,
          avoidSentences,
        }),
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
    } catch (err) {
      setScriptError(
        err instanceof Error
          ? err.message
          : 'Could not reach AI Coach. Check your internet connection and try again.'
      );
    } finally {
      setScriptLoading(false);
    }
  };

  const handleListenReference = () => {
    if (!todayScript) return;
    if (isSpeakingRef) {
      stopSpeechReference();
      return;
    }

    setScriptError(null);
    speakWithCoachVoice(todayScript.spokenText, {
      rate: 0.85,
      pitch: 0.8,
      lang: 'en-US',
      onStart: () => setIsSpeakingRef(true),
      onEnd: () => setIsSpeakingRef(false),
      onFallback: (event) => {
        setIsSpeakingRef(false);
        setScriptError(event.message);
      },
    });
  };

  const parsedScriptTokens = useMemo(
    () => (todayScript ? parseMarkedScriptTokens(todayScript.markedSentence) : []),
    [todayScript]
  );

  // --- Audio Practice & AI Feedback Widget ---
  const [promptOffset, setPromptOffset] = useState(0);
  const dailyPrompt = useMemo(
    () => getDailyVoicePrompt(selectedDate, promptOffset),
    [selectedDate, promptOffset]
  );
  const activePracticePrompt =
    practiceUsingScript && todayScript
      ? `Read aloud with deep resonance & pauses: "${todayScript.spokenText}"`
      : dailyPrompt;

  const [inputMode, setInputMode] = useState<'audio' | 'text'>('audio');
  const [textDraft, setTextDraft] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState<string>('audio/webm');
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  // Web Speech API live transcription & fallback state
  const speechRecognitionSupported = useMemo(() => isWebSpeechRecognitionSupported(), []);
  const [speechStatus, setSpeechStatus] = useState<SpeechRecognitionStatus>('idle');
  const [liveTranscript, setLiveTranscript] = useState<SpeechTranscriptionResult | null>(null);
  const [speechFallback, setSpeechFallback] = useState<SpeechFallbackEvent | null>(null);
  const [dictationTarget, setDictationTarget] = useState<'audio' | 'text' | null>(null);

  const speechControllerRef = useRef<SpeechTranscriptionController | null>(null);
  const dictationTargetRef = useRef<'audio' | 'text' | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    dictationTargetRef.current = dictationTarget;
  }, [dictationTarget]);

  const stopSpeechTranscription = () => {
    speechControllerRef.current?.stop();
    setDictationTarget(null);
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
            setTextDraft(result.combinedTranscript);
          }
        },
        onStatusChange: (nextStatus) => {
          setSpeechStatus(nextStatus);
          if (nextStatus === 'stopped' || nextStatus === 'idle' || nextStatus === 'fallback') {
            setDictationTarget(null);
          }
        },
        onFallback: (event) => {
          setSpeechFallback(event);
          setDictationTarget(null);
        },
      });
    } else {
      speechControllerRef.current.reset(initialText);
    }
    return speechControllerRef.current;
  };

  const handleToggleTextDictation = () => {
    setCoachError(null);
    stopSpeechReference();

    if (speechStatus === 'listening' && dictationTarget === 'text') {
      stopSpeechTranscription();
      return;
    }

    setSpeechFallback(null);
    setDictationTarget('text');
    dictationTargetRef.current = 'text';
    const controller = ensureSpeechController(textDraft);
    const started = controller.start();
    if (!started) {
      setDictationTarget(null);
      dictationTargetRef.current = null;
      textInputRef.current?.focus();
    }
  };

  useEffect(() => {
    return () => {
      speechControllerRef.current?.destroy();
      speechControllerRef.current = null;
    };
  }, []);

  const cleanupRecordingHandles = () => {
    if (recordIntervalRef.current !== null) {
      window.clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      cleanupRecordingHandles();
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  const stopRecording = () => {
    if (dictationTargetRef.current === 'audio') {
      stopSpeechTranscription();
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    if (recordIntervalRef.current !== null) {
      window.clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setCoachError(null);
    setSpeechFallback(null);
    stopSpeechReference();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setCoachError(
        'Microphone recording is not available in this browser. Switch to Type Response to get AI feedback.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const chosenMime = pickSupportedRecorderMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (recordedUrl) {
          URL.revokeObjectURL(recordedUrl);
        }
        const nextUrl = URL.createObjectURL(blob);
        setRecordedBlob(blob);
        setRecordedMime(mimeType);
        setRecordedUrl(nextUrl);
        cleanupRecordingHandles();
        setIsRecording(false);
      };

      recorder.onerror = () => {
        cleanupRecordingHandles();
        setIsRecording(false);
        setCoachError('Recording stopped unexpectedly. Please try again.');
      };

      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(null);
      }
      setRecordedBlob(null);
      setLiveTranscript(null);
      setRecordingSec(0);
      setIsRecording(true);
      recorder.start(250);

      // Run parallel live transcription via Web Speech API when available
      if (speechRecognitionSupported) {
        setDictationTarget('audio');
        dictationTargetRef.current = 'audio';
        const controller = ensureSpeechController('');
        controller.start();
      }

      const maxSec = durations.recordingMaxSec;
      const startedAt = Date.now();
      recordIntervalRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setRecordingSec(elapsed);
        if (elapsed >= maxSec) {
          stopRecording();
        }
      }, 250);
    } catch (err) {
      cleanupRecordingHandles();
      setIsRecording(false);
      const msg = err instanceof Error ? err.message : '';
      if (/denied|permission|notallowed/i.test(msg)) {
        setCoachError(
          'Microphone permission was denied. Allow mic access in your browser or switch to Type Response.'
        );
      } else {
        setCoachError('Could not access microphone. Please check your device mic or use Type Response.');
      }
    }
  };

  const clearRecording = () => {
    if (dictationTargetRef.current === 'audio') {
      stopSpeechTranscription();
    }
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
    }
    setRecordedBlob(null);
    setRecordedUrl(null);
    setLiveTranscript(null);
    setSpeechFallback(null);
    setRecordingSec(0);
  };

  const handleRequestFeedback = async () => {
    setCoachError(null);
    if (speechStatus === 'listening') {
      stopSpeechTranscription();
    }

    if (inputMode === 'audio' && !recordedBlob) {
      setCoachError('Record your voice first, or switch to Type Response.');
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

  const savedFeedback = feedbackHistory[selectedDate] ?? null;

  return (
    <div aria-label="Voice & English Mastery" className="space-y-5">
      {/* Dedicated Screen Header + 90-Day Streak Strip */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
              Voice &amp; English Mastery
            </h1>
            <span className="font-mono tabular-nums text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] whitespace-nowrap">
              {totalDailyMinutes} min/day
            </span>
          </div>
          <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93]">
            Deep chest resonance, clear articulation, and 90-day daily speaking fluency.
          </p>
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

      {/* Dedicated 90-Day Consistency & Streak Counter Card */}
      <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="inline-flex items-center gap-1.5 font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            <Flame className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0" />
            <span className="font-mono tabular-nums">
              {stats.currentStreak} {stats.currentStreak === 1 ? 'day' : 'days'} streak
            </span>
            {stats.bestStreak > stats.currentStreak && (
              <span className="font-normal text-[#6B655E] dark:text-[#A39D93]">
                · Best {stats.bestStreak}d
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 font-mono tabular-nums text-xs text-[#6B655E] dark:text-[#A39D93]">
            <span>
              <strong className="text-[#1C1917] dark:text-[#F4F1EC]">
                {stats.totalCompletedDays}
              </strong>
              /{stats.goalDays} days
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#1E5B45] dark:text-[#4CA683] font-semibold">
              {checkedCount}/3 today
            </span>
          </div>
        </div>

        <div
          className="mt-2.5 h-2 w-full rounded-full bg-[#F2EFE9] dark:bg-[#252320] overflow-hidden"
          role="progressbar"
          aria-valuenow={stats.totalCompletedDays}
          aria-valuemin={0}
          aria-valuemax={stats.goalDays}
          aria-label="90-day Voice and English consistency progress"
        >
          <div
            className="h-full rounded-full bg-[#1E5B45] dark:bg-[#4CA683] transition-all duration-300"
            style={{ width: `${Math.max(stats.progressPercent, stats.totalCompletedDays > 0 ? 3 : 0)}%` }}
          />
        </div>
      </section>

      {/* Visual Progress Row: Weekly Consistency Chart + Speaking History Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6">
          <VoiceConsistencyChart dailyChecks={dailyChecks} selectedDate={selectedDate} />
        </div>
        <div className="lg:col-span-6">
          <VoiceHistoryCalendar
            dailyChecks={dailyChecks}
            feedbackHistory={feedbackHistory}
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Today's Guided Lesson + Daily Checklist */}
        <div className="lg:col-span-6 space-y-5">
          {/* =============================================================== */}
          {/* SECTION 1: TODAY'S GUIDED LESSON (At Top of Module)             */}
          {/* =============================================================== */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Wind className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <h3 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC] truncate">
                  Today&apos;s Guided Lesson
                </h3>
              </div>
              <span className="text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93] whitespace-nowrap">
                Warm-up + Listen &amp; Repeat
              </span>
            </div>

            {/* 1A. Interactive 3-Step Warm-up Guide (With Adjustable Countdown Timer) */}
            <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                  Interactive Warm-up Guide
                </span>

                {/* Adjustable Step Time (-15s / +15s) */}
                <div className="inline-flex items-center gap-1 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-1 py-0.5">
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

              {/* 3 Step Selector Tabs */}
              <div className="grid grid-cols-3 gap-1.5">
                {GUIDED_WARMUP_STEPS.map((step, idx) => {
                  const isActive = idx === activeStepIdx;
                  const isDone = stepCompleted[idx];
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => {
                        setStepRunning(false);
                        setActiveStepIdx(idx);
                        setStepRemainingSec(durations.guidedStepSec);
                      }}
                      className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-left transition-colors cursor-pointer flex flex-col justify-center ${
                        isActive
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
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

              {/* Active Guided Step Details + Live Countdown */}
              <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                      Step {activeGuidedStep.stepNumber}: {activeGuidedStep.title}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
                      {activeGuidedStep.instruction}
                    </p>
                    <p className="mt-1 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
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

                {/* Live 4-2-6 Breathing Cue on Step 1 */}
                {breathingPhase && (
                  <div
                    className={`mt-3 px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 ${
                      stepRunning
                        ? breathingPhase.accent === 'inhale'
                          ? 'bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]'
                          : breathingPhase.accent === 'hold'
                            ? 'bg-[#B45309]/12 dark:bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B]'
                            : 'bg-[#F2EFE9] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC]'
                        : 'bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    <span>
                      {stepRunning
                        ? breathingPhase.label
                        : '4s Inhale · 2s Hold · 6s Slow Exhale'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {stepRunning ? `${breathingPhase.secondsRemaining}s` : 'Ready'}
                    </span>
                  </div>
                )}

                {/* Warm-up Controls */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.unlock();
                      if (stepRemainingSec === 0) {
                        setStepRemainingSec(durations.guidedStepSec);
                      }
                      setStepRunning((r) => !r);
                    }}
                    className="flex-1 min-w-[130px] min-h-[44px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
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
                    className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStepRunning(false);
                      setStepCompleted((prev) => {
                        const next: [boolean, boolean, boolean] = [...prev] as [
                          boolean,
                          boolean,
                          boolean,
                        ];
                        next[activeStepIdx] = true;
                        if (next[0] && next[1] && next[2]) {
                          onSetCheck(selectedDate, 'warmup', true);
                        }
                        return next;
                      });
                      if (activeStepIdx < GUIDED_WARMUP_STEPS.length - 1) {
                        setActiveStepIdx(activeStepIdx + 1);
                        setStepRemainingSec(durations.guidedStepSec);
                      } else {
                        onSetCheck(selectedDate, 'warmup', true);
                      }
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] whitespace-nowrap cursor-pointer"
                  >
                    {activeStepIdx < 2 ? 'Next Step' : 'Finish Warm-up'}
                  </button>
                </div>
              </div>
            </div>

            {/* 1B. AI Pronunciation & Tone Coach ("Listen & Repeat") */}
            <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                    AI Pronunciation &amp; Tone Coach · Listen &amp; Repeat
                  </p>
                  <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                    Hear slow, deep reference pacing (0.85× speed, lower pitch) then shadow aloud
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateScript}
                  disabled={scriptLoading}
                  className="flex-1 min-w-[200px] min-h-[46px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {scriptLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Generating Script...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {todayScript
                          ? 'Generate New Practice Script'
                          : "Generate Today's Practice Script"}
                      </span>
                    </>
                  )}
                </button>

                {todayScript && (
                  <button
                    type="button"
                    onClick={handleListenReference}
                    className={`min-h-[46px] px-4 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                      isSpeakingRef
                        ? 'border-[#B45309] dark:border-[#F59E0B] bg-[#B45309]/10 dark:bg-[#F59E0B]/15 text-[#B45309] dark:text-[#F59E0B]'
                        : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                    }`}
                  >
                    {isSpeakingRef ? (
                      <>
                        <Square className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Stop Reference</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                        <span>Listen to Reference</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {scriptError && (
                <p
                  role="alert"
                  className="text-xs text-[#B91C1C] dark:text-[#F87171] bg-[#FEE2E2]/70 dark:bg-[#7F1D1D]/25 px-3 py-2 rounded-xl"
                >
                  {scriptError}
                </p>
              )}

              {todayScript && (
                <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                      {todayScript.contextLabel}
                    </span>
                    <div className="flex items-center gap-2 text-[10px] font-medium">
                      <span className="px-1.5 py-0.5 rounded bg-[#B45309]/12 dark:bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B]">
                        PAUSE
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683]">
                        DEEP TONE
                      </span>
                    </div>
                  </div>

                  <p className="text-sm sm:text-[15px] leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                    {parsedScriptTokens.map((tok, i) => {
                      if (tok.type === 'pause') {
                        return (
                          <span
                            key={i}
                            className="inline-flex items-center mx-1 px-1.5 py-0.5 rounded-md bg-[#B45309]/12 dark:bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B] font-mono text-[10px] font-bold align-middle"
                          >
                            PAUSE
                          </span>
                        );
                      }
                      if (tok.type === 'stress') {
                        return (
                          <span
                            key={i}
                            className="inline-block mx-0.5 px-1.5 py-0.5 rounded-md bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683] font-bold"
                          >
                            {tok.value}
                          </span>
                        );
                      }
                      return <React.Fragment key={i}>{tok.value}</React.Fragment>;
                    })}
                  </p>

                  {todayScript.deliveryTip && (
                    <p className="text-xs text-[#6B655E] dark:text-[#A39D93] border-t border-[#E7E3DC] dark:border-[#2E2C28] pt-2">
                      <strong className="text-[#1C1917] dark:text-[#F4F1EC]">Tip:</strong>{' '}
                      {todayScript.deliveryTip}
                    </p>
                  )}

                  <div className="pt-1 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setPracticeUsingScript(true);
                        setInputMode('audio');
                      }}
                      className="text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:underline cursor-pointer"
                    >
                      Use this sentence in Voice Practice below →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* =============================================================== */}
          {/* SECTION 2: DAILY 3-HABIT CHECKLIST (Adjustable Minutes)         */}
          {/* =============================================================== */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                Daily Practice Checklist
              </h3>
              <span className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                Adjust minutes anytime with − / +
              </span>
            </div>

            <div className="space-y-2">
              {(
                [
                  {
                    field: 'warmup' as const,
                    durKey: 'warmupMin' as const,
                    minutes: durations.warmupMin,
                    minLimit: 1,
                    maxLimit: 30,
                    title: `${durations.warmupMin}-Min Vocal Warm-up`,
                    subtitle: 'Humming + Deep Diaphragmatic Breathing',
                  },
                  {
                    field: 'speaking' as const,
                    durKey: 'speakingMin' as const,
                    minutes: durations.speakingMin,
                    minLimit: 1,
                    maxLimit: 30,
                    title: `${durations.speakingMin}-Min Audio Speaking Practice`,
                    subtitle: 'Record & Get AI Feedback',
                  },
                  {
                    field: 'reading' as const,
                    durKey: 'readingMin' as const,
                    minutes: durations.readingMin,
                    minLimit: 1,
                    maxLimit: 60,
                    title: `${durations.readingMin}-Min Loud Reading`,
                    subtitle: 'Slow pace, deep chest voice',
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

                    {/* Adjustable Time Controls (- / Xm / +) + Reading Timer */}
                    <div className="flex items-center justify-between sm:justify-end gap-2 pl-9 sm:pl-0 shrink-0">
                      {item.field === 'reading' && (
                        <button
                          type="button"
                          onClick={() => setReadingTimerOpen((v) => !v)}
                          className="min-h-[36px] px-2.5 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[11px] font-semibold text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center gap-1 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>{readingRunning ? formatSecondsClock(readingRemainingSec) : 'Timer'}</span>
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

              {/* Optional Inline Countdown Drawer for Loud Reading */}
              {readingTimerOpen && (
                <div className="rounded-xl border border-[#1E5B45]/30 dark:border-[#4CA683]/35 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 flex flex-wrap items-center justify-between gap-3">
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
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {readingRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                      <span>{readingRunning ? 'Pause' : 'Start'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReadingRunning(false);
                        setReadingRemainingSec(durations.readingMin * 60);
                      }}
                      aria-label="Reset reading timer"
                      className="min-h-[40px] min-w-[40px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Column: Audio Practice & AI Coach Feedback */}
        <div className="lg:col-span-6">
          {/* =============================================================== */}
          {/* SECTION 3: AUDIO PRACTICE & AI FEEDBACK WIDGET                  */}
          {/* =============================================================== */}
          <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
                <h3 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                  Audio Practice &amp; AI Feedback
                </h3>
              </div>

              {/* Audio vs Text Input Mode Switch */}
              <div
                role="tablist"
                aria-label="Speaking practice input mode"
                className="inline-flex rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-0.5"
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
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
                    if (isRecording) stopRecording();
                    if (speechStatus === 'listening') stopSpeechTranscription();
                    setSpeechFallback(null);
                    setInputMode('text');
                  }}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    inputMode === 'text'
                      ? 'bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                      : 'text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  Type Response
                </button>
              </div>
            </div>

            {/* Daily Speaking Prompt */}
            <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B655E] dark:text-[#A39D93]">
                  {practiceUsingScript && todayScript
                    ? 'Practicing Guided Script'
                    : "Today's Speaking Prompt"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPracticeUsingScript(false);
                    setPromptOffset((o) => o + 1);
                  }}
                  className="min-h-[34px] px-2 -my-1 -mr-1 rounded-lg text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>New Prompt</span>
                </button>
              </div>
              <p className="mt-1.5 text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
                {activePracticePrompt}
              </p>
            </div>

            {inputMode === 'audio' ? (
              <div className="space-y-3">
                {/* Adjustable Recording Max Duration Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                    Recording limit:
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {RECORDING_LIMIT_OPTIONS.map((sec) => {
                      const active = durations.recordingMaxSec === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          disabled={isRecording}
                          onClick={() => onUpdateDurations({ recordingMaxSec: sec })}
                          className={`min-h-[34px] px-2.5 rounded-lg font-mono tabular-nums text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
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

                {/* Record / Stop Button */}
                <div className="flex flex-wrap items-center gap-2.5">
                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={startRecording}
                      disabled={coachLoading}
                      className="flex-1 min-w-[180px] min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <Mic className="w-4 h-4 shrink-0" />
                      <span>
                        {recordedBlob
                          ? 'Record Again'
                          : `Record Voice (up to ${durations.recordingMaxSec}s)`}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="flex-1 min-w-[180px] min-h-[48px] px-4 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#991B1B] transition-colors cursor-pointer"
                    >
                      <Square className="w-4 h-4 fill-current shrink-0" />
                      <span className="font-mono tabular-nums">
                        Stop Recording · {formatSecondsClock(recordingSec)} /{' '}
                        {formatSecondsClock(durations.recordingMaxSec)}
                      </span>
                    </button>
                  )}
                </div>

                {/* Live Web Speech Transcript Preview while recording or after clip */}
                {(isRecording || liveTranscript?.combinedTranscript) && (
                  <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                      <span className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                        {isRecording && speechStatus === 'listening'
                          ? 'Live transcript'
                          : 'Captured transcript'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {liveTranscript ? `${liveTranscript.wordCount} words` : 'Listening...'}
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
                            : 'Audio is recording normally (live browser transcription unavailable).'}
                        </span>
                      ) : null}
                    </p>
                  </div>
                )}

                {/* Audio Playback Preview + Submit to Gemini */}
                {recordedUrl && !isRecording && (
                  <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#6B655E] dark:text-[#A39D93]">
                      <span className="font-medium text-[#1C1917] dark:text-[#F4F1EC]">
                        Recorded clip ({formatSecondsClock(Math.max(1, recordingSec))})
                      </span>
                      <button
                        type="button"
                        onClick={clearRecording}
                        className="text-xs font-medium text-[#6B655E] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] cursor-pointer"
                      >
                        Discard
                      </button>
                    </div>
                    <audio controls src={recordedUrl} className="w-full h-10" />
                    <button
                      type="button"
                      onClick={handleRequestFeedback}
                      disabled={coachLoading}
                      className="w-full min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-60 transition-colors cursor-pointer"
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
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#6B655E] dark:text-[#A39D93] font-mono tabular-nums">
                    {countTranscriptWords(textDraft)} words
                    {speechStatus === 'listening' && dictationTarget === 'text'
                      ? ' · Listening...'
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleTextDictation}
                    disabled={coachLoading}
                    aria-pressed={speechStatus === 'listening' && dictationTarget === 'text'}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55 ${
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
                  placeholder="Type or dictate what you would say for today's speaking prompt..."
                  className="w-full min-h-[96px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 dark:placeholder:text-[#A39D93]/60 focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y"
                />
                <button
                  type="button"
                  onClick={handleRequestFeedback}
                  disabled={coachLoading || textDraft.trim().length < 5}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] disabled:opacity-55 transition-colors cursor-pointer"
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

                {speechFallback.canFallbackToText && inputMode !== 'text' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (isRecording) stopRecording();
                      setInputMode('text');
                      setSpeechFallback(null);
                      window.setTimeout(() => textInputRef.current?.focus(), 40);
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                  >
                    Switch to Type Response
                  </button>
                )}
              </div>
            )}

            {coachError && (
              <p
                role="alert"
                className="text-xs text-[#B91C1C] dark:text-[#F87171] bg-[#FEE2E2]/70 dark:bg-[#7F1D1D]/25 px-3 py-2 rounded-xl"
              >
                {coachError}
              </p>
            )}

            {/* Structured Multi-Card Gemini AI Coach Feedback */}
            {savedFeedback && <VoiceFeedbackCards feedback={savedFeedback} />}
          </section>
        </div>
      </div>
    </div>
  );
};
