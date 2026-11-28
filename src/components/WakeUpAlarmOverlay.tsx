import React from 'react';
import { AlarmClock, Check, Clock } from 'lucide-react';
import { ActiveAlarmAlert } from '../types';
import { formatTime12h } from '../utils/date';

interface WakeUpAlarmOverlayProps {
  alarm: ActiveAlarmAlert;
  onDismiss: (markDone: boolean) => void;
  onSnooze: (minutes: number) => void;
}

export const WakeUpAlarmOverlay: React.FC<WakeUpAlarmOverlayProps> = ({
  alarm,
  onDismiss,
  onSnooze,
}) => {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alarm-dialog-title"
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#121110] text-[#F4F1EC] px-6 pt-[max(3rem,calc(var(--safe-top)+1.5rem))] pb-[max(3rem,calc(var(--safe-bottom)+1.5rem))]"
    >
      <div className="text-center mt-4">
        <p className="text-sm font-medium text-[#A39D93]">{alarm.subtitle}</p>
        <p className="mt-3 font-mono tabular-nums text-6xl sm:text-7xl font-semibold tracking-tight text-[#F4F1EC]">
          {formatTime12h(alarm.timeHHMM)}
        </p>
      </div>

      <div className="flex flex-col items-center text-center max-w-sm">
        <div className="w-20 h-20 rounded-full border border-[#4CA683]/40 bg-[#4CA683]/15 flex items-center justify-center mb-6">
          <AlarmClock className="w-10 h-10 text-[#4CA683]" />
        </div>
        <h2
          id="alarm-dialog-title"
          className="text-2xl sm:text-3xl font-bold font-display text-[#F4F1EC]"
        >
          {alarm.title}
        </h2>
        <p className="mt-2 text-sm text-[#A39D93]">
          {alarm.isTest
            ? 'Sound and vibration test active. Tap Dismiss to stop.'
            : 'Alarm is ringing. Dismiss when you are awake or snooze for 5 minutes.'}
        </p>
      </div>

      <div className="w-full max-w-sm flex flex-col gap-3">
        {alarm.goalId && !alarm.isTest ? (
          <button
            type="button"
            onClick={() => onDismiss(true)}
            className="w-full min-h-[52px] rounded-2xl bg-[#4CA683] text-[#0E1A15] font-semibold text-base flex items-center justify-center gap-2 hover:bg-[#5BB894] transition-colors cursor-pointer"
          >
            <Check className="w-5 h-5" />
            <span>Dismiss & Mark Done</span>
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
    </div>
  );
};
