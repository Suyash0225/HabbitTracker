import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Clock,
  Edit3,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { androidAlarms, AndroidAlarmPermissionStatus } from '../native/androidAlarms';
import { FocusTimeSlot, Goal } from '../types';
import { formatTime12h, WEEKDAY_SHORT } from '../utils/date';

interface BestFocusTimesPanelProps {
  goals: Goal[];
  focusNotificationsEnabled: boolean;
  focusTimes: FocusTimeSlot[];
  onToggleEnabled: (enabled: boolean) => void;
  onUpdateFocusTimes: (next: FocusTimeSlot[]) => void;
  onTestFocusNotification: (slotId?: string) => Promise<void> | void;
  /** Optional external permission status when rendered inside SettingsDrawer */
  externalNotifStatus?: AndroidAlarmPermissionStatus['notifications'];
  onRequestNotifications?: () => Promise<void>;
}

const PRESET_LABELS = ['Morning Deep Focus', 'Midday Reset', 'Evening Peak'] as const;
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const WORKDAYS = [1, 2, 3, 4, 5];

function formatDaysLabel(weekdays: number[]): string {
  if (weekdays.length === 7) return 'Every day';
  const sorted = [...weekdays].sort((a, b) => a - b);
  if (sorted.length === 5 && sorted.every((d, i) => d === WORKDAYS[i])) {
    return 'Mon–Fri';
  }
  if (sorted.length === 2 && sorted[0] === 0 && sorted[1] === 6) {
    return 'Weekends';
  }
  return sorted.map((d) => WEEKDAY_SHORT[d]).join(', ');
}

export const BestFocusTimesPanel: React.FC<BestFocusTimesPanelProps> = ({
  goals,
  focusNotificationsEnabled,
  focusTimes,
  onToggleEnabled,
  onUpdateFocusTimes,
  onTestFocusNotification,
  externalNotifStatus,
  onRequestNotifications,
}) => {
  const activeGoals = useMemo(() => goals.filter((g) => g.status === 'active'), [goals]);
  const sortedSlots = useMemo(
    () => [...focusTimes].sort((a, b) => a.timeHHMM.localeCompare(b.timeHHMM)),
    [focusTimes]
  );

  const [localNotifStatus, setLocalNotifStatus] =
    useState<AndroidAlarmPermissionStatus['notifications']>('prompt');
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Draft state for Add / Edit form
  const [draftLabel, setDraftLabel] = useState('Afternoon Focus');
  const [draftTime, setDraftTime] = useState('14:30');
  const [draftWeekdays, setDraftWeekdays] = useState<number[]>(ALL_DAYS);
  const [draftScopeAll, setDraftScopeAll] = useState(true);
  const [draftGoalIds, setDraftGoalIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (externalNotifStatus) return;
    let mounted = true;
    void androidAlarms.checkPermissions().then((status) => {
      if (mounted) setLocalNotifStatus(status.notifications);
    });
    return () => {
      mounted = false;
    };
  }, [externalNotifStatus]);

  const notifStatus = externalNotifStatus ?? localNotifStatus;

  const handleRequestPerms = async () => {
    if (onRequestNotifications) {
      await onRequestNotifications();
      return;
    }
    const granted = await androidAlarms.requestNotificationPermission();
    setLocalNotifStatus(granted ? 'granted' : 'denied');
  };

  const openAddForm = () => {
    setEditingSlotId(null);
    setDraftLabel('Afternoon Focus');
    setDraftTime('14:30');
    setDraftWeekdays(ALL_DAYS);
    setDraftScopeAll(true);
    setDraftGoalIds([]);
    setFormError(null);
    setIsAdding(true);
  };

  const openEditForm = (slot: FocusTimeSlot) => {
    setIsAdding(false);
    setEditingSlotId(slot.id);
    setDraftLabel(slot.label);
    setDraftTime(slot.timeHHMM);
    setDraftWeekdays(slot.weekdays.length > 0 ? slot.weekdays : ALL_DAYS);
    const hasSpecific = slot.goalIds.length > 0;
    setDraftScopeAll(!hasSpecific);
    setDraftGoalIds(slot.goalIds);
    setFormError(null);
  };

  const closeForm = () => {
    setIsAdding(false);
    setEditingSlotId(null);
    setFormError(null);
  };

  const toggleDraftDay = (dayIdx: number) => {
    setDraftWeekdays((prev) =>
      prev.includes(dayIdx)
        ? prev.filter((d) => d !== dayIdx)
        : [...prev, dayIdx].sort((a, b) => a - b)
    );
    if (formError) setFormError(null);
  };

  const toggleDraftGoal = (goalId: string) => {
    setDraftGoalIds((prev) =>
      prev.includes(goalId) ? prev.filter((id) => id !== goalId) : [...prev, goalId]
    );
    if (formError) setFormError(null);
  };

  const handleSaveSlot = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedLabel = draftLabel.trim() || 'Focus Window';
    if (!/^\d{2}:\d{2}$/.test(draftTime)) {
      setFormError('Please select a valid focus time.');
      return;
    }
    if (draftWeekdays.length === 0) {
      setFormError('Choose at least one day of the week.');
      return;
    }
    if (!draftScopeAll && draftGoalIds.length === 0) {
      setFormError('Select at least one active goal, or switch to All active goals.');
      return;
    }

    const goalIdsToSave = draftScopeAll ? [] : draftGoalIds;

    if (editingSlotId) {
      const next = focusTimes.map((slot) =>
        slot.id === editingSlotId
          ? {
              ...slot,
              label: cleanedLabel,
              timeHHMM: draftTime,
              weekdays: [...draftWeekdays].sort((a, b) => a - b),
              goalIds: goalIdsToSave,
            }
          : slot
      );
      onUpdateFocusTimes(next);
    } else {
      const newSlot: FocusTimeSlot = {
        id: `focus-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: cleanedLabel,
        timeHHMM: draftTime,
        enabled: true,
        weekdays: [...draftWeekdays].sort((a, b) => a - b),
        goalIds: goalIdsToSave,
      };
      onUpdateFocusTimes([...focusTimes, newSlot]);
      if (!focusNotificationsEnabled) {
        onToggleEnabled(true);
      }
    }
    closeForm();
  };

  const handleToggleSlot = (slotId: string) => {
    onUpdateFocusTimes(
      focusTimes.map((s) => (s.id === slotId ? { ...s, enabled: !s.enabled } : s))
    );
  };

  const handleDeleteSlot = (slotId: string) => {
    onUpdateFocusTimes(focusTimes.filter((s) => s.id !== slotId));
    if (editingSlotId === slotId) {
      closeForm();
    }
  };

  const isFormOpen = isAdding || editingSlotId !== null;

  const renderSlotForm = (mode: 'add' | 'edit') => (
    <form
      onSubmit={handleSaveSlot}
      data-testid={mode === 'edit' ? 'edit-focus-time-form' : 'add-focus-time-form'}
      className="rounded-2xl border border-[#1E5B45]/45 dark:border-[#4CA683]/50 bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-[#1E5B45] dark:text-[#4CA683]">
          {mode === 'edit' ? 'Edit Focus Time' : 'New Focus Time'}
        </p>
        <button
          type="button"
          onClick={closeForm}
          className="min-h-[32px] px-2 text-xs font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1C1917] dark:hover:text-[#F4F1EC] cursor-pointer"
        >
          Cancel
        </button>
      </div>

      {formError && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-400">
          {formError}
        </p>
      )}

      {/* Time Picker (first so user can immediately edit the time) */}
      <div>
        <label
          htmlFor="focus-slot-time"
          className="block text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] mb-1"
        >
          Focus time
        </label>
        <input
          id="focus-slot-time"
          type="time"
          value={draftTime}
          onChange={(e) => setDraftTime(e.target.value)}
          className="w-full min-h-[46px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 font-mono text-base text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
        />
      </div>

      {/* Label + Quick Presets */}
      <div className="space-y-1.5">
        <label
          htmlFor="focus-slot-label"
          className="block text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC]"
        >
          Focus window name
        </label>
        <input
          id="focus-slot-label"
          type="text"
          maxLength={60}
          value={draftLabel}
          onChange={(e) => setDraftLabel(e.target.value)}
          placeholder="e.g., Morning Deep Focus"
          className="w-full min-h-[44px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] px-3 text-sm text-[#1C1917] dark:text-[#F4F1EC] focus:outline-none focus:ring-2 focus:ring-[#1E5B45] dark:focus:ring-[#4CA683]"
        />
        <div className="flex flex-wrap gap-1.5">
          {PRESET_LABELS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setDraftLabel(preset)}
              className="px-2.5 py-1 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[11px] font-medium text-[#6B655E] dark:text-[#A39D93] hover:text-[#1E5B45] dark:hover:text-[#4CA683] cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      {/* Active Days */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC]">Days</span>
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setDraftWeekdays(ALL_DAYS)}
              className="font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:underline cursor-pointer"
            >
              Every day
            </button>
            <span className="text-[#E7E3DC] dark:text-[#2E2C28]">|</span>
            <button
              type="button"
              onClick={() => setDraftWeekdays(WORKDAYS)}
              className="font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:underline cursor-pointer"
            >
              Mon–Fri
            </button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAY_SHORT.map((dayLabel, idx) => {
            const selected = draftWeekdays.includes(idx);
            return (
              <button
                key={dayLabel}
                type="button"
                onClick={() => toggleDraftDay(idx)}
                className={`min-h-[40px] rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                  selected
                    ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15]'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                {dayLabel.slice(0, 2)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Goals Scope */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC]">
          Remind me about
        </span>
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320]">
          <button
            type="button"
            onClick={() => setDraftScopeAll(true)}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              draftScopeAll
                ? 'bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] shadow-xs'
                : 'text-[#6B655E] dark:text-[#A39D93]'
            }`}
          >
            All active goals
          </button>
          <button
            type="button"
            onClick={() => setDraftScopeAll(false)}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              !draftScopeAll
                ? 'bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] shadow-xs'
                : 'text-[#6B655E] dark:text-[#A39D93]'
            }`}
          >
            Pick specific goals
          </button>
        </div>

        {!draftScopeAll && (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
            {activeGoals.length === 0 ? (
              <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">No active goals yet.</p>
            ) : (
              activeGoals.map((goal) => {
                const checked = draftGoalIds.includes(goal.id);
                return (
                  <button
                    key={goal.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleDraftGoal(goal.id)}
                    className={`w-full min-h-[40px] px-3 py-1.5 rounded-xl border text-left flex items-center gap-2.5 text-xs transition-colors cursor-pointer ${
                      checked
                        ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/8 dark:bg-[#4CA683]/15 text-[#1C1917] dark:text-[#F4F1EC]'
                        : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93]'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        checked
                          ? 'border-[#1E5B45] bg-[#1E5B45] dark:border-[#4CA683] dark:bg-[#4CA683] text-white dark:text-[#0E1A15]'
                          : 'border-[#C8C1B6] dark:border-[#4A4640]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className="truncate font-medium">{goal.name}</span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      <button
        type="submit"
        className="w-full min-h-[44px] rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
      >
        {mode === 'edit' ? 'Save Changes' : 'Add Focus Time'}
      </button>
    </form>
  );

  return (
    <div className="space-y-3" data-testid="best-focus-times-panel">
      {/* Master Toggle Header */}
      <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <BellRing className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] leading-snug">
              Best Focus Time Reminders
            </p>
            <p className="text-xs text-[#6B655E] dark:text-[#A39D93] leading-relaxed">
              Tap any time below to edit, or add your own peak focus hours.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={focusNotificationsEnabled}
          aria-label="Toggle Best Focus Time reminders"
          onClick={() => onToggleEnabled(!focusNotificationsEnabled)}
          className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
            focusNotificationsEnabled
              ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
              : 'bg-[#E7E3DC] dark:bg-[#2E2C28]'
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-[#121110] transition-transform ${
              focusNotificationsEnabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Notification Permission Prompt when not yet granted */}
      {focusNotificationsEnabled && notifStatus === 'prompt' && (
        <div className="rounded-xl border border-[#B45309]/30 dark:border-[#F59E0B]/35 bg-[#B45309]/8 dark:bg-[#F59E0B]/12 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-xs text-[#1C1917] dark:text-[#F4F1EC] flex-1 min-w-[180px]">
            Allow notifications so Daymark can nudge you at your Best Focus Times.
          </p>
          <button
            type="button"
            onClick={() => void handleRequestPerms()}
            className="min-h-[40px] px-3 rounded-lg bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>Enable Notifications</span>
          </button>
        </div>
      )}

      {focusNotificationsEnabled && notifStatus === 'denied' && (
        <p className="text-xs text-[#B45309] dark:text-[#F59E0B] bg-[#B45309]/8 dark:bg-[#F59E0B]/12 border border-[#B45309]/25 dark:border-[#F59E0B]/30 rounded-xl px-3 py-2">
          Notifications are currently blocked in device/browser settings. Enable them to receive push alerts at your focus times.
        </p>
      )}

      {/* List of Configured Focus Windows (inline edit directly in place!) */}
      <div className={`space-y-2 ${!focusNotificationsEnabled ? 'opacity-60' : ''}`}>
        {sortedSlots.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 text-center">
            <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
              No focus times configured yet. Add your peak morning or evening hours below.
            </p>
          </div>
        ) : (
          sortedSlots.map((slot) => {
            if (editingSlotId === slot.id) {
              return <React.Fragment key={slot.id}>{renderSlotForm('edit')}</React.Fragment>;
            }

            const targetedCount =
              slot.goalIds.length === 0
                ? activeGoals.length
                : activeGoals.filter((g) => slot.goalIds.includes(g.id)).length;
            const scopeSummary =
              slot.goalIds.length === 0
                ? `All active goals (${targetedCount})`
                : `${targetedCount} selected ${targetedCount === 1 ? 'goal' : 'goals'}`;

            return (
              <div
                key={slot.id}
                className={`rounded-xl border p-3 transition-colors ${
                  slot.enabled && focusNotificationsEnabled
                    ? 'border-[#1E5B45]/30 dark:border-[#4CA683]/35 bg-[#FFFFFF] dark:bg-[#1C1B19]'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110]'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => openEditForm(slot)}
                    className="min-w-0 flex-1 text-left group cursor-pointer"
                    aria-label={`Edit ${slot.label} (${formatTime12h(slot.timeHHMM)})`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-xs font-bold px-2 py-0.5 rounded-lg bg-[#1E5B45]/10 dark:bg-[#4CA683]/15 text-[#1E5B45] dark:text-[#4CA683] group-hover:bg-[#1E5B45]/18 dark:group-hover:bg-[#4CA683]/25 transition-colors">
                        <Clock className="w-3 h-3 shrink-0" />
                        {formatTime12h(slot.timeHHMM)}
                      </span>
                      <span className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC] truncate group-hover:text-[#1E5B45] dark:group-hover:text-[#4CA683] transition-colors">
                        {slot.label}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                      {formatDaysLabel(slot.weekdays)} · {scopeSummary}
                    </p>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={slot.enabled}
                    aria-label={`Toggle ${slot.label}`}
                    onClick={() => handleToggleSlot(slot.id)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 mt-0.5 ${
                      slot.enabled
                        ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                        : 'bg-[#E7E3DC] dark:bg-[#2E2C28]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white dark:bg-[#121110] transition-transform ${
                        slot.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="mt-2.5 pt-2 border-t border-[#E7E3DC]/70 dark:border-[#2E2C28]/70 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void onTestFocusNotification(slot.id)}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#1E5B45] dark:text-[#4CA683] hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/12 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>Test Push</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditForm(slot)}
                      aria-label={`Edit ${slot.label}`}
                      className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSlot(slot.id)}
                      aria-label={`Delete ${slot.label}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg text-[#6B655E] dark:text-[#A39D93] hover:text-red-700 dark:hover:text-red-400 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Focus Window Form or Trigger */}
      {isAdding ? (
        renderSlotForm('add')
      ) : !isFormOpen && focusTimes.length < 8 ? (
        <button
          type="button"
          onClick={openAddForm}
          className="w-full min-h-[44px] px-3 rounded-xl border border-[#1E5B45]/35 dark:border-[#4CA683]/45 bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1E5B45] dark:text-[#4CA683] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/12 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Add Best Focus Time</span>
        </button>
      ) : null}
    </div>
  );
};
