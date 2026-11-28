import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import { GoogleGenAI, Type } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = 'gemini-2.5-flash';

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
            temperature: 0.65,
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

  // POST /api/voice-script — Generates 1 high-impact interview sentence with [PAUSE] & [STRESS/DEEP TONE] markers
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
    const avoidRaw = Array.isArray(body.avoidSentences) ? body.avoidSentences : [];
    const avoidSentences = avoidRaw
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 5)
      .map((item) => item.trim().slice(0, 280));

    const userPromptParts = [
      'Generate ONE high-impact senior-level job interview sentence (18 to 32 words) for daily vocal resonance and English speaking mastery.',
      'Mark 2 to 3 natural breathing pauses using the exact token [PAUSE].',
      'Mark 2 to 4 authoritative key words or short 2-word phrases using the exact format [STRESS/DEEP TONE: word] so the speaker knows where to drop into a deeper chest voice.',
      'Provide spokenText as the exact same sentence without any bracket markers, using clean punctuation so text-to-speech reads it smoothly.',
      'Provide contextLabel (2-4 words, e.g., "Executive Ownership", "Technical Leadership", "Stakeholder Alignment").',
      'Provide deliveryTip (1 short actionable cue, max 140 characters, on diaphragm support, pause timing, or downward pitch inflection).',
    ];
    if (dateKey) {
      userPromptParts.push(`Practice date seed: ${dateKey}.`);
    }
    if (avoidSentences.length > 0) {
      userPromptParts.push(`Do NOT repeat these previous sentences:\n- ${avoidSentences.join('\n- ')}`);
    }

    try {
      const response = await withTransientRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents: userPromptParts.join('\n'),
          config: {
            systemInstruction:
              'You are an expert executive vocal trainer and English interview communication coach. Respond strictly in JSON matching the requested schema.',
            temperature: 0.9,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                markedSentence: {
                  type: Type.STRING,
                  description:
                    'One high-impact interview sentence with [PAUSE] and [STRESS/DEEP TONE: phrase] markers.',
                },
                spokenText: {
                  type: Type.STRING,
                  description:
                    'The clean plain-English version of the same sentence with no square brackets.',
                },
                contextLabel: {
                  type: Type.STRING,
                  description: 'Short 2-4 word interview theme label.',
                },
                deliveryTip: {
                  type: Type.STRING,
                  description: 'One concise vocal pacing/depth tip for this sentence.',
                },
              },
              required: ['markedSentence', 'spokenText', 'contextLabel', 'deliveryTip'],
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
      };

      if (!parsed.markedSentence || !parsed.spokenText) {
        res.status(502).json({ error: 'Generated script was incomplete. Please try again.' });
        return;
      }

      res.json({
        script: {
          markedSentence: String(parsed.markedSentence).trim(),
          spokenText: String(parsed.spokenText).trim(),
          contextLabel: String(parsed.contextLabel || 'Interview Authority').trim(),
          deliveryTip: String(
            parsed.deliveryTip || 'Pause a full beat at each [PAUSE] and drop your pitch on the final word.'
          ).trim(),
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error('[voice-script] Gemini API error:', err instanceof Error ? err.message : err);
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
