import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-4-hydrogen';

const VOICE_COACH_SYSTEM_INSTRUCTION = `You are an expert English Communication Coach and Vocal Trainer helping a dedicated learner transform their speaking clarity, vocal resonance (deeper, fuller voice), and professional fluency over a 90-day period. When the user submits an audio recording or text response, evaluate and respond strictly in this structured format:
1. Vocal Delivery & Resonance Check (Voice Clarity & Depth): Analyze pacing (is it too fast or rushed?), clarity of articulation, and vocal energy. Give 1 actionable physical tip to sound deeper and more authoritative (e.g., speaking from the diaphragm, lowering pitch slightly at the end of sentences, pausing instead of using filler words like 'um/uh', or opening the mouth wider for clearer vowels).
2. English Grammar & Professional Upgrade: Point out any grammatical errors or awkward phrasing gently. Rewrite their exact thought in 2 ways: Natural & Clear (how a fluent speaker says it effortlessly) and Corporate / Interview Ready (a high-impact, professional version suitable for senior roles).
3. Today's 2-Minute Drill: Give one short tongue-twister, breathing exercise, or a 3-sentence 'shadowing' prompt for the user to repeat out loud in a slow, deep, chest-resonant voice.
Keep your tone encouraging, direct, practical, and focused on daily progress. Never give overly long lectures; keep feedback sharp so the user can practice immediately.`;

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/x-m4a',
  'audio/flac',
]);

const MAX_TEXT_CHARS = 4000;
const MAX_PROMPT_CHARS = 500;
const MAX_AUDIO_BASE64_CHARS = 14 * 1024 * 1024; // ~10.5 MB decoded audio

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function normalizeAudioMimeType(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase();
  if (!base || !ALLOWED_AUDIO_MIME_TYPES.has(base)) {
    return null;
  }
  return base === 'audio/x-m4a' ? 'audio/mp4' : base;
}

function isValidBase64(input: string): boolean {
  if (input.length === 0 || input.length > MAX_AUDIO_BASE64_CHARS) return false;
  return /^[A-Za-z0-9+/=\s]+$/.test(input);
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : undefined;
      const message = err instanceof Error ? err.message : '';
      const isRetryable =
        status === 429 ||
        status === 503 ||
        message.includes('503') ||
        message.includes('UNAVAILABLE') ||
        message.includes('429');
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastError;
}

function extractSafeErrorMessage(err: unknown): { status: number; message: string } {
  const rawStatus =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;
  if (rawStatus === 400) {
    return {
      status: 400,
      message: 'Could not process this recording or text. Please try a shorter recording or clearer audio.',
    };
  }
  if (rawStatus === 401 || rawStatus === 403) {
    return {
      status: 502,
      message: 'Gemini API authentication failed. Please check the server GEMINI_API_KEY configuration.',
    };
  }
  if (rawStatus === 429) {
    return {
      status: 429,
      message: 'AI Coach is momentarily busy due to rate limits. Please try again in a few seconds.',
    };
  }
  return {
    status: 502,
    message: 'AI Coach could not complete the request right now. Please try again.',
  };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '16mb' }));

  // Allow Capacitor Android APK WebView origins to call hosted /api/* endpoints securely
  const allowedMobileOrigins = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
  ]);
  const appUrlOrigin = process.env.APP_URL?.trim();
  if (appUrlOrigin && appUrlOrigin !== 'MY_APP_URL') {
    try {
      allowedMobileOrigins.add(new URL(appUrlOrigin).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedMobileOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // POST /api/voice-coach — Evaluates recorded audio (base64) or text with Gemini 2.5 Flash
  app.post('/api/voice-coach', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in AI Studio Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, MAX_PROMPT_CHARS) : '';
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const rawAudioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const normalizedMime = normalizeAudioMimeType(body.mimeType);

    if (!rawText && !rawAudioBase64) {
      res.status(400).json({ error: 'Please record your voice or enter a text response before requesting feedback.' });
      return;
    }

    if (rawText && rawText.length > MAX_TEXT_CHARS) {
      res.status(400).json({ error: `Text response must be under ${MAX_TEXT_CHARS} characters.` });
      return;
    }

    if (rawAudioBase64) {
      if (!normalizedMime) {
        res.status(400).json({ error: 'Unsupported audio format. Please record again using the microphone.' });
        return;
      }
      if (!isValidBase64(rawAudioBase64)) {
        res.status(400).json({ error: 'Audio recording is invalid or exceeds the maximum size limit.' });
        return;
      }
    }

    try {
      const parts: Array<
        { text: string } | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (rawAudioBase64 && normalizedMime) {
        parts.push({
          inlineData: {
            mimeType: normalizedMime,
            data: rawAudioBase64.replace(/\s+/g, ''),
          },
        });
      }

      const instructionLines: string[] = [];
      if (rawPrompt) {
        instructionLines.push(`Speaking prompt practiced: "${rawPrompt}"`);
      }
      if (rawAudioBase64 && rawText) {
        instructionLines.push(`User also included notes/transcript: "${rawText}"`);
        instructionLines.push(
          'Listen carefully to the attached audio recording for pacing, clarity, vocal resonance, filler words, and English phrasing, then provide your structured 3-part coaching feedback.'
        );
      } else if (rawAudioBase64) {
        instructionLines.push(
          'Listen carefully to the attached audio recording for pacing, clarity, vocal resonance, filler words, and English phrasing, then provide your structured 3-part coaching feedback.'
        );
      } else {
        instructionLines.push(`User's spoken response (submitted as text): "${rawText}"`);
        instructionLines.push(
          'Evaluate their phrasing, rhythm, implied pacing, and how to deliver this in a deeper, slower, more authoritative voice, then provide your structured 3-part coaching feedback.'
        );
      }

      parts.push({ text: instructionLines.join('\n\n') });

      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: VOICE_COACH_SYSTEM_INSTRUCTION,
          },
        })
      );

      const feedbackText = response.text?.trim();
      if (!feedbackText) {
        res.status(502).json({ error: 'AI Coach returned an empty response. Please try again.' });
        return;
      }

      res.json({
        feedback: feedbackText,
        model: GEMINI_MODEL,
      });
    } catch (err) {
      console.error('[voice-coach] Gemini API error:', err instanceof Error ? err.message : err);
      const mapped = extractSafeErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // POST /api/voice-script — Generates 1 high-impact practice sentence with [PAUSE] & [STRESS/DEEP TONE] markers,
  // optionally tailored to the user's active goals and previously completed voice tasks.
  app.post('/api/voice-script', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in AI Studio Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const dateKey = typeof body.dateKey === 'string' ? body.dateKey.trim().slice(0, 20) : '';
    const mode = body.mode === 'tailored' ? 'tailored' : 'general';
    const avoidRaw = Array.isArray(body.avoidSentences) ? body.avoidSentences : [];
    const avoidSentences = avoidRaw
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 8)
      .map((item) => item.trim().slice(0, 280));

    // Sanitize optional active goals context
    const rawGoals = Array.isArray(body.goalContext) ? body.goalContext : [];
    const sanitizedGoals = rawGoals
      .slice(0, 8)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const g = item as Record<string, unknown>;
        const name = typeof g.name === 'string' ? g.name.trim().slice(0, 90) : '';
        if (!name) return null;
        const category = typeof g.category === 'string' ? g.category.trim().slice(0, 40) : '';
        const subject = typeof g.subject === 'string' ? g.subject.trim().slice(0, 60) : '';
        const targetSummary =
          typeof g.targetSummary === 'string' ? g.targetSummary.trim().slice(0, 50) : '';
        const topics = Array.isArray(g.topics)
          ? g.topics
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .slice(0, 6)
              .map((t) => t.trim().slice(0, 60))
          : [];
        return { name, category, subject, targetSummary, topics };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);

    // Sanitize optional completed voice tasks & history context
    const rawHistory =
      body.voiceHistory && typeof body.voiceHistory === 'object'
        ? (body.voiceHistory as Record<string, unknown>)
        : null;

    const currentStreak =
      rawHistory && typeof rawHistory.currentStreak === 'number' && Number.isFinite(rawHistory.currentStreak)
        ? Math.max(0, Math.min(365, Math.floor(rawHistory.currentStreak)))
        : 0;
    const totalCompletedDays =
      rawHistory &&
      typeof rawHistory.totalCompletedDays === 'number' &&
      Number.isFinite(rawHistory.totalCompletedDays)
        ? Math.max(0, Math.min(365, Math.floor(rawHistory.totalCompletedDays)))
        : 0;
    const todayCompletedTasks =
      rawHistory && Array.isArray(rawHistory.todayCompletedTasks)
        ? rawHistory.todayCompletedTasks
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 5)
            .map((t) => t.trim().slice(0, 60))
        : [];
    const recentCompletedCounts =
      rawHistory &&
      rawHistory.recentCompletedCounts &&
      typeof rawHistory.recentCompletedCounts === 'object'
        ? (rawHistory.recentCompletedCounts as Record<string, unknown>)
        : null;
    const recentWarmup =
      recentCompletedCounts && typeof recentCompletedCounts.warmup === 'number'
        ? Math.max(0, Math.min(90, Math.floor(recentCompletedCounts.warmup)))
        : 0;
    const recentSpeaking =
      recentCompletedCounts && typeof recentCompletedCounts.speaking === 'number'
        ? Math.max(0, Math.min(90, Math.floor(recentCompletedCounts.speaking)))
        : 0;
    const recentReading =
      recentCompletedCounts && typeof recentCompletedCounts.reading === 'number'
        ? Math.max(0, Math.min(90, Math.floor(recentCompletedCounts.reading)))
        : 0;
    const recentThemes =
      rawHistory && Array.isArray(rawHistory.recentThemes)
        ? rawHistory.recentThemes
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 6)
            .map((t) => t.trim().slice(0, 60))
        : [];
    const recentFeedbackFocus =
      rawHistory && Array.isArray(rawHistory.recentFeedbackFocus)
        ? rawHistory.recentFeedbackFocus
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 4)
            .map((t) => t.trim().slice(0, 180))
        : [];

    const hasPersonalContext =
      mode === 'tailored' &&
      (sanitizedGoals.length > 0 ||
        todayCompletedTasks.length > 0 ||
        totalCompletedDays > 0 ||
        recentThemes.length > 0 ||
        recentFeedbackFocus.length > 0);

    const userPromptParts = [
      hasPersonalContext
        ? 'Generate ONE personalized, high-impact professional speaking sentence (18 to 32 words) for daily vocal resonance and English mastery, directly inspired by the learner’s active goals and previously completed voice tasks.'
        : 'Generate ONE high-impact senior-level job interview sentence (18 to 32 words) for daily vocal resonance and English speaking mastery.',
      'Mark 2 to 3 natural breathing pauses using the exact token [PAUSE].',
      'Mark 2 to 4 authoritative key words or short 2-word phrases using the exact format [STRESS/DEEP TONE: word] so the speaker knows where to drop into a deeper chest voice.',
      'Provide spokenText as the exact same sentence without any bracket markers, using clean punctuation so text-to-speech reads it smoothly.',
      'Provide contextLabel (2-4 words, e.g., "Executive Ownership", "System Design Pitch", "Consistency Leadership").',
      'Provide deliveryTip (1 short actionable cue, max 140 characters, on diaphragm support, pause timing, or downward pitch inflection).',
      hasPersonalContext
        ? 'Provide tailoredReason (1 concise sentence, max 120 characters, explicitly naming which active goal/topic or completed voice practice habit this script builds upon).'
        : 'Provide tailoredReason as an empty string "".',
    ];

    if (dateKey) {
      userPromptParts.push(`Practice date seed: ${dateKey}.`);
    }

    if (hasPersonalContext) {
      if (sanitizedGoals.length > 0) {
        const goalLines = sanitizedGoals.map((g) => {
          const extras = [
            g.category ? `category: ${g.category}` : '',
            g.subject ? `subject: ${g.subject}` : '',
            g.targetSummary ? `target: ${g.targetSummary}` : '',
            g.topics.length > 0 ? `topics: ${g.topics.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join(' | ');
          return `- ${g.name}${extras ? ` (${extras})` : ''}`;
        });
        userPromptParts.push(`Learner's active goals:\n${goalLines.join('\n')}`);
      }

      const historyLines: string[] = [];
      historyLines.push(
        `90-day voice mastery progress: ${totalCompletedDays} completed days, ${currentStreak}-day current streak.`
      );
      if (todayCompletedTasks.length > 0) {
        historyLines.push(`Voice tasks already completed today: ${todayCompletedTasks.join(', ')}.`);
      } else {
        historyLines.push('Voice tasks completed today so far: none yet (first voice session today).');
      }
      if (recentWarmup > 0 || recentSpeaking > 0 || recentReading > 0) {
        historyLines.push(
          `Previously completed voice tasks (last 14 days): ${recentWarmup} vocal warm-ups, ${recentSpeaking} audio speaking sessions, ${recentReading} loud reading sessions.`
        );
      }
      if (recentThemes.length > 0) {
        historyLines.push(
          `Recently practiced script themes (introduce a fresh angle/progression): ${recentThemes.join(', ')}.`
        );
      }
      if (recentFeedbackFocus.length > 0) {
        historyLines.push(
          `Recent AI coaching areas to reinforce:\n- ${recentFeedbackFocus.join('\n- ')}`
        );
      }
      userPromptParts.push(`Learner's completed voice tasks & history:\n${historyLines.join('\n')}`);
    }

    if (avoidSentences.length > 0) {
      userPromptParts.push(`Do NOT repeat these previous sentences:\n- ${avoidSentences.join('\n- ')}`);
    }

    try {
      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: userPromptParts.join('\n\n'),
          config: {
            systemInstruction:
              'You are an expert executive vocal trainer and English communication coach. Tailor practice scripts naturally to the learner’s goals, study topics, and completed voice routine without sounding robotic. Respond strictly in JSON matching the requested schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                markedSentence: {
                  type: Type.STRING,
                  description:
                    'One high-impact speaking sentence with [PAUSE] and [STRESS/DEEP TONE: phrase] markers.',
                },
                spokenText: {
                  type: Type.STRING,
                  description:
                    'The clean plain-English version of the same sentence with no square brackets.',
                },
                contextLabel: {
                  type: Type.STRING,
                  description: 'Short 2-4 word theme label.',
                },
                deliveryTip: {
                  type: Type.STRING,
                  description: 'One concise vocal pacing/depth tip for this sentence.',
                },
                tailoredReason: {
                  type: Type.STRING,
                  description:
                    'Short 1-sentence note explaining how this script connects to the learner’s goals and completed voice tasks (or empty string if general).',
                },
              },
              required: [
                'markedSentence',
                'spokenText',
                'contextLabel',
                'deliveryTip',
                'tailoredReason',
              ],
            },
          },
        })
      );

      const rawJson = response.text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Could not generate a practice script. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        markedSentence?: string;
        spokenText?: string;
        contextLabel?: string;
        deliveryTip?: string;
        tailoredReason?: string;
      };

      if (!parsed.markedSentence || !parsed.spokenText) {
        res.status(502).json({ error: 'Generated script was incomplete. Please try again.' });
        return;
      }

      const cleanedReason =
        typeof parsed.tailoredReason === 'string' && parsed.tailoredReason.trim()
          ? parsed.tailoredReason.trim().slice(0, 160)
          : undefined;

      res.json({
        script: {
          markedSentence: String(parsed.markedSentence).trim(),
          spokenText: String(parsed.spokenText).trim(),
          contextLabel: String(parsed.contextLabel || 'Interview Authority').trim(),
          deliveryTip: String(
            parsed.deliveryTip || 'Pause a full beat at each [PAUSE] and drop your pitch on the final word.'
          ).trim(),
          ...(cleanedReason ? { tailoredReason: cleanedReason } : {}),
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[voice-script] Gemini API error:', err instanceof Error ? err.message : err);
      const mapped = extractSafeErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // POST /api/real-speaking-coach — Evaluates Attempt 1 (audio + edited transcript + measurements)
  // on 3 structure questions, 1 focus change, comfortable-pitch delivery, grammar/conversational rewrite,
  // and a natural sample answer based on the learner's own points.
  app.post('/api/real-speaking-coach', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in AI Studio Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const categoryLabel =
      typeof body.categoryLabel === 'string' ? body.categoryLabel.trim().slice(0, 60) : 'Real Speaking';
    const promptQuestion =
      typeof body.promptQuestion === 'string' ? body.promptQuestion.trim().slice(0, 400) : '';
    const promptOutline =
      typeof body.promptOutline === 'string' ? body.promptOutline.trim().slice(0, 240) : '';
    const transcript =
      typeof body.transcript === 'string' ? body.transcript.trim().slice(0, MAX_TEXT_CHARS) : '';
    const rawAudioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const normalizedMime = normalizeAudioMimeType(body.mimeType);

    if (!transcript && !rawAudioBase64) {
      res.status(400).json({
        error: 'Record your attempt or enter/edit your transcript before requesting coaching.',
      });
      return;
    }

    if (rawAudioBase64) {
      if (!normalizedMime) {
        res.status(400).json({
          error: 'Unsupported audio format. Please record again or edit your transcript.',
        });
        return;
      }
      if (!isValidBase64(rawAudioBase64)) {
        res.status(400).json({
          error: 'Audio recording is invalid or exceeds the maximum size limit.',
        });
        return;
      }
    }

    // Sanitize optional client audio measurements
    const rawMetrics =
      body.audioMetrics && typeof body.audioMetrics === 'object'
        ? (body.audioMetrics as Record<string, unknown>)
        : null;
    const durationSec =
      rawMetrics && typeof rawMetrics.durationSec === 'number' && Number.isFinite(rawMetrics.durationSec)
        ? Math.max(0, Math.min(300, Math.round(rawMetrics.durationSec)))
        : null;
    const wordCount =
      rawMetrics && typeof rawMetrics.wordCount === 'number' && Number.isFinite(rawMetrics.wordCount)
        ? Math.max(0, Math.min(2000, Math.round(rawMetrics.wordCount)))
        : null;
    const estimatedWpm =
      rawMetrics && typeof rawMetrics.estimatedWpm === 'number' && Number.isFinite(rawMetrics.estimatedWpm)
        ? Math.max(20, Math.min(320, Math.round(rawMetrics.estimatedWpm)))
        : null;
    const pauseCount =
      rawMetrics && typeof rawMetrics.pauseCount === 'number' && Number.isFinite(rawMetrics.pauseCount)
        ? Math.max(0, Math.min(100, Math.round(rawMetrics.pauseCount)))
        : null;
    const speakingRatio =
      rawMetrics && typeof rawMetrics.speakingRatio === 'number' && Number.isFinite(rawMetrics.speakingRatio)
        ? Math.max(0, Math.min(1, Number(rawMetrics.speakingRatio.toFixed(2))))
        : null;

    const metricsSummaryLines: string[] = [];
    if (rawAudioBase64) {
      metricsSummaryLines.push('Audio recording attached: YES (listen directly to the recording).');
    } else {
      metricsSummaryLines.push('Audio recording attached: NO (transcript/text only).');
    }
    if (durationSec !== null) metricsSummaryLines.push(`Measured recording length: ${durationSec}s.`);
    if (wordCount !== null && wordCount > 0) metricsSummaryLines.push(`Transcript word count: ${wordCount} words.`);
    if (estimatedWpm !== null) metricsSummaryLines.push(`Estimated speaking pace: ~${estimatedWpm} WPM.`);
    if (pauseCount !== null) {
      metricsSummaryLines.push(`Detected internal pauses (>=0.6s): ${pauseCount}.`);
    }
    if (speakingRatio !== null) {
      metricsSummaryLines.push(`Active speech ratio: ${Math.round(speakingRatio * 100)}% of clip.`);
    }

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (rawAudioBase64 && normalizedMime) {
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: rawAudioBase64.replace(/\s+/g, ''),
        },
      });
    }

    const promptLines = [
      `Category: ${categoryLabel}`,
      promptQuestion ? `Question: "${promptQuestion}"` : '',
      promptOutline ? `Expected outline: ${promptOutline}` : '',
      transcript
        ? `User-confirmed transcript (treat this as the exact wording to evaluate for structure, grammar, and rewrite):\n"${transcript}"`
        : 'No written transcript provided — transcribe/evaluate directly from the attached audio recording.',
      `Audio evidence & measurements:\n${metricsSummaryLines.join('\n')}`,
      `Evaluate Attempt 1 strictly according to these coaching rules:
1. Answer these three questions honestly with verdict ("yes" | "partial" | "no"), a crisp 1-2 sentence explanation, and an exact quotedPhrase from what the learner actually said when possible:
   - mainPointEarly: Did I state the main point early?
   - supportingDetailClear: Was my example or supporting detail clear?
   - strongEnding: Did I end with a result, takeaway, or next step?
2. oneFocusChange: Give ONE concrete, immediately actionable change to focus on for Attempt 2.
3. deliveryNote: Give pace, pauses, or clarity feedback ONLY when supported by the attached audio recording or audio measurements above. Never invent audio flaws if no audio/measurement supports them. Always use comfortable-pitch coaching (relaxed, steady, natural tone — never tell the learner to force an artificially deep pitch).
4. grammarNotes: Gently point out 1-3 real grammar or phrasing fixes based strictly on the learner's confirmed transcript (or say "Clean phrasing — no major grammar fixes needed." if accurate).
5. conversationalRewrite: Rewrite the learner's own answer in natural, conversational spoken English while preserving their exact meaning and facts (no stiff buzzwords).
6. naturalSampleAnswer: Write a short, natural unscripted sample answer (45-85 words) built specifically from the learner's own points and following the prompt's outline.`,
    ].filter(Boolean);

    parts.push({ text: promptLines.join('\n\n') });

    const checkItemSchema = {
      type: Type.OBJECT,
      properties: {
        verdict: {
          type: Type.STRING,
          description: 'Must be one of: yes, partial, no.',
        },
        explanation: {
          type: Type.STRING,
          description: 'Concise 1-2 sentence assessment grounded in what the learner said.',
        },
        quotedPhrase: {
          type: Type.STRING,
          description: 'Short exact quote from the learner’s speech when available, else empty string.',
        },
      },
      required: ['verdict', 'explanation', 'quotedPhrase'],
    };

    try {
      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction:
              'You are a practical, warm English Speaking Coach helping a QA engineer & product builder speak clearly in stand-ups, bug explanations, interviews, and customer demos without reading a script. Use comfortable-pitch vocal coaching. Never fabricate audio measurements or quotes. Respond strictly in JSON matching the schema.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                mainPointEarly: checkItemSchema,
                supportingDetailClear: checkItemSchema,
                strongEnding: checkItemSchema,
                oneFocusChange: {
                  type: Type.STRING,
                  description: 'Single highest-leverage change to focus on for Attempt 2.',
                },
                deliveryNote: {
                  type: Type.STRING,
                  description:
                    'Evidence-grounded pace, pause, or clarity feedback using comfortable-pitch coaching.',
                },
                grammarNotes: {
                  type: Type.STRING,
                  description: 'Brief, gentle grammar or phrasing fixes from the confirmed transcript.',
                },
                conversationalRewrite: {
                  type: Type.STRING,
                  description:
                    'Natural conversational rewrite preserving the learner’s exact meaning.',
                },
                naturalSampleAnswer: {
                  type: Type.STRING,
                  description:
                    'Short, natural sample spoken answer built from the learner’s own points following the outline.',
                },
              },
              required: [
                'mainPointEarly',
                'supportingDetailClear',
                'strongEnding',
                'oneFocusChange',
                'deliveryNote',
                'grammarNotes',
                'conversationalRewrite',
                'naturalSampleAnswer',
              ],
            },
          },
        })
      );

      const rawJson = response.text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'AI Coach returned an empty response. Your recording is safe — please retry.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const normCheck = (rawItem: unknown) => {
        const obj = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
        const rawVerdict = typeof obj.verdict === 'string' ? obj.verdict.trim().toLowerCase() : 'partial';
        const verdict =
          rawVerdict === 'yes' || rawVerdict === 'no' || rawVerdict === 'partial'
            ? rawVerdict
            : 'partial';
        const quoted = typeof obj.quotedPhrase === 'string' ? obj.quotedPhrase.trim() : '';
        return {
          verdict,
          explanation: String(obj.explanation || '').trim(),
          ...(quoted ? { quotedPhrase: quoted } : {}),
        };
      };

      res.json({
        feedback: {
          mainPointEarly: normCheck(parsed.mainPointEarly),
          supportingDetailClear: normCheck(parsed.supportingDetailClear),
          strongEnding: normCheck(parsed.strongEnding),
          oneFocusChange: String(parsed.oneFocusChange || '').trim(),
          deliveryNote: String(parsed.deliveryNote || '').trim(),
          grammarNotes: String(parsed.grammarNotes || '').trim(),
          conversationalRewrite: String(parsed.conversationalRewrite || '').trim(),
          naturalSampleAnswer: String(parsed.naturalSampleAnswer || '').trim(),
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[real-speaking-coach] Gemini API error:', err instanceof Error ? err.message : err);
      const mapped = extractSafeErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // POST /api/real-speaking-compare — Compares Attempt 1 vs Attempt 2 on the same prompt
  app.post('/api/real-speaking-compare', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in AI Studio Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const categoryLabel =
      typeof body.categoryLabel === 'string' ? body.categoryLabel.trim().slice(0, 60) : 'Real Speaking';
    const promptQuestion =
      typeof body.promptQuestion === 'string' ? body.promptQuestion.trim().slice(0, 400) : '';
    const promptOutline =
      typeof body.promptOutline === 'string' ? body.promptOutline.trim().slice(0, 240) : '';
    const attempt1Transcript =
      typeof body.attempt1Transcript === 'string'
        ? body.attempt1Transcript.trim().slice(0, MAX_TEXT_CHARS)
        : '';
    const attempt2Transcript =
      typeof body.attempt2Transcript === 'string'
        ? body.attempt2Transcript.trim().slice(0, MAX_TEXT_CHARS)
        : '';
    const attempt1FocusChange =
      typeof body.attempt1FocusChange === 'string'
        ? body.attempt1FocusChange.trim().slice(0, 400)
        : '';
    const attempt2AudioBase64 =
      typeof body.attempt2AudioBase64 === 'string' ? body.attempt2AudioBase64.trim() : '';
    const attempt2Mime = normalizeAudioMimeType(body.attempt2MimeType);

    if (!attempt2Transcript && !attempt2AudioBase64) {
      res.status(400).json({
        error: 'Record Attempt 2 or enter its transcript before comparing attempts.',
      });
      return;
    }

    if (attempt2AudioBase64) {
      if (!attempt2Mime || !isValidBase64(attempt2AudioBase64)) {
        res.status(400).json({
          error: 'Attempt 2 audio is invalid or unsupported. Please retry or use transcript text.',
        });
        return;
      }
    }

    const formatMetrics = (label: string, raw: unknown): string => {
      if (!raw || typeof raw !== 'object') return `${label}: no audio measurements.`;
      const m = raw as Record<string, unknown>;
      const pieces: string[] = [];
      if (typeof m.durationSec === 'number' && Number.isFinite(m.durationSec)) {
        pieces.push(`${Math.round(m.durationSec)}s`);
      }
      if (typeof m.estimatedWpm === 'number' && Number.isFinite(m.estimatedWpm)) {
        pieces.push(`~${Math.round(m.estimatedWpm)} WPM`);
      }
      if (typeof m.pauseCount === 'number' && Number.isFinite(m.pauseCount)) {
        pieces.push(`${Math.round(m.pauseCount)} pauses (>=0.6s)`);
      }
      if (typeof m.speakingRatio === 'number' && Number.isFinite(m.speakingRatio)) {
        pieces.push(`${Math.round(m.speakingRatio * 100)}% active speech`);
      }
      return pieces.length > 0 ? `${label}: ${pieces.join(', ')}.` : `${label}: audio recorded.`;
    };

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (attempt2AudioBase64 && attempt2Mime) {
      parts.push({
        inlineData: {
          mimeType: attempt2Mime,
          data: attempt2AudioBase64.replace(/\s+/g, ''),
        },
      });
    }

    const promptLines = [
      `Category: ${categoryLabel}`,
      promptQuestion ? `Prompt: "${promptQuestion}"` : '',
      promptOutline ? `Outline: ${promptOutline}` : '',
      attempt1FocusChange ? `Focus goal after Attempt 1: ${attempt1FocusChange}` : '',
      `Attempt 1 transcript:\n"${attempt1Transcript || '(No written transcript; evaluate relative to Attempt 1 focus goal)'}"`,
      `Attempt 2 transcript:\n"${attempt2Transcript || '(Use attached Attempt 2 audio directly)'}"`,
      formatMetrics('Attempt 1 measurements', body.attempt1Metrics),
      formatMetrics('Attempt 2 measurements', body.attempt2Metrics),
      attempt2AudioBase64
        ? 'Attempt 2 audio is attached for direct listening.'
        : 'Attempt 2 audio is not attached (compare based on transcripts and measurements only).',
      `Compare Attempt 1 and Attempt 2 strictly based on what the learner actually said:
1. concreteImprovement: Name ONE concrete improvement from Attempt 1 to Attempt 2, quoting or referencing actual words/structure from Attempt 2.
2. remainingPracticePoint: Name ONE remaining practice point to tighten next time.
3. deliveryComparison: Comment on pace, pauses, or clarity ONLY when supported by the attached audio or measurements above; use comfortable-pitch coaching.
4. coachingSummary: One crisp sentence (max 140 chars) summarizing the session takeaway for the weekly log.`,
    ].filter(Boolean);

    parts.push({ text: promptLines.join('\n\n') });

    try {
      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction:
              'You are a practical English Speaking Coach comparing two unscripted spoken attempts on the same real-world prompt. Tie every observation directly to what the speaker actually said. Never invent improvements or audio issues not supported by the transcript/audio. Use comfortable-pitch coaching. Respond strictly in JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                concreteImprovement: {
                  type: Type.STRING,
                  description: 'One concrete improvement from Attempt 1 to Attempt 2 tied to actual words.',
                },
                remainingPracticePoint: {
                  type: Type.STRING,
                  description: 'One remaining practice point to sharpen next time.',
                },
                deliveryComparison: {
                  type: Type.STRING,
                  description: 'Evidence-grounded pace, pause, clarity, or comfortable-pitch note.',
                },
                coachingSummary: {
                  type: Type.STRING,
                  description: 'One crisp sentence summarizing the session for the weekly progress log.',
                },
              },
              required: [
                'concreteImprovement',
                'remainingPracticePoint',
                'deliveryComparison',
                'coachingSummary',
              ],
            },
          },
        })
      );

      const rawJson = response.text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'AI Coach returned an empty comparison. Both recordings are safe — please retry.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      res.json({
        comparison: {
          concreteImprovement: String(parsed.concreteImprovement || '').trim(),
          remainingPracticePoint: String(parsed.remainingPracticePoint || '').trim(),
          deliveryComparison: String(parsed.deliveryComparison || '').trim(),
          coachingSummary: String(parsed.coachingSummary || '').trim(),
          createdAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[real-speaking-compare] Gemini API error:', err instanceof Error ? err.message : err);
      const mapped = extractSafeErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // POST /api/warmup-adapt — Generates an upgraded, personalized Hinglish 6-step warm-up + breathing rhythm
  // based on the learner's real speaking history, warm-up progress, and recent coaching focus points.
  app.post('/api/warmup-adapt', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server yet. Add GEMINI_API_KEY in AI Studio Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const currentLevelRaw = Number(body.currentLevel);
    const currentLevel = currentLevelRaw === 3 ? 3 : currentLevelRaw === 2 ? 2 : 1;
    const completedWarmupDays = Math.max(0, Math.min(365, Number(body.completedWarmupDays) || 0));
    const realSessionsCount = Math.max(0, Math.min(500, Number(body.realSessionsCount) || 0));
    const currentStreak = Math.max(0, Math.min(365, Number(body.currentStreak) || 0));

    const recentFocusPoints = Array.isArray(body.recentFocusPoints)
      ? body.recentFocusPoints
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 5)
          .map((x) => x.trim().slice(0, 220))
      : [];

    const previousTitles = Array.isArray(body.previousTitles)
      ? body.previousTitles
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 8)
          .map((x) => x.trim().slice(0, 100))
      : [];

    const promptLines = [
      `Create a fresh, upgraded 6-step vocal warm-up routine + diaphragmatic breathing rhythm tailored to this learner's current progress so their warm-up evolves as they improve.`,
      `Learner progress: Current Level ${currentLevel}/3 | Completed warm-up days: ${completedWarmupDays} | Completed Real Speaking sessions: ${realSessionsCount} | Current streak: ${currentStreak} days.`,
      recentFocusPoints.length > 0
        ? `Recent AI speaking coach areas to target in today's warm-up:\n- ${recentFocusPoints.join('\n- ')}`
        : 'No speaking feedback logged yet — focus on calm belly breathing, throat relaxation, steady pacing, natural comfortable-pitch resonance, and crisp English articulation.',
      previousTitles.length > 0
        ? `Avoid repeating these exact previous drill titles (give fresh upgraded variations):\n- ${previousTitles.join('\n- ')}`
        : '',
      `LANGUAGE & COACHING RULES:
- Write ALL titles, benefits, instructions, cues, levelName, focusReason, and breathing.hinglishTip in clear, natural, everyday Hinglish (Hindi written in English letters, e.g. "Pet se gehri saans lo, kandhe dheele rakho") so any Indian learner immediately understands how to do each physical exercise.
- Keep technical terms simple (e.g. breathing, pitch, lip trill, humming, pause, clarity).
- Use comfortable-pitch coaching ONLY (never advise forcing an unnaturally deep voice or straining the throat).
- Return EXACTLY 6 progressive drills with stepNumber 1..6:
  1. id="breathing" (diaphragmatic breathing drill matching the breathing pattern)
  2. id="lip-trills" (throat relaxation / lip trill / pitch glide drill)
  3. id="humming" (natural resonance / forward tone drill)
  4. id="sss-sustain" (breath stamina / pacing / zero-filler pause control drill)
  5. id="jaw-lip" (jaw/tongue/vowel opening clarity drill)
  6. id="articulation" (crisp consonant & real-work speaking clarity drill — MUST include practiceLines with 3 fresh, natural English sentences related to QA stand-ups, bug explanations, interviews, or product demos for loud shadowing!).`,
    ].filter(Boolean);

    try {
      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: promptLines.join('\n\n'),
          config: {
            systemInstruction:
              'You are a friendly, practical Vocal Trainer and English Communication Coach writing warm-up instructions in crystal-clear Hinglish (Hindi in Roman/English script). Every drill must be physically safe, easy to follow immediately, and adapted to the learner’s growing skill level. Respond strictly in JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                levelName: {
                  type: Type.STRING,
                  description: 'Short Hinglish stage title, e.g. "Level 2 · Clear & Steady Flow".',
                },
                focusReason: {
                  type: Type.STRING,
                  description:
                    'One Hinglish sentence explaining why today’s upgraded warm-up fits their current progress.',
                },
                breathing: {
                  type: Type.OBJECT,
                  properties: {
                    inhaleSec: { type: Type.INTEGER, description: 'Inhale seconds (3 to 6).' },
                    holdSec: { type: Type.INTEGER, description: 'Hold seconds (1 to 4).' },
                    exhaleSec: { type: Type.INTEGER, description: 'Exhale seconds (5 to 9).' },
                    label: {
                      type: Type.STRING,
                      description: 'Short label like "4-2-7 Calm Control Breathing".',
                    },
                    hinglishTip: {
                      type: Type.STRING,
                      description: 'Short clear Hinglish instruction on how to do this breathing.',
                    },
                  },
                  required: ['inhaleSec', 'holdSec', 'exhaleSec', 'label', 'hinglishTip'],
                },
                drills: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      stepNumber: { type: Type.INTEGER },
                      shortTitle: { type: Type.STRING, description: 'Max 2-3 words label.' },
                      title: { type: Type.STRING, description: 'Clear Hinglish drill title.' },
                      benefit: {
                        type: Type.STRING,
                        description: 'Short Hinglish benefit (kya fayda hoga).',
                      },
                      instruction: {
                        type: Type.STRING,
                        description: 'Simple 1-2 sentence Hinglish how-to.',
                      },
                      cue: {
                        type: Type.STRING,
                        description: 'One practical Hinglish tip/mistake to avoid.',
                      },
                      practiceLines: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                        description:
                          'For step 6 (articulation), 3 crisp English sentences to shadow aloud; empty array for steps 1-5.',
                      },
                    },
                    required: ['id', 'stepNumber', 'shortTitle', 'title', 'benefit', 'instruction', 'cue'],
                  },
                },
              },
              required: ['levelName', 'focusReason', 'breathing', 'drills'],
            },
          },
        })
      );

      const rawJson = response.text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Could not generate a new warm-up right now. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        levelName?: string;
        focusReason?: string;
        breathing?: Record<string, unknown>;
        drills?: Array<Record<string, unknown>>;
      };

      const rawDrills = Array.isArray(parsed.drills) ? parsed.drills.slice(0, 6) : [];
      if (rawDrills.length < 3) {
        res.status(502).json({ error: 'Generated warm-up was incomplete. Please try again.' });
        return;
      }

      const canonicalIds = ['breathing', 'lip-trills', 'humming', 'sss-sustain', 'jaw-lip', 'articulation'];
      const drills = rawDrills.map((d, idx) => {
        const lines = Array.isArray(d.practiceLines)
          ? d.practiceLines
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
              .slice(0, 4)
              .map((s) => s.trim().slice(0, 220))
          : [];
        return {
          id: canonicalIds[idx] ?? `drill-${idx + 1}`,
          stepNumber: idx + 1,
          shortTitle: String(d.shortTitle || `Step ${idx + 1}`).trim().slice(0, 28),
          title: String(d.title || `Step ${idx + 1}`).trim().slice(0, 110),
          benefit: String(d.benefit || '').trim().slice(0, 140),
          instruction: String(d.instruction || '').trim().slice(0, 360),
          cue: String(d.cue || '').trim().slice(0, 220),
          ...(lines.length > 0 ? { practiceLines: lines } : {}),
        };
      });

      const rawB = parsed.breathing ?? {};
      const clampNum = (v: unknown, fallback: number, min: number, max: number) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
      };

      const inhaleSec = clampNum(rawB.inhaleSec, 4, 3, 6);
      const holdSec = clampNum(rawB.holdSec, 2, 1, 4);
      const exhaleSec = clampNum(rawB.exhaleSec, 6, 5, 9);

      res.json({
        plan: {
          level: currentLevel,
          levelName: String(parsed.levelName || `Level ${currentLevel} · Custom Warm-up`).trim().slice(0, 80),
          focusReason: String(parsed.focusReason || '').trim().slice(0, 240),
          breathing: {
            inhaleSec,
            holdSec,
            exhaleSec,
            label: String(rawB.label || `${inhaleSec}-${holdSec}-${exhaleSec} Belly Breathing`).trim().slice(0, 80),
            hinglishTip: String(rawB.hinglishTip || '').trim().slice(0, 240),
          },
          drills,
          generatedAt: new Date().toISOString(),
          source: 'ai',
        },
      });
    } catch (err) {
      console.error('[warmup-adapt] Gemini API error:', err instanceof Error ? err.message : err);
      const mapped = extractSafeErrorMessage(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Daymark server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
