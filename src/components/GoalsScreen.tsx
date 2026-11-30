import React, { useMemo, useState } from 'react';
import {
  AlarmClock,
  Archive,
  Bell,
  BellOff,
  BellRing,
  ChevronDown,
  Edit3,
  PauseCircle,
  PlayCircle,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { FocusTimeSlot, Goal, GoalCategory, GoalStatus } from '../types';
import {
  formatDurationShort,
  formatTime12h,
  pluralizeUnit,
  todayKey,
  WEEKDAY_SHORT,
} from '../utils/date';
import { M3_SPRING_GENTLE, M3_SPRING_SNAPPY } from '../utils/motion';
import { BestFocusTimesPanel } from './BestFocusTimesPanel';

interface GoalsScreenProps {
  goals: Goal[];
  focusNotificationsEnabled: boolean;
  focusTimes: FocusTimeSlot[];
  onToggleFocusNotifications: (enabled: boolean) => void;
  onUpdateFocusTimes: (next: FocusTimeSlot[]) => void;
  onTestFocusNotification: (slotId?: string) => Promise<void> | void;
  onAddGoal: () => void;
  onEditGoal: (goal: Goal) => void;
  onSetStatus: (goalId: string, status: GoalStatus) => void;
  onToggleReminder: (goalId: string) => void;
  onToggleTopic: (goalId: string, topicId: string, dateKey: string) => void;
}

function formatScheduleText(goal: Goal): string {
  if (goal.schedule.type === 'daily') return 'Daily';
  if (goal.schedule.type === 'one-time') {
    return goal.schedule.oneTimeDate ? `One-time (${goal.schedule.oneTimeDate})` : 'One-time';
  }
  const days = (goal.schedule.weekdays ?? []).map((d) => WEEKDAY_SHORT[d]);
  return days.length > 0 ? days.join(', ') : 'Selected days';
}

function formatTargetText(goal: Goal): string {
  if (goal.targetType === 'done') return 'Done checkbox';
  if (goal.targetType === 'count') {
    return `${goal.targetValue} ${pluralizeUnit(goal.unitLabel, goal.targetValue)}`;
  }
  return `${goal.targetValue} min`;
}

export const GoalsScreen: React.FC<GoalsScreenProps> = ({
  goals,
  focusNotificationsEnabled,
  focusTimes,
  onToggleFocusNotifications,
  onUpdateFocusTimes,
  onTestFocusNotification,
  onAddGoal,
  onEditGoal,
  onSetStatus,
  onToggleReminder,
  onToggleTopic,
}) => {
  const [statusFilter, setStatusFilter] = useState<GoalStatus>('active');
  const [categoryFilter, setCategoryFilter] = useState<'All' | GoalCategory>('All');
  const [focusPanelOpen, setFocusPanelOpen] = useState(false);

  const enabledFocusSlots = useMemo(
    () =>
      focusTimes
        .filter((s) => s.enabled)
        .sort((a, b) => a.timeHHMM.localeCompare(b.timeHHMM)),
    [focusTimes]
  );

  const counts = useMemo(
    () => ({
      active: goals.filter((g) => g.status === 'active').length,
      paused: goals.filter((g) => g.status === 'paused').length,
      archived: goals.filter((g) => g.status === 'archived').length,
    }),
    [goals]
  );

  const filteredGoals = useMemo(() => {
    return goals.filter((g) => {
      if (g.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && g.category !== categoryFilter) return false;
      return true;
    });
  }, [goals, statusFilter, categoryFilter]);

  return (
    <div className="space-y-6">
      {/* Header & Status Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
            Goals
          </h1>
          <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93]">
            Editing, pausing, or archiving a goal keeps all past completion records intact.
          </p>
        </div>

        <button
          type="button"
          onClick={onAddGoal}
          className="min-h-[48px] px-4 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Goal</span>
        </button>
      </div>

      {/* Best Focus Times Push Reminders Banner & Collapsible Manager */}
      <section className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] overflow-hidden">
        <button
          type="button"
          aria-expanded={focusPanelOpen}
          onClick={() => setFocusPanelOpen((v) => !v)}
          className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F5] dark:hover:bg-[#252320]/60 transition-colors cursor-pointer"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="mt-0.5 w-8 h-8 rounded-xl bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-bold text-[#1C1917] dark:text-[#F4F1EC]">
                  Best Focus Times
                </p>
                <span
                  className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                    focusNotificationsEnabled && enabledFocusSlots.length > 0
                      ? 'bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                      : 'bg-[#F2EFE9] dark:bg-[#252320] text-[#6B655E] dark:text-[#A39D93]'
                  }`}
                >
                  {focusNotificationsEnabled && enabledFocusSlots.length > 0
                    ? `${enabledFocusSlots.length} active`
                    : 'Paused'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                {focusNotificationsEnabled && enabledFocusSlots.length > 0
                  ? enabledFocusSlots.map((s) => formatTime12h(s.timeHHMM)).join(' · ')
                  : 'Set your peak hours for daily habit push reminders'}
              </p>
            </div>
          </div>

          <ChevronDown
            className={`w-5 h-5 text-[#6B655E] dark:text-[#A39D93] shrink-0 transition-transform duration-200 ${
              focusPanelOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <AnimatePresence initial={false}>
          {focusPanelOpen && (
            <motion.div
              key="focus-times-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
              className="overflow-hidden"
            >
              <div className="px-4 pb-4 pt-2 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
                <BestFocusTimesPanel
                  goals={goals}
                  focusNotificationsEnabled={focusNotificationsEnabled}
                  focusTimes={focusTimes}
                  onToggleEnabled={onToggleFocusNotifications}
                  onUpdateFocusTimes={onUpdateFocusTimes}
                  onTestFocusNotification={onTestFocusNotification}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320] self-start">
          {(['active', 'paused', 'archived'] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`relative min-h-[48px] px-2 sm:px-3.5 rounded-lg text-xs sm:text-sm font-medium capitalize transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'text-[#1C1917] dark:text-[#F4F1EC] font-semibold'
                    : 'text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="goals-status-pill"
                    transition={M3_SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] shadow-xs"
                  />
                )}
                <span className="relative z-10">
                  {st}{' '}
                  <span className="font-mono tabular-nums text-[11px] sm:text-xs opacity-75">
                    ({counts[st]})
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar m3-scroll-x pb-1 md:pb-0">
          {(['All', 'Morning Routine', 'Study', 'Exercise', 'Custom'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[48px] px-3.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683]'
                  : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Goal Cards Grid */}
      {filteredGoals.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={M3_SPRING_GENTLE}
          className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-10 text-center"
        >
          <p className="text-base font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            No {statusFilter} goals{categoryFilter !== 'All' ? ` in ${categoryFilter}` : ''}
          </p>
          <p className="mt-1 text-sm text-[#6B655E] dark:text-[#A39D93]">
            {statusFilter === 'active'
              ? 'Create a new goal to start tracking your daily routine, study sessions, or exercise.'
              : 'Goals you pause or archive will appear here with their full history preserved.'}
          </p>
        </motion.div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredGoals.map((goal, idx) => {
            const catLabel =
              goal.category === 'Custom' ? goal.customCategoryName || 'Custom' : goal.category;
            return (
              <motion.article
                key={goal.id}
                layout="position"
                initial={{ opacity: 0, y: 14, scale: 0.988 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 'some' }}
                transition={{
                  ...M3_SPRING_GENTLE,
                  delay: Math.min(idx * 0.04, 0.2),
                }}
                className="m3-card-interactive rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  {/* Quiet Unboxed Metadata Line */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#6B655E] dark:text-[#A39D93] flex-wrap">
                      <span className="font-medium text-[#1C1917] dark:text-[#F4F1EC]">
                        {catLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTargetText(goal)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatScheduleText(goal)}</span>
                    </div>

                    {goal.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onToggleReminder(goal.id)}
                        className={`min-h-[48px] px-3 rounded-xl border text-xs font-mono tabular-nums inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          goal.reminder.enabled
                            ? 'border-[#1E5B45]/30 dark:border-[#4CA683]/40 bg-[#1E5B45]/8 dark:bg-[#4CA683]/12 text-[#1E5B45] dark:text-[#4CA683]'
                            : 'border-[#E7E3DC] dark:border-[#2E2C28] text-[#6B655E] dark:text-[#A39D93]'
                        }`}
                        title={goal.reminder.enabled ? 'Disable reminder' : 'Enable reminder'}
                      >
                        {goal.reminder.enabled ? (
                          goal.reminder.isWakeUpAlarm ? (
                            <AlarmClock className="w-3.5 h-3.5" />
                          ) : (
                            <Bell className="w-3.5 h-3.5" />
                          )
                        ) : (
                          <BellOff className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {goal.reminder.enabled ? formatTime12h(goal.reminder.timeHHMM) : 'Off'}
                        </span>
                      </button>
                    )}
                  </div>

                  <h2 className="mt-2 text-base font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]">
                    {goal.name}
                  </h2>

                  {goal.reminder.enabled && goal.reminder.isWakeUpAlarm && (
                    <p className="mt-1 text-xs text-[#B45309] dark:text-[#F59E0B]">
                      Wake-up alarm enabled at {formatTime12h(goal.reminder.timeHHMM)}
                    </p>
                  )}

                  {/* Study Topic Checklist Preview */}
                  {goal.topics.length > 0 && (
                    <div className="mt-3.5 pt-3 border-t border-[#E7E3DC] dark:border-[#2E2C28]">
                      <div className="flex items-center justify-between text-xs text-[#6B655E] dark:text-[#A39D93] mb-2">
                        <span>{goal.studySubject ? `${goal.studySubject} topics` : 'Study topics'}</span>
                        <span className="font-mono tabular-nums">
                          {goal.topics.filter((t) => t.completed).length}/{goal.topics.length} done
                        </span>
                      </div>
                      <ul className="space-y-1">
                        {goal.topics.map((topic) => (
                          <li key={topic.id}>
                            <label className="flex items-center justify-between gap-2 min-h-[48px] py-1 text-sm cursor-pointer">
                              <span className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={topic.completed}
                                  onChange={() => onToggleTopic(goal.id, topic.id, todayKey())}
                                  className="w-5 h-5 rounded accent-[#1E5B45] dark:accent-[#4CA683]"
                                />
                                <span
                                  className={`truncate ${
                                    topic.completed
                                      ? 'line-through text-[#6B655E] dark:text-[#A39D93]'
                                      : 'text-[#1C1917] dark:text-[#F4F1EC]'
                                  }`}
                                >
                                  {topic.title}
                                </span>
                              </span>
                              <span className="font-mono tabular-nums text-[#6B655E] dark:text-[#A39D93] shrink-0">
                                {formatDurationShort(topic.loggedSeconds)}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Action Footer */}
                <div className="pt-3 border-t border-[#E7E3DC] dark:border-[#2E2C28] flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onEditGoal(goal)}
                    className="min-h-[48px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#FAF8F5] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  {goal.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => onSetStatus(goal.id, 'paused')}
                      className="min-h-[48px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] hover:bg-[#FAF8F5] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </button>
                  )}

                  {goal.status === 'paused' && (
                    <button
                      type="button"
                      onClick={() => onSetStatus(goal.id, 'active')}
                      className="min-h-[48px] px-3.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <PlayCircle className="w-3.5 h-3.5" />
                      <span>Resume</span>
                    </button>
                  )}

                  {goal.status !== 'archived' ? (
                    <button
                      type="button"
                      onClick={() => onSetStatus(goal.id, 'archived')}
                      className="min-h-[48px] px-3.5 rounded-xl text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] hover:bg-[#FAF8F5] dark:hover:bg-[#252320] inline-flex items-center gap-1.5 ml-auto cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Archive</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSetStatus(goal.id, 'active')}
                      className="min-h-[48px] px-3.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center gap-1.5 ml-auto cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restore</span>
                    </button>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
};
