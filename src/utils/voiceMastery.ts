import {
  AdaptiveWarmupDrill,
  AdaptiveWarmupPlan,
  BreathingPattern,
  DailyLog,
  Goal,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoiceMasteryState,
  WarmupLevel,
} from '../types';
import { addDays, MONTH_NAMES, parseDateKey, todayKey } from './date';

export const VOICE_MASTERY_GOAL_ID = 'goal-voice-english-mastery';

export const DEFAULT_VOICE_DURATIONS: VoiceMasteryDurations = {
  warmupMin: 3,
  speakingMin: 2,
  readingMin: 5,
  recordingMaxSec: 60,
  guidedStepSec: 60,
};

export interface GuidedWarmupStep extends AdaptiveWarmupDrill {
  stepNumber: 1 | 2 | 3 | 4 | 5 | 6;
}

const ARTICULATION_ROTATION_SETS: Record<WarmupLevel, string[][]> = {
  1: [
    [
      'Red leather, yellow leather — crisp clear clicks.',
      'Unique New York, you know you need unique New York.',
      'Clear updates prevent delays, deliver results, and build team trust.',
    ],
    [
      'Peter Piper picked a pack of crisp clean clips.',
      'She sells smooth shells slowly by the quiet shore.',
      'Today I tested login, verified cart totals, and logged one clear bug.',
    ],
    [
      'Big black bugs bleed blue black blood, but baby black bugs bleed blue.',
      'Freshly fried flying fish — slow down and finish every word.',
      'Kwik Klin keeps every pickup, bill, and customer update in one simple place.',
    ],
  ],
  2: [
    [
      'Specific statistics stabilize sprint schedules smoothly.',
      'The agent stayed connected, yet the Live Calls board stayed empty.',
      'Playwright tests protect critical checkout flows before every weekly release.',
    ],
    [
      'Thirty-three thrilling threads thoroughly tested through Thursday.',
      'Expected behavior updates the live board immediately after call pickup.',
      'Clear structure first, concrete proof second, crisp next step at the end.',
    ],
    [
      'Crisp consonants create calm confidence during complex conversations.',
      'Automating pickup alerts stops daily customer follow-up calls completely.',
      'Yesterday I closed three regression suites; today I am unblocking staging.',
    ],
  ],
  3: [
    [
      'Prioritizing high-impact blockers protects delivery timelines without creating panic.',
      'Our Playwright suite caught the payment sync regression before customers saw it.',
      'Shop owners save two hours daily when billing and WhatsApp updates run automatically.',
    ],
    [
      'Calm pauses carry far more authority than rushing through extra words.',
      'Rebuilding my QA career taught me disciplined debugging and reliable test automation.',
      'Next step: I will share the network trace with dev so we patch it before noon.',
    ],
    [
      'Structured speaking turns technical issues into fast, aligned team decisions.',
      'With Kwik Klin, missed garments and notebook billing mistakes disappear in week one.',
      'Let me start with the core takeaway, share one real example, and confirm the next step.',
    ],
  ],
};

export const WARMUP_LEVEL_CONFIGS: Record<
  WarmupLevel,
  {
    levelName: string;
    hinglishBadge: string;
    unlockHint: string;
    breathing: BreathingPattern;
    drills: Omit<AdaptiveWarmupDrill, 'practiceLines'>[];
  }
> = {
  1: {
    levelName: 'Level 1 · Foundation (Shuruaat)',
    hinglishBadge: 'Saans & Gala Relax',
    unlockHint: '6 sessions/warm-ups complete karne par Level 2 automatically unlock hoga.',
    breathing: {
      inhaleSec: 4,
      holdSec: 2,
      exhaleSec: 6,
      label: '4-2-6 Calm Belly Breathing',
      hinglishTip:
        'Naak se 4 sec gehri saans pet me lo (pet bahar aaye), 2 sec aaram se roko, aur 6 sec muh se dheere-dheere chhodo.',
    },
    drills: [
      {
        id: 'breathing',
        stepNumber: 1,
        shortTitle: 'Pet se Saans',
        title: 'Pet se Gehri Saans (4-2-6 Breathing)',
        benefit: 'Ghabrahat kam aur awaaz steady hoti hai',
        instruction:
          'Naak se 4 second pet tak gehri saans lo, 2 second aaram se roko, phir muh se 6 second dheere-dheere chhodo.',
        cue: 'Kandhe (shoulders) bilkul dheele rakho — chest nahi, pet bahar ki taraf phoolna chahiye.',
      },
      {
        id: 'lip-trills',
        stepNumber: 2,
        shortTitle: 'Lip Trills',
        title: 'Hothon ka "Brrrr" Glide (Lip Trills)',
        benefit: 'Gale ki tightness aur strain khatam karta hai',
        instruction:
          'Dono hothon ko halka sa jod kar "Brrrr..." bolo aur awaaz ko aaram se thoda upar-neeche smooth le jao.',
        cue: 'Agar hoth ruk jaayein to dono gaal par 2 ungliyan halki si rakho aur hawa lagataar bahne do.',
      },
      {
        id: 'humming',
        stepNumber: 3,
        shortTitle: 'Humming',
        title: 'Gehri Humming ("Mmmm → Mah")',
        benefit: 'Awaaz me natural bhaari-pan aur clarity laata hai',
        instruction:
          'Apni comfortable natural pitch par "Mmmmm..." gun-gunao, hothon aur chest me halka buzz feel karo, phir muh khol ke "Mmmm-aaah" bolo.',
        cue: 'Gale par zor dekar awaaz jabardasti bhaari mat karo — relax rehne se awaaz khud full lagti hai.',
      },
      {
        id: 'sss-sustain',
        stepNumber: 4,
        shortTitle: 'Sss Control',
        title: 'Steady "Ssssss" Breath Control',
        benefit: 'Jaldi-jaldi bolne ki aadat chhootegi, saans nahi tootegi',
        instruction:
          'Pet me aaram se saans bharo aur 10-12 second tak ek jaisi smooth "Sssssss..." awaaz nikalo — shuru se end tak same volume.',
        cue: 'Awaaz kaampni nahi chahiye — isse lambe English sentences bina ruke bolne ka stamina banta hai.',
      },
      {
        id: 'jaw-lip',
        stepNumber: 5,
        shortTitle: 'Jaw & Vowels',
        title: 'Jabda Relax & Open Vowels (A-E-I-O-U)',
        benefit: 'Muh band karke mumbling karna band hoga',
        instruction:
          '5 second apne jabde (jaw) ke side me halki massage karo, phir poora muh khol kar dheere se "A — E — I — O — U" bolo.',
        cue: '"A" aur "O" par jabda neeche kholo, "E" par halki smile, aur "U" par hoth gol karo.',
      },
      {
        id: 'articulation',
        stepNumber: 6,
        shortTitle: 'Saaf Words',
        title: 'Crisp Words & Endings Practice',
        benefit: 'Har shabd ka end (T, D, P, K) saaf sunai dega',
        instruction:
          'Neeche di gayi lines ko pehle slow aur saaf bolo — har T, D, P, K par dhyaan do, phir normal speed par repeat karo.',
        cue: 'Jaldi mat bhaago — har phrase ke beech aadhe second ka calm pause lo.',
      },
    ],
  },
  2: {
    levelName: 'Level 2 · Control & Depth (Behtar Awaaz)',
    hinglishBadge: 'Resonance & Stamina',
    unlockHint: '16 sessions/warm-ups complete karne par Level 3 (Pro) unlock hoga.',
    breathing: {
      inhaleSec: 4,
      holdSec: 3,
      exhaleSec: 7,
      label: '4-3-7 Steady Stamina Breathing',
      hinglishTip:
        '4 sec gehri saans pet me, 3 sec calm hold, aur 7 sec lambi control exhale — isse bolte waqt saans beech me nahi tootegi.',
    },
    drills: [
      {
        id: 'breathing',
        stepNumber: 1,
        shortTitle: '4-3-7 Saans',
        title: 'Extended Diaphragm Control (4-3-7)',
        benefit: 'Lambe sentences bina haanfe bolne ki taqat',
        instruction:
          '4 sec naak se pet bharo, 3 sec aaram se roko, aur 7 sec lagataar smooth hawa bahar chhodo.',
        cue: 'Exhale ke aakhiri 2 second me bhi pet se gentle support rakho, chest collapse mat hone do.',
      },
      {
        id: 'lip-trills',
        stepNumber: 2,
        shortTitle: 'Siren Trills',
        title: 'Siren Lip Trill Pitch Glides',
        benefit: 'Flat/robotic voice khatam karke expressive tone banata hai',
        instruction:
          '"Brrrr" karte hue low se thoda high aur wapas apni comfortable pitch par 5 baar smooth glide karo.',
        cue: 'Beech me awaaz break ho to speed thodi kam karo aur pet se steady airflow rakho.',
      },
      {
        id: 'humming',
        stepNumber: 3,
        shortTitle: 'Forward Buzz',
        title: 'Chest-to-Mask Humming ("Mmm-Maw-Mee")',
        benefit: 'Awaaz mic aur meeting room me crystal clear pahunchti hai',
        instruction:
          'Pehle "Mmm" me hothon aur naak ke aage halka vibration feel karo, phir bina tone tode "Maw — Mee — Moo" bolo.',
        cue: 'Gale ke peeche se nahi, face ke aage se awaaz aati hui feel honi chahiye.',
      },
      {
        id: 'sss-sustain',
        stepNumber: 4,
        shortTitle: 'Sss → Zzz',
        title: '15-Sec "Ssssss → Zzzzzz" Projection',
        benefit: 'Awaaz me stability aur natural volume badhta hai',
        instruction:
          'Ek pet bhar saans lo: pehle 7 second "Ssssss" nikalo, phir bina ruke 8 second voiced "Zzzzzz" me badal do.',
        cue: 'S se Z par jaate waqt gale par pressure mat badhao — bas halka vibration on karo.',
      },
      {
        id: 'jaw-lip',
        stepNumber: 5,
        shortTitle: 'Tongue Reset',
        title: 'Tongue Agility ("La-Ta-Ka" Drill)',
        benefit: 'Tez bolte waqt zubaan phisalna band hota hai',
        instruction:
          'Saaf aur crisp tareeke se 4 rounds bolo: "La-La-La, Ta-Ta-Ta, Da-Da-Da, Ka-Ka-Ka" — pehle slow, phir medium.',
        cue: 'Jeebh ko halka rakho aur har syllable ke baad jabda thoda khula rakho.',
      },
      {
        id: 'articulation',
        stepNumber: 6,
        shortTitle: 'Work Clarity',
        title: 'Stand-up & Bug Clarity Phrases',
        benefit: 'Office calls aur QA updates me har word sharp lagta hai',
        instruction:
          'Neeche ki real-work English lines ko 1 baar slow aur 1 baar natural stand-up speed me bolo.',
        cue: 'Important words par thoda ruk kar aur clear ending ke saath bolo.',
      },
    ],
  },
  3: {
    levelName: 'Level 3 · Pro Authority (Stage & Interview)',
    hinglishBadge: 'Calm Leadership Tone',
    unlockHint: 'Top Level unlocked! AI Upgrade se har hafte naye custom drills banao.',
    breathing: {
      inhaleSec: 5,
      holdSec: 2,
      exhaleSec: 8,
      label: '5-2-8 Executive Calm Breathing',
      hinglishTip:
        '5 sec deep inhale, 2 sec poised hold, 8 sec super-slow exhale — interview ya client demo se pehle instant calm authority.',
    },
    drills: [
      {
        id: 'breathing',
        stepNumber: 1,
        shortTitle: '5-2-8 Calm',
        title: 'Executive 5-2-8 Authority Breath',
        benefit: 'High-pressure interviews & demos me zero nervousness',
        instruction:
          '5 sec shaanti se pet me saans lo, 2 sec hold, aur 8 sec bilkul dheere-dheere exhale karo.',
        cue: 'Exhale ke saath hi apni jaw aur gardan (neck) ko bilkul relax feel karo.',
      },
      {
        id: 'lip-trills',
        stepNumber: 2,
        shortTitle: 'Pitch Drop',
        title: 'Confident Sentence-End Pitch Drop',
        benefit: 'Har baat question nahi, confident statement lagti hai',
        instruction:
          'Apne naam aur kaam ki 3 short lines bolo aur har sentence ke aakhiri shabd par pitch halka sa neeche drop karo.',
        cue: 'End me awaaz upar mat uthao — comfortable lower end par baat khatam karo.',
      },
      {
        id: 'humming',
        stepNumber: 3,
        shortTitle: 'Volume Control',
        title: '3-Gear Volume Projection ("One-Two-Three")',
        benefit: 'Bina chillaye confident projection & room presence',
        instruction:
          'Ek hi sentence ko 3 levels par bolo: pehle soft (1-on-1), phir normal (call), phir strong clear voice (presentation).',
        cue: 'Volume badhate waqt pitch upar mat le jao — pet ke airflow se power do.',
      },
      {
        id: 'sss-sustain',
        stepNumber: 4,
        shortTitle: 'Pause Power',
        title: 'Zero-Filler Pause Control',
        benefit: '"Um / Uh" band honge aur sochne ka time milega',
        instruction:
          'Koi bhi 3 points bolo aur har point ke beech poora 1 second shaant ruko — koi "um/uh/actually" mat bolo.',
        cue: 'Silence se ghabrao mat — 1 second ka pause listener ko smart aur calm lagta hai.',
      },
      {
        id: 'jaw-lip',
        stepNumber: 5,
        shortTitle: 'Pace Shift',
        title: 'Fast-to-Calm Pacing Mastery',
        benefit: 'Speed par poora control — jab chaaho slow & impactful bolo',
        instruction:
          'Ek line pehle thodi fast bolo, phir turant wahi line 20% slow aur crisp articulation ke saath repeat karo.',
        cue: 'Slow version me har vowel ko poori jagah do — fark khud sunai dega.',
      },
      {
        id: 'articulation',
        stepNumber: 6,
        shortTitle: 'Pro Lines',
        title: 'Interview & Demo Authority Lines',
        benefit: 'High-stakes answers me sharp, natural, calm flow',
        instruction:
          'Neeche ki pro lines ko comfortable pitch aur deliberate pauses ke saath loud shadow karo.',
        cue: 'Pehle Listen par tap karke rhythm suno, phir apne natural style me bolo.',
      },
    ],
  },
};

export interface WarmupProgressMeta {
  autoLevel: WarmupLevel;
  score: number;
  completedWarmupDays: number;
  realSessionsCount: number;
  nextLevelAt: number | null;
  remainingForNextLevel: number;
}

export function computeWarmupProgressMeta(voiceMastery: VoiceMasteryState): WarmupProgressMeta {
  const completedWarmupDays = Object.values(voiceMastery.dailyChecks ?? {}).filter(
    (c) => Boolean(c?.warmup)
  ).length;
  const completedFullDays = Object.values(voiceMastery.dailyChecks ?? {}).filter(
    (c) => Boolean(c?.warmup && c?.speaking && c?.reading)
  ).length;
  const realSessionsCount = (voiceMastery.realSpeakingSessions ?? []).length;

  const score = completedWarmupDays + realSessionsCount + Math.floor(completedFullDays / 2);

  if (score >= 16) {
    return {
      autoLevel: 3,
      score,
      completedWarmupDays,
      realSessionsCount,
      nextLevelAt: null,
      remainingForNextLevel: 0,
    };
  }
  if (score >= 6) {
    return {
      autoLevel: 2,
      score,
      completedWarmupDays,
      realSessionsCount,
      nextLevelAt: 16,
      remainingForNextLevel: 16 - score,
    };
  }
  return {
    autoLevel: 1,
    score,
    completedWarmupDays,
    realSessionsCount,
    nextLevelAt: 6,
    remainingForNextLevel: 6 - score,
  };
}

export function buildProgressiveWarmupPlan(
  level: WarmupLevel,
  dateKey: string = todayKey(),
  shuffleOffset = 0
): AdaptiveWarmupPlan {
  const cfg = WARMUP_LEVEL_CONFIGS[level];
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }
  const sets = ARTICULATION_ROTATION_SETS[level];
  const lineSet = sets[(hash + Math.abs(shuffleOffset)) % sets.length];

  const drills: AdaptiveWarmupDrill[] = cfg.drills.map((d) =>
    d.id === 'articulation' ? { ...d, practiceLines: lineSet } : { ...d }
  );

  return {
    level,
    levelName: cfg.levelName,
    focusReason: cfg.unlockHint,
    breathing: cfg.breathing,
    drills,
    generatedAt: new Date().toISOString(),
    source: 'progress',
  };
}

export const GUIDED_WARMUP_STEPS: GuidedWarmupStep[] = buildProgressiveWarmupPlan(1)
  .drills as GuidedWarmupStep[];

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
    realSpeakingSessions: [],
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
  label: string;
  englishLabel: 'Inhale' | 'Hold' | 'Exhale';
  secondsRemaining: number;
  phaseDuration: number;
  accent: 'inhale' | 'hold' | 'exhale';
}

export function getBreathingPhase(
  elapsedSeconds: number,
  pattern: Pick<BreathingPattern, 'inhaleSec' | 'holdSec' | 'exhaleSec'> = {
    inhaleSec: 4,
    holdSec: 2,
    exhaleSec: 6,
  }
): BreathingPhase {
  const inhaleSec = Math.max(2, Math.round(pattern.inhaleSec));
  const holdSec = Math.max(0, Math.round(pattern.holdSec));
  const exhaleSec = Math.max(3, Math.round(pattern.exhaleSec));
  const totalCycle = inhaleSec + holdSec + exhaleSec;
  const cyclePos = Math.max(0, Math.floor(elapsedSeconds)) % totalCycle;

  if (cyclePos < inhaleSec) {
    return {
      label: 'Naak se gehri saans lo (pet bahar)',
      englishLabel: 'Inhale',
      secondsRemaining: inhaleSec - cyclePos,
      phaseDuration: inhaleSec,
      accent: 'inhale',
    };
  }
  if (holdSec > 0 && cyclePos < inhaleSec + holdSec) {
    return {
      label: 'Aaram se roko (shoulders dheele)',
      englishLabel: 'Hold',
      secondsRemaining: inhaleSec + holdSec - cyclePos,
      phaseDuration: holdSec,
      accent: 'hold',
    };
  }
  return {
    label: 'Muh se dheere-dheere chhodo',
    englishLabel: 'Exhale',
    secondsRemaining: totalCycle - cyclePos,
    phaseDuration: exhaleSec,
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

export interface Voice30DayConsistencyPoint {
  dateKey: string;
  shortLabel: string;
  warmupCompleted: boolean;
  speakingCompleted: boolean;
  readingCompleted: boolean;
  warmupTrackY: number;
  practiceMinutes: number;
  warmupMinutes: number;
  speakingMinutes: number;
  readingMinutes: number;
  recordedSeconds: number;
  sessionCount: number;
  isToday: boolean;
}

export interface Voice30DayConsistencySummary {
  points: Voice30DayConsistencyPoint[];
  warmupDaysCompleted: number;
  warmupCompletionRatePct: number;
  totalPracticeMinutes: number;
  activePracticeDays: number;
  averageActiveMinutes: number;
  maxPracticeMinutes: number;
  totalSessions: number;
}

export function buildVoice30DayConsistency(
  voiceMastery: VoiceMasteryState,
  logs: Record<string, DailyLog> = {},
  referenceToday: string = todayKey()
): Voice30DayConsistencySummary {
  const durations = voiceMastery.durations ?? DEFAULT_VOICE_DURATIONS;
  const dailyChecks = voiceMastery.dailyChecks ?? {};
  const sessions = voiceMastery.realSpeakingSessions ?? [];

  const sessionsByDate = new Map<string, { count: number; recordedSeconds: number }>();
  for (const session of sessions) {
    const existing = sessionsByDate.get(session.dateKey) ?? { count: 0, recordedSeconds: 0 };
    const sec =
      Math.max(0, Number(session.attempt1DurationSec) || 0) +
      Math.max(0, Number(session.attempt2DurationSec) || 0);
    existing.count += 1;
    existing.recordedSeconds += sec;
    sessionsByDate.set(session.dateKey, existing);
  }

  const points: Voice30DayConsistencyPoint[] = [];
  let warmupDaysCompleted = 0;
  let totalPracticeMinutes = 0;
  let activePracticeDays = 0;
  let maxPracticeMinutes = 0;
  let totalSessions = 0;

  for (let offset = -29; offset <= 0; offset++) {
    const dateKey = addDays(referenceToday, offset);
    const dt = parseDateKey(dateKey);
    const shortMonth = MONTH_NAMES[dt.getMonth()].slice(0, 3);
    const shortLabel = `${shortMonth} ${dt.getDate()}`;

    const entry = dailyChecks[dateKey];
    const warmupCompleted = Boolean(entry?.warmup);
    const speakingCompleted = Boolean(entry?.speaking);
    const readingCompleted = Boolean(entry?.reading);

    const sessionMeta = sessionsByDate.get(dateKey);
    const sessionCount = sessionMeta?.count ?? 0;
    const recordedSeconds = sessionMeta?.recordedSeconds ?? 0;

    const warmupMinutes = warmupCompleted ? durations.warmupMin : 0;
    const recordedMinutes = recordedSeconds / 60;
    const speakingMinutes = speakingCompleted
      ? Math.max(durations.speakingMin, recordedMinutes)
      : recordedMinutes;
    const readingMinutes = readingCompleted ? durations.readingMin : 0;

    const goalLogSeconds = Math.max(
      0,
      Number(logs[`${dateKey}::${VOICE_MASTERY_GOAL_ID}`]?.durationSeconds) || 0
    );
    const checklistAndSessionMin = warmupMinutes + speakingMinutes + readingMinutes;
    const practiceMinutes =
      Math.round(Math.max(checklistAndSessionMin, goalLogSeconds / 60) * 10) / 10;

    if (warmupCompleted) warmupDaysCompleted += 1;
    if (practiceMinutes > 0 || warmupCompleted) activePracticeDays += 1;
    totalPracticeMinutes += practiceMinutes;
    totalSessions += sessionCount;
    if (practiceMinutes > maxPracticeMinutes) maxPracticeMinutes = practiceMinutes;

    points.push({
      dateKey,
      shortLabel,
      warmupCompleted,
      speakingCompleted,
      readingCompleted,
      warmupTrackY: 1,
      practiceMinutes,
      warmupMinutes: Math.round(warmupMinutes * 10) / 10,
      speakingMinutes: Math.round(speakingMinutes * 10) / 10,
      readingMinutes: Math.round(readingMinutes * 10) / 10,
      recordedSeconds,
      sessionCount,
      isToday: offset === 0,
    });
  }

  const roundedTotal = Math.round(totalPracticeMinutes * 10) / 10;
  const averageActiveMinutes =
    activePracticeDays > 0 ? Math.round((roundedTotal / activePracticeDays) * 10) / 10 : 0;

  return {
    points,
    warmupDaysCompleted,
    warmupCompletionRatePct: Math.round((warmupDaysCompleted / 30) * 100),
    totalPracticeMinutes: roundedTotal,
    activePracticeDays,
    averageActiveMinutes,
    maxPracticeMinutes,
    totalSessions,
  };
}

