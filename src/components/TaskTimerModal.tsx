import React, { useState } from 'react';
import { Check, Pause, Play, Square, Timer, Trash2, X } from 'lucide-react';
import { motion } from 'motion/react';
import { ActiveTimerState, DailyLog, Goal, TimerMode } from '../types';
import { computeElapsedSeconds } from '../store/useAppStore';
import { formatClock, formatDurationShort } from '../utils/date';
import { M3_SPRING_SHEET, M3_SPRING_SNAPPY, M3_SPRING_SPATIAL } from '../utils/motion';

interface TaskTimerModalProps {
  goal: Goal;
  dateKey: string;
  initialTopicId?: string;
  log?: DailyLog;
  activeTimer: ActiveTimerState | null;
  nowMs: number;
  onClose: () => void;
  onStart: (goalId: string, dateKey: string, mode: TimerMode, topicId?: string) => void;
  onPause: () => void;
  onResume: () => void;
  onUpdateConfig: (patch: Partial<Pick<ActiveTimerState, 'mode' | 'topicId' | 'targetSeconds'>>) => void;
  onFinish: (markTopicDone: boolean) => void;
  onDiscard: () => void;
}

export const TaskTimerModal: React.FC<TaskTimerModalProps> = ({
  goal,
  dateKey,
  initialTopicId,
  log,
  activeTimer,
  nowMs,
  onClose,
  onStart,
  onPause,
  onResume,
  onUpdateConfig,
  onFinish,
  onDiscard,
}) => {
  const isThisGoalActive = activeTimer?.goalId === goal.id;
  const [selectedMode, setSelectedMode] = useState<TimerMode>(
    isThisGoalActive && activeTimer ? activeTimer.mode : 'countdown'
  );
  const resolvedInitialTopicId =
    initialTopicId && goal.topics.some((t) => t.id === initialTopicId)
      ? initialTopicId
      : goal.topics.find((t) => !t.completed)?.id ?? goal.topics[0]?.id;
  const [selectedTopicId, setSelectedTopicId] = useState<string | undefined>(
    isThisGoalActive && activeTimer ? activeTimer.topicId : resolvedInitialTopicId
  );
  const [markTopicDone, setMarkTopicDone] = useState(false);

  const effectiveMode = isThisGoalActive && activeTimer ? activeTimer.mode : selectedMode;
  const effectiveTopicId = isThisGoalActive && activeTimer ? activeTimer.topicId : selectedTopicId;

  const alreadyLoggedSec = log?.durationSeconds ?? 0;
  const remainingTargetSec = Math.max(60, goal.targetValue * 60 - alreadyLoggedSec);
  const targetSec =
    isThisGoalActive && activeTimer
      ? activeTimer.targetSeconds
      : alreadyLoggedSec > 0 && alreadyLoggedSec < goal.targetValue * 60
        ? remainingTargetSec
        : goal.targetValue * 60;

  const elapsedSec = isThisGoalActive ? computeElapsedSeconds(activeTimer, nowMs) : 0;
  const displaySeconds =
    effectiveMode === 'countdown' ? Math.max(0, targetSec - elapsedSec) : elapsedSec;

  const progressRatio =
    effectiveMode === 'countdown'
      ? Math.min(1, targetSec > 0 ? elapsedSec / targetSec : 1)
      : Math.min(1, goal.targetValue > 0 ? (alreadyLoggedSec + elapsedSec) / (goal.targetValue * 60) : 0);

  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progressRatio);

  const handleModeChange = (mode: TimerMode) => {
    setSelectedMode(mode);
    if (isThisGoalActive && activeTimer) {
      onUpdateConfig({ mode });
    }
  };

  const handleTopicChange = (topicId: string) => {
    setSelectedTopicId(topicId || undefined);
    if (isThisGoalActive && activeTimer) {
      onUpdateConfig({ topicId: topicId || undefined });
    }
  };

  const selectedTopic = goal.topics.find((t) => t.id === effectiveTopicId);

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="timer-modal-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 pt-safe-top flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 48, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 36, scale: 0.96 }}
        transition={M3_SPRING_SHEET}
        className="w-full sm:max-w-md max-h-full sm:max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5 sm:p-6 pb-safe-sheet shadow-2xl"
      >
        <div className="w-10 h-1.5 rounded-full bg-[#E7E3DC] dark:bg-[#2E2C28] mx-auto mb-3 sm:hidden" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="timer-modal-title"
              className="text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC] truncate"
            >
              {goal.name}
            </h2>
            <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
              Target {goal.targetValue} min · Logged today {formatDurationShort(alreadyLoggedSec)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] min-w-[48px] -mt-2 -mr-2 flex items-center justify-center rounded-xl text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] shrink-0 cursor-pointer"
            aria-label="Close timer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Segmented Control */}
        <div className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320]">
          <button
            type="button"
            onClick={() => handleModeChange('countdown')}
            className={`relative min-h-[48px] rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              effectiveMode === 'countdown'
                ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
            }`}
          >
            {effectiveMode === 'countdown' && (
              <motion.span
                layoutId="timer-mode-pill"
                transition={M3_SPRING_SNAPPY}
                className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
              />
            )}
            <span className="relative z-10">Countdown</span>
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('stopwatch')}
            className={`relative min-h-[48px] rounded-lg text-sm font-medium transition-colors cursor-pointer ${
              effectiveMode === 'stopwatch'
                ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
            }`}
          >
            {effectiveMode === 'stopwatch' && (
              <motion.span
                layoutId="timer-mode-pill"
                transition={M3_SPRING_SNAPPY}
                className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
              />
            )}
            <span className="relative z-10">Stopwatch</span>
          </button>
        </div>

        {/* Clock Ring */}
        <div className="mt-5 flex flex-col items-center">
          <div className="relative w-48 h-48 sm:w-56 sm:h-56 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 216 216">
              <circle
                cx="108"
                cy="108"
                r={radius}
                fill="none"
                className="stroke-[#F2EFE9] dark:stroke-[#252320]"
                strokeWidth="10"
              />
              <circle
                cx="108"
                cy="108"
                r={radius}
                fill="none"
                className="stroke-[#1E5B45] dark:stroke-[#4CA683] transition-all duration-300"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-mono tabular-nums text-4xl font-bold tracking-tight text-[#1C1917] dark:text-[#F4F1EC]">
                {formatClock(displaySeconds)}
              </span>
              <span className="mt-1 text-xs text-[#6B655E] dark:text-[#A39D93]">
                {isThisGoalActive
                  ? activeTimer?.status === 'running'
                    ? effectiveMode === 'countdown'
                      ? 'Counting down'
                      : 'Counting up'
                    : activeTimer?.countdownCompletedNotified
                      ? 'Target reached'
                      : 'Paused'
                  : effectiveMode === 'countdown'
                    ? `Plays sound at 00:00`
                    : 'Counts up from 00:00'}
              </span>
              {isThisGoalActive && elapsedSec > 0 && (
                <span className="mt-1 font-mono tabular-nums text-xs text-[#1E5B45] dark:text-[#4CA683] font-medium">
                  Active {formatClock(elapsedSec)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Study Topic Selector (when goal has topics) */}
        {goal.topics.length > 0 && (
          <div className="mt-6 pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
            <label
              htmlFor="timer-topic-select"
              className="block text-xs font-medium text-[#6B655E] dark:text-[#A39D93] mb-2"
            >
              Study topic {goal.studySubject ? `· ${goal.studySubject}` : ''}
            </label>
            <select
              id="timer-topic-select"
              value={effectiveTopicId ?? ''}
              onChange={(e) => handleTopicChange(e.target.value)}
              className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base sm:text-sm text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
            >
              <option value="">General study (no specific topic)</option>
              {goal.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} {t.completed ? '(Completed)' : ''} — {formatDurationShort(t.loggedSeconds)} logged
                </option>
              ))}
            </select>

            {selectedTopic && !selectedTopic.completed && isThisGoalActive && (
              <label className="mt-3 flex items-center gap-3 min-h-[48px] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={markTopicDone}
                  onChange={(e) => setMarkTopicDone(e.target.checked)}
                  className="w-5 h-5 rounded accent-[#1E5B45] dark:accent-[#4CA683]"
                />
                <span className="text-sm text-[#1C1917] dark:text-[#F4F1EC]">
                  Mark "{selectedTopic.title}" complete when I finish
                </span>
              </label>
            )}
          </div>
        )}

        {/* Controls */}
        <div className="mt-6 flex flex-col gap-3">
          {!isThisGoalActive ? (
            <button
              type="button"
              onClick={() => onStart(goal.id, dateKey, effectiveMode, effectiveTopicId)}
              className="w-full min-h-[48px] rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start {effectiveMode === 'countdown' ? 'Countdown' : 'Stopwatch'}</span>
            </button>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                {activeTimer?.status === 'running' ? (
                  <button
                    type="button"
                    onClick={onPause}
                    className="min-h-[48px] rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#F2EFE9] dark:hover:bg-[#2E2C28] transition-colors cursor-pointer"
                  >
                    <Pause className="w-4 h-4" />
                    <span>Pause</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onResume}
                    className="min-h-[48px] rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#252320] text-[#1C1917] dark:text-[#F4F1EC] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#F2EFE9] dark:hover:bg-[#2E2C28] transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Resume</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onFinish(markTopicDone);
                    onClose();
                  }}
                  className="min-h-[48px] rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Finish & Save</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  onDiscard();
                  onClose();
                }}
                className="w-full min-h-[48px] rounded-xl text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-red-700 dark:hover:text-red-400 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Discard session without saving</span>
              </button>
            </>
          )}
        </div>

        <p className="mt-4 text-center text-xs text-[#6B655E] dark:text-[#A39D93]">
          Timer tracks wall-clock time accurately across tabs, screen locks, and app restarts.
        </p>
      </motion.div>
    </motion.div>
  );
};

interface ActiveTimerBarProps {
  timer: ActiveTimerState;
  goal: Goal;
  nowMs: number;
  onOpen: () => void;
  onTogglePause: () => void;
  onFinish: () => void;
}

export const ActiveTimerBar: React.FC<ActiveTimerBarProps> = ({
  timer,
  goal,
  nowMs,
  onOpen,
  onTogglePause,
  onFinish,
}) => {
  const elapsed = computeElapsedSeconds(timer, nowMs);
  const displaySec =
    timer.mode === 'countdown' ? Math.max(0, timer.targetSeconds - elapsed) : elapsed;
  const topic = goal.topics.find((t) => t.id === timer.topicId);

  return (
    <motion.div
      initial={{ opacity: 0, y: 28, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.94 }}
      transition={M3_SPRING_SPATIAL}
      style={{
        bottom: 'calc(68px + var(--safe-bottom))',
      }}
      className="fixed lg:bottom-5 left-3 right-3 lg:left-auto lg:right-6 lg:w-[400px] z-30 rounded-2xl border border-[#1E5B45]/30 dark:border-[#4CA683]/35 bg-[#FFFFFF]/95 dark:bg-[#1C1B19]/95 backdrop-blur-xl shadow-xl px-3 py-2 flex items-center justify-between gap-2"
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex items-center gap-2.5 min-w-0 flex-1 text-left min-h-[48px] cursor-pointer"
      >
        <div className="w-9 h-9 rounded-xl bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] flex items-center justify-center shrink-0">
          <Timer className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate">
            {goal.name}
          </p>
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
            <span className="font-mono tabular-nums font-semibold text-[#1E5B45] dark:text-[#4CA683]">
              {formatClock(displaySec)}
            </span>
            {' · '}
            {timer.status === 'running' ? (timer.mode === 'countdown' ? 'Countdown' : 'Stopwatch') : 'Paused'}
            {topic ? ` · ${topic.title}` : ''}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onTogglePause}
          className="min-h-[48px] min-w-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
          aria-label={timer.status === 'running' ? 'Pause timer' : 'Resume timer'}
        >
          {timer.status === 'running' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
        </button>
        <button
          type="button"
          onClick={onFinish}
          className="min-h-[48px] px-3 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          aria-label="Finish and save timer"
        >
          <Square className="w-3 h-3 fill-current" />
          <span>Finish</span>
        </button>
      </div>
    </motion.div>
  );
};
