import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  MessageSquareText,
  Quote,
  Sparkles,
  Square,
  Target,
  TrendingUp,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  RealSpeakingAttemptFeedback,
  RealSpeakingAudioMetrics,
  RealSpeakingCheckItem,
  RealSpeakingComparison,
} from '../types';
import { speakWithCoachVoice, stopCoachSpeech } from '../utils/webSpeech';

interface RealSpeakingFeedbackPanelProps {
  feedback: RealSpeakingAttemptFeedback;
  attempt1Metrics?: RealSpeakingAudioMetrics | null;
  comparison?: RealSpeakingComparison | null;
  onFocusTranscriptEdit?: () => void;
}

const VERDICT_META: Record<
  RealSpeakingCheckItem['verdict'],
  { label: string; icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  yes: {
    label: 'Clear',
    icon: CheckCircle2,
    tone: 'text-[#1E5B45] dark:text-[#4CA683]',
  },
  partial: {
    label: 'Partly',
    icon: CircleAlert,
    tone: 'text-[#B45309] dark:text-[#F59E0B]',
  },
  no: {
    label: 'Missing',
    icon: XCircle,
    tone: 'text-[#B91C1C] dark:text-[#F87171]',
  },
};

export const RealSpeakingFeedbackPanel: React.FC<RealSpeakingFeedbackPanelProps> = ({
  feedback,
  attempt1Metrics,
  comparison,
  onFocusTranscriptEdit,
}) => {
  const [speakingSample, setSpeakingSample] = useState(false);

  useEffect(() => {
    return () => {
      stopCoachSpeech();
    };
  }, []);

  const handleToggleSampleSpeech = () => {
    if (speakingSample) {
      stopCoachSpeech();
      setSpeakingSample(false);
      return;
    }
    if (!feedback.naturalSampleAnswer.trim()) return;
    speakWithCoachVoice(feedback.naturalSampleAnswer, {
      rate: 0.92,
      pitch: 0.95,
      lang: 'en-US',
      onStart: () => setSpeakingSample(true),
      onEnd: () => setSpeakingSample(false),
      onFallback: () => setSpeakingSample(false),
    });
  };

  const structureChecks: Array<{ title: string; item: RealSpeakingCheckItem }> = [
    { title: 'Did I state the main point early?', item: feedback.mainPointEarly },
    { title: 'Was my example or supporting detail clear?', item: feedback.supportingDetailClear },
    { title: 'Did I end with a result, takeaway, or next step?', item: feedback.strongEnding },
  ];

  const metricChips: string[] = [];
  if (attempt1Metrics) {
    if (attempt1Metrics.durationSec > 0) metricChips.push(`${attempt1Metrics.durationSec}s`);
    if (attempt1Metrics.estimatedWpm) metricChips.push(`~${attempt1Metrics.estimatedWpm} WPM`);
    if (attempt1Metrics.pauseCount !== null) {
      metricChips.push(
        `${attempt1Metrics.pauseCount} ${attempt1Metrics.pauseCount === 1 ? 'pause' : 'pauses'}`
      );
    }
  }

  return (
    <div aria-label="Real Speaking Coach Feedback" className="space-y-4">
      {/* Attempt 1 vs Attempt 2 Comparison Highlight (shown right at top once Attempt 2 is compared) */}
      {comparison && (
        <article
          data-testid="real-speaking-comparison"
          className="rounded-2xl border border-[#1E5B45]/35 dark:border-[#4CA683]/40 bg-[#1E5B45]/6 dark:bg-[#4CA683]/10 p-4 space-y-3"
        >
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
            <h3 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
              Attempt 1 → Attempt 2 Comparison
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[#1E5B45]/25 dark:border-[#4CA683]/30 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                Concrete Improvement
              </p>
              <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                {comparison.concreteImprovement}
              </p>
            </div>

            <div className="rounded-xl border border-[#B45309]/25 dark:border-[#F59E0B]/30 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#B45309] dark:text-[#F59E0B]">
                Remaining Practice Point
              </p>
              <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                {comparison.remainingPracticePoint}
              </p>
            </div>
          </div>

          {comparison.deliveryComparison && (
            <p className="text-xs leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6] border-t border-[#1E5B45]/15 dark:border-[#4CA683]/20 pt-2.5">
              <strong className="text-[#1C1917] dark:text-[#F4F1EC]">Delivery note:</strong>{' '}
              {comparison.deliveryComparison}
            </p>
          )}
        </article>
      )}

      {/* Attempt 1 Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Attempt 1 Coaching</span>
        </span>
        {metricChips.length > 0 && (
          <span className="font-mono tabular-nums text-[11px] text-[#6B655E] dark:text-[#A39D93]">
            {metricChips.join(' · ')}
          </span>
        )}
      </div>

      {/* 3 Core Clarity Questions */}
      <div className="space-y-2.5">
        {structureChecks.map(({ title, item }) => {
          const meta = VERDICT_META[item.verdict] ?? VERDICT_META.partial;
          const Icon = meta.icon;
          return (
            <article
              key={title}
              className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-xs sm:text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                  {title}
                </h4>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap shrink-0 ${meta.tone}`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{meta.label}</span>
                </span>
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
                {item.explanation}
              </p>
              {item.quotedPhrase && (
                <p className="text-xs italic text-[#6B655E] dark:text-[#A39D93] inline-flex items-start gap-1.5 pt-0.5">
                  <Quote className="w-3 h-3 mt-0.5 shrink-0 text-[#1E5B45] dark:text-[#4CA683]" />
                  <span>&ldquo;{item.quotedPhrase}&rdquo;</span>
                </p>
              )}
            </article>
          );
        })}
      </div>

      {/* One Change to Focus On + Comfortable-Pitch Delivery Note */}
      <div className="rounded-xl border border-[#B45309]/30 dark:border-[#F59E0B]/35 bg-[#B45309]/6 dark:bg-[#F59E0B]/10 p-3.5 space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#B45309] dark:text-[#F59E0B]">
          <Target className="w-3.5 h-3.5 shrink-0" />
          <span>One Change to Focus On</span>
        </div>
        <p className="text-sm font-medium leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
          {feedback.oneFocusChange}
        </p>
        {feedback.deliveryNote && (
          <p className="text-xs leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6] border-t border-[#B45309]/15 dark:border-[#F59E0B]/20 pt-2">
            <strong className="text-[#1C1917] dark:text-[#F4F1EC]">Voice &amp; Pacing:</strong>{' '}
            {feedback.deliveryNote}
          </p>
        )}
      </div>

      {/* Grammar & Conversational Rewrite */}
      <article className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
            <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
            <span>Grammar &amp; Conversational Rewrite</span>
          </span>
          {onFocusTranscriptEdit && (
            <button
              type="button"
              onClick={onFocusTranscriptEdit}
              className="text-[11px] font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:underline whitespace-nowrap cursor-pointer"
            >
              Fix transcript &amp; re-run ↑
            </button>
          )}
        </div>

        {feedback.grammarNotes && (
          <p className="text-xs sm:text-sm leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
            {feedback.grammarNotes}
          </p>
        )}

        {feedback.conversationalRewrite && (
          <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6B655E] dark:text-[#A39D93]">
              Your Answer, More Natural
            </p>
            <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
              {feedback.conversationalRewrite}
            </p>
          </div>
        )}
      </article>

      {/* Natural Sample Answer Based on Your Own Points (only shown after Attempt 1) */}
      {feedback.naturalSampleAnswer && (
        <article className="rounded-xl border border-[#0F766E]/25 dark:border-[#2DD4BF]/30 bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-[#0F766E] dark:text-[#2DD4BF] inline-flex items-center gap-1.5">
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                <span>Natural Sample Answer (Using Your Points)</span>
              </p>
              <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                Use as inspiration for Attempt 2 — speak in your own words, don&apos;t memorize.
              </p>
            </div>

            <button
              type="button"
              onClick={handleToggleSampleSpeech}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                speakingSample
                  ? 'border-[#B45309] dark:border-[#F59E0B] bg-[#B45309]/10 dark:bg-[#F59E0B]/15 text-[#B45309] dark:text-[#F59E0B]'
                  : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
              }`}
            >
              {speakingSample ? (
                <>
                  <Square className="w-3 h-3 fill-current shrink-0" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Listen</span>
                </>
              )}
            </button>
          </div>

          <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3">
            {feedback.naturalSampleAnswer}
          </p>
        </article>
      )}
    </div>
  );
};
