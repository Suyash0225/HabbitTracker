import {
  Goal,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoiceMasteryState,
} from '../types';
import { addDays, todayKey } from './date';

export const VOICE_MASTERY_GOAL_ID = 'goal-voice-english-mastery';

export const DEFAULT_VOICE_DURATIONS: VoiceMasteryDurations = {
  warmupMin: 3,
  speakingMin: 2,
  readingMin: 5,
  recordingMaxSec: 60,
  guidedStepSec: 60,
};

export interface GuidedWarmupStep {
  id: 'breathing' | 'humming' | 'jaw-lip';
  stepNumber: 1 | 2 | 3;
  shortTitle: string;
  title: string;
  instruction: string;
  cue: string;
}

export const GUIDED_WARMUP_STEPS: GuidedWarmupStep[] = [
  {
    id: 'breathing',
    stepNumber: 1,
    shortTitle: 'Breathing',
    title: 'Diaphragmatic Breathing',
    instruction: 'Inhale 4s deeply into your belly, hold 2s, then exhale slowly for 6s.',
    cue: 'Keep shoulders relaxed — feel your belly expand, not your upper chest.',
  },
  {
    id: 'humming',
    stepNumber: 2,
    shortTitle: 'Humming',
    title: 'Chest Resonance Humming',
    instruction: 'Hum a low, steady "Mmmm" while feeling vibration in your chest, not your throat.',
    cue: 'Place one palm flat on your sternum and drop your jaw slightly behind closed lips.',
  },
  {
    id: 'jaw-lip',
    stepNumber: 3,
    shortTitle: 'Jaw & Lip',
    title: 'Jaw & Lip Release',
    instruction: 'Speak exaggerated "A — E — I — O — U" slowly and clearly to unlock crisp articulation.',
    cue: 'Open wide on A and O, stretch corners on E, and round lips cleanly on U.',
  },
];

export const VOICE_SPEAKING_PROMPTS: string[] = [
  'Explain a challenging project you worked on and how you solved the hardest bottleneck.',
  'Describe your career goals in 60 seconds with calm confidence.',
  'Summarize what you learned today as if briefing a senior leader.',
  'Walk through a decision where you had to say no or push back constructively.',
  'Explain a complex technical or work concept to a non-technical stakeholder.',
  'Describe a mistake you made recently and the system you built so it never happens again.',
  'Pitch why you are the right person to lead an upcoming high-stakes initiative.',
  'Share how you stay calm and structured when deadlines tighten unexpectedly.',
  'Explain the single skill you are upgrading over the next 90 days and why it matters.',
  'Give a 60-second executive update on your most important current priority.',
  'Describe a time you mentored or unblocked a teammate without taking over their work.',
  'Compare two approaches to solving a recent problem and defend the tradeoff you chose.',
  'Introduce yourself to an executive panel in 45 seconds without rushing.',
  'Explain how you measure quality and reliability in your daily work.',
  'Describe a habit that dramatically improved your focus or productivity.',
  'Tell a brief story about turning negative feedback into a measurable win.',
];

export function createDefaultVoiceMasteryState(): VoiceMasteryState {
  return {
    durations: { ...DEFAULT_VOICE_DURATIONS },
    dailyChecks: {},
    dailyScripts: {},
    feedbackHistory: {},
  };
}

export function createVoiceMasteryGoal(createdDate: string = todayKey()): Goal {
  return {
    id: VOICE_MASTERY_GOAL_ID,
    name: 'Voice & English Mastery',
    category: 'Custom',
    customCategoryName: 'Voice & English',
    targetType: 'count',
    targetValue: 3,
    unitLabel: 'drill',
    schedule: { type: 'daily' },
    status: 'active',
    createdDate,
    reminder: {
      enabled: false,
      timeHHMM: '08:30',
      isWakeUpAlarm: false,
      toneId: 'sunrise',
    },
    topics: [],
    scheduleHistory: [
      {
        effectiveFrom: createdDate,
        schedule: { type: 'daily' },
        targetType: 'count',
        targetValue: 3,
        unitLabel: 'drill',
        status: 'active',
      },
    ],
  };
}

export function countVoiceChecks(checks?: VoiceDailyChecklist): number {
  if (!checks) return 0;
  return (checks.warmup ? 1 : 0) + (checks.speaking ? 1 : 0) + (checks.reading ? 1 : 0);
}

export function isVoiceDayComplete(checks?: VoiceDailyChecklist): boolean {
  return countVoiceChecks(checks) === 3;
}

export function getDailyVoicePrompt(dateKey: string, shuffleOffset = 0): string {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  const index = (hash + Math.abs(shuffleOffset)) % VOICE_SPEAKING_PROMPTS.length;
  return VOICE_SPEAKING_PROMPTS[index];
}

export interface BreathingPhase {
  label: 'Inhale deeply (belly)' | 'Hold softly' | 'Exhale slowly';
  secondsRemaining: number;
  phaseDuration: number;
  accent: 'inhale' | 'hold' | 'exhale';
}

export function getBreathingPhase(elapsedSeconds: number): BreathingPhase {
  const cyclePos = Math.max(0, Math.floor(elapsedSeconds)) % 12;
  if (cyclePos < 4) {
    return {
      label: 'Inhale deeply (belly)',
      secondsRemaining: 4 - cyclePos,
      phaseDuration: 4,
      accent: 'inhale',
    };
  }
  if (cyclePos < 6) {
    return {
      label: 'Hold softly',
      secondsRemaining: 6 - cyclePos,
      phaseDuration: 2,
      accent: 'hold',
    };
  }
  return {
    label: 'Exhale slowly',
    secondsRemaining: 12 - cyclePos,
    phaseDuration: 6,
    accent: 'exhale',
  };
}

export interface VoiceMasteryStats {
  currentStreak: number;
  bestStreak: number;
  totalCompletedDays: number;
  goalDays: number;
  progressPercent: number;
}

export function computeVoiceMasteryStats(
  dailyChecks: Record<string, VoiceDailyChecklist>,
  referenceDateKey: string = todayKey()
): VoiceMasteryStats {
  const completedDates = Object.entries(dailyChecks)
    .filter(([, check]) => isVoiceDayComplete(check))
    .map(([dateKey]) => dateKey)
    .sort();

  const completedSet = new Set(completedDates);
  const totalCompletedDays = completedDates.length;
  const goalDays = 90;
  const progressPercent = Math.min(100, Math.round((totalCompletedDays / goalDays) * 100));

  // Current streak: count backwards from today (or yesterday if today isn't completed yet)
  let currentStreak = 0;
  let cursor = completedSet.has(referenceDateKey)
    ? referenceDateKey
    : addDays(referenceDateKey, -1);

  while (completedSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // Best streak across recorded history
  let bestStreak = 0;
  let running = 0;
  let prevDate: string | null = null;
  for (const dateKey of completedDates) {
    if (prevDate && addDays(prevDate, 1) === dateKey) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) {
      bestStreak = running;
    }
    prevDate = dateKey;
  }

  return {
    currentStreak,
    bestStreak,
    totalCompletedDays,
    goalDays,
    progressPercent,
  };
}

export type ScriptToken =
  | { type: 'text'; value: string }
  | { type: 'pause' }
  | { type: 'stress'; value: string };

export function parseMarkedScriptTokens(markedSentence: string): ScriptToken[] {
  const tokens: ScriptToken[] = [];
  const regex =
    /(\[PAUSE\]|\[(?:STRESS\/DEEP TONE|STRESS|DEEP TONE)\s*:?\s*([^\]]*)\])/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(markedSentence)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: markedSentence.slice(lastIndex, match.index) });
    }
    const whole = match[0];
    if (/^\[PAUSE\]$/i.test(whole)) {
      tokens.push({ type: 'pause' });
    } else {
      const inner = (match[2] ?? '').trim();
      if (inner) {
        tokens.push({ type: 'stress', value: inner });
      } else {
        tokens.push({ type: 'stress', value: 'DEEP TONE' });
      }
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < markedSentence.length) {
    tokens.push({ type: 'text', value: markedSentence.slice(lastIndex) });
  }

  return tokens;
}

export interface ParsedCoachSection {
  index: 1 | 2 | 3;
  title: string;
  body: string;
}

export function parseCoachFeedbackSections(rawText: string): ParsedCoachSection[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  const findSectionHeader = (num: 1 | 2 | 3): { start: number; end: number } | null => {
    const colonRegex = new RegExp(
      `(?:^|\\n)[ \\t]*(?:#+[ \\t]*)?(?:\\*\\*)?${num}\\.[ \\t]*(?:\\*\\*)?[^\\n:]{4,100}:(?:\\*\\*)?[ \\t]*\\n?`
    );
    const match =
      colonRegex.exec(cleaned) ??
      new RegExp(`(?:^|\\n)[ \\t]*(?:#+[ \\t]*)?(?:\\*\\*)?${num}\\.[ \\t]*[^\\n]+(?:\\n|$)`).exec(
        cleaned
      );
    if (!match) return null;
    const matchStr = match[0];
    const headerStart = match.index + (matchStr.startsWith('\n') ? 1 : 0);
    return {
      start: headerStart,
      end: match.index + matchStr.length,
    };
  };

  const s1 = findSectionHeader(1);
  const s2 = findSectionHeader(2);
  const s3 = findSectionHeader(3);

  const stripLeadingHeaderResidue = (text: string): string =>
    text
      .replace(/^\*{1,2}:?\s*/, '')
      .replace(/^:\s*/, '')
      .trim();

  if (s1 && s2 && s3 && s1.end <= s2.start && s2.end <= s3.start) {
    return [
      {
        index: 1,
        title: 'Vocal Delivery & Resonance Check',
        body: stripLeadingHeaderResidue(cleaned.slice(s1.end, s2.start)),
      },
      {
        index: 2,
        title: 'English Grammar & Professional Upgrade',
        body: stripLeadingHeaderResidue(cleaned.slice(s2.end, s3.start)),
      },
      {
        index: 3,
        title: "Today's 2-Minute Drill",
        body: stripLeadingHeaderResidue(cleaned.slice(s3.end)),
      },
    ];
  }

  return [
    {
      index: 1,
      title: 'Coach Feedback',
      body: cleaned,
    },
  ];
}

export interface StructuredCoachReport {
  isStructured: boolean;
  delivery: {
    summary: string;
    physicalTip: string | null;
  };
  grammar: {
    correctionNote: string;
    naturalClear: string | null;
    corporateReady: string | null;
  };
  drill: {
    instruction: string;
    practiceText: string | null;
  };
  fallbackBody?: string;
}

function cleanBulletPrefix(text: string): string {
  return text.replace(/^\s*[-*•]\s+/, '').trim();
}

function stripOuterQuotes(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('“') && trimmed.endsWith('”'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function extractDeliveryParts(body: string): { summary: string; physicalTip: string | null } {
  const labeledTipRegex =
    /(?:^|\n)\s*[-*•]?\s*(?:\*\*)?(?:Actionable\s+)?(?:Physical(?:\s+Delivery)?\s+Tip|Vocal\s+Tip|Actionable\s+Tip|Tip)(?:\*\*)?\s*:?\s*(?:\*\*)?\s*([\s\S]+)$/i;
  const labeledMatch = labeledTipRegex.exec(body);
  if (labeledMatch) {
    const summary = body.slice(0, labeledMatch.index).trim();
    const physicalTip = cleanBulletPrefix(labeledMatch[1]).replace(/^\*{1,2}\s*/, '').trim();
    return { summary, physicalTip: physicalTip || null };
  }

  // Fallback: split sentences and promote the concrete physical cue sentence
  const sentences = body
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length >= 2) {
    const tipIdx = sentences.findIndex((s) =>
      /\b(diaphragm|chest|lower your pitch|pitch|pause|pausing|mouth wider|sustain|vowel|breathe|breathing|try\b|focus on|drop your)\b/i.test(
        s
      )
    );
    if (tipIdx >= 0) {
      const tipText = sentences.slice(tipIdx).join(' ').trim();
      const summaryText = sentences.slice(0, tipIdx).join(' ').trim();
      return { summary: summaryText, physicalTip: tipText };
    }
    return {
      summary: sentences.slice(0, -1).join(' ').trim(),
      physicalTip: sentences[sentences.length - 1],
    };
  }

  return { summary: '', physicalTip: body.trim() || null };
}

function extractGrammarParts(body: string): {
  correctionNote: string;
  naturalClear: string | null;
  corporateReady: string | null;
} {
  const naturalRegex =
    /(?:^|\n)\s*[-*•]?\s*(?:\*\*)?Natural\s*(?:&|and)\s*Clear(?:\*\*)?\s*:?\s*(?:\*\*)?\s*/i;
  const corporateRegex =
    /(?:^|\n)\s*[-*•]?\s*(?:\*\*)?Corporate\s*(?:\/|or|&)\s*Interview\s*Ready(?:\*\*)?\s*:?\s*(?:\*\*)?\s*/i;

  const natMatch = naturalRegex.exec(body);
  const corpMatch = corporateRegex.exec(body);

  if (natMatch && corpMatch) {
    const firstIdx = Math.min(natMatch.index, corpMatch.index);
    const correctionNote = body.slice(0, firstIdx).trim();

    let naturalClear: string;
    let corporateReady: string;
    if (natMatch.index < corpMatch.index) {
      naturalClear = body.slice(natMatch.index + natMatch[0].length, corpMatch.index).trim();
      corporateReady = body.slice(corpMatch.index + corpMatch[0].length).trim();
    } else {
      corporateReady = body.slice(corpMatch.index + corpMatch[0].length, natMatch.index).trim();
      naturalClear = body.slice(natMatch.index + natMatch[0].length).trim();
    }

    return {
      correctionNote,
      naturalClear: stripOuterQuotes(cleanBulletPrefix(naturalClear)) || null,
      corporateReady: stripOuterQuotes(cleanBulletPrefix(corporateReady)) || null,
    };
  }

  if (natMatch) {
    return {
      correctionNote: body.slice(0, natMatch.index).trim(),
      naturalClear: stripOuterQuotes(cleanBulletPrefix(body.slice(natMatch.index + natMatch[0].length))) || null,
      corporateReady: null,
    };
  }

  if (corpMatch) {
    return {
      correctionNote: body.slice(0, corpMatch.index).trim(),
      naturalClear: null,
      corporateReady: stripOuterQuotes(cleanBulletPrefix(body.slice(corpMatch.index + corpMatch[0].length))) || null,
    };
  }

  return {
    correctionNote: body.trim(),
    naturalClear: null,
    corporateReady: null,
  };
}

function extractDrillParts(body: string): { instruction: string; practiceText: string | null } {
  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Check if there are quoted drill lines or distinct trailing prompt lines
  const quotedBlocks: string[] = [];
  const instructionLines: string[] = [];

  for (const line of lines) {
    const cleaned = cleanBulletPrefix(line);
    if (
      /^["“].+["”]$/.test(cleaned) ||
      /^(?:\*\*)?["“].+["”](?:\*\*)?$/.test(cleaned) ||
      /^>\s+/.test(line)
    ) {
      quotedBlocks.push(stripOuterQuotes(cleaned.replace(/^>\s+/, '').replace(/^\*\*|\*\*$/g, '')));
    } else {
      instructionLines.push(cleaned);
    }
  }

  if (quotedBlocks.length > 0) {
    return {
      instruction: instructionLines.join('\n').trim(),
      practiceText: quotedBlocks.join('\n').trim(),
    };
  }

  // Look for inline quoted drill text ("...")
  const inlineQuote = /["“]([^"”]{18,})["”]/.exec(body);
  if (inlineQuote) {
    const before = body.slice(0, inlineQuote.index).replace(/:\s*$/, '').trim();
    return {
      instruction: before,
      practiceText: inlineQuote[1].trim(),
    };
  }

  // Fallback: if multiple lines, first line is instruction and remaining lines are practice text
  if (lines.length >= 2) {
    return {
      instruction: cleanBulletPrefix(lines[0]),
      practiceText: lines.slice(1).map(cleanBulletPrefix).join('\n'),
    };
  }

  return {
    instruction: '',
    practiceText: body.trim() || null,
  };
}

export function parseStructuredCoachReport(rawText: string): StructuredCoachReport {
  const sections = parseCoachFeedbackSections(rawText);
  if (sections.length === 3) {
    return {
      isStructured: true,
      delivery: extractDeliveryParts(sections[0].body),
      grammar: extractGrammarParts(sections[1].body),
      drill: extractDrillParts(sections[2].body),
    };
  }

  return {
    isStructured: false,
    delivery: { summary: '', physicalTip: null },
    grammar: { correctionNote: '', naturalClear: null, corporateReady: null },
    drill: { instruction: '', practiceText: null },
    fallbackBody: rawText.trim(),
  };
}

export function formatSecondsClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface VoiceWeeklyDayPoint {
  dateKey: string;
  warmup: boolean;
  speaking: boolean;
  reading: boolean;
  completedCount: number; // 0..3
  isFuture: boolean;
  isToday: boolean;
}

export interface VoiceWeeklySummary {
  days: VoiceWeeklyDayPoint[];
  elapsedDays: number;
  warmupDoneDays: number;
  speakingDoneDays: number;
  readingDoneDays: number;
  fullCompleteDays: number;
  totalDrillsCompleted: number;
  totalDrillsPossible: number;
  consistencyPct: number | null;
}

export function computeVoiceWeeklySummary(
  dailyChecks: Record<string, VoiceDailyChecklist>,
  weekDateKeys: string[],
  referenceToday: string = todayKey()
): VoiceWeeklySummary {
  let elapsedDays = 0;
  let warmupDoneDays = 0;
  let speakingDoneDays = 0;
  let readingDoneDays = 0;
  let fullCompleteDays = 0;
  let totalDrillsCompleted = 0;

  const days: VoiceWeeklyDayPoint[] = weekDateKeys.map((dateKey) => {
    const isFuture = dateKey > referenceToday;
    const isToday = dateKey === referenceToday;
    const entry = dailyChecks[dateKey];
    const warmup = Boolean(entry?.warmup);
    const speaking = Boolean(entry?.speaking);
    const reading = Boolean(entry?.reading);
    const completedCount = (warmup ? 1 : 0) + (speaking ? 1 : 0) + (reading ? 1 : 0);

    if (!isFuture) {
      elapsedDays += 1;
      if (warmup) warmupDoneDays += 1;
      if (speaking) speakingDoneDays += 1;
      if (reading) readingDoneDays += 1;
      if (completedCount === 3) fullCompleteDays += 1;
      totalDrillsCompleted += completedCount;
    }

    return {
      dateKey,
      warmup,
      speaking,
      reading,
      completedCount,
      isFuture,
      isToday,
    };
  });

  const totalDrillsPossible = elapsedDays * 3;
  const consistencyPct =
    totalDrillsPossible > 0
      ? Math.round((totalDrillsCompleted / totalDrillsPossible) * 100)
      : null;

  return {
    days,
    elapsedDays,
    warmupDoneDays,
    speakingDoneDays,
    readingDoneDays,
    fullCompleteDays,
    totalDrillsCompleted,
    totalDrillsPossible,
    consistencyPct,
  };
}

export interface Voice90DayCell {
  dateKey: string;
  completedCount: number; // 0..3
  isToday: boolean;
}

export function buildVoice90DayTimeline(
  dailyChecks: Record<string, VoiceDailyChecklist>,
  referenceToday: string = todayKey()
): Voice90DayCell[] {
  const cells: Voice90DayCell[] = [];
  for (let offset = -89; offset <= 0; offset++) {
    const dateKey = addDays(referenceToday, offset);
    const completedCount = countVoiceChecks(dailyChecks[dateKey]);
    cells.push({
      dateKey,
      completedCount,
      isToday: offset === 0,
    });
  }
  return cells;
}
