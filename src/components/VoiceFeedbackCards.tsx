import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  MessageSquareText,
  Sparkles,
  Square,
  Volume2,
  Wind,
} from 'lucide-react';
import { VoiceCoachFeedback } from '../types';
import { parseStructuredCoachReport } from '../utils/voiceMastery';

interface VoiceFeedbackCardsProps {
  feedback: VoiceCoachFeedback;
}

function renderInlineFormatting(text: string, keyPrefix: string): React.ReactNode {
  // Support **bold** and *italic* safely via React elements (never raw HTML)
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong
          key={`${keyPrefix}-${idx}`}
          className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]"
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em
          key={`${keyPrefix}-${idx}`}
          className="italic font-medium text-[#1E5B45] dark:text-[#4CA683]"
        >
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={`${keyPrefix}-${idx}`}>{part}</React.Fragment>;
  });
}

function renderParagraphs(text: string, keyPrefix: string): React.ReactNode {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
      {lines.map((line, i) => {
        const isBullet = /^[-*•]\s+/.test(line);
        const clean = isBullet ? line.replace(/^[-*•]\s+/, '') : line;
        if (isBullet) {
          return (
            <div key={`${keyPrefix}-${i}`} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-2 w-1.5 h-1.5 rounded-full bg-[#1E5B45] dark:bg-[#4CA683] shrink-0"
              />
              <p className="flex-1 min-w-0 break-words">
                {renderInlineFormatting(clean, `${keyPrefix}-b-${i}`)}
              </p>
            </div>
          );
        }
        return (
          <p key={`${keyPrefix}-${i}`} className="break-words">
            {renderInlineFormatting(clean, `${keyPrefix}-p-${i}`)}
          </p>
        );
      })}
    </div>
  );
}

export const VoiceFeedbackCards: React.FC<VoiceFeedbackCardsProps> = ({ feedback }) => {
  const report = useMemo(
    () => parseStructuredCoachReport(feedback.rawFeedback),
    [feedback.rawFeedback]
  );

  const [isSpeakingDrill, setIsSpeakingDrill] = useState(false);

  const stopDrillSpeech = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setIsSpeakingDrill(false);
  };

  useEffect(() => {
    return () => stopDrillSpeech();
  }, []);

  const handleSpeakDrill = (textToSpeak: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isSpeakingDrill) {
      stopDrillSpeech();
      return;
    }
    const cleanSpeech = textToSpeak.replace(/[*_`]/g, '').trim();
    if (!cleanSpeech) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanSpeech);
    utterance.rate = 0.85;
    utterance.pitch = 0.8;
    utterance.lang = 'en-US';

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find(
        (v) =>
          v.lang.toLowerCase().startsWith('en') &&
          /david|daniel|mark|alex|google uk english male|male/i.test(v.name)
      ) ?? voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onend = () => setIsSpeakingDrill(false);
    utterance.onerror = () => setIsSpeakingDrill(false);
    setIsSpeakingDrill(true);
    window.speechSynthesis.speak(utterance);
  };

  if (!report.isStructured && report.fallbackBody) {
    return (
      <div className="pt-2 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Coach Report ({feedback.mode === 'audio' ? 'Voice' : 'Text'})</span>
          </span>
        </div>
        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4">
          {renderParagraphs(report.fallbackBody, 'fallback')}
        </article>
      </div>
    );
  }

  return (
    <div aria-label="Structured AI Coach Feedback" className="pt-3 space-y-3">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[#1E5B45] dark:text-[#4CA683] inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>AI Coach Report</span>
        </span>
        <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-[#F2EFE9] dark:bg-[#252320] text-[#6B655E] dark:text-[#A39D93]">
          {feedback.mode === 'audio' ? 'Voice Analysis' : 'Text Analysis'}
        </span>
      </div>

      {/* Multi-Card Layout: 3 Distinct Scannable Coaching Cards */}
      <div className="space-y-3">
        {/* CARD 1: PHYSICAL DELIVERY TIP */}
        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] border-l-4 border-l-[#B45309] dark:border-l-[#F59E0B] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-[#B45309]/12 dark:bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B] flex items-center justify-center shrink-0">
                <Wind className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-tight">
                  Physical Delivery Tip
                </h4>
                <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                  Voice Clarity, Pacing &amp; Chest Resonance
                </p>
              </div>
            </div>
          </div>

          {report.delivery.summary && (
            <div className="text-sm leading-relaxed text-[#3F3A34] dark:text-[#D5CFC6]">
              {renderParagraphs(report.delivery.summary, 'del-sum')}
            </div>
          )}

          {report.delivery.physicalTip && (
            <div className="rounded-xl border border-[#B45309]/25 dark:border-[#F59E0B]/30 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#B45309] dark:text-[#F59E0B]">
                Actionable Cue
              </p>
              <div className="text-sm font-medium leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                {renderParagraphs(report.delivery.physicalTip, 'del-tip')}
              </div>
            </div>
          )}
        </article>

        {/* CARD 2: GRAMMAR CORRECTION */}
        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] border-l-4 border-l-[#1E5B45] dark:border-l-[#4CA683] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[#1E5B45]/12 dark:bg-[#4CA683]/20 text-[#1E5B45] dark:text-[#4CA683] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-tight">
                Grammar Correction
              </h4>
              <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                Natural &amp; Corporate Professional Upgrades
              </p>
            </div>
          </div>

          {report.grammar.correctionNote && (
            <div>{renderParagraphs(report.grammar.correctionNote, 'gram-note')}</div>
          )}

          {(report.grammar.naturalClear || report.grammar.corporateReady) && (
            <div className="grid grid-cols-1 gap-2.5">
              {report.grammar.naturalClear && (
                <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#6B655E] dark:text-[#A39D93]">
                    <MessageSquareText className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683]" />
                    Natural &amp; Clear
                  </span>
                  <p className="text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                    {renderInlineFormatting(report.grammar.naturalClear, 'gram-nat')}
                  </p>
                </div>
              )}

              {report.grammar.corporateReady && (
                <div className="rounded-xl border border-[#1E5B45]/25 dark:border-[#4CA683]/35 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3 space-y-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
                    <Briefcase className="w-3.5 h-3.5" />
                    Corporate / Interview Ready
                  </span>
                  <p className="text-sm font-medium leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                    {renderInlineFormatting(report.grammar.corporateReady, 'gram-corp')}
                  </p>
                </div>
              )}
            </div>
          )}
        </article>

        {/* CARD 3: SHADOWING DRILL */}
        <article className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] border-l-4 border-l-[#0F766E] dark:border-l-[#2DD4BF] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-[#0F766E]/12 dark:bg-[#2DD4BF]/20 text-[#0F766E] dark:text-[#2DD4BF] flex items-center justify-center shrink-0">
                <Volume2 className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC] leading-tight">
                  Shadowing Drill
                </h4>
                <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                  Today&apos;s 2-Minute Deep Chest Voice Practice
                </p>
              </div>
            </div>

            {report.drill.practiceText && (
              <button
                type="button"
                onClick={() => handleSpeakDrill(report.drill.practiceText!)}
                className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSpeakingDrill
                    ? 'border-[#B45309] dark:border-[#F59E0B] bg-[#B45309]/10 dark:bg-[#F59E0B]/15 text-[#B45309] dark:text-[#F59E0B]'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                }`}
              >
                {isSpeakingDrill ? (
                  <>
                    <Square className="w-3 h-3 fill-current shrink-0" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Listen Slow (0.85×)</span>
                  </>
                )}
              </button>
            )}
          </div>

          {report.drill.instruction && (
            <div>{renderParagraphs(report.drill.instruction, 'drill-inst')}</div>
          )}

          {report.drill.practiceText && (
            <div className="rounded-xl border border-[#0F766E]/25 dark:border-[#2DD4BF]/30 bg-[#FFFFFF] dark:bg-[#1C1B19] p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0F766E] dark:text-[#2DD4BF] mb-1.5">
                Read Aloud Slowly
              </p>
              <div className="text-sm sm:text-[15px] font-medium leading-relaxed text-[#1C1917] dark:text-[#F4F1EC]">
                {renderParagraphs(report.drill.practiceText, 'drill-text')}
              </div>
            </div>
          )}
        </article>
      </div>
    </div>
  );
};
