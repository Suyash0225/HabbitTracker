import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  Calculator,
  Check,
  Clock,
  Grid3X3,
  Keyboard,
  Mic,
  MicOff,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { ActiveAlarmAlert, WakeUpChallengeMode } from '../types';
import { formatTime12h } from '../utils/date';
import {
  computeMuteDurationMs,
  DEFAULT_WAKEUP_MANTRA,
  detectMantraSpeechLang,
  evaluateBestMantraCandidate,
  evaluateMantraMatch,
  generateMathQuestion,
  generateShuffledGrid,
  MathQuestion,
} from '../utils/wakeupChallenge';

interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence?: number;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  readonly results: {
    readonly length: number;
    readonly [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function extractSpeechCandidates(event: BrowserSpeechRecognitionEvent): string[] {
  const resultCount = event.results.length;
  if (resultCount === 0) return [];

  const maxAlt = Math.max(
    1,
    Math.min(
      3,
      Array.from({ length: resultCount }, (_, idx) => event.results[idx]?.length ?? 1).reduce(
        (acc, len) => Math.max(acc, len),
        1
      )
    )
  );

  const candidates = new Set<string>();
  for (let altIdx = 0; altIdx < maxAlt; altIdx++) {
    let combined = '';
    for (let i = 0; i < resultCount; i++) {
      const res = event.results[i];
      const alt = res?.[altIdx] ?? res?.[0];
      const piece = alt?.transcript ?? '';
      if (piece) {
        combined += (combined ? ' ' : '') + piece;
      }
    }
    const cleaned = combined.trim();
    if (cleaned) candidates.add(cleaned);
  }

  const latest = event.results[resultCount - 1];
  if (latest) {
    const latestLen = latest.length ?? 1;
    for (let altIdx = 0; altIdx < Math.min(3, latestLen); altIdx++) {
      const piece = latest[altIdx]?.transcript?.trim();
      if (piece) candidates.add(piece);
    }
  }

  return Array.from(candidates);
}

interface WakeUpAlarmOverlayProps {
  alarm: ActiveAlarmAlert;
  challengeMode: WakeUpChallengeMode;
  mantraText: string;
  onTempMute: (durationMs?: number) => void;
  onResumeAudio: () => void;
  onDismiss: (markDone: boolean) => void;
  onSnooze: (minutes: number) => void;
}

const MATH_TOTAL_STEPS = 3;
const TAP_TOTAL_ROUNDS = 2;

export const WakeUpAlarmOverlay: React.FC<WakeUpAlarmOverlayProps> = ({
  alarm,
  challengeMode,
  mantraText,
  onTempMute,
  onResumeAudio,
  onDismiss,
  onSnooze,
}) => {
  const effectiveMode: WakeUpChallengeMode = alarm.isWakeUpAlarm ? challengeMode : 'none';
  const targetMantra = mantraText.trim() || DEFAULT_WAKEUP_MANTRA;
  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);
  const totalWordCount = useMemo(
    () => targetMantra.split(/\s+/).filter(Boolean).length,
    [targetMantra]
  );
  const isLongManifestation = totalWordCount > 12;

  // Mantra Challenge State
  const [isListening, setIsListening] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [showTypingFallback, setShowTypingFallback] = useState(() => !speechSupported);
  const [typedMantra, setTypedMantra] = useState('');
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [speechLang, setSpeechLang] = useState<string>(() => detectMantraSpeechLang(targetMantra));

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const solvedRef = useRef(false);
  const committedSpokenRef = useRef('');
  const teleprompterRef = useRef<HTMLDivElement | null>(null);
  const wordRefs = useRef<Array<HTMLSpanElement | null>>([]);

  // Math Challenge State
  const [mathStep, setMathStep] = useState(0);
  const [mathQuestion, setMathQuestion] = useState<MathQuestion>(() => generateMathQuestion(0));
  const [mathInput, setMathInput] = useState('');

  // Tap Sequence Challenge State
  const [tapRound, setTapRound] = useState(1);
  const [tapGrid, setTapGrid] = useState<number[]>(() => generateShuffledGrid(6));
  const [nextExpected, setNextExpected] = useState(1);

  const completeChallenge = () => {
    if (solvedRef.current) return;
    solvedRef.current = true;
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
    onDismiss(Boolean(alarm.goalId && !alarm.isTest));
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    };
  }, []);

  const isTypingActive = showTypingFallback && typedMantra.trim().length > 0 && !isListening;
  const activeMantraInput = isTypingActive ? typedMantra : heardText;
  const mantraEval = useMemo(
    () => evaluateMantraMatch(targetMantra, activeMantraInput, isTypingActive),
    [activeMantraInput, isTypingActive, targetMantra]
  );

  // Smooth teleprompter auto-scroll keeping the active reading word centered while speaking or typing
  useEffect(() => {
    if (effectiveMode !== 'mantra') return;
    const container = teleprompterRef.current;
    const activeEl = wordRefs.current[mantraEval.activeWordIndex];
    if (!container || !activeEl) return;
    if (container.scrollHeight <= container.clientHeight + 4) return;

    const targetTop = Math.max(
      0,
      activeEl.offsetTop - container.clientHeight * 0.36
    );
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      container.scrollTop = targetTop;
    }
  }, [effectiveMode, mantraEval.activeWordIndex, mantraEval.matchedCount]);

  const handleResetSpokenProgress = () => {
    committedSpokenRef.current = '';
    setHeardText('');
    setChallengeError(null);
    if (teleprompterRef.current) {
      teleprompterRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const startVoiceMantra = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setShowTypingFallback(true);
      setChallengeError('Web Speech API is unavailable in this browser. Type your mantra below to stop the alarm.');
      return;
    }

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      return;
    }

    setChallengeError(null);
    // Keep prior spoken progress for long manifestations so pausing mid-paragraph continues seamlessly
    if (!isLongManifestation) {
      committedSpokenRef.current = '';
      setHeardText('');
    }
    const muteDurationMs = computeMuteDurationMs(targetMantra);
    onTempMute(muteDurationMs);

    try {
      const rec = new Ctor();
      recognitionRef.current = rec;
      rec.lang = speechLang;
      rec.continuous = isLongManifestation;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      let latestSessionTranscript = '';

      rec.onresult = (event) => {
        const rawCandidates = extractSpeechCandidates(event);
        if (rawCandidates.length === 0) return;

        const prefix = committedSpokenRef.current;
        const mergedCandidates = prefix
          ? rawCandidates.map((c) => `${prefix} ${c}`.trim())
          : rawCandidates;

        const best = evaluateBestMantraCandidate(targetMantra, mergedCandidates);
        latestSessionTranscript = best.transcript;
        setHeardText(best.transcript);

        // Extend mute slightly whenever user is actively speaking a long manifestation
        if (isLongManifestation && !best.evaluation.matched) {
          onTempMute(muteDurationMs);
        }

        if (best.evaluation.matched) {
          completeChallenge();
        }
      };

      rec.onerror = (evt) => {
        setIsListening(false);
        if (isLongManifestation && latestSessionTranscript) {
          committedSpokenRef.current = latestSessionTranscript;
        }
        if (!solvedRef.current) {
          onResumeAudio();
          const code = evt?.error ?? '';
          if (code === 'not-allowed' || code === 'service-not-allowed') {
            setShowTypingFallback(true);
            setChallengeError('Microphone permission blocked. Allow mic access or type your mantra below.');
          } else if (code === 'no-speech') {
            setChallengeError('No speech detected — alarm resumed! Tap Speak and read clearly.');
          } else if (code === 'network') {
            setShowTypingFallback(true);
            setChallengeError('Speech service needs connectivity. Try again or type your mantra below.');
          } else {
            setShowTypingFallback(true);
            setChallengeError('Voice recognition paused — alarm resumed! Tap Speak to continue or type below.');
          }
        }
      };

      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
        if (isLongManifestation && latestSessionTranscript) {
          committedSpokenRef.current = latestSessionTranscript;
        }
        if (!solvedRef.current) {
          onResumeAudio();
          setChallengeError((prev) =>
            prev ??
            (isLongManifestation
              ? 'Paused before finishing — alarm resumed! Tap Speak to continue from where you left off.'
              : 'Spoken mantra did not closely match — alarm resumed! Speak clearly and try again.')
          );
        }
      };

      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      onResumeAudio();
      setShowTypingFallback(true);
      setChallengeError('Could not start microphone. Type your mantra below to stop the alarm.');
    }
  };

  const handleVerifyTypedMantra = (e: React.FormEvent) => {
    e.preventDefault();
    const res = evaluateMantraMatch(targetMantra, typedMantra, true);
    if (res.matched) {
      completeChallenge();
    } else {
      setChallengeError(
        `Matched ${res.matchedCount} of ${res.totalCount} words. Type the complete mantra accurately.`
      );
    }
  };

  const handleSubmitMath = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(mathInput.trim(), 10);
    if (Number.isNaN(parsed) || parsed !== mathQuestion.answer) {
      setChallengeError('Wrong answer — alarm keeps ringing! Try again.');
      setMathInput('');
      return;
    }
    setChallengeError(null);
    const nextStep = mathStep + 1;
    if (nextStep >= MATH_TOTAL_STEPS) {
      completeChallenge();
      return;
    }
    setMathStep(nextStep);
    setMathQuestion(generateMathQuestion(nextStep));
    setMathInput('');
  };

  const handleTapTile = (num: number) => {
    if (num === nextExpected) {
      setChallengeError(null);
      if (num === 6) {
        if (tapRound >= TAP_TOTAL_ROUNDS) {
          completeChallenge();
          return;
        }
        setTapRound((r) => r + 1);
        setTapGrid(generateShuffledGrid(6));
        setNextExpected(1);
      } else {
        setNextExpected(num + 1);
      }
    } else {
      setChallengeError(`Expected ${nextExpected} — round reset! Stay sharp.`);
      setNextExpected(1);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alarm-dialog-title"
      className="fixed inset-0 z-50 pt-safe-top pb-safe-nav bg-[#121110] text-[#F4F1EC] flex flex-col overflow-y-auto"
    >
      <div className="flex-1 flex flex-col items-center justify-between gap-4 px-5 py-5 max-w-md w-full mx-auto">
        {/* Top Clock & Alarm Header (compact when manifestation is long so teleprompter + mic button fit cleanly) */}
        <div className="text-center mt-1 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#4CA683]/15 border border-[#4CA683]/35 text-[#4CA683] text-xs font-semibold">
            <AlarmClock className="w-3.5 h-3.5" />
            <span>{alarm.subtitle}</span>
          </div>
          <p
            className={`mt-2 font-mono tabular-nums font-semibold tracking-tight text-[#F4F1EC] ${
              isLongManifestation ? 'text-4xl sm:text-5xl' : 'text-5xl sm:text-6xl'
            }`}
          >
            {formatTime12h(alarm.timeHHMM)}
          </p>
          <h2
            id="alarm-dialog-title"
            className="mt-1.5 text-lg sm:text-xl font-bold font-display text-[#F4F1EC]"
          >
            {alarm.title}
          </h2>
        </div>

        {/* Strict Anti-Sleep Challenge Card */}
        {effectiveMode === 'mantra' && (
          <div className="w-full rounded-3xl border border-[#2E2C28] bg-[#1C1B19] p-4 sm:p-5 space-y-3.5 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#4CA683]">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{isLongManifestation ? 'Read Manifestation Aloud' : 'Speak Mantra to Stop'}</span>
              </div>
              <span
                data-testid="mantra-match-score"
                className="text-xs font-mono text-[#A39D93]"
              >
                {mantraEval.similarityPercent}% ({mantraEval.matchedCount}/{mantraEval.totalCount})
              </span>
            </div>

            {/* Match Similarity Progress Bar */}
            <div className="h-1.5 w-full rounded-full bg-[#2E2C28] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#4CA683] transition-all duration-200"
                style={{ width: `${mantraEval.similarityPercent}%` }}
              />
            </div>

            {/* Auto-Scrolling Teleprompter Box (handles short mantras AND long multi-paragraph manifestations) */}
            <div className="relative rounded-2xl border border-[#2E2C28] bg-[#121110] overflow-hidden">
              <div
                ref={teleprompterRef}
                data-testid="mantra-teleprompter"
                className={`relative px-4 py-4 overflow-y-auto overscroll-contain scroll-smooth ${
                  isLongManifestation ? 'max-h-[210px] sm:max-h-[240px] text-left' : 'max-h-[180px] text-center'
                }`}
              >
                <p
                  className={`font-display font-bold leading-relaxed ${
                    isLongManifestation ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'
                  }`}
                >
                  {mantraEval.wordStates.map((item, idx) => {
                    const isCurrent = idx === mantraEval.activeWordIndex && !mantraEval.matched;
                    return (
                      <React.Fragment key={`${item.display}-${idx}`}>
                        {item.isNewParagraph && <span className="block h-3" aria-hidden="true" />}
                        <span
                          ref={(el) => {
                            wordRefs.current[idx] = el;
                          }}
                          data-active-word={isCurrent ? 'true' : undefined}
                          className={`inline-block mr-1.5 mb-1 transition-colors duration-150 ${
                            item.matched
                              ? 'text-[#4CA683]'
                              : isCurrent
                                ? 'bg-[#4CA683]/20 text-[#F4F1EC] px-1.5 py-0.5 -mx-1 rounded-lg ring-1 ring-[#4CA683]/60'
                                : 'text-[#F4F1EC]/90'
                          }`}
                        >
                          {item.display}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </p>
              </div>
              {isLongManifestation && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-[#121110] to-transparent" />
              )}
            </div>

            {/* Speech Language Toggle (English / Hindi-IN) + Reset progress if long */}
            {speechSupported && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#A39D93]">
                <div className="flex items-center gap-2">
                  <span>Voice</span>
                  {isLongManifestation && heardText && !isListening && (
                    <button
                      type="button"
                      onClick={handleResetSpokenProgress}
                      className="inline-flex items-center gap-1 text-[#A39D93] hover:text-[#F4F1EC] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restart</span>
                    </button>
                  )}
                </div>
                <div className="inline-flex rounded-lg bg-[#121110] p-0.5 border border-[#2E2C28]">
                  {(
                    [
                      { code: 'en-IN', label: 'EN (IN)' },
                      { code: 'en-US', label: 'EN (US)' },
                      { code: 'hi-IN', label: 'Hindi' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      disabled={isListening}
                      onClick={() => setSpeechLang(opt.code)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        speechLang === opt.code
                          ? 'bg-[#4CA683] text-[#0E1A15]'
                          : 'text-[#A39D93] hover:text-[#F4F1EC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Voice Action Button */}
            <button
              type="button"
              onClick={startVoiceMantra}
              className={`w-full min-h-[54px] rounded-2xl font-semibold text-base flex items-center justify-center gap-2.5 transition-colors cursor-pointer ${
                isListening
                  ? 'bg-[#D97706] text-[#121110] animate-pulse'
                  : 'bg-[#4CA683] text-[#0E1A15] hover:bg-[#5BB894]'
              }`}
            >
              {isListening ? (
                <>
                  <MicOff className="w-5 h-5 shrink-0" />
                  <span>Listening… Keep Reading</span>
                </>
              ) : (
                <>
                  <Mic className="w-5 h-5 shrink-0" />
                  <span>
                    {isLongManifestation && heardText
                      ? 'Continue Speaking Manifestation'
                      : 'Tap & Speak Mantra Out Loud'}
                  </span>
                </>
              )}
            </button>

            <p className="text-[11px] text-center text-[#A39D93] leading-relaxed">
              {isLongManifestation
                ? 'Scrolls down automatically as you read. Alarm stays paused while you speak and resumes if you stop early.'
                : 'Alarm pauses while listening. If your spoken words don’t closely match, it rings again automatically.'}
            </p>

            {heardText && (
              <div
                data-testid="mantra-heard-transcript"
                className="rounded-xl bg-[#252320] px-3.5 py-2 text-xs text-[#F4F1EC] line-clamp-2"
              >
                <span className="text-[#A39D93]">Heard: </span>
                <span>&ldquo;{heardText}&rdquo;</span>
              </div>
            )}

            {challengeError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300 flex items-start gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{challengeError}</span>
              </div>
            )}

            {/* Offline / Mic Fallback: Type Mantra (No Paste Allowed) */}
            <div className="pt-2 border-t border-[#2E2C28]">
              {!showTypingFallback ? (
                <button
                  type="button"
                  onClick={() => setShowTypingFallback(true)}
                  className="w-full min-h-[42px] rounded-xl text-xs font-medium text-[#A39D93] hover:text-[#F4F1EC] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Keyboard className="w-4 h-4" />
                  <span>Mic unavailable? Type mantra instead</span>
                </button>
              ) : (
                <form onSubmit={handleVerifyTypedMantra} className="space-y-2.5">
                  <label
                    htmlFor="wakeup-type-mantra"
                    className="block text-xs font-medium text-[#A39D93]"
                  >
                    Type the full text (paste disabled)
                  </label>
                  <input
                    id="wakeup-type-mantra"
                    type="text"
                    value={typedMantra}
                    onChange={(e) => {
                      setTypedMantra(e.target.value);
                      setChallengeError(null);
                    }}
                    onPaste={(e) => e.preventDefault()}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="Type the words above..."
                    className="w-full min-h-[48px] px-3.5 rounded-xl border border-[#2E2C28] bg-[#121110] text-sm text-[#F4F1EC] placeholder:text-[#6B655E] focus:outline-none focus:border-[#4CA683]"
                  />
                  <button
                    type="submit"
                    className="w-full min-h-[46px] rounded-xl border border-[#4CA683]/60 bg-[#4CA683]/15 text-[#4CA683] font-semibold text-sm hover:bg-[#4CA683]/25 transition-colors cursor-pointer"
                  >
                    Verify &amp; Stop Alarm
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {effectiveMode === 'math' && (
          <form
            onSubmit={handleSubmitMath}
            className="w-full rounded-3xl border border-[#2E2C28] bg-[#1C1B19] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#4CA683]">
                <Calculator className="w-4 h-4 shrink-0" />
                <span>Math Wake-Up Challenge</span>
              </div>
              <span className="text-xs font-mono font-semibold text-[#F4F1EC]">
                Solved {mathStep} / {MATH_TOTAL_STEPS}
              </span>
            </div>

            <div className="rounded-2xl border border-[#2E2C28] bg-[#121110] py-6 px-4 text-center">
              <p className="text-xs text-[#A39D93] mb-2">Solve to stop the alarm</p>
              <p
                data-testid="math-question-prompt"
                className="font-mono text-4xl font-bold tracking-tight text-[#F4F1EC]"
              >
                {mathQuestion.prompt} = ?
              </p>
            </div>

            <input
              type="number"
              inputMode="numeric"
              value={mathInput}
              onChange={(e) => {
                setMathInput(e.target.value);
                setChallengeError(null);
              }}
              placeholder="Enter answer"
              autoFocus
              className="w-full min-h-[52px] px-4 rounded-xl border border-[#2E2C28] bg-[#121110] text-center font-mono text-2xl font-bold text-[#F4F1EC] placeholder:text-[#6B655E] focus:outline-none focus:border-[#4CA683]"
            />

            {challengeError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300 flex items-center gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{challengeError}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[52px] rounded-2xl bg-[#4CA683] text-[#0E1A15] font-semibold text-base hover:bg-[#5BB894] transition-colors cursor-pointer"
            >
              Check Answer ({mathStep + 1}/{MATH_TOTAL_STEPS})
            </button>
          </form>
        )}

        {effectiveMode === 'tap-game' && (
          <div className="w-full rounded-3xl border border-[#2E2C28] bg-[#1C1B19] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#4CA683]">
                <Grid3X3 className="w-4 h-4 shrink-0" />
                <span>Tap 1 → 6 in Order</span>
              </div>
              <span className="text-xs font-mono font-semibold text-[#F4F1EC]">
                Round {tapRound} / {TAP_TOTAL_ROUNDS}
              </span>
            </div>

            <p className="text-xs text-[#A39D93]">
              Tap <strong className="text-[#4CA683] font-mono text-sm">{nextExpected}</strong> next. A wrong tap resets the round.
            </p>

            <div className="grid grid-cols-3 gap-3">
              {tapGrid.map((num) => {
                const cleared = num < nextExpected;
                return (
                  <button
                    key={`${tapRound}-${num}`}
                    type="button"
                    disabled={cleared}
                    onClick={() => handleTapTile(num)}
                    className={`min-h-[68px] rounded-2xl font-mono text-2xl font-bold transition-all cursor-pointer ${
                      cleared
                        ? 'bg-[#4CA683] text-[#0E1A15] opacity-75 cursor-default'
                        : 'border border-[#2E2C28] bg-[#121110] text-[#F4F1EC] hover:border-[#4CA683] active:scale-95'
                    }`}
                  >
                    {cleared ? <Check className="w-6 h-6 mx-auto" /> : num}
                  </button>
                );
              })}
            </div>

            {challengeError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300 flex items-center gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{challengeError}</span>
              </div>
            )}
          </div>
        )}

        {/* Standard 1-Tap Dismiss (Only when challengeMode === 'none') */}
        {effectiveMode === 'none' ? (
          <div className="w-full flex flex-col gap-3">
            {alarm.goalId && !alarm.isTest ? (
              <button
                type="button"
                onClick={() => onDismiss(true)}
                className="w-full min-h-[52px] rounded-2xl bg-[#4CA683] text-[#0E1A15] font-semibold text-base flex items-center justify-center gap-2 hover:bg-[#5BB894] transition-colors cursor-pointer"
              >
                <Check className="w-5 h-5" />
                <span>Dismiss &amp; Mark Done</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onDismiss(false)}
              className={`w-full min-h-[52px] rounded-2xl font-semibold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                alarm.goalId && !alarm.isTest
                  ? 'border border-[#2E2C28] bg-[#1C1B19] text-[#F4F1EC] hover:bg-[#252320]'
                  : 'bg-[#4CA683] text-[#0E1A15] hover:bg-[#5BB894]'
              }`}
            >
              <span>Dismiss Alarm</span>
            </button>

            {!alarm.isTest && (
              <button
                type="button"
                onClick={() => onSnooze(5)}
                className="w-full min-h-[48px] rounded-2xl border border-[#2E2C28] bg-transparent text-[#A39D93] font-medium text-sm flex items-center justify-center gap-2 hover:text-[#F4F1EC] hover:bg-[#1C1B19] transition-colors cursor-pointer"
              >
                <Clock className="w-4 h-4" />
                <span>Snooze 5 minutes</span>
              </button>
            )}
          </div>
        ) : (
          <p className="text-xs text-center text-[#A39D93] pb-1 shrink-0">
            No snooze or quick-dismiss — complete the challenge to silence the alarm.
          </p>
        )}
      </div>
    </div>
  );
};
