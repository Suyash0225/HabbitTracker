import { RealSpeakingAudioMetrics, RealSpeakingCategoryId } from '../types';
import { countTranscriptWords } from './webSpeech';

export interface RealSpeakingPrompt {
  id: string;
  category: RealSpeakingCategoryId;
  question: string;
  outline: string;
}

export interface RealSpeakingCategory {
  id: RealSpeakingCategoryId;
  label: string;
  shortLabel: string;
  prompts: RealSpeakingPrompt[];
}

export const REAL_SPEAKING_CATEGORIES: RealSpeakingCategory[] = [
  {
    id: 'qa-standup',
    label: 'QA Stand-up',
    shortLabel: 'QA Stand-up',
    prompts: [
      {
        id: 'qa-standup-1',
        category: 'qa-standup',
        question: 'What did you test yesterday, what will you test today, and what is blocking you?',
        outline: 'Completed work → Today’s plan → Blocker or help needed.',
      },
      {
        id: 'qa-standup-2',
        category: 'qa-standup',
        question: 'Give a 45-second release readiness update when two high-priority test cases are still running.',
        outline: 'Current pass status → What is still pending → Risk and ETA.',
      },
      {
        id: 'qa-standup-3',
        category: 'qa-standup',
        question: 'Update the team on a flaky Playwright regression test you investigated yesterday.',
        outline: 'Root cause found → Fix or workaround today → What you need from dev.',
      },
      {
        id: 'qa-standup-4',
        category: 'qa-standup',
        question: 'Share your daily QA update when a staging environment outage slowed down yesterday’s testing.',
        outline: 'What still got verified → Today’s priority tests → Exact blocker to unblock you.',
      },
    ],
  },
  {
    id: 'bug-explanation',
    label: 'Bug Explanation',
    shortLabel: 'Bug Explain',
    prompts: [
      {
        id: 'bug-explanation-1',
        category: 'bug-explanation',
        question:
          'Explain a Salesforce CTI issue where the agent is on a connected call but the Live Calls board stays empty.',
        outline: 'What happened → Expected behavior → Impact → Next step.',
      },
      {
        id: 'bug-explanation-2',
        category: 'bug-explanation',
        question:
          'Explain a bug where an order payment succeeds in the gateway but the customer dashboard still shows Pending.',
        outline: 'What happened → Expected behavior → Impact → Next step.',
      },
      {
        id: 'bug-explanation-3',
        category: 'bug-explanation',
        question:
          'Walk a developer through an intermittent login timeout that only happens on mobile Safari after session expiry.',
        outline: 'What happened → Expected behavior → Impact → Next step.',
      },
      {
        id: 'bug-explanation-4',
        category: 'bug-explanation',
        question:
          'Explain why a duplicate webhook event created two invoices for the same customer pickup order.',
        outline: 'What happened → Expected behavior → Impact → Next step.',
      },
    ],
  },
  {
    id: 'interview',
    label: 'Interview',
    shortLabel: 'Interview',
    prompts: [
      {
        id: 'interview-1',
        category: 'interview',
        question:
          'Tell me how you restarted your QA career after a break and what you’ve built with Playwright.',
        outline: 'Brief context → One concrete example → What you learned or delivered.',
      },
      {
        id: 'interview-2',
        category: 'interview',
        question:
          'Describe a critical bug you caught right before production and how you communicated it to the team.',
        outline: 'Brief context → One concrete example → What you learned or delivered.',
      },
      {
        id: 'interview-3',
        category: 'interview',
        question:
          'How do you decide which test cases to automate in Playwright versus keep manual?',
        outline: 'Brief context → One concrete example → What you learned or delivered.',
      },
      {
        id: 'interview-4',
        category: 'interview',
        question:
          'Tell me about a time you disagreed with a developer on bug severity and how you resolved it.',
        outline: 'Brief context → One concrete example → What you learned or delivered.',
      },
    ],
  },
  {
    id: 'kwik-klin-demo',
    label: 'Kwik Klin Demo',
    shortLabel: 'Kwik Klin',
    prompts: [
      {
        id: 'kwik-klin-demo-1',
        category: 'kwik-klin-demo',
        question:
          'Explain to a laundry shop owner how Kwik Klin helps manage pickups, billing, and customer updates.',
        outline: 'Shop owner’s problem → How Kwik Klin helps → One practical example.',
      },
      {
        id: 'kwik-klin-demo-2',
        category: 'kwik-klin-demo',
        question:
          'A laundry shop owner says “We already track orders in a notebook.” Explain why switching to Kwik Klin saves time.',
        outline: 'Shop owner’s problem → How Kwik Klin helps → One practical example.',
      },
      {
        id: 'kwik-klin-demo-3',
        category: 'kwik-klin-demo',
        question:
          'Show a laundry shop owner how automated ready-for-delivery updates reduce customer phone calls and late pickups.',
        outline: 'Shop owner’s problem → How Kwik Klin helps → One practical example.',
      },
      {
        id: 'kwik-klin-demo-4',
        category: 'kwik-klin-demo',
        question:
          'Explain how Kwik Klin prevents mixed-up garments and missed billing during busy weekend rushes.',
        outline: 'Shop owner’s problem → How Kwik Klin helps → One practical example.',
      },
    ],
  },
];

export function getRealSpeakingCategory(categoryId: RealSpeakingCategoryId): RealSpeakingCategory {
  return (
    REAL_SPEAKING_CATEGORIES.find((c) => c.id === categoryId) ?? REAL_SPEAKING_CATEGORIES[0]
  );
}

export function getRealSpeakingPrompt(
  categoryId: RealSpeakingCategoryId,
  offset = 0
): RealSpeakingPrompt {
  const category = getRealSpeakingCategory(categoryId);
  const safeIdx = ((offset % category.prompts.length) + category.prompts.length) % category.prompts.length;
  return category.prompts[safeIdx];
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Safely computes evidence-based audio metrics (duration, WPM, pause count, speaking ratio)
 * from a recorded Blob + transcript. Never throws; falls back gracefully on unsupported codecs.
 */
export async function measureRecordedAudioMetrics(
  blob: Blob | null,
  fallbackDurationSec: number,
  transcriptText: string
): Promise<RealSpeakingAudioMetrics> {
  const safeDuration = Math.max(1, Math.round(fallbackDurationSec));
  const wordCount = countTranscriptWords(transcriptText);
  let measuredDuration = safeDuration;
  let pauseCount: number | null = null;
  let speakingRatio: number | null = null;

  if (blob && blob.size > 0) {
    const AudioCtxCtor = getAudioContextConstructor();
    if (AudioCtxCtor) {
      let ctx: AudioContext | null = null;
      try {
        ctx = new AudioCtxCtor();
        const arrayBuf = await blob.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
        if (Number.isFinite(audioBuffer.duration) && audioBuffer.duration >= 0.5) {
          measuredDuration = Math.max(1, Math.round(audioBuffer.duration));
        }

        const channelData = audioBuffer.getChannelData(0);
        const sampleRate = audioBuffer.sampleRate || 16000;
        const frameSize = Math.max(256, Math.floor(sampleRate * 0.05)); // 50ms frames
        const frameRms: number[] = [];
        let maxRms = 0;

        for (let offset = 0; offset + frameSize <= channelData.length; offset += frameSize) {
          let sumSq = 0;
          for (let i = 0; i < frameSize; i++) {
            const sample = channelData[offset + i];
            sumSq += sample * sample;
          }
          const rms = Math.sqrt(sumSq / frameSize);
          frameRms.push(rms);
          if (rms > maxRms) maxRms = rms;
        }

        if (frameRms.length >= 10 && maxRms > 0.008) {
          const speechThreshold = Math.max(0.01, maxRms * 0.14);
          let speechFrames = 0;
          let silentRunFrames = 0;
          let detectedPauses = 0;
          let hasStartedSpeaking = false;

          for (const rms of frameRms) {
            if (rms >= speechThreshold) {
              if (hasStartedSpeaking && silentRunFrames >= 12) {
                // >= 600ms internal pause between speech bursts
                detectedPauses += 1;
              }
              hasStartedSpeaking = true;
              silentRunFrames = 0;
              speechFrames += 1;
            } else if (hasStartedSpeaking) {
              silentRunFrames += 1;
            }
          }

          pauseCount = detectedPauses;
          speakingRatio = Number((speechFrames / frameRms.length).toFixed(2));
        }
      } catch {
        // Ignore decode failures on unsupported WebView containers
      } finally {
        if (ctx && ctx.state !== 'closed') {
          void ctx.close().catch(() => {});
        }
      }
    }
  }

  const estimatedWpm =
    measuredDuration >= 5 && wordCount >= 6
      ? Math.round((wordCount / measuredDuration) * 60)
      : null;

  return {
    durationSec: measuredDuration,
    wordCount,
    estimatedWpm,
    pauseCount,
    speakingRatio,
    hasAudio: Boolean(blob && blob.size > 0),
  };
}
