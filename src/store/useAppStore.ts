import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveAlarmAlert,
  ActiveTimerState,
  AdaptiveWarmupPlan,
  AppPreferences,
  DailyLog,
  Goal,
  GoalScheduleSnapshot,
  GoalStatus,
  PersistedState,
  PhoneDetoxState,
  PhoneFreeSession,
  RealSpeakingSession,
  TimerMode,
  ToneId,
  UrgePauseEntry,
  VoiceCoachFeedback,
  VoiceDailyChecklist,
  VoiceMasteryDurations,
  VoicePracticeScript,
} from '../types';
import { isLogComplete, makeLogKey, matchesSchedule } from '../utils/analytics';
import { audioEngine } from '../utils/audio';
import { deleteCustomAudioFile, saveCustomAudioFile } from '../utils/customSoundStorage';
import { formatDurationShort, todayKey } from '../utils/date';
import { getOrCreateDetoxDailyLog } from '../utils/phoneDetox';
import { countVoiceChecks, VOICE_MASTERY_GOAL_ID } from '../utils/voiceMastery';
import { Capacitor } from '@capacitor/core';
import { androidAlarms } from '../native/androidAlarms';
import { loadPersistedState, savePersistedState, validateImportedState } from './storage';

export interface ToastMessage {
  id: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function computeElapsedSeconds(timer: ActiveTimerState | null, nowMs: number = Date.now()): number {
  if (!timer) return 0;
  if (timer.status === 'running' && timer.startedAtEpochMs) {
    const deltaSec = Math.max(0, (nowMs - timer.startedAtEpochMs) / 1000);
    return timer.accumulatedSeconds + deltaSec;
  }
  return timer.accumulatedSeconds;
}

function upsertTodaySnapshot(goal: Goal, dateKey: string): GoalScheduleSnapshot[] {
  const nextSnap: GoalScheduleSnapshot = {
    effectiveFrom: dateKey,
    schedule: goal.schedule,
    targetType: goal.targetType,
    targetValue: goal.targetValue,
    unitLabel: goal.unitLabel,
    status: goal.status,
  };
  const history = Array.isArray(goal.scheduleHistory) ? [...goal.scheduleHistory] : [];
  const existingIdx = history.findIndex((s) => s.effectiveFrom === dateKey);
  if (existingIdx >= 0) {
    history[existingIdx] = nextSnap;
  } else {
    history.push(nextSnap);
    history.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  }
  return history;
}

async function showBrowserNotification(
  title: string,
  body: string,
  tag?: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const notifTag = tag || `daymark-${title}`;
  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: notifTag,
  };

  // Prefer Service Worker registration notifications for PWA & mobile reliability
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.active) {
        await reg.showNotification(title, options);
        return true;
      }
    } catch {
      // Fall through to direct Notification constructor
    }
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

function buildFocusGoalsSummary(goals: Goal[]): string {
  if (goals.length === 0) {
    return 'All active goals for this focus window are already complete!';
  }
  if (goals.length === 1) {
    return `Up next: ${goals[0].name}`;
  }
  const preview = goals
    .slice(0, 2)
    .map((g) => g.name)
    .join(', ');
  const remaining = goals.length - 2;
  return remaining > 0
    ? `${goals.length} active goals ready: ${preview} & ${remaining} more`
    : `${goals.length} active goals ready: ${preview}`;
}

export function useAppStore() {
  const [state, setState] = useState<PersistedState>(() => loadPersistedState());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeAlarm, setActiveAlarm] = useState<ActiveAlarmAlert | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const firedAlarmsRef = useRef<Set<string>>(new Set());
  const snoozedAlarmsRef = useRef<ActiveAlarmAlert[]>([]);
  const toastTimeoutRef = useRef<number | null>(null);

  const pushToast = useCallback((text: string, actionLabel?: string, onAction?: () => void) => {
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    const id = `toast-${Date.now()}`;
    setToast({ id, text, actionLabel, onAction });
    toastTimeoutRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4200);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimeoutRef.current !== null) {
      window.clearTimeout(toastTimeoutRef.current);
    }
    setToast(null);
  }, []);

  // Persist every state change immediately to on-device storage
  useEffect(() => {
    savePersistedState(state);
  }, [state]);

  // Sync dark mode class on <html> and Android status/navigation bar icon style
  useEffect(() => {
    const isDark = state.preferences.theme === 'dark';
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (Capacitor.isNativePlatform()) {
      const plugins = (
        Capacitor as unknown as {
          Plugins?: {
            SystemBars?: { setStyle?: (opts: { style: 'LIGHT' | 'DARK' }) => Promise<void> };
          };
        }
      ).Plugins;
      void plugins?.SystemBars?.setStyle?.({ style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
    }
  }, [state.preferences.theme]);

  // Sync all active goal reminders, wake-up alarms, Best Focus Times & Digital Sunset with native Android AlarmManager
  useEffect(() => {
    const syncNativeAlarms = () => {
      void androidAlarms.syncGoalReminders(
        state.goals,
        {
          enabled: state.preferences.focusNotificationsEnabled,
          focusTimes: state.preferences.focusTimes,
          defaultToneId: state.preferences.defaultToneId,
        },
        {
          enabled: state.phoneDetox.digitalSunsetEnabled,
          timeHHMM: state.phoneDetox.digitalSunsetTimeHHMM,
          message: state.phoneDetox.digitalSunsetMessage,
          defaultToneId: state.preferences.defaultToneId,
        }
      );
    };
    syncNativeAlarms();

    if (!androidAlarms.isNativeAndroid()) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncNativeAlarms();
      }
    };
    window.addEventListener('focus', syncNativeAlarms);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', syncNativeAlarms);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [
    state.goals,
    state.preferences.focusNotificationsEnabled,
    state.preferences.focusTimes,
    state.preferences.defaultToneId,
    state.phoneDetox.digitalSunsetEnabled,
    state.phoneDetox.digitalSunsetTimeHHMM,
    state.phoneDetox.digitalSunsetMessage,
  ]);

  // Sync wake-up anti-sleep challenge mode & mantra to Android SharedPreferences
  useEffect(() => {
    void androidAlarms.saveWakeUpChallengeConfig(
      state.preferences.wakeUpChallengeMode,
      state.preferences.wakeUpMantra
    );
  }, [state.preferences.wakeUpChallengeMode, state.preferences.wakeUpMantra]);

  // Sync whether custom phone audio should play for native Android wake-up alarms
  useEffect(() => {
    void androidAlarms.setUseCustomAlarmSound(state.preferences.defaultToneId === 'custom');
  }, [state.preferences.defaultToneId]);

  // Hydrate custom phone audio on startup (IndexedDB on web, internal storage info on native Android)
  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      if (androidAlarms.isNativeAndroid()) {
        const info = await androidAlarms.getCustomAlarmSoundInfo();
        if (!active) return;
        if (info.hasCustom && info.name) {
          setState((prev) =>
            prev.preferences.customToneName === info.name
              ? prev
              : {
                  ...prev,
                  preferences: { ...prev.preferences, customToneName: info.name },
                }
          );
        }
      } else {
        const loadedName = await audioEngine.loadCustomAudioFromStorage();
        if (!active) return;
        if (loadedName) {
          setState((prev) =>
            prev.preferences.customToneName === loadedName
              ? prev
              : {
                  ...prev,
                  preferences: { ...prev.preferences, customToneName: loadedName },
                }
          );
        }
      }
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  // Sync running countdown timer completion alert with native Android AlarmManager
  useEffect(() => {
    const timer = state.activeTimer;
    if (
      !timer ||
      timer.mode !== 'countdown' ||
      timer.status !== 'running' ||
      !timer.startedAtEpochMs ||
      timer.countdownCompletedNotified
    ) {
      void androidAlarms.cancelCountdownAlert();
      return;
    }
    const remainingMs = Math.max(
      0,
      (timer.targetSeconds - timer.accumulatedSeconds) * 1000 -
        Math.max(0, Date.now() - timer.startedAtEpochMs)
    );
    if (remainingMs <= 500) return;

    const goal = state.goals.find((g) => g.id === timer.goalId);
    const tone = goal?.reminder.toneId ?? state.preferences.defaultToneId;
    void androidAlarms.scheduleCountdownAlert(
      timer.goalId,
      `${goal?.name ?? 'Timer'} finished`,
      Date.now() + remainingMs,
      tone
    );
  }, [state.activeTimer, state.goals, state.preferences.defaultToneId]);

  // Wall-clock tick for live timer display + visibility/focus restoration
  useEffect(() => {
    const syncClock = () => setNowMs(Date.now());
    const interval = window.setInterval(syncClock, 500);
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', syncClock);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncClock);
      document.removeEventListener('visibilitychange', syncClock);
    };
  }, []);

  // Countdown completion check (works accurately even after screen lock / tab return)
  useEffect(() => {
    const timer = state.activeTimer;
    if (!timer || timer.mode !== 'countdown' || timer.status !== 'running') return;
    if (timer.countdownCompletedNotified) return;

    const elapsed = computeElapsedSeconds(timer, nowMs);
    if (elapsed >= timer.targetSeconds) {
      const goal = state.goals.find((g) => g.id === timer.goalId);
      const tone = goal?.reminder.toneId ?? state.preferences.defaultToneId;
      audioEngine.playToneOnce(tone, state.preferences.vibrationEnabled);
      showBrowserNotification(
        `${goal?.name ?? 'Timer'} finished`,
        'Target duration reached. Tap Finish to save your session.'
      );
      pushToast(`Countdown finished for ${goal?.name ?? 'task'}. Tap Finish to save.`);
      setState((prev) => {
        if (!prev.activeTimer) return prev;
        return {
          ...prev,
          activeTimer: {
            ...prev.activeTimer,
            status: 'paused',
            accumulatedSeconds: Math.round(elapsed),
            startedAtEpochMs: undefined,
            countdownCompletedNotified: true,
          },
        };
      });
    }
  }, [nowMs, pushToast, state.activeTimer, state.goals, state.preferences.defaultToneId, state.preferences.vibrationEnabled]);

  // Alarm & Reminder Scheduler (web-only 1s check against wall clock; native Android uses AlarmManager + AlarmSoundService)
  useEffect(() => {
    if (androidAlarms.isNativeAndroid()) return;
    const checkReminders = () => {
      const now = new Date();
      const nowTimeMs = now.getTime();
      const tKey = todayKey();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      // Check snoozed alarms first
      const dueSnoozeIdx = snoozedAlarmsRef.current.findIndex(
        (item) => item.snoozedUntilMs && nowTimeMs >= item.snoozedUntilMs
      );
      if (dueSnoozeIdx >= 0) {
        const [dueSnooze] = snoozedAlarmsRef.current.splice(dueSnoozeIdx, 1);
        setActiveAlarm({ ...dueSnooze, snoozedUntilMs: undefined });
        audioEngine.startAlarmLoop(dueSnooze.toneId, state.preferences.vibrationEnabled);
        showBrowserNotification(dueSnooze.title, dueSnooze.subtitle);
        return;
      }

      for (const goal of state.goals) {
        if (goal.status !== 'active' || !goal.reminder.enabled) continue;
        if (!matchesSchedule(goal.schedule, tKey)) continue;
        if (goal.reminder.timeHHMM !== hhmm) continue;

        const fireKey = `${tKey}::${goal.id}::${hhmm}`;
        if (firedAlarmsRef.current.has(fireKey)) continue;
        firedAlarmsRef.current.add(fireKey);

        // Skip if already completed today
        const log = state.logs[makeLogKey(tKey, goal.id)];
        if (isLogComplete(log, goal.targetType, goal.targetValue)) continue;

        if (goal.reminder.isWakeUpAlarm) {
          const effectiveTone: ToneId =
            state.preferences.defaultToneId === 'custom' && audioEngine.hasCustomAudio()
              ? 'custom'
              : goal.reminder.toneId;
          const alert: ActiveAlarmAlert = {
            id: fireKey,
            goalId: goal.id,
            title: goal.name,
            subtitle: 'Wake-up alarm',
            timeHHMM: goal.reminder.timeHHMM,
            isWakeUpAlarm: true,
            toneId: effectiveTone,
          };
          setActiveAlarm(alert);
          audioEngine.startAlarmLoop(effectiveTone, state.preferences.vibrationEnabled);
          showBrowserNotification(`Alarm: ${goal.name}`, 'Complete your wake-up challenge to stop.');
        } else {
          audioEngine.playToneOnce(goal.reminder.toneId, state.preferences.vibrationEnabled);
          void showBrowserNotification(`Reminder: ${goal.name}`, `Scheduled for ${hhmm}`);
          pushToast(`Reminder: ${goal.name}`);
        }
      }

      // Check user-defined Best Focus Time windows for active incomplete goals
      if (state.preferences.focusNotificationsEnabled && state.preferences.focusTimes.length > 0) {
        const weekday = now.getDay();
        for (const slot of state.preferences.focusTimes) {
          if (!slot.enabled) continue;
          if (slot.timeHHMM !== hhmm) continue;
          if (!slot.weekdays.includes(weekday)) continue;

          const focusFireKey = `focus::${tKey}::${slot.id}::${hhmm}`;
          if (firedAlarmsRef.current.has(focusFireKey)) continue;
          firedAlarmsRef.current.add(focusFireKey);

          const pendingGoals = state.goals.filter((g) => {
            if (g.status !== 'active') return false;
            if (!matchesSchedule(g.schedule, tKey)) return false;
            if (slot.goalIds.length > 0 && !slot.goalIds.includes(g.id)) return false;
            const log = state.logs[makeLogKey(tKey, g.id)];
            return !isLogComplete(log, g.targetType, g.targetValue);
          });

          if (pendingGoals.length === 0) continue;

          const focusTone: ToneId =
            state.preferences.defaultToneId === 'custom' && !audioEngine.hasCustomAudio()
              ? 'chime'
              : state.preferences.defaultToneId;
          const summary = buildFocusGoalsSummary(pendingGoals);
          audioEngine.playToneOnce(focusTone, state.preferences.vibrationEnabled);
          void showBrowserNotification(
            `Best Focus Time · ${slot.label}`,
            summary,
            `daymark-focus-${slot.id}`
          );
          pushToast(`${slot.label}: ${summary}`);
        }
      }

      // Check Night Digital Sunset bedtime cutoff reminder
      if (
        state.phoneDetox.digitalSunsetEnabled &&
        state.phoneDetox.digitalSunsetTimeHHMM === hhmm
      ) {
        const sunsetFireKey = `sunset::${tKey}::${hhmm}`;
        if (!firedAlarmsRef.current.has(sunsetFireKey)) {
          firedAlarmsRef.current.add(sunsetFireKey);
          const sunsetTone: ToneId =
            state.preferences.defaultToneId === 'custom' && !audioEngine.hasCustomAudio()
              ? 'soft-pulse'
              : state.preferences.defaultToneId;
          audioEngine.playToneOnce(sunsetTone, state.preferences.vibrationEnabled);
          void showBrowserNotification(
            'Night Digital Sunset · Phone Side Rakho',
            state.phoneDetox.digitalSunsetMessage,
            'daymark-digital-sunset'
          );
          pushToast(`Digital Sunset: ${state.phoneDetox.digitalSunsetMessage}`);
        }
      }
    };

    const handle = window.setInterval(checkReminders, 1000);
    return () => window.clearInterval(handle);
  }, [
    pushToast,
    state.goals,
    state.logs,
    state.phoneDetox.digitalSunsetEnabled,
    state.phoneDetox.digitalSunsetMessage,
    state.phoneDetox.digitalSunsetTimeHHMM,
    state.preferences.defaultToneId,
    state.preferences.focusNotificationsEnabled,
    state.preferences.focusTimes,
    state.preferences.vibrationEnabled,
  ]);

  // --- Goal CRUD (preserves past completion records & schedule history) ---

  const addGoal = useCallback(
    (input: Omit<Goal, 'id' | 'createdDate' | 'scheduleHistory' | 'status'>) => {
      const createdDate = todayKey();
      const newGoal: Goal = {
        ...input,
        id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        status: 'active',
        createdDate,
        scheduleHistory: [
          {
            effectiveFrom: createdDate,
            schedule: input.schedule,
            targetType: input.targetType,
            targetValue: input.targetValue,
            unitLabel: input.unitLabel,
            status: 'active',
          },
        ],
      };
      setState((prev) => ({
        ...prev,
        goals: [...prev.goals, newGoal],
      }));
      pushToast(`Added "${newGoal.name}"`);
      return newGoal;
    },
    [pushToast]
  );

  const updateGoal = useCallback(
    (goalId: string, patch: Partial<Omit<Goal, 'id' | 'createdDate' | 'scheduleHistory'>>) => {
      const tKey = todayKey();
      setState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const updated: Goal = {
            ...g,
            ...patch,
          };
          updated.scheduleHistory = upsertTodaySnapshot(updated, tKey);
          return updated;
        }),
      }));
      pushToast('Goal updated');
    },
    [pushToast]
  );

  const setGoalStatus = useCallback(
    (goalId: string, nextStatus: GoalStatus) => {
      const tKey = todayKey();
      setState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const updated: Goal = {
            ...g,
            status: nextStatus,
            pausedAtDate: nextStatus === 'paused' ? tKey : undefined,
            archivedAtDate: nextStatus === 'archived' ? tKey : undefined,
          };
          updated.scheduleHistory = upsertTodaySnapshot(updated, tKey);
          return updated;
        }),
      }));
      const verb = nextStatus === 'paused' ? 'Paused' : nextStatus === 'archived' ? 'Archived' : 'Restored';
      pushToast(`${verb} goal (past history preserved)`);
    },
    [pushToast]
  );

  const toggleGoalReminder = useCallback((goalId: string) => {
    setState((prev) => ({
      ...prev,
      goals: prev.goals.map((g) =>
        g.id === goalId
          ? { ...g, reminder: { ...g.reminder, enabled: !g.reminder.enabled } }
          : g
      ),
    }));
  }, []);

  // --- Daily Logging & Entry Corrections ---

  const upsertLog = useCallback(
    (dateKey: string, goalId: string, updater: (current: DailyLog, goal: Goal) => DailyLog) => {
      setState((prev) => {
        const goal = prev.goals.find((g) => g.id === goalId);
        if (!goal) return prev;
        const key = makeLogKey(dateKey, goalId);
        const existing: DailyLog = prev.logs[key] ?? {
          dateKey,
          goalId,
          completed: false,
          countValue: 0,
          durationSeconds: 0,
          sessions: [],
          updatedAt: new Date().toISOString(),
        };
        const updated = updater(existing, goal);
        return {
          ...prev,
          logs: {
            ...prev.logs,
            [key]: {
              ...updated,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
    },
    []
  );

  const toggleDone = useCallback(
    (dateKey: string, goalId: string) => {
      let nextCompleted = false;
      upsertLog(dateKey, goalId, (current) => {
        nextCompleted = !current.completed;
        return { ...current, completed: nextCompleted };
      });
      if (nextCompleted) {
        pushToast('Marked complete', 'Undo', () => {
          upsertLog(dateKey, goalId, (c) => ({ ...c, completed: false }));
        });
      }
    },
    [pushToast, upsertLog]
  );

  const adjustCount = useCallback(
    (dateKey: string, goalId: string, delta: number) => {
      upsertLog(dateKey, goalId, (current, goal) => {
        const nextCount = Math.max(0, current.countValue + delta);
        return {
          ...current,
          countValue: nextCount,
          completed: nextCount >= goal.targetValue,
        };
      });
    },
    [upsertLog]
  );

  const setCountValue = useCallback(
    (dateKey: string, goalId: string, value: number) => {
      upsertLog(dateKey, goalId, (current, goal) => {
        const safeVal = Math.max(0, Math.round(value));
        return {
          ...current,
          countValue: safeVal,
          completed: safeVal >= goal.targetValue,
        };
      });
    },
    [upsertLog]
  );

  const setDurationMinutes = useCallback(
    (dateKey: string, goalId: string, minutes: number) => {
      upsertLog(dateKey, goalId, (current, goal) => {
        const safeSeconds = Math.max(0, Math.round(minutes * 60));
        return {
          ...current,
          durationSeconds: safeSeconds,
          completed: safeSeconds >= goal.targetValue * 60,
        };
      });
    },
    [upsertLog]
  );

  const setMissedReason = useCallback(
    (dateKey: string, goalId: string, reason: string) => {
      const cleaned = reason.trim();
      upsertLog(dateKey, goalId, (current) => ({
        ...current,
        missedReason: cleaned || undefined,
      }));
      pushToast(cleaned ? 'Missed-task reason saved' : 'Missed-task reason cleared');
    },
    [pushToast, upsertLog]
  );

  const setDailyNote = useCallback((dateKey: string, text: string) => {
    setState((prev) => {
      const nextNotes = { ...prev.dailyNotes };
      if (text.length === 0) {
        delete nextNotes[dateKey];
      } else {
        nextNotes[dateKey] = text;
      }
      return {
        ...prev,
        dailyNotes: nextNotes,
      };
    });
  }, []);

  const toggleStudyTopic = useCallback((goalId: string, topicId: string, dateKey: string = todayKey()) => {
    setState((prev) => ({
      ...prev,
      lastStudyContext: {
        goalId,
        topicId,
        updatedAt: new Date().toISOString(),
      },
      goals: prev.goals.map((g) => {
        if (g.id !== goalId) return g;
        return {
          ...g,
          topics: g.topics.map((t) => {
            if (t.id !== topicId) return t;
            const nextDone = !t.completed;
            return {
              ...t,
              completed: nextDone,
              completedDate: nextDone ? dateKey : undefined,
            };
          }),
        };
      }),
    }));
  }, []);

  // --- Single Active Timer Engine ---

  const startOrOpenTimer = useCallback(
    (
      goalId: string,
      dateKey: string,
      mode: TimerMode,
      topicId?: string,
      forceReplace = false
    ): { ok: true } | { ok: false; activeGoalName: string } => {
      audioEngine.unlock();
      if (state.activeTimer && state.activeTimer.goalId !== goalId && !forceReplace) {
        const activeGoal = state.goals.find((g) => g.id === state.activeTimer?.goalId);
        return { ok: false, activeGoalName: activeGoal?.name ?? 'another task' };
      }

      const goal = state.goals.find((g) => g.id === goalId);
      if (!goal) return { ok: true };

      const existingLog = state.logs[makeLogKey(dateKey, goalId)];
      const remainingSec = Math.max(60, goal.targetValue * 60 - (existingLog?.durationSeconds ?? 0));
      const targetSeconds =
        mode === 'countdown'
          ? existingLog && existingLog.durationSeconds > 0 && existingLog.durationSeconds < goal.targetValue * 60
            ? remainingSec
            : goal.targetValue * 60
          : goal.targetValue * 60;

      const defaultTopicId =
        topicId ?? goal.topics.find((t) => !t.completed)?.id ?? goal.topics[0]?.id;

      const isStudyGoal = goal.category === 'Study' || goal.topics.length > 0;

      setState((prev) => ({
        ...prev,
        lastStudyContext: isStudyGoal
          ? {
              goalId,
              topicId: defaultTopicId,
              updatedAt: new Date().toISOString(),
            }
          : prev.lastStudyContext,
        activeTimer: {
          goalId,
          dateKey,
          topicId: defaultTopicId,
          mode,
          targetSeconds,
          status: 'running',
          accumulatedSeconds: 0,
          startedAtEpochMs: Date.now(),
          countdownCompletedNotified: false,
        },
      }));
      return { ok: true };
    },
    [state.activeTimer, state.goals, state.logs]
  );

  const pauseTimer = useCallback(() => {
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t || t.status !== 'running') return prev;
      const elapsed = computeElapsedSeconds(t, Date.now());
      return {
        ...prev,
        activeTimer: {
          ...t,
          status: 'paused',
          accumulatedSeconds: elapsed,
          startedAtEpochMs: undefined,
        },
      };
    });
  }, []);

  const resumeTimer = useCallback(() => {
    audioEngine.unlock();
    setState((prev) => {
      const t = prev.activeTimer;
      if (!t || t.status !== 'paused') return prev;
      return {
        ...prev,
        activeTimer: {
          ...t,
          status: 'running',
          startedAtEpochMs: Date.now(),
        },
      };
    });
  }, []);

  const updateActiveTimerConfig = useCallback((patch: Partial<Pick<ActiveTimerState, 'mode' | 'topicId' | 'targetSeconds'>>) => {
    setState((prev) => {
      if (!prev.activeTimer) return prev;
      const goal = prev.goals.find((g) => g.id === prev.activeTimer?.goalId);
      const isStudyGoal = Boolean(goal && (goal.category === 'Study' || goal.topics.length > 0));
      const nextTopicId = 'topicId' in patch ? patch.topicId : prev.activeTimer.topicId;
      return {
        ...prev,
        lastStudyContext:
          isStudyGoal && 'topicId' in patch
            ? {
                goalId: prev.activeTimer.goalId,
                topicId: nextTopicId,
                updatedAt: new Date().toISOString(),
              }
            : prev.lastStudyContext,
        activeTimer: {
          ...prev.activeTimer,
          ...patch,
          countdownCompletedNotified: false,
        },
      };
    });
  }, []);

  const finishTimer = useCallback(
    (markTopicDone = false) => {
      const timer = state.activeTimer;
      if (!timer) return;
      const elapsedSec = Math.max(1, Math.round(computeElapsedSeconds(timer, Date.now())));
      const endedIso = new Date().toISOString();
      const startedIso = new Date(Date.now() - elapsedSec * 1000).toISOString();

      setState((prev) => {
        const goal = prev.goals.find((g) => g.id === timer.goalId);
        if (!goal) return { ...prev, activeTimer: null };

        const logKey = makeLogKey(timer.dateKey, timer.goalId);
        const currentLog: DailyLog = prev.logs[logKey] ?? {
          dateKey: timer.dateKey,
          goalId: timer.goalId,
          completed: false,
          countValue: 0,
          durationSeconds: 0,
          sessions: [],
          updatedAt: endedIso,
        };

        const nextDuration = currentLog.durationSeconds + elapsedSec;
        const nextLog: DailyLog = {
          ...currentLog,
          durationSeconds: nextDuration,
          completed: nextDuration >= goal.targetValue * 60,
          sessions: [
            ...currentLog.sessions,
            {
              id: `sess-${Date.now()}`,
              startedAt: startedIso,
              endedAt: endedIso,
              durationSeconds: elapsedSec,
              topicId: timer.topicId,
              mode: timer.mode,
            },
          ],
          updatedAt: endedIso,
        };

        const nextGoals = prev.goals.map((g) => {
          if (g.id !== timer.goalId || !timer.topicId) return g;
          return {
            ...g,
            topics: g.topics.map((topic) => {
              if (topic.id !== timer.topicId) return topic;
              return {
                ...topic,
                loggedSeconds: topic.loggedSeconds + elapsedSec,
                completed: markTopicDone ? true : topic.completed,
                completedDate: markTopicDone ? timer.dateKey : topic.completedDate,
              };
            }),
          };
        });

        const isStudyGoal = goal.category === 'Study' || goal.topics.length > 0;

        return {
          ...prev,
          goals: nextGoals,
          logs: {
            ...prev.logs,
            [logKey]: nextLog,
          },
          lastStudyContext: isStudyGoal
            ? {
                goalId: timer.goalId,
                topicId: timer.topicId,
                updatedAt: endedIso,
              }
            : prev.lastStudyContext,
          activeTimer: null,
        };
      });

      const goal = state.goals.find((g) => g.id === timer.goalId);
      pushToast(`Saved ${formatDurationShort(elapsedSec)} to ${goal?.name ?? 'task'}`);
    },
    [pushToast, state.activeTimer, state.goals]
  );

  const discardTimer = useCallback(() => {
    setState((prev) => ({ ...prev, activeTimer: null }));
    pushToast('Timer session discarded');
  }, [pushToast]);

  // --- Alarm & Preferences ---

  const triggerTestAlarm = useCallback(
    (toneId?: ToneId, isWakeUpAlarm = true) => {
      audioEngine.unlock();
      const chosenTone = toneId ?? state.preferences.defaultToneId;

      if (androidAlarms.isNativeAndroid()) {
        void androidAlarms.triggerNativeTestAlarm(
          isWakeUpAlarm ? 'Wake-up Alarm Test' : 'Daymark Reminder Test',
          chosenTone,
          isWakeUpAlarm,
          state.preferences.wakeUpChallengeMode,
          state.preferences.wakeUpMantra
        );
        if (!isWakeUpAlarm) {
          pushToast('Played test reminder chime');
        }
        return;
      }

      if (isWakeUpAlarm) {
        const alert: ActiveAlarmAlert = {
          id: `test-alarm-${Date.now()}`,
          title: 'Wake-up Alarm Test',
          subtitle: 'Anti-sleep challenge active',
          timeHHMM: new Date().toTimeString().slice(0, 5),
          isWakeUpAlarm: true,
          toneId: chosenTone,
          isTest: true,
        };
        setActiveAlarm(alert);
        audioEngine.startAlarmLoop(chosenTone, state.preferences.vibrationEnabled);
      } else {
        audioEngine.playToneOnce(chosenTone, state.preferences.vibrationEnabled);
        void showBrowserNotification('Daymark Test Reminder', 'Reminder tone played successfully.');
        pushToast('Played test reminder chime');
      }
    },
    [
      pushToast,
      state.preferences.defaultToneId,
      state.preferences.vibrationEnabled,
      state.preferences.wakeUpChallengeMode,
      state.preferences.wakeUpMantra,
    ]
  );

  const scheduleTestAlarm10s = useCallback(async () => {
    audioEngine.unlock();
    const chosenTone = state.preferences.defaultToneId;
    if (androidAlarms.isNativeAndroid()) {
      const ok = await androidAlarms.scheduleTestAlarmInSeconds(
        10,
        'Daymark 10s Test Alarm',
        chosenTone,
        true,
        state.preferences.wakeUpChallengeMode,
        state.preferences.wakeUpMantra
      );
      if (ok) {
        pushToast('Test alarm scheduled in 10s — lock your phone now!');
      } else {
        pushToast('Could not schedule test alarm. Check Exact Alarm permission.');
      }
      return;
    }

    pushToast('Test alarm will ring in 10 seconds...');
    window.setTimeout(() => {
      triggerTestAlarm(chosenTone, true);
    }, 10_000);
  }, [
    pushToast,
    state.preferences.defaultToneId,
    state.preferences.wakeUpChallengeMode,
    state.preferences.wakeUpMantra,
    triggerTestAlarm,
  ]);

  const triggerFocusTimeNotification = useCallback(
    async (slotId?: string) => {
      audioEngine.unlock();
      const tKey = todayKey();
      const slot =
        state.preferences.focusTimes.find((s) => s.id === slotId) ??
        state.preferences.focusTimes.find((s) => s.enabled) ??
        state.preferences.focusTimes[0];

      const label = slot?.label ?? 'Focus Window';
      const pendingGoals = state.goals.filter((g) => {
        if (g.status !== 'active') return false;
        if (!matchesSchedule(g.schedule, tKey)) return false;
        if (slot && slot.goalIds.length > 0 && !slot.goalIds.includes(g.id)) return false;
        const log = state.logs[makeLogKey(tKey, g.id)];
        return !isLogComplete(log, g.targetType, g.targetValue);
      });

      const activeFallback =
        pendingGoals.length > 0
          ? pendingGoals
          : state.goals.filter((g) => g.status === 'active');

      const summary = buildFocusGoalsSummary(activeFallback);
      const tone: ToneId =
        state.preferences.defaultToneId === 'custom' && !audioEngine.hasCustomAudio()
          ? 'chime'
          : state.preferences.defaultToneId;

      if (androidAlarms.isNativeAndroid()) {
        const perm = await androidAlarms.checkPermissions();
        if (perm.notifications !== 'granted') {
          await androidAlarms.requestNotificationPermission();
        }
        await androidAlarms.triggerNativeTestAlarm(
          `Best Focus Time · ${label}`,
          tone,
          false
        );
        pushToast(`Sent focus reminder: ${label}`);
        return;
      }

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }

      audioEngine.playToneOnce(tone, state.preferences.vibrationEnabled);
      const delivered = await showBrowserNotification(
        `Best Focus Time · ${label}`,
        summary,
        `daymark-focus-test-${slot?.id ?? 'default'}`
      );
      pushToast(
        delivered
          ? `Focus notification sent · ${label}`
          : `${label}: ${summary}`
      );
    },
    [
      pushToast,
      state.goals,
      state.logs,
      state.preferences.defaultToneId,
      state.preferences.focusTimes,
      state.preferences.vibrationEnabled,
    ]
  );

  const temporarilyMuteActiveAlarm = useCallback((durationMs = 8500) => {
    audioEngine.temporarilyMuteLoop(durationMs);
    void androidAlarms.temporarilyMuteNativeAlarm(durationMs);
  }, []);

  const resumeActiveAlarmImmediately = useCallback(() => {
    audioEngine.resumeAlarmLoopImmediately();
    void androidAlarms.resumeNativeAlarmAudio();
  }, []);

  const dismissActiveAlarm = useCallback(
    (markGoalDone = false) => {
      audioEngine.stopAlarmLoop();
      void androidAlarms.dismissActiveNativeAlarm();
      if (markGoalDone && activeAlarm?.goalId) {
        upsertLog(todayKey(), activeAlarm.goalId, (c) => ({ ...c, completed: true }));
        pushToast(`Alarm stopped & "${activeAlarm.title}" marked done`);
      } else if (activeAlarm) {
        pushToast(activeAlarm.isTest ? 'Wake-up challenge passed — test alarm stopped' : 'Alarm stopped');
      }
      setActiveAlarm(null);
    },
    [activeAlarm, pushToast, upsertLog]
  );

  const snoozeActiveAlarm = useCallback(
    (minutes = 5) => {
      audioEngine.stopAlarmLoop();
      if (activeAlarm) {
        snoozedAlarmsRef.current.push({
          ...activeAlarm,
          subtitle: `Snoozed (${minutes} min)`,
          snoozedUntilMs: Date.now() + minutes * 60 * 1000,
        });
        pushToast(`Alarm snoozed for ${minutes} minutes`);
      }
      setActiveAlarm(null);
    },
    [activeAlarm, pushToast]
  );

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, ...patch },
    }));
  }, []);

  const applyCustomToneName = useCallback(
    (cleanName: string) => {
      setState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.status === 'active' && g.reminder.enabled
            ? { ...g, reminder: { ...g.reminder, toneId: 'custom' } }
            : g
        ),
        preferences: {
          ...prev.preferences,
          defaultToneId: 'custom',
          customToneName: cleanName,
        },
      }));
      pushToast(`Alarm ringtone set: ${cleanName}`);
    },
    [pushToast]
  );

  const pickSystemRingtone = useCallback(async (): Promise<boolean> => {
    if (!androidAlarms.isNativeAndroid()) return false;
    const res = await androidAlarms.pickSystemRingtone();
    if (!res.picked) return false;
    const cleanName = (res.name || 'Phone Ringtone').trim();
    applyCustomToneName(cleanName);
    return true;
  }, [applyCustomToneName]);

  const pickCustomAlarmSound = useCallback(
    async (webFile?: File): Promise<boolean> => {
      if (androidAlarms.isNativeAndroid()) {
        const res = await androidAlarms.pickCustomAlarmSound();
        if (!res.picked) {
          if (res.error) {
            pushToast(res.error);
          }
          return false;
        }
        const cleanName = (res.name || 'Custom Alarm Tune').trim();
        applyCustomToneName(cleanName);
        return true;
      }

      if (!webFile) return false;
      const cleanName = webFile.name.trim() || 'Custom Alarm Tune';
      audioEngine.setCustomAudioBlob(webFile);
      await saveCustomAudioFile(webFile, cleanName);
      applyCustomToneName(cleanName);
      return true;
    },
    [applyCustomToneName, pushToast]
  );

  const removeCustomAlarmSound = useCallback(async () => {
    audioEngine.clearCustomAudio();
    await deleteCustomAudioFile();
    await androidAlarms.clearCustomAlarmSound();
    setState((prev) => ({
      ...prev,
      preferences: {
        ...prev.preferences,
        defaultToneId:
          prev.preferences.defaultToneId === 'custom' ? 'classic-alarm' : prev.preferences.defaultToneId,
        customToneName: undefined,
      },
    }));
    pushToast('Custom alarm tune removed');
  }, [pushToast]);

  const previewCustomAlarmSound = useCallback(async (): Promise<boolean> => {
    if (androidAlarms.isNativeAndroid()) {
      return await androidAlarms.previewCustomAlarmSound();
    }
    audioEngine.unlock();
    return audioEngine.previewCustomAudio(5000);
  }, []);

  const stopCustomPreview = useCallback(() => {
    audioEngine.stopCustomPreview();
    void androidAlarms.stopCustomPreview();
  }, []);

  // --- Voice & English Mastery Actions (synced with daily streak goal) ---

  const setVoiceCheck = useCallback(
    (dateKey: string, field: keyof VoiceDailyChecklist, value: boolean) => {
      setState((prev) => {
        const existingCheck: VoiceDailyChecklist = prev.voiceMastery.dailyChecks[dateKey] ?? {
          warmup: false,
          speaking: false,
          reading: false,
        };
        if (existingCheck[field] === value) return prev;
        const nextCheck: VoiceDailyChecklist = {
          ...existingCheck,
          [field]: value,
        };
        const doneCount = countVoiceChecks(nextCheck);
        const logKey = makeLogKey(dateKey, VOICE_MASTERY_GOAL_ID);
        const existingLog: DailyLog = prev.logs[logKey] ?? {
          dateKey,
          goalId: VOICE_MASTERY_GOAL_ID,
          completed: false,
          countValue: 0,
          durationSeconds: 0,
          sessions: [],
          updatedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          voiceMastery: {
            ...prev.voiceMastery,
            dailyChecks: {
              ...prev.voiceMastery.dailyChecks,
              [dateKey]: nextCheck,
            },
          },
          logs: {
            ...prev.logs,
            [logKey]: {
              ...existingLog,
              countValue: doneCount,
              completed: doneCount === 3,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
    },
    []
  );

  const toggleVoiceCheck = useCallback(
    (dateKey: string, field: keyof VoiceDailyChecklist) => {
      setState((prev) => {
        const existingCheck: VoiceDailyChecklist = prev.voiceMastery.dailyChecks[dateKey] ?? {
          warmup: false,
          speaking: false,
          reading: false,
        };
        const nextCheck: VoiceDailyChecklist = {
          ...existingCheck,
          [field]: !existingCheck[field],
        };
        const doneCount = countVoiceChecks(nextCheck);
        const logKey = makeLogKey(dateKey, VOICE_MASTERY_GOAL_ID);
        const existingLog: DailyLog = prev.logs[logKey] ?? {
          dateKey,
          goalId: VOICE_MASTERY_GOAL_ID,
          completed: false,
          countValue: 0,
          durationSeconds: 0,
          sessions: [],
          updatedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          voiceMastery: {
            ...prev.voiceMastery,
            dailyChecks: {
              ...prev.voiceMastery.dailyChecks,
              [dateKey]: nextCheck,
            },
          },
          logs: {
            ...prev.logs,
            [logKey]: {
              ...existingLog,
              countValue: doneCount,
              completed: doneCount === 3,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
    },
    []
  );

  const updateVoiceDurations = useCallback((patch: Partial<VoiceMasteryDurations>) => {
    setState((prev) => {
      const curr = prev.voiceMastery.durations;
      const clamp = (val: number | undefined, fallback: number, min: number, max: number) =>
        val === undefined ? fallback : Math.max(min, Math.min(max, Math.round(val)));
      return {
        ...prev,
        voiceMastery: {
          ...prev.voiceMastery,
          durations: {
            warmupMin: clamp(patch.warmupMin, curr.warmupMin, 1, 30),
            speakingMin: clamp(patch.speakingMin, curr.speakingMin, 1, 30),
            readingMin: clamp(patch.readingMin, curr.readingMin, 1, 60),
            recordingMaxSec: clamp(patch.recordingMaxSec, curr.recordingMaxSec, 15, 180),
            guidedStepSec: clamp(patch.guidedStepSec, curr.guidedStepSec, 15, 180),
          },
        },
      };
    });
  }, []);

  const saveVoiceScript = useCallback((dateKey: string, script: VoicePracticeScript) => {
    setState((prev) => ({
      ...prev,
      voiceMastery: {
        ...prev.voiceMastery,
        dailyScripts: {
          ...prev.voiceMastery.dailyScripts,
          [dateKey]: script,
        },
      },
    }));
  }, []);

  const saveVoiceFeedback = useCallback(
    (dateKey: string, feedback: VoiceCoachFeedback) => {
      setState((prev) => {
        const existingCheck: VoiceDailyChecklist = prev.voiceMastery.dailyChecks[dateKey] ?? {
          warmup: false,
          speaking: false,
          reading: false,
        };
        const nextCheck: VoiceDailyChecklist = {
          ...existingCheck,
          speaking: true,
        };
        const doneCount = countVoiceChecks(nextCheck);
        const logKey = makeLogKey(dateKey, VOICE_MASTERY_GOAL_ID);
        const existingLog: DailyLog = prev.logs[logKey] ?? {
          dateKey,
          goalId: VOICE_MASTERY_GOAL_ID,
          completed: false,
          countValue: 0,
          durationSeconds: 0,
          sessions: [],
          updatedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          voiceMastery: {
            ...prev.voiceMastery,
            dailyChecks: {
              ...prev.voiceMastery.dailyChecks,
              [dateKey]: nextCheck,
            },
            feedbackHistory: {
              ...prev.voiceMastery.feedbackHistory,
              [dateKey]: feedback,
            },
          },
          logs: {
            ...prev.logs,
            [logKey]: {
              ...existingLog,
              countValue: doneCount,
              completed: doneCount === 3,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
      pushToast('AI Voice Coach feedback ready & Speaking Practice checked off');
    },
    [pushToast]
  );

  const saveRealSpeakingSession = useCallback(
    (session: RealSpeakingSession, silentToast = false) => {
      setState((prev) => {
        const existingCheck: VoiceDailyChecklist = prev.voiceMastery.dailyChecks[session.dateKey] ?? {
          warmup: false,
          speaking: false,
          reading: false,
        };
        const nextCheck: VoiceDailyChecklist = {
          ...existingCheck,
          speaking: true,
        };
        const doneCount = countVoiceChecks(nextCheck);
        const logKey = makeLogKey(session.dateKey, VOICE_MASTERY_GOAL_ID);
        const existingLog: DailyLog = prev.logs[logKey] ?? {
          dateKey: session.dateKey,
          goalId: VOICE_MASTERY_GOAL_ID,
          completed: false,
          countValue: 0,
          durationSeconds: 0,
          sessions: [],
          updatedAt: new Date().toISOString(),
        };

        const existingSessions = prev.voiceMastery.realSpeakingSessions ?? [];
        const existingIdx = existingSessions.findIndex((item) => item.id === session.id);
        const nextSessions =
          existingIdx >= 0
            ? existingSessions.map((item, idx) => (idx === existingIdx ? session : item))
            : [session, ...existingSessions].slice(0, 250);

        return {
          ...prev,
          voiceMastery: {
            ...prev.voiceMastery,
            dailyChecks: {
              ...prev.voiceMastery.dailyChecks,
              [session.dateKey]: nextCheck,
            },
            realSpeakingSessions: nextSessions,
          },
          logs: {
            ...prev.logs,
            [logKey]: {
              ...existingLog,
              countValue: doneCount,
              completed: doneCount === 3,
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
      if (!silentToast) {
        pushToast(
          session.attemptCount === 2
            ? 'Attempt 2 compared & saved to your speaking log (1 session)'
            : 'Real Speaking coaching saved & Speaking Practice checked off'
        );
      }
    },
    [pushToast]
  );

  const saveAdaptiveWarmup = useCallback(
    (plan: AdaptiveWarmupPlan | null) => {
      setState((prev) => ({
        ...prev,
        voiceMastery: {
          ...prev.voiceMastery,
          adaptiveWarmup: plan ?? undefined,
        },
      }));
      if (plan) {
        pushToast('Naya personalized Hinglish warm-up ready!');
      }
    },
    [pushToast]
  );

  // --- Phone Detox & Focus Shield ---

  const updatePhoneDetoxSettings = useCallback(
    (
      patch: Partial<
        Pick<
          PhoneDetoxState,
          | 'dailyBudgetMinutes'
          | 'digitalSunsetEnabled'
          | 'digitalSunsetTimeHHMM'
          | 'digitalSunsetMessage'
        >
      >
    ) => {
      setState((prev) => ({
        ...prev,
        phoneDetox: {
          ...prev.phoneDetox,
          ...patch,
          dailyBudgetMinutes:
            patch.dailyBudgetMinutes !== undefined
              ? Math.max(15, Math.min(480, Math.round(patch.dailyBudgetMinutes)))
              : prev.phoneDetox.dailyBudgetMinutes,
        },
      }));
    },
    []
  );

  const logScreenTime = useCallback(
    (dateKey: string, minutes: number | null, topDistractingApp?: string) => {
      const clamped =
        minutes === null ? null : Math.max(0, Math.min(1440, Math.round(minutes)));
      setState((prev) => {
        const current = getOrCreateDetoxDailyLog(prev.phoneDetox, dateKey);
        return {
          ...prev,
          phoneDetox: {
            ...prev.phoneDetox,
            dailyLogs: {
              ...prev.phoneDetox.dailyLogs,
              [dateKey]: {
                ...current,
                screenTimeMinutes: clamped,
                topDistractingApp:
                  topDistractingApp !== undefined
                    ? topDistractingApp || undefined
                    : current.topDistractingApp,
                updatedAt: new Date().toISOString(),
              },
            },
          },
        };
      });
      if (clamped !== null) {
        pushToast(`Screen time saved: ${clamped}m`);
      }
    },
    [pushToast]
  );

  const savePhoneFreeSession = useCallback(
    (input: Omit<PhoneFreeSession, 'id' | 'endedAt'>) => {
      const nowIso = new Date().toISOString();
      const minutesEarned = Math.max(1, Math.round(input.actualSeconds / 60));
      const newSession: PhoneFreeSession = {
        ...input,
        id: `pfs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        endedAt: nowIso,
      };
      setState((prev) => {
        const current = getOrCreateDetoxDailyLog(prev.phoneDetox, input.dateKey);
        return {
          ...prev,
          phoneDetox: {
            ...prev.phoneDetox,
            dailyLogs: {
              ...prev.phoneDetox.dailyLogs,
              [input.dateKey]: {
                ...current,
                focusMinutes: current.focusMinutes + minutesEarned,
                cleanFocusSessions:
                  current.cleanFocusSessions + (input.completedClean ? 1 : 0),
                distractionSlips: current.distractionSlips + Math.max(0, input.slips),
                updatedAt: nowIso,
              },
            },
            recentFocusSessions: [
              newSession,
              ...prev.phoneDetox.recentFocusSessions,
            ].slice(0, 40),
          },
        };
      });
      pushToast(
        input.completedClean
          ? `Clean ${minutesEarned}m Phone-Free session saved!`
          : `Saved ${minutesEarned}m focus session (${input.slips} ${input.slips === 1 ? 'slip' : 'slips'})`
      );
    },
    [pushToast]
  );

  const logUrgePause = useCallback(
    (input: Omit<UrgePauseEntry, 'id' | 'completedAt'>) => {
      const nowIso = new Date().toISOString();
      const newEntry: UrgePauseEntry = {
        ...input,
        id: `urge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        completedAt: nowIso,
      };
      setState((prev) => {
        const current = getOrCreateDetoxDailyLog(prev.phoneDetox, input.dateKey);
        return {
          ...prev,
          phoneDetox: {
            ...prev.phoneDetox,
            dailyLogs: {
              ...prev.phoneDetox.dailyLogs,
              [input.dateKey]: {
                ...current,
                urgesResisted: current.urgesResisted + 1,
                updatedAt: nowIso,
              },
            },
            recentUrgePauses: [newEntry, ...prev.phoneDetox.recentUrgePauses].slice(0, 40),
          },
        };
      });
      pushToast('Shabaash! Scroll urge beat kiya (+1 Urge Resisted)');
    },
    [pushToast]
  );

  const toggleDigitalSunsetKept = useCallback(
    (dateKey: string) => {
      let nextKept = false;
      setState((prev) => {
        const current = getOrCreateDetoxDailyLog(prev.phoneDetox, dateKey);
        nextKept = !current.digitalSunsetKept;
        return {
          ...prev,
          phoneDetox: {
            ...prev.phoneDetox,
            dailyLogs: {
              ...prev.phoneDetox.dailyLogs,
              [dateKey]: {
                ...current,
                digitalSunsetKept: nextKept,
                updatedAt: new Date().toISOString(),
              },
            },
          },
        };
      });
      pushToast(
        nextKept
          ? 'Digital Sunset check-in saved — phone-free night!'
          : 'Digital Sunset check-in unchecked'
      );
    },
    [pushToast]
  );

  const triggerTestDigitalSunset = useCallback(async () => {
    audioEngine.unlock();
    const tone: ToneId =
      state.preferences.defaultToneId === 'custom' && !audioEngine.hasCustomAudio()
        ? 'soft-pulse'
        : state.preferences.defaultToneId;
    if (androidAlarms.isNativeAndroid()) {
      const perm = await androidAlarms.checkPermissions();
      if (perm.notifications !== 'granted') {
        await androidAlarms.requestNotificationPermission();
      }
      await androidAlarms.triggerNativeTestAlarm(
        'Night Digital Sunset · Phone Side Rakho',
        tone,
        false
      );
      pushToast('Sent Night Digital Sunset test reminder');
      return;
    }
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      await Notification.requestPermission();
    }
    audioEngine.playToneOnce(tone, state.preferences.vibrationEnabled);
    await showBrowserNotification(
      'Night Digital Sunset · Phone Side Rakho',
      state.phoneDetox.digitalSunsetMessage,
      'daymark-digital-sunset-test'
    );
    pushToast(`Digital Sunset: ${state.phoneDetox.digitalSunsetMessage}`);
  }, [
    pushToast,
    state.phoneDetox.digitalSunsetMessage,
    state.preferences.defaultToneId,
    state.preferences.vibrationEnabled,
  ]);

  const exportBackupJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importBackupJson = useCallback(
    (raw: string): boolean => {
      const validated = validateImportedState(raw);
      if (!validated) return false;
      setState(validated);
      pushToast('Backup restored on this device');
      return true;
    },
    [pushToast]
  );

  return {
    state,
    nowMs,
    activeAlarm,
    toast,
    dismissToast,
    pushToast,
    addGoal,
    updateGoal,
    setGoalStatus,
    toggleGoalReminder,
    toggleDone,
    adjustCount,
    setCountValue,
    setDurationMinutes,
    setMissedReason,
    setDailyNote,
    toggleStudyTopic,
    startOrOpenTimer,
    pauseTimer,
    resumeTimer,
    updateActiveTimerConfig,
    finishTimer,
    discardTimer,
    triggerTestAlarm,
    scheduleTestAlarm10s,
    triggerFocusTimeNotification,
    temporarilyMuteActiveAlarm,
    resumeActiveAlarmImmediately,
    dismissActiveAlarm,
    snoozeActiveAlarm,
    updatePreferences,
    pickSystemRingtone,
    pickCustomAlarmSound,
    removeCustomAlarmSound,
    previewCustomAlarmSound,
    stopCustomPreview,
    toggleVoiceCheck,
    setVoiceCheck,
    updateVoiceDurations,
    saveVoiceScript,
    saveVoiceFeedback,
    saveRealSpeakingSession,
    saveAdaptiveWarmup,
    updatePhoneDetoxSettings,
    logScreenTime,
    savePhoneFreeSession,
    logUrgePause,
    toggleDigitalSunsetKept,
    triggerTestDigitalSunset,
    exportBackupJson,
    importBackupJson,
  };
}
