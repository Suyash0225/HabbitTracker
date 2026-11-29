/**
 * Web Speech API utility module for Voice & English Mastery.
 * Provides typed live speech-to-text transcription, graceful fallback handling
 * when speech recognition is unsupported or denied, and coach reference speech synthesis
 * (automatically using native Android TextToSpeech inside the Capacitor APK).
 */

import type { PluginListenerHandle } from '@capacitor/core';
import { androidAlarms } from '../native/androidAlarms';

export type SpeechFallbackReason =
  | 'unsupported'
  | 'permission-denied'
  | 'audio-capture'
  | 'network'
  | 'no-speech'
  | 'aborted'
  | 'unknown';

export type SpeechRecognitionStatus = 'idle' | 'listening' | 'stopped' | 'fallback';

export interface SpeechTranscriptionResult {
  finalTranscript: string;
  interimTranscript: string;
  combinedTranscript: string;
  confidence: number | null;
  wordCount: number;
  isFinal: boolean;
  updatedAt: number;
}

export interface SpeechFallbackEvent {
  reason: SpeechFallbackReason;
  title: string;
  message: string;
  canFallbackToText: boolean;
  canRetry: boolean;
  originalErrorCode?: string;
}

export interface SpeechTranscriptionOptions {
  lang?: string;
  continuous?: boolean;
  interimResults?: boolean;
  maxAlternatives?: number;
  initialTranscript?: string;
  onTranscript?: (result: SpeechTranscriptionResult) => void;
  onStatusChange?: (status: SpeechRecognitionStatus) => void;
  onFallback?: (event: SpeechFallbackEvent) => void;
}

export interface SpeechTranscriptionController {
  readonly isSupported: boolean;
  getStatus: () => SpeechRecognitionStatus;
  getTranscript: () => SpeechTranscriptionResult;
  start: () => boolean;
  stop: () => void;
  abort: () => void;
  reset: (initialText?: string) => void;
  destroy: () => void;
}

export interface CoachSpeechSynthesisOptions {
  rate?: number;
  pitch?: number;
  lang?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onFallback?: (event: SpeechFallbackEvent) => void;
}

// Minimal, browser-safe TypeScript declarations for Web Speech Recognition
interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  item(index: number): BrowserSpeechRecognitionAlternative;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionResultList {
  readonly length: number;
  item(index: number): BrowserSpeechRecognitionResult;
  [index: number]: BrowserSpeechRecognitionResult;
}

interface BrowserSpeechRecognitionEvent extends Event {
  readonly resultIndex: number;
  readonly results: BrowserSpeechRecognitionResultList;
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message?: string;
}

interface BrowserSpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((event: Event) => void) | null;
  onend: ((event: Event) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type BrowserSpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: BrowserSpeechRecognitionConstructor;
  webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
}

function getSpeechRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as WindowWithSpeechRecognition;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isWebSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isWebSpeechSynthesisSupported(): boolean {
  if (androidAlarms.isNativeAndroid()) return true;
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function countTranscriptWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function mapSpeechErrorCodeToReason(errorCode?: string): SpeechFallbackReason {
  switch ((errorCode || '').toLowerCase()) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'permission-denied';
    case 'audio-capture':
      return 'audio-capture';
    case 'network':
      return 'network';
    case 'no-speech':
      return 'no-speech';
    case 'aborted':
      return 'aborted';
    case 'unsupported':
      return 'unsupported';
    default:
      return 'unknown';
  }
}

export function createSpeechFallbackEvent(
  reason: SpeechFallbackReason,
  originalErrorCode?: string
): SpeechFallbackEvent {
  switch (reason) {
    case 'unsupported':
      return {
        reason,
        title: 'Live transcription unavailable',
        message:
          'This browser does not support live speech recognition. You can still record audio or type your speaking response directly.',
        canFallbackToText: true,
        canRetry: false,
        originalErrorCode,
      };
    case 'permission-denied':
      return {
        reason,
        title: 'Microphone access denied',
        message:
          'Speech recognition permission was denied. Allow microphone access in browser settings or switch to Type Response.',
        canFallbackToText: true,
        canRetry: true,
        originalErrorCode,
      };
    case 'audio-capture':
      return {
        reason,
        title: 'No microphone detected',
        message:
          'Could not detect an active microphone input. Check your device audio source or continue by typing your response.',
        canFallbackToText: true,
        canRetry: true,
        originalErrorCode,
      };
    case 'network':
      return {
        reason,
        title: 'Transcription offline',
        message:
          'Browser speech recognition requires an active connection. Your audio recording or manual text response still works.',
        canFallbackToText: true,
        canRetry: true,
        originalErrorCode,
      };
    case 'no-speech':
      return {
        reason,
        title: 'No speech detected',
        message:
          'No words were picked up yet. Speak closer to the mic in a steady chest voice, or type your response instead.',
        canFallbackToText: true,
        canRetry: true,
        originalErrorCode,
      };
    case 'aborted':
      return {
        reason,
        title: 'Transcription interrupted',
        message:
          'Voice transcription was interrupted by another audio session. Tap to retry or continue typing manually.',
        canFallbackToText: true,
        canRetry: true,
        originalErrorCode,
      };
    default:
      return {
        reason: 'unknown',
        title: 'Transcription fallback active',
        message:
          'Live speech-to-text could not continue right now. You can keep practicing with audio recording or manual text input.',
        canFallbackToText: true,
        canRetry: true,
        originalErrorCode,
      };
  }
}

function buildTranscriptSnapshot(
  finalText: string,
  interimText: string,
  confidence: number | null,
  isFinal: boolean
): SpeechTranscriptionResult {
  const cleanFinal = finalText.trim();
  const cleanInterim = interimText.trim();
  const combined = [cleanFinal, cleanInterim].filter(Boolean).join(' ').trim();
  return {
    finalTranscript: cleanFinal,
    interimTranscript: cleanInterim,
    combinedTranscript: combined,
    confidence,
    wordCount: countTranscriptWords(combined),
    isFinal,
    updatedAt: Date.now(),
  };
}

export function createSpeechTranscriptionController(
  options: SpeechTranscriptionOptions = {}
): SpeechTranscriptionController {
  const RecognitionCtor = getSpeechRecognitionConstructor();
  const isSupported = RecognitionCtor !== null;

  const lang = options.lang ?? 'en-US';
  const continuous = options.continuous ?? true;
  const interimResults = options.interimResults ?? true;
  const maxAlternatives = options.maxAlternatives ?? 1;

  let recognition: BrowserSpeechRecognition | null = null;
  let status: SpeechRecognitionStatus = 'idle';
  let destroyed = false;
  let shouldBeListening = false;
  let fatalErrorOccurred = false;

  let baseTranscript = (options.initialTranscript ?? '').trim();
  let sessionFinalTranscript = '';
  let interimTranscript = '';
  let lastConfidence: number | null = null;

  let snapshot: SpeechTranscriptionResult = buildTranscriptSnapshot(
    baseTranscript,
    '',
    null,
    true
  );

  const setStatus = (next: SpeechRecognitionStatus) => {
    if (status === next) return;
    status = next;
    options.onStatusChange?.(next);
  };

  const emitTranscript = (isFinal: boolean) => {
    const mergedFinal = [baseTranscript, sessionFinalTranscript].filter(Boolean).join(' ').trim();
    snapshot = buildTranscriptSnapshot(mergedFinal, interimTranscript, lastConfidence, isFinal);
    options.onTranscript?.(snapshot);
  };

  const triggerFallback = (reason: SpeechFallbackReason, errorCode?: string) => {
    const event = createSpeechFallbackEvent(reason, errorCode);
    setStatus('fallback');
    options.onFallback?.(event);
  };

  const detachRecognition = () => {
    if (!recognition) return;
    recognition.onstart = null;
    recognition.onend = null;
    recognition.onerror = null;
    recognition.onresult = null;
    try {
      recognition.abort();
    } catch {
      // Ignore abort errors during cleanup
    }
    recognition = null;
  };

  const createInstance = (): BrowserSpeechRecognition | null => {
    if (!RecognitionCtor) return null;
    const instance = new RecognitionCtor();
    instance.lang = lang;
    instance.continuous = continuous;
    instance.interimResults = interimResults;
    instance.maxAlternatives = maxAlternatives;

    instance.onstart = () => {
      if (destroyed) return;
      fatalErrorOccurred = false;
      setStatus('listening');
    };

    instance.onresult = (event: BrowserSpeechRecognitionEvent) => {
      if (destroyed) return;
      let nextFinalSegment = '';
      let nextInterim = '';
      let latestConfidence: number | null = lastConfidence;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const alt = res?.[0];
        if (!alt) continue;
        if (typeof alt.confidence === 'number' && alt.confidence > 0) {
          latestConfidence = alt.confidence;
        }
        if (res.isFinal) {
          nextFinalSegment += `${alt.transcript} `;
        } else {
          nextInterim += `${alt.transcript} `;
        }
      }

      if (nextFinalSegment.trim()) {
        sessionFinalTranscript = [sessionFinalTranscript, nextFinalSegment.trim()]
          .filter(Boolean)
          .join(' ')
          .trim();
      }
      interimTranscript = nextInterim.trim();
      lastConfidence = latestConfidence;
      emitTranscript(interimTranscript.length === 0);
    };

    instance.onerror = (event: BrowserSpeechRecognitionErrorEvent) => {
      if (destroyed) return;
      const reason = mapSpeechErrorCodeToReason(event.error);
      // Ignore user-initiated stop aborts
      if (reason === 'aborted' && !shouldBeListening) {
        return;
      }

      const isFatal =
        reason === 'permission-denied' ||
        reason === 'audio-capture' ||
        reason === 'network' ||
        reason === 'unsupported';

      if (isFatal) {
        fatalErrorOccurred = true;
        shouldBeListening = false;
      }

      triggerFallback(reason, event.error);
    };

    instance.onend = () => {
      if (destroyed) return;
      // Fold any accumulated session transcript into baseTranscript before restart or stop
      if (sessionFinalTranscript) {
        baseTranscript = [baseTranscript, sessionFinalTranscript].filter(Boolean).join(' ').trim();
        sessionFinalTranscript = '';
      }
      interimTranscript = '';
      emitTranscript(true);

      // Some browsers stop continuous recognition on brief pauses; transparently resume if still active
      if (shouldBeListening && !fatalErrorOccurred && continuous) {
        try {
          instance.start();
          return;
        } catch {
          // If restart fails, fall through to stopped state cleanly
        }
      }

      shouldBeListening = false;
      if (status !== 'fallback') {
        setStatus('stopped');
      }
    };

    return instance;
  };

  return {
    isSupported,
    getStatus: () => status,
    getTranscript: () => snapshot,
    start: () => {
      if (destroyed) return false;
      if (!isSupported) {
        shouldBeListening = false;
        triggerFallback('unsupported', 'unsupported');
        return false;
      }

      if (shouldBeListening && status === 'listening') {
        return true;
      }

      if (!recognition) {
        recognition = createInstance();
      }
      if (!recognition) {
        triggerFallback('unsupported', 'unsupported');
        return false;
      }

      fatalErrorOccurred = false;
      shouldBeListening = true;
      try {
        recognition.start();
        setStatus('listening');
        return true;
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (/already started/i.test(message)) {
          setStatus('listening');
          return true;
        }
        shouldBeListening = false;
        fatalErrorOccurred = true;
        const reason = /not-allowed|denied|permission/i.test(message)
          ? 'permission-denied'
          : 'unknown';
        triggerFallback(reason, message || 'start-failed');
        return false;
      }
    },
    stop: () => {
      shouldBeListening = false;
      if (!recognition) {
        if (status === 'listening') setStatus('stopped');
        return;
      }
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors if already inactive
      }
      if (status === 'listening') {
        setStatus('stopped');
      }
    },
    abort: () => {
      shouldBeListening = false;
      interimTranscript = '';
      if (recognition) {
        try {
          recognition.abort();
        } catch {
          // Ignore
        }
      }
      emitTranscript(true);
      setStatus('idle');
    },
    reset: (initialText = '') => {
      baseTranscript = initialText.trim();
      sessionFinalTranscript = '';
      interimTranscript = '';
      lastConfidence = null;
      emitTranscript(true);
      if (!shouldBeListening && status !== 'listening') {
        setStatus('idle');
      }
    },
    destroy: () => {
      destroyed = true;
      shouldBeListening = false;
      detachRecognition();
    },
  };
}

let nativeTtsEndListener: PluginListenerHandle | null = null;
let activeNativeOnEnd: (() => void) | null = null;
let nativeTtsRequestId = 0;

function clearNativeTtsListener(): void {
  if (nativeTtsEndListener) {
    void nativeTtsEndListener.remove().catch(() => {});
    nativeTtsEndListener = null;
  }
  activeNativeOnEnd = null;
}

export function stopCoachSpeech(): void {
  if (androidAlarms.isNativeAndroid()) {
    nativeTtsRequestId += 1;
    clearNativeTtsListener();
    void androidAlarms.stopSpeaking();
    return;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

export function speakWithCoachVoice(
  text: string,
  options: CoachSpeechSynthesisOptions = {}
): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  // Use native Android TextToSpeech inside Capacitor APK (Android WebView lacks speechSynthesis)
  if (androidAlarms.isNativeAndroid()) {
    const requestId = ++nativeTtsRequestId;
    clearNativeTtsListener();
    activeNativeOnEnd = options.onEnd ?? null;
    options.onStart?.();

    void (async () => {
      const listener = await androidAlarms.addTtsEndedListener(() => {
        if (requestId !== nativeTtsRequestId) return;
        const cb = activeNativeOnEnd;
        clearNativeTtsListener();
        cb?.();
      });

      if (requestId !== nativeTtsRequestId) {
        void listener?.remove().catch(() => {});
        return;
      }
      nativeTtsEndListener = listener;

      const res = await androidAlarms.speakText(trimmed, {
        rate: options.rate ?? 0.85,
        pitch: options.pitch ?? 0.8,
        lang: options.lang ?? 'en-US',
      });

      if (requestId !== nativeTtsRequestId) {
        return;
      }

      if (!res.started) {
        const cb = activeNativeOnEnd;
        clearNativeTtsListener();
        cb?.();
        options.onFallback?.({
          reason: 'unsupported',
          title: 'Voice playback unavailable',
          message:
            res.error ||
            'Android Text-to-Speech could not start. Check your phone Settings → Accessibility → Text-to-speech output.',
          canFallbackToText: true,
          canRetry: true,
          originalErrorCode: 'android-tts-failed',
        });
      }
    })();

    return true;
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options.onFallback?.({
      reason: 'unsupported',
      title: 'Voice playback unavailable',
      message: 'Speech playback is not supported in this browser.',
      canFallbackToText: true,
      canRetry: false,
      originalErrorCode: 'speech-synthesis-unsupported',
    });
    return false;
  }

  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
  }
  if (window.speechSynthesis.paused) {
    window.speechSynthesis.resume();
  }

  const utterance = new SpeechSynthesisUtterance(trimmed);
  utterance.rate = options.rate ?? 0.85;
  utterance.pitch = options.pitch ?? 0.8;
  utterance.lang = options.lang ?? 'en-US';

  const voices = window.speechSynthesis.getVoices();
  const preferredVoice =
    voices.find(
      (v) =>
        v.lang.toLowerCase().startsWith('en') &&
        /david|daniel|aaron|arthur|mark|alex|google uk english male|male/i.test(v.name)
    ) ?? voices.find((v) => v.lang.toLowerCase().startsWith('en'));

  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }

  utterance.onend = () => options.onEnd?.();
  utterance.onerror = () => options.onEnd?.();

  options.onStart?.();
  window.speechSynthesis.speak(utterance);
  return true;
}
