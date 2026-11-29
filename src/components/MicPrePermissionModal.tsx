import React, { useEffect } from 'react';
import { Mic, ShieldCheck, X } from 'lucide-react';

interface MicPrePermissionModalProps {
  mode: 'record' | 'dictate';
  onContinue: () => void;
  onUseTextFallback: () => void;
  onClose: () => void;
}

export const MicPrePermissionModal: React.FC<MicPrePermissionModalProps> = ({
  mode,
  onContinue,
  onUseTextFallback,
  onClose,
}) => {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const isDictate = mode === 'dictate';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mic-preperm-title"
      aria-describedby="mic-preperm-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 pt-safe-top flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-full sm:max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5 sm:p-6 pb-safe-sheet shadow-xl">
        <div className="w-10 h-1.5 rounded-full bg-[#E7E3DC] dark:bg-[#2E2C28] mx-auto mb-3 sm:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] flex items-center justify-center shrink-0">
              <Mic className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                Voice &amp; English Mastery · Permission check
              </p>
              <h2
                id="mic-preperm-title"
                className="mt-0.5 text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC] leading-snug"
              >
                Allow Microphone Access
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close microphone explanation"
            className="min-h-[48px] min-w-[48px] -mt-2 -mr-2 rounded-xl flex items-center justify-center text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Rationale */}
        <p
          id="mic-preperm-desc"
          className="mt-3.5 text-sm text-[#6B655E] dark:text-[#A39D93] leading-relaxed"
        >
          {isDictate
            ? 'Daymark needs your microphone to turn your spoken English into text in real time during speaking drills.'
            : 'Daymark uses your microphone to capture your speaking practice so your AI Coach can evaluate vocal depth, pacing, and English clarity.'}
        </p>

        {/* 3 Clear Promises — clean hairline list without nested box clutter */}
        <ul className="mt-4 pt-4 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-3 text-xs leading-relaxed">
          <li>
            <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              Vocal Resonance &amp; Pacing Feedback
            </p>
            <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
              Records your 30–60 second speaking clip to coach chest voice, articulation, and filler words.
            </p>
          </li>
          <li>
            <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              Live Speaking Transcript
            </p>
            <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
              Shows your spoken words on screen while you practice so you can spot awkward phrasing right away.
            </p>
          </li>
          <li>
            <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1E5B45] dark:text-[#4CA683] shrink-0" />
              <span>Only active while you record</span>
            </p>
            <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
              Never listens in the background — your mic turns off the moment you tap Stop.
            </p>
          </li>
        </ul>

        {/* Actions */}
        <div className="mt-5 pt-4 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-2.5">
          <button
            type="button"
            onClick={onContinue}
            className="w-full min-h-[50px] px-5 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Continue &amp; Allow Mic</span>
          </button>

          <button
            type="button"
            onClick={onUseTextFallback}
            className="w-full min-h-[48px] px-4 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center transition-colors whitespace-nowrap cursor-pointer"
          >
            Type Response Instead
          </button>
        </div>
      </div>
    </div>
  );
};
