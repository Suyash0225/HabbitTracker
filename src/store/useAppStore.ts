import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveAlarmAlert,
  ActiveTimerState,
  AppPreferences,
  DailyLog,
  Goal,
  GoalScheduleSnapshot,
  GoalStatus,
  PersistedState,
  TimerMode,
  ToneId,
} from '../types';
import { isLogComplete, makeLogKey, matchesSchedule } from '../utils/analytics';
import { audioEngine } from '../utils/audio';
import { formatDurationShort, todayKey } from '../utils/date';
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

function showBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `daymark-${title}`,
      });
    } catch {
      // Some mobile browsers require ServiceWorkerRegistration.showNotification
      if ('serviceWorker' in navigator) {
        void navigator.serviceWorker.ready
          .then((reg) =>
            reg.showNotification(title, {
              body,
              icon: '/pwa-192x192.png',
              tag: `daymark-${title}`,
            })
          )
          .catch(() => {});
      }
    }
  }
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

  // Sync all active goal reminders & wake-up alarms with native Android AlarmManager
  useEffect(() => {
    void androidAlarms.syncGoalReminders(state.goals);
  }, [state.goals]);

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

  // Alarm & Reminder Scheduler (1s check against wall clock + snoozed alarms)
  useEffect(() => {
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
          const alert: ActiveAlarmAlert = {
            id: fireKey,
            goalId: goal.id,
            title: goal.name,
            subtitle: 'Wake-up alarm',
            timeHHMM: goal.reminder.timeHHMM,
            isWakeUpAlarm: true,
            toneId: goal.reminder.toneId,
          };
          setActiveAlarm(alert);
          audioEngine.startAlarmLoop(goal.reminder.toneId, state.preferences.vibrationEnabled);
          showBrowserNotification(`Alarm: ${goal.name}`, 'Tap to dismiss or snooze your wake-up alarm.');
        } else {
          audioEngine.playToneOnce(goal.reminder.toneId, state.preferences.vibrationEnabled);
          showBrowserNotification(`Reminder: ${goal.name}`, `Scheduled for ${hhmm}`);
          pushToast(`Reminder: ${goal.name}`);
        }
      }
    };

    const handle = window.setInterval(checkReminders, 1000);
    return () => window.clearInterval(handle);
  }, [pushToast, state.goals, state.logs, state.preferences.vibrationEnabled]);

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
          isWakeUpAlarm
        );
      }

      if (isWakeUpAlarm) {
        const alert: ActiveAlarmAlert = {
          id: `test-alarm-${Date.now()}`,
          title: 'Wake-up Alarm Test',
          subtitle: 'Checking sound & vibration on your device',
          timeHHMM: new Date().toTimeString().slice(0, 5),
          isWakeUpAlarm: true,
          toneId: chosenTone,
          isTest: true,
        };
        setActiveAlarm(alert);
        if (!androidAlarms.isNativeAndroid()) {
          audioEngine.startAlarmLoop(chosenTone, state.preferences.vibrationEnabled);
        }
      } else {
        if (!androidAlarms.isNativeAndroid()) {
          audioEngine.playToneOnce(chosenTone, state.preferences.vibrationEnabled);
          showBrowserNotification('Daymark Test Reminder', 'Reminder tone played successfully.');
        }
        pushToast('Played test reminder chime');
      }
    },
    [pushToast, state.preferences.defaultToneId, state.preferences.vibrationEnabled]
  );

  const dismissActiveAlarm = useCallback(
    (markGoalDone = false) => {
      audioEngine.stopAlarmLoop();
      void androidAlarms.dismissActiveNativeAlarm();
      if (markGoalDone && activeAlarm?.goalId) {
        upsertLog(todayKey(), activeAlarm.goalId, (c) => ({ ...c, completed: true }));
        pushToast(`Dismissed alarm & marked "${activeAlarm.title}" done`);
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
    dismissActiveAlarm,
    snoozeActiveAlarm,
    updatePreferences,
    exportBackupJson,
    importBackupJson,
  };
}
