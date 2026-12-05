import React, { useEffect, useRef, useState } from 'react';
import { Bell, ChevronDown, Plus, Trash2, Volume2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  FocusTimeSlot,
  Goal,
  GoalCategory,
  ScheduleType,
  StudyTopic,
  TargetType,
  ToneId,
} from '../types';
import { androidAlarms } from '../native/androidAlarms';
import { audioEngine, TONE_OPTIONS } from '../utils/audio';
import { formatTime12h, todayKey, WEEKDAY_SHORT } from '../utils/date';
import { M3_SPRING_SHEET, M3_SPRING_SNAPPY } from '../utils/motion';

interface GoalEditorSheetProps {
  existingGoal?: Goal | null;
  defaultToneId: ToneId;
  customToneName?: string;
  focusTimes?: FocusTimeSlot[];
  onSave: (
    data: Omit<Goal, 'id' | 'createdDate' | 'scheduleHistory' | 'status'>,
    existingId?: string
  ) => void;
  onClose: () => void;
}

const CATEGORIES: GoalCategory[] = ['Morning Routine', 'Study', 'Exercise', 'Custom'];

export const GoalEditorSheet: React.FC<GoalEditorSheetProps> = ({
  existingGoal,
  defaultToneId,
  customToneName,
  focusTimes = [],
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(existingGoal?.name ?? '');
  const [category, setCategory] = useState<GoalCategory>(
    existingGoal?.category ?? 'Morning Routine'
  );
  const [customCategoryName, setCustomCategoryName] = useState(
    existingGoal?.customCategoryName ?? ''
  );
  const [targetType, setTargetType] = useState<TargetType>(existingGoal?.targetType ?? 'done');
  const [targetValueText, setTargetValueText] = useState<string>(
    String(existingGoal?.targetValue ?? (existingGoal?.targetType === 'duration' ? 30 : 8))
  );
  const [unitLabel, setUnitLabel] = useState(existingGoal?.unitLabel ?? 'glass');

  const [scheduleType, setScheduleType] = useState<ScheduleType>(
    existingGoal?.schedule.type ?? 'daily'
  );
  const [oneTimeDate, setOneTimeDate] = useState(
    existingGoal?.schedule.oneTimeDate ?? todayKey()
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    existingGoal?.schedule.weekdays ?? [1, 3, 5]
  );

  const [reminderEnabled, setReminderEnabled] = useState(
    existingGoal?.reminder.enabled ?? false
  );
  const [reminderTime, setReminderTime] = useState(
    existingGoal?.reminder.timeHHMM ?? '07:00'
  );
  const [isWakeUpAlarm, setIsWakeUpAlarm] = useState(
    existingGoal?.reminder.isWakeUpAlarm ?? false
  );
  const [toneId, setToneId] = useState<ToneId>(
    existingGoal?.reminder.toneId ?? defaultToneId
  );

  const hasExistingStudyData = Boolean(
    existingGoal?.studySubject || (existingGoal?.topics.length ?? 0) > 0
  );
  // Collapsible study topics section: visible for Study goals (or existing goals with study topics), collapsed by default on new goals
  const [studySectionExpanded, setStudySectionExpanded] = useState(hasExistingStudyData);
  const [studySubject, setStudySubject] = useState(existingGoal?.studySubject ?? '');
  const [topics, setTopics] = useState<StudyTopic[]>(existingGoal?.topics ?? []);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  const formScrollRef = useRef<HTMLFormElement | null>(null);

  // Track visualViewport on phones so opening the Android soft keyboard resizes the full-height sheet cleanly
  const [mobileViewport, setMobileViewport] = useState<{
    isMobile: boolean;
    height: number | null;
    offsetTop: number;
  }>({
    isMobile: typeof window !== 'undefined' ? window.innerWidth < 640 : false,
    height: null,
    offsetTop: 0,
  });

  useEffect(() => {
    const syncViewport = () => {
      const isMobile = window.innerWidth < 640;
      const vv = window.visualViewport;
      if (isMobile && vv) {
        setMobileViewport({
          isMobile: true,
          height: Math.round(vv.height),
          offsetTop: Math.round(vv.offsetTop),
        });
      } else {
        setMobileViewport({
          isMobile,
          height: null,
          offsetTop: 0,
        });
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    window.addEventListener('resize', syncViewport);
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);

    // Prevent background document scroll while sheet is open
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Keep focused form control visible above the keyboard & sticky Save Goal footer
  const handleFieldFocus = (e: React.FocusEvent<HTMLFormElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.tagName !== 'INPUT' &&
      target.tagName !== 'SELECT' &&
      target.tagName !== 'TEXTAREA'
    ) {
      return;
    }
    window.setTimeout(() => {
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 140);
  };

  const parsedTargetValue = parseInt(targetValueText, 10);

  const handleTargetTypeChange = (nextType: TargetType) => {
    setTargetType(nextType);
    if (error) setError(null);
    if (nextType === 'done') {
      setTargetValueText('1');
      setUnitLabel('time');
    } else if (nextType === 'count') {
      if (!Number.isFinite(parsedTargetValue) || parsedTargetValue <= 1 || targetType === 'duration') {
        setTargetValueText('8');
      }
      if (!unitLabel || unitLabel === 'min' || unitLabel === 'time') {
        setUnitLabel('glass');
      }
    } else if (nextType === 'duration') {
      if (!Number.isFinite(parsedTargetValue) || parsedTargetValue <= 10 || targetType === 'count') {
        setTargetValueText('30');
      }
      setUnitLabel('min');
    }
  };

  const handleNumericInputChange = (raw: string, max: number) => {
    const digitsOnly = raw.replace(/[^\d]/g, '').slice(0, 3);
    if (!digitsOnly) {
      setTargetValueText('');
      return;
    }
    const num = Math.min(max, parseInt(digitsOnly, 10));
    setTargetValueText(String(num));
    if (error) setError(null);
  };

  const toggleWeekday = (dayIndex: number) => {
    setWeekdays((prev) =>
      prev.includes(dayIndex)
        ? prev.filter((d) => d !== dayIndex)
        : [...prev, dayIndex].sort((a, b) => a - b)
    );
    if (error) setError(null);
  };

  const handleAddTopic = () => {
    const trimmed = newTopicTitle.trim();
    if (!trimmed) return;
    setTopics((prev) => [
      ...prev,
      {
        id: `topic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: trimmed,
        completed: false,
        loggedSeconds: 0,
      },
    ]);
    setNewTopicTitle('');
  };

  const handleRemoveTopic = (topicId: string) => {
    setTopics((prev) => prev.filter((t) => t.id !== topicId));
  };

  const showStudyCollapsible = category === 'Study' || hasExistingStudyData;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Please enter a goal name.');
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (targetType !== 'done' && (!Number.isFinite(parsedTargetValue) || parsedTargetValue < 1)) {
      setError('Target must be at least 1.');
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (scheduleType === 'weekdays' && weekdays.length === 0) {
      setError('Select at least one day of the week.');
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const includeStudy = showStudyCollapsible;

    onSave(
      {
        name: trimmedName,
        category,
        customCategoryName:
          category === 'Custom' ? customCategoryName.trim() || 'Custom' : undefined,
        targetType,
        targetValue: targetType === 'done' ? 1 : Math.round(parsedTargetValue),
        unitLabel:
          targetType === 'duration'
            ? 'min'
            : targetType === 'done'
              ? 'time'
              : unitLabel.trim() || 'unit',
        schedule: {
          type: scheduleType,
          oneTimeDate: scheduleType === 'one-time' ? oneTimeDate : undefined,
          weekdays: scheduleType === 'weekdays' ? weekdays : undefined,
        },
        reminder: {
          enabled: reminderEnabled,
          timeHHMM: reminderTime,
          isWakeUpAlarm,
          toneId,
        },
        studySubject: includeStudy ? studySubject.trim() || undefined : undefined,
        topics: includeStudy ? topics : [],
      },
      existingGoal?.id
    );
    onClose();
  };

  const mobileSheetStyle: React.CSSProperties | undefined =
    mobileViewport.isMobile && mobileViewport.height
      ? {
          top: `${mobileViewport.offsetTop}px`,
          height: `${mobileViewport.height}px`,
        }
      : undefined;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="goal-editor-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      style={mobileSheetStyle}
      className="fixed inset-0 z-50 flex flex-col sm:items-center sm:justify-center bg-[#FFFFFF] dark:bg-[#1C1B19] sm:bg-black/50 sm:dark:bg-black/60 sm:backdrop-blur-sm sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 36, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 28, scale: 0.97 }}
        transition={M3_SPRING_SHEET}
        className="w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-lg flex flex-col bg-[#FFFFFF] dark:bg-[#1C1B19] sm:rounded-3xl sm:border sm:border-[#E7E3DC] sm:dark:border-[#2E2C28] sm:shadow-2xl overflow-hidden"
      >
        {/* Fixed Header */}
        <div className="shrink-0 pt-safe-top sm:pt-0 border-b border-[#E7E3DC] dark:border-[#2E2C28]">
          <div className="px-4 sm:px-6 min-h-[56px] py-2 flex flex-col justify-center">
            <div className="flex items-center justify-between gap-3">
            <h2
              id="goal-editor-title"
              className="text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC] truncate"
            >
              {existingGoal ? 'Edit Goal' : 'New Goal'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] min-w-[48px] -mr-2 flex items-center justify-center rounded-xl text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer shrink-0"
              aria-label="Close goal editor"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
            {existingGoal && (
              <p className="text-xs text-[#6B655E] dark:text-[#A39D93] pb-1">
                Changes apply from today forward. Past records stay intact.
              </p>
            )}
          </div>
        </div>

        {/* One Vertically Scrolling Form Area */}
        <form
          ref={formScrollRef}
          id="goal-editor-form"
          onSubmit={handleSubmit}
          onFocusCapture={handleFieldFocus}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-5 space-y-5 scroll-pb-10"
        >
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-sm text-red-800 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {/* 1. Goal Name */}
          <div>
            <label
              htmlFor="goal-name-input"
              className="block text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] mb-1.5"
            >
              Goal name
            </label>
            <input
              id="goal-name-input"
              type="text"
              enterKeyHint="next"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g., Study Playwright for 45 minutes"
              className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E]/70 focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
            />
          </div>

          {/* 2. Category */}
          <div>
            <span className="block text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] mb-2">
              Category
            </span>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`min-h-[48px] rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                    category === cat
                      ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                      : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            {category === 'Custom' && (
              <input
                type="text"
                enterKeyHint="next"
                value={customCategoryName}
                onChange={(e) => setCustomCategoryName(e.target.value)}
                placeholder="Custom category (e.g., Hydration, Reading)"
                className="mt-2.5 w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
              />
            )}
          </div>

          {/* 3. Target */}
          <div>
            <span className="block text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] mb-2">
              Target
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320]">
              {(
                [
                  { id: 'done', label: 'Done' },
                  { id: 'count', label: 'Count' },
                  { id: 'duration', label: 'Duration' },
                ] as const
              ).map((opt) => {
                const active = targetType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleTargetTypeChange(opt.id)}
                    className={`relative min-h-[48px] rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap px-2 ${
                      active
                        ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="goal-editor-target-pill"
                        transition={M3_SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {targetType === 'count' && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="goal-count-target"
                    className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                  >
                    Daily target
                  </label>
                  <input
                    id="goal-count-target"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    enterKeyHint="next"
                    value={targetValueText}
                    onChange={(e) => handleNumericInputChange(e.target.value, 999)}
                    placeholder="8"
                    className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 font-mono tabular-nums text-base text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="goal-unit-label"
                    className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                  >
                    Unit (singular)
                  </label>
                  <input
                    id="goal-unit-label"
                    type="text"
                    enterKeyHint="done"
                    value={unitLabel}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    placeholder="glass, page, set"
                    className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
                  />
                </div>
              </div>
            )}

            {targetType === 'duration' && (
              <div className="mt-3 space-y-2.5">
                <div>
                  <label
                    htmlFor="goal-duration-target"
                    className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                  >
                    Target duration (minutes)
                  </label>
                  <input
                    id="goal-duration-target"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    enterKeyHint="done"
                    value={targetValueText}
                    onChange={(e) => handleNumericInputChange(e.target.value, 600)}
                    placeholder="30"
                    className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 font-mono tabular-nums text-base text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
                  />
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[15, 30, 45, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setTargetValueText(String(mins))}
                      className={`min-h-[48px] rounded-xl border text-xs font-mono tabular-nums cursor-pointer ${
                        parsedTargetValue === mins
                          ? 'border-[#1E5B45] dark:border-[#4CA683] text-[#1E5B45] dark:text-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 font-semibold'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 4. Schedule */}
          <div>
            <span className="block text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] mb-2">
              Schedule
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320]">
              {(
                [
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekdays', label: 'Selected days' },
                  { id: 'one-time', label: 'One-time' },
                ] as const
              ).map((opt) => {
                const active = scheduleType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setScheduleType(opt.id)}
                    className={`relative min-h-[48px] rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap px-1.5 sm:px-2 ${
                      active
                        ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                        : 'text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="goal-editor-schedule-pill"
                        transition={M3_SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {scheduleType === 'weekdays' && (
              <div className="mt-3 flex flex-wrap gap-2 sm:grid sm:grid-cols-7 sm:gap-1.5">
                {WEEKDAY_SHORT.map((label, idx) => {
                  const selected = weekdays.includes(idx);
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => toggleWeekday(idx)}
                      className={`min-h-[48px] min-w-[48px] flex-1 basis-[calc(25%-0.5rem)] sm:basis-auto rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {scheduleType === 'one-time' && (
              <div className="mt-3">
                <label
                  htmlFor="goal-onetime-date"
                  className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                >
                  Date
                </label>
                <input
                  id="goal-onetime-date"
                  type="date"
                  value={oneTimeDate}
                  onChange={(e) => setOneTimeDate(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 font-mono text-base text-[#1C1917] dark:text-[#F4F1EC]"
                />
              </div>
            )}
          </div>

          {/* 5. Reminder & Sound (revealed only when enabled) */}
          <div className="pt-4 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
            <button
              type="button"
              role="switch"
              aria-checked={reminderEnabled}
              onClick={() => setReminderEnabled((v) => !v)}
              className="w-full min-h-[48px] flex items-center justify-between gap-4 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-[#6B655E] dark:text-[#A39D93] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC]">
                    Reminder & sound
                  </p>
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                    Sets alarm time and orders task on Today
                  </p>
                </div>
              </div>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors shrink-0 ${
                  reminderEnabled
                    ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                    : 'bg-[#E7E3DC] dark:bg-[#2E2C28]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-[#121110] transition-transform ${
                    reminderEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <AnimatePresence initial={false}>
              {reminderEnabled && (
                <motion.div
                  key="reminder-fields"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mt-3.5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="goal-reminder-time"
                      className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                    >
                      Time
                    </label>
                    <input
                      id="goal-reminder-time"
                      type="time"
                      value={reminderTime}
                      onChange={(e) => setReminderTime(e.target.value)}
                      className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 font-mono text-base text-[#1C1917] dark:text-[#F4F1EC]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="goal-alert-mode"
                      className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                    >
                      Alert mode
                    </label>
                    <select
                      id="goal-alert-mode"
                      value={isWakeUpAlarm ? 'alarm' : 'reminder'}
                      onChange={(e) => setIsWakeUpAlarm(e.target.value === 'alarm')}
                      className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3 text-base text-[#1C1917] dark:text-[#F4F1EC]"
                    >
                      <option value="reminder">Ordinary reminder</option>
                      <option value="alarm">Wake-up alarm</option>
                    </select>
                  </div>
                </div>

                {focusTimes.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93]">
                      Snap to a Best Focus Time
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {focusTimes.map((slot) => {
                        const active = reminderTime === slot.timeHHMM;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            onClick={() => setReminderTime(slot.timeHHMM)}
                            className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] font-semibold'
                                : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] text-[#6B655E] dark:text-[#A39D93]'
                            }`}
                          >
                            <span className="font-mono tabular-nums">{formatTime12h(slot.timeHHMM)}</span>{' '}
                            · {slot.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="goal-alert-tone"
                    className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1"
                  >
                    Alert tone
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      id="goal-alert-tone"
                      value={toneId}
                      onChange={(e) => setToneId(e.target.value as ToneId)}
                      className="flex-1 min-w-0 min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3 text-base text-[#1C1917] dark:text-[#F4F1EC]"
                    >
                      {customToneName && (
                        <option value="custom">My Phone Tune — {customToneName}</option>
                      )}
                      {TONE_OPTIONS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} — {t.description}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (toneId === 'custom' && androidAlarms.isNativeAndroid()) {
                          void androidAlarms.previewCustomAlarmSound();
                        } else {
                          audioEngine.playToneOnce(toneId, true);
                        }
                      }}
                      className="min-h-[48px] min-w-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-center text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] shrink-0 cursor-pointer"
                      aria-label="Preview selected tone"
                      title="Preview tone"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 6. Collapsible Study Topics Section (for Study goals) */}
          {showStudyCollapsible && (
            <div className="pt-4 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
              <button
                type="button"
                aria-expanded={studySectionExpanded}
                onClick={() => setStudySectionExpanded((v) => !v)}
                className="w-full min-h-[48px] flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC]">
                    Study topics
                  </p>
                  <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
                    {topics.length > 0
                      ? `${topics.length} ${topics.length === 1 ? 'topic' : 'topics'} added`
                      : 'Optional · Add subject and checklist'}
                  </p>
                </div>
                <ChevronDown
                  className={`w-5 h-5 text-[#6B655E] dark:text-[#A39D93] shrink-0 transition-transform duration-200 ${
                    studySectionExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence initial={false}>
                {studySectionExpanded && (
                  <motion.div
                    key="study-topics-fields"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="mt-3.5 space-y-3">
                  <input
                    type="text"
                    enterKeyHint="next"
                    value={studySubject}
                    onChange={(e) => setStudySubject(e.target.value)}
                    placeholder="Study subject (e.g., Playwright, System Design)"
                    className="w-full min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base text-[#1C1917] dark:text-[#F4F1EC]"
                  />

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      enterKeyHint="done"
                      value={newTopicTitle}
                      onChange={(e) => setNewTopicTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTopic();
                        }
                      }}
                      placeholder="Add topic (e.g., Locators)"
                      className="flex-1 min-w-0 min-h-[48px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 text-base text-[#1C1917] dark:text-[#F4F1EC]"
                    />
                    <button
                      type="button"
                      onClick={handleAddTopic}
                      className="min-h-[48px] px-4 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#252320] text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#2E2C28] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add</span>
                    </button>
                  </div>

                  {topics.length > 0 && (
                    <ul className="divide-y divide-[#E7E3DC] dark:divide-[#2E2C28] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110]">
                      {topics.map((topic) => (
                        <li
                          key={topic.id}
                          className="flex items-center justify-between gap-2 pl-3.5 pr-1.5 py-1 text-sm text-[#1C1917] dark:text-[#F4F1EC]"
                        >
                          <span
                            className={`truncate ${
                              topic.completed
                                ? 'line-through text-[#6B655E] dark:text-[#A39D93]'
                                : ''
                            }`}
                          >
                            {topic.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveTopic(topic.id)}
                            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-lg text-[#6B655E] dark:text-[#A39D93] hover:text-red-700 dark:hover:text-red-400 shrink-0 cursor-pointer"
                            aria-label={`Remove topic ${topic.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </form>

        {/* Sticky Footer with Save Goal Button (always reachable above keyboard & Android gesture bar) */}
        <div className="shrink-0 px-4 sm:px-6 pt-3 pb-safe-sheet border-t border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-4 rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] text-sm font-medium text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="goal-editor-form"
            className="flex-1 min-h-[48px] px-4 rounded-2xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap cursor-pointer"
          >
            Save Goal
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};
