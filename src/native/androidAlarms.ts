import { Capacitor, registerPlugin } from '@capacitor/core';
import { Goal, ToneId } from '../types';
import { addDays, parseDateKey, todayKey } from '../utils/date';
import { matchesSchedule } from '../utils/analytics';

export interface AndroidAlarmPermissionStatus {
  platform: 'android' | 'web';
  notifications: 'granted' | 'denied' | 'prompt' | 'unsupported';
  exactAlarms: boolean;
  batteryOptimizationIgnored: boolean;
}

export interface ScheduledGoalAlarmPayload {
  id: number;
  goalId: string;
  title: string;
  body: string;
  triggerAtEpochMs: number;
  isWakeUpAlarm: boolean;
  toneId: ToneId;
  scheduleType: Goal['schedule']['type'];
  weekdays: number[];
  timeHHMM: string;
}

interface DaymarkAlarmPlugin {
  checkPermissions(): Promise<{
    notifications: 'granted' | 'denied' | 'prompt';
    exactAlarms: boolean;
    batteryOptimizationIgnored: boolean;
  }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  syncGoalAlarms(options: { alarms: ScheduledGoalAlarmPayload[] }): Promise<{ scheduledCount: number }>;
  scheduleCountdownAlert(options: {
    goalId: string;
    title: string;
    triggerAtEpochMs: number;
    toneId: ToneId;
  }): Promise<void>;
  cancelCountdownAlert(): Promise<void>;
  triggerTestAlarm(options: {
    title: string;
    toneId: ToneId;
    isWakeUpAlarm: boolean;
  }): Promise<void>;
  dismissActiveNativeAlarm(): Promise<void>;
}

const DaymarkAlarm = registerPlugin<DaymarkAlarmPlugin>('DaymarkAlarm');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function stableNumericId(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 900000) + 10000;
}

/**
 * Computes the next future epoch timestamp for a goal's reminder schedule.
 */
export function computeNextAlarmEpochMs(goal: Goal, nowMs: number = Date.now()): number | null {
  if (goal.status !== 'active' || !goal.reminder.enabled || !goal.reminder.timeHHMM) {
    return null;
  }
  const [hStr, mStr] = goal.reminder.timeHHMM.split(':');
  const hours = Number(hStr);
  const minutes = Number(mStr);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;

  const startDateKey = todayKey();
  // Search up to 14 days ahead for the next matching schedule date
  for (let offset = 0; offset < 14; offset++) {
    const candidateKey = addDays(startDateKey, offset);
    if (!matchesSchedule(goal.schedule, candidateKey)) continue;
    const candidateDate = parseDateKey(candidateKey);
    candidateDate.setHours(hours, minutes, 0, 0);
    if (candidateDate.getTime() > nowMs + 1000) {
      return candidateDate.getTime();
    }
  }
  return null;
}

export const androidAlarms = {
  isNativeAndroid,

  async checkPermissions(): Promise<AndroidAlarmPermissionStatus> {
    if (!isNativeAndroid()) {
      const webPerm: AndroidAlarmPermissionStatus['notifications'] =
        typeof window === 'undefined' || !('Notification' in window)
          ? 'unsupported'
          : Notification.permission === 'default'
            ? 'prompt'
            : Notification.permission;
      return {
        platform: 'web',
        notifications: webPerm,
        exactAlarms: false,
        batteryOptimizationIgnored: false,
      };
    }

    try {
      const res = await DaymarkAlarm.checkPermissions();
      return {
        platform: 'android',
        notifications: res.notifications,
        exactAlarms: res.exactAlarms,
        batteryOptimizationIgnored: res.batteryOptimizationIgnored,
      };
    } catch {
      return {
        platform: 'android',
        notifications: 'prompt',
        exactAlarms: false,
        batteryOptimizationIgnored: false,
      };
    }
  },

  async requestNotificationPermission(): Promise<boolean> {
    if (!isNativeAndroid()) {
      if (typeof window === 'undefined' || !('Notification' in window)) return false;
      const result = await Notification.requestPermission();
      return result === 'granted';
    }
    try {
      const res = await DaymarkAlarm.requestNotificationPermission();
      return res.granted;
    } catch {
      return false;
    }
  },

  async openExactAlarmSettings(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.openExactAlarmSettings();
    } catch {
      // Ignore if unavailable
    }
  },

  async openBatteryOptimizationSettings(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.openBatteryOptimizationSettings();
    } catch {
      // Ignore if unavailable
    }
  },

  async syncGoalReminders(goals: Goal[]): Promise<void> {
    if (!isNativeAndroid()) return;
    const alarms: ScheduledGoalAlarmPayload[] = [];
    const nowMs = Date.now();

    for (const goal of goals) {
      const nextEpoch = computeNextAlarmEpochMs(goal, nowMs);
      if (nextEpoch === null) continue;
      alarms.push({
        id: stableNumericId(goal.id),
        goalId: goal.id,
        title: goal.name,
        body: goal.reminder.isWakeUpAlarm
          ? 'Wake-up alarm — tap to dismiss'
          : `Scheduled reminder (${goal.reminder.timeHHMM})`,
        triggerAtEpochMs: nextEpoch,
        isWakeUpAlarm: goal.reminder.isWakeUpAlarm,
        toneId: goal.reminder.toneId,
        scheduleType: goal.schedule.type,
        weekdays: goal.schedule.weekdays ?? [],
        timeHHMM: goal.reminder.timeHHMM,
      });
    }

    try {
      await DaymarkAlarm.syncGoalAlarms({ alarms });
    } catch {
      // Non-fatal in case permissions are not yet granted
    }
  },

  async scheduleCountdownAlert(
    goalId: string,
    title: string,
    triggerAtEpochMs: number,
    toneId: ToneId
  ): Promise<void> {
    if (!isNativeAndroid()) return;
    if (triggerAtEpochMs <= Date.now()) return;
    try {
      await DaymarkAlarm.scheduleCountdownAlert({
        goalId,
        title,
        triggerAtEpochMs,
        toneId,
      });
    } catch {
      // Ignore
    }
  },

  async cancelCountdownAlert(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.cancelCountdownAlert();
    } catch {
      // Ignore
    }
  },

  async triggerNativeTestAlarm(title: string, toneId: ToneId, isWakeUpAlarm: boolean): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    try {
      await DaymarkAlarm.triggerTestAlarm({ title, toneId, isWakeUpAlarm });
      return true;
    } catch {
      return false;
    }
  },

  async dismissActiveNativeAlarm(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.dismissActiveNativeAlarm();
    } catch {
      // Ignore
    }
  },
};
