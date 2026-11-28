export interface MantraWordState {
  display: string;
  matched: boolean;
  isNewParagraph?: boolean;
}

export interface MantraEvaluation {
  matched: boolean;
  ratio: number;
  similarityPercent: number;
  matchedCount: number;
  totalCount: number;
  activeWordIndex: number;
  wordStates: MantraWordState[];
}

export interface MathQuestion {
  prompt: string;
  answer: number;
}

export const DEFAULT_WAKEUP_MANTRA = 'I am awake, focused, and ready to win today';

export const MANTRA_PRESETS: string[] = [
  'I am awake, focused, and ready to win today',
  'Om Namah Shivaya',
  'Today I choose discipline over comfort',
  'I am calm, energized, and unstoppable',
  'Main uth gaya hoon aur aaj ka din mera hai',
];

export function normalizeMantraText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s\u0900-\u097F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectMantraSpeechLang(mantra: string): string {
  if (/[\u0900-\u097F]/.test(mantra)) {
    return 'hi-IN';
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en-US';
}

export function computeMuteDurationMs(mantra: string): number {
  const words = mantra.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(10000, Math.min(90000, words * 900 + 6000));
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

function singleWordMatches(targetWord: string, candidate: string, strict: boolean): boolean {
  if (!targetWord) return true;
  if (candidate === targetWord) return true;
  if (!strict) {
    const maxEdits = targetWord.length >= 7 ? 2 : targetWord.length >= 4 ? 1 : 0;
    if (maxEdits > 0 && Math.abs(candidate.length - targetWord.length) <= maxEdits) {
      if (levenshteinDistance(targetWord, candidate) <= maxEdits) {
        return true;
      }
    }
  }
  return false;
}

function tokenizeDisplayWithParagraphs(
  text: string
): Array<{ display: string; clean: string; isNewParagraph: boolean }> {
  const lines = text.split(/\r?\n/);
  const tokens: Array<{ display: string; clean: string; isNewParagraph: boolean }> = [];

  lines.forEach((line, lineIdx) => {
    const parts = line.trim().split(/\s+/).filter(Boolean);
    parts.forEach((part, partIdx) => {
      tokens.push({
        display: part,
        clean: normalizeMantraText(part),
        isNewParagraph: lineIdx > 0 && partIdx === 0 && tokens.length > 0,
      });
    });
  });

  return tokens;
}

export function evaluateMantraMatch(
  rawTarget: string,
  rawAttempt: string,
  strictTyping = false
): MantraEvaluation {
  const effectiveTarget = rawTarget.trim() || DEFAULT_WAKEUP_MANTRA;
  const displayTokens = tokenizeDisplayWithParagraphs(effectiveTarget);
  const targetNormalized = normalizeMantraText(effectiveTarget);
  const attemptNormalized = normalizeMantraText(rawAttempt);
  const attemptWords = attemptNormalized ? attemptNormalized.split(' ') : [];

  const matchedFlags = new Array<boolean>(displayTokens.length).fill(false);

  // Use sequential lookahead cursor so long multi-sentence manifestations progress cleanly in order
  // and auto-scroll smoothly down paragraph by paragraph without false-matching later duplicate words.
  const isLongMantra = displayTokens.length > 10;
  let seqCursor = 0;

  if (attemptWords.length > 0) {
    if (isLongMantra) {
      const lookahead = strictTyping ? 3 : 8;
      for (const spoken of attemptWords) {
        if (seqCursor >= displayTokens.length) break;
        const limit = Math.min(displayTokens.length, seqCursor + lookahead);
        for (let idx = seqCursor; idx < limit; idx++) {
          const clean = displayTokens[idx].clean;
          if (!clean) {
            matchedFlags[idx] = true;
            if (idx === seqCursor) seqCursor = idx + 1;
            continue;
          }
          if (!matchedFlags[idx] && singleWordMatches(clean, spoken, strictTyping)) {
            matchedFlags[idx] = true;
            // Advance cursor past matched token (skipping at most 2 dropped speech words)
            if (idx - seqCursor <= 3) {
              seqCursor = idx + 1;
            }
            break;
          }
        }
      }
      // Clean up any punctuation-only tokens already passed
      for (let i = 0; i < displayTokens.length; i++) {
        if (!displayTokens[i].clean && i <= seqCursor) {
          matchedFlags[i] = true;
        }
      }
    } else {
      // Short mantra (<= 10 words): match sequentially first, then allow unordered fallback for voice quirks
      let lastMatchedIdx = -1;
      for (let i = 0; i < displayTokens.length; i++) {
        const clean = displayTokens[i].clean;
        if (!clean) {
          matchedFlags[i] = true;
          continue;
        }
        const hit = attemptWords.some((spoken) => singleWordMatches(clean, spoken, strictTyping));
        matchedFlags[i] = hit;
        if (hit) lastMatchedIdx = i;
      }
      seqCursor = Math.min(displayTokens.length, lastMatchedIdx + 1);
    }
  }

  const wordStates: MantraWordState[] = displayTokens.map((tok, idx) => ({
    display: tok.display,
    matched: matchedFlags[idx],
    isNewParagraph: tok.isNewParagraph,
  }));

  const countable = displayTokens
    .map((tok, idx) => ({ clean: tok.clean, matched: matchedFlags[idx] }))
    .filter((w) => w.clean.length > 0);
  const totalCount = Math.max(1, countable.length);
  const matchedCount = countable.filter((w) => w.matched).length;
  const wordRatio = matchedCount / totalCount;

  // Compact similarity helps short-to-medium voice transcripts when speech splits/merges words
  const compactTarget = targetNormalized.replace(/\s+/g, '');
  const compactAttempt = attemptNormalized.replace(/\s+/g, '');
  let compactSimilarity = 0;
  if (
    !strictTyping &&
    compactTarget.length >= 5 &&
    compactTarget.length <= 240 &&
    compactAttempt.length >= Math.ceil(compactTarget.length * 0.55)
  ) {
    const dist = levenshteinDistance(compactTarget, compactAttempt);
    compactSimilarity = Math.max(0, 1 - dist / Math.max(compactTarget.length, compactAttempt.length));
  }

  const effectiveRatio = strictTyping ? wordRatio : Math.max(wordRatio, compactSimilarity);
  const wordThreshold = strictTyping ? 1 : totalCount <= 2 ? 1 : 0.72;
  const matched =
    attemptWords.length > 0 &&
    (wordRatio >= wordThreshold || (!strictTyping && compactSimilarity >= 0.82));

  // Determine the next active word index for teleprompter auto-scroll
  let activeWordIndex = 0;
  if (matched) {
    activeWordIndex = Math.max(0, displayTokens.length - 1);
  } else if (isLongMantra) {
    activeWordIndex = Math.min(Math.max(0, displayTokens.length - 1), seqCursor);
  } else {
    const firstUnmatched = wordStates.findIndex((w) => !w.matched);
    activeWordIndex = firstUnmatched >= 0 ? firstUnmatched : Math.max(0, displayTokens.length - 1);
  }

  const finalWordStates =
    matched && !strictTyping
      ? wordStates.map((w) => ({ ...w, matched: true }))
      : wordStates;

  return {
    matched,
    ratio: effectiveRatio,
    similarityPercent: Math.round(Math.min(1, Math.max(0, effectiveRatio)) * 100),
    matchedCount: matched && !strictTyping ? totalCount : matchedCount,
    totalCount,
    activeWordIndex,
    wordStates: finalWordStates,
  };
}

export function evaluateBestMantraCandidate(
  rawTarget: string,
  candidates: string[]
): { transcript: string; evaluation: MantraEvaluation } {
  let bestTranscript = candidates[0] ?? '';
  let bestEvaluation = evaluateMantraMatch(rawTarget, bestTranscript, false);

  for (const candidate of candidates) {
    const cleaned = candidate.trim();
    if (!cleaned) continue;
    const evaluation = evaluateMantraMatch(rawTarget, cleaned, false);
    if (
      (evaluation.matched && !bestEvaluation.matched) ||
      (evaluation.matched === bestEvaluation.matched && evaluation.ratio > bestEvaluation.ratio)
    ) {
      bestTranscript = cleaned;
      bestEvaluation = evaluation;
    }
  }

  return { transcript: bestTranscript, evaluation: bestEvaluation };
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function generateMathQuestion(stepIndex: number): MathQuestion {
  if (stepIndex === 0) {
    const a = randInt(14, 49);
    const b = randInt(12, 39);
    return { prompt: `${a} + ${b}`, answer: a + b };
  }
  if (stepIndex === 1) {
    const a = randInt(42, 89);
    const b = randInt(13, a - 9);
    return { prompt: `${a} − ${b}`, answer: a - b };
  }
  const a = randInt(4, 9);
  const b = randInt(6, 13);
  const c = randInt(3, 14);
  return { prompt: `${a} × ${b} + ${c}`, answer: a * b + c };
}

export function generateShuffledGrid(size = 6): number[] {
  const arr = Array.from({ length: size }, (_, i) => i + 1);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
