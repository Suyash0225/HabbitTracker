import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { FocusTimeSlot, Goal, ToneId, WakeUpChallengeMode } from '../types';
import { addDays, parseDateKey, todayKey } from '../utils/date';
import { matchesSchedule } from '../utils/analytics';

export interface AndroidAlarmPermissionStatus {
  platform: 'android' | 'web';
  notifications: 'granted' | 'denied' | 'prompt' | 'unsupported';
  microphone: 'granted' | 'denied' | 'prompt' | 'unsupported';
  exactAlarms: boolean;
  batteryOptimizationIgnored: boolean;
  fullScreenIntent: boolean;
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
    microphone?: 'granted' | 'denied' | 'prompt';
    exactAlarms: boolean;
    batteryOptimizationIgnored: boolean;
    fullScreenIntent?: boolean;
  }>;
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  requestMicrophonePermission(): Promise<{ granted: boolean }>;
  openExactAlarmSettings(): Promise<void>;
  openFullScreenIntentSettings(): Promise<void>;
  openBatteryOptimizationSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  syncGoalAlarms(options: { alarms: ScheduledGoalAlarmPayload[] }): Promise<{ scheduledCount: number }>;
  saveWakeUpChallengeConfig(options: {
    mode: WakeUpChallengeMode;
    mantraText: string;
  }): Promise<void>;
  scheduleCountdownAlert(options: {
    goalId: string;
    title: string;
    triggerAtEpochMs: number;
    toneId: ToneId;
  }): Promise<void>;
  cancelCountdownAlert(): Promise<void>;
  scheduleTestAlarmInSeconds(options: {
    seconds: number;
    title: string;
    toneId: ToneId;
    isWakeUpAlarm: boolean;
    challengeMode?: WakeUpChallengeMode;
    mantraText?: string;
  }): Promise<{ scheduled: boolean; seconds: number }>;
  triggerTestAlarm(options: {
    title: string;
    toneId: ToneId;
    isWakeUpAlarm: boolean;
    challengeMode?: WakeUpChallengeMode;
    mantraText?: string;
  }): Promise<void>;
  temporarilyMuteNativeAlarm(options: { durationMs: number }): Promise<void>;
  resumeNativeAlarmAudio(): Promise<void>;
  dismissActiveNativeAlarm(): Promise<void>;
  pickSystemRingtone(): Promise<{ picked: boolean; name?: string }>;
  pickCustomAlarmSound(): Promise<{ picked: boolean; name?: string; error?: string }>;
  getCustomAlarmSoundInfo(): Promise<{ hasCustom: boolean; name?: string; enabled: boolean }>;
  setUseCustomAlarmSound(options: { enabled: boolean }): Promise<void>;
  previewCustomAlarmSound(): Promise<{ playing: boolean }>;
  stopCustomPreview(): Promise<void>;
  clearCustomAlarmSound(): Promise<void>;
  speakText(options: {
    text: string;
    rate?: number;
    pitch?: number;
    lang?: string;
  }): Promise<{ started: boolean; error?: string }>;
  stopSpeaking(): Promise<void>;
  exitApp(): Promise<void>;
  addListener(
    eventName: 'ttsEnded',
    listenerFunc: (event: { status: string; utteranceId?: string }) => void
  ): Promise<PluginListenerHandle>;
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

/**
 * Computes the next future epoch timestamp for a user-defined Best Focus Time window.
 */
export function computeNextFocusTimeEpochMs(
  slot: FocusTimeSlot,
  nowMs: number = Date.now()
): number | null {
  if (!slot.enabled || !slot.timeHHMM || slot.weekdays.length === 0) {
    return null;
  }
  const [hStr, mStr] = slot.timeHHMM.split(':');
  const hours = Number(hStr);
  const minutes = Number(mStr);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;

  const startDateKey = todayKey();
  for (let offset = 0; offset < 14; offset++) {
    const candidateKey = addDays(startDateKey, offset);
    const candidateDate = parseDateKey(candidateKey);
    if (!slot.weekdays.includes(candidateDate.getDay())) continue;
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
      const speechSupported =
        typeof window !== 'undefined' &&
        ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
      return {
        platform: 'web',
        notifications: webPerm,
        microphone: speechSupported ? 'prompt' : 'unsupported',
        exactAlarms: false,
        batteryOptimizationIgnored: false,
        fullScreenIntent: true,
      };
    }

    try {
      const res = await DaymarkAlarm.checkPermissions();
      return {
        platform: 'android',
        notifications: res.notifications,
        microphone: res.microphone ?? 'prompt',
        exactAlarms: res.exactAlarms,
        batteryOptimizationIgnored: res.batteryOptimizationIgnored,
        fullScreenIntent: res.fullScreenIntent ?? true,
      };
    } catch {
      return {
        platform: 'android',
        notifications: 'prompt',
        microphone: 'prompt',
        exactAlarms: false,
        batteryOptimizationIgnored: false,
        fullScreenIntent: true,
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

  async requestMicrophonePermission(): Promise<boolean> {
    if (!isNativeAndroid()) {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return false;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        return true;
      } catch {
        return false;
      }
    }
    try {
      const res = await DaymarkAlarm.requestMicrophonePermission();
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

  async openFullScreenIntentSettings(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.openFullScreenIntentSettings();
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

  async openAppSettings(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.openAppSettings();
    } catch {
      // Ignore if unavailable
    }
  },

  async syncGoalReminders(
    goals: Goal[],
    focusConfig?: {
      enabled: boolean;
      focusTimes: FocusTimeSlot[];
      defaultToneId: ToneId;
    },
    digitalSunset?: {
      enabled: boolean;
      timeHHMM: string;
      message: string;
      defaultToneId: ToneId;
    }
  ): Promise<void> {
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

    if (focusConfig?.enabled && focusConfig.focusTimes.length > 0) {
      const activeGoals = goals.filter((g) => g.status === 'active');
      if (activeGoals.length > 0) {
        for (const slot of focusConfig.focusTimes) {
          const nextEpoch = computeNextFocusTimeEpochMs(slot, nowMs);
          if (nextEpoch === null) continue;

          const matchedGoals =
            slot.goalIds.length > 0
              ? activeGoals.filter((g) => slot.goalIds.includes(g.id))
              : activeGoals;
          if (matchedGoals.length === 0) continue;

          const previewNames = matchedGoals
            .slice(0, 2)
            .map((g) => g.name)
            .join(', ');
          const extraCount = matchedGoals.length - 2;
          const body =
            extraCount > 0
              ? `${matchedGoals.length} active goals: ${previewNames} & ${extraCount} more`
              : matchedGoals.length === 1
                ? `Focus reminder: ${previewNames}`
                : `Focus goals ready: ${previewNames}`;

          alarms.push({
            id: stableNumericId(`focus::${slot.id}`),
            goalId: `focus::${slot.id}`,
            title: `Best Focus Time · ${slot.label}`,
            body,
            triggerAtEpochMs: nextEpoch,
            isWakeUpAlarm: false,
            toneId: focusConfig.defaultToneId === 'custom' ? 'chime' : focusConfig.defaultToneId,
            scheduleType: slot.weekdays.length === 7 ? 'daily' : 'weekdays',
            weekdays: slot.weekdays,
            timeHHMM: slot.timeHHMM,
          });
        }
      }
    }

    if (digitalSunset?.enabled && /^\d{2}:\d{2}$/.test(digitalSunset.timeHHMM)) {
      const [hStr, mStr] = digitalSunset.timeHHMM.split(':');
      const hours = Number(hStr);
      const minutes = Number(mStr);
      if (!Number.isNaN(hours) && !Number.isNaN(minutes)) {
        const startDateKey = todayKey();
        for (let offset = 0; offset < 2; offset++) {
          const candidateDate = parseDateKey(addDays(startDateKey, offset));
          candidateDate.setHours(hours, minutes, 0, 0);
          if (candidateDate.getTime() > nowMs + 1000) {
            alarms.push({
              id: stableNumericId('detox::digital-sunset'),
              goalId: 'detox::digital-sunset',
              title: 'Night Digital Sunset · Phone Side Rakho',
              body: digitalSunset.message,
              triggerAtEpochMs: candidateDate.getTime(),
              isWakeUpAlarm: false,
              toneId:
                digitalSunset.defaultToneId === 'custom'
                  ? 'soft-pulse'
                  : digitalSunset.defaultToneId,
              scheduleType: 'daily',
              weekdays: [0, 1, 2, 3, 4, 5, 6],
              timeHHMM: digitalSunset.timeHHMM,
            });
            break;
          }
        }
      }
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

  async saveWakeUpChallengeConfig(mode: WakeUpChallengeMode, mantraText: string): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.saveWakeUpChallengeConfig({ mode, mantraText });
    } catch {
      // Non-fatal
    }
  },

  async scheduleTestAlarmInSeconds(
    seconds: number,
    title: string,
    toneId: ToneId,
    isWakeUpAlarm: boolean,
    challengeMode?: WakeUpChallengeMode,
    mantraText?: string
  ): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    try {
      const res = await DaymarkAlarm.scheduleTestAlarmInSeconds({
        seconds,
        title,
        toneId,
        isWakeUpAlarm,
        challengeMode,
        mantraText,
      });
      return res.scheduled;
    } catch {
      return false;
    }
  },

  async triggerNativeTestAlarm(
    title: string,
    toneId: ToneId,
    isWakeUpAlarm: boolean,
    challengeMode?: WakeUpChallengeMode,
    mantraText?: string
  ): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    try {
      await DaymarkAlarm.triggerTestAlarm({
        title,
        toneId,
        isWakeUpAlarm,
        challengeMode,
        mantraText,
      });
      return true;
    } catch {
      return false;
    }
  },

  async temporarilyMuteNativeAlarm(durationMs = 8500): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.temporarilyMuteNativeAlarm({ durationMs });
    } catch {
      // Ignore
    }
  },

  async resumeNativeAlarmAudio(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.resumeNativeAlarmAudio();
    } catch {
      // Ignore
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

  async pickSystemRingtone(): Promise<{ picked: boolean; name?: string }> {
    if (!isNativeAndroid()) return { picked: false };
    try {
      return await DaymarkAlarm.pickSystemRingtone();
    } catch {
      return { picked: false };
    }
  },

  async pickCustomAlarmSound(): Promise<{ picked: boolean; name?: string; error?: string }> {
    if (!isNativeAndroid()) return { picked: false };
    try {
      return await DaymarkAlarm.pickCustomAlarmSound();
    } catch {
      return { picked: false };
    }
  },

  async getCustomAlarmSoundInfo(): Promise<{ hasCustom: boolean; name?: string; enabled: boolean }> {
    if (!isNativeAndroid()) return { hasCustom: false, enabled: false };
    try {
      return await DaymarkAlarm.getCustomAlarmSoundInfo();
    } catch {
      return { hasCustom: false, enabled: false };
    }
  },

  async setUseCustomAlarmSound(enabled: boolean): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.setUseCustomAlarmSound({ enabled });
    } catch {
      // Ignore
    }
  },

  async previewCustomAlarmSound(): Promise<boolean> {
    if (!isNativeAndroid()) return false;
    try {
      const res = await DaymarkAlarm.previewCustomAlarmSound();
      return res.playing;
    } catch {
      return false;
    }
  },

  async stopCustomPreview(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.stopCustomPreview();
    } catch {
      // Ignore
    }
  },

  async clearCustomAlarmSound(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.clearCustomAlarmSound();
    } catch {
      // Ignore
    }
  },

  async speakText(
    text: string,
    options?: { rate?: number; pitch?: number; lang?: string }
  ): Promise<{ started: boolean; error?: string }> {
    if (!isNativeAndroid()) return { started: false };
    try {
      return await DaymarkAlarm.speakText({
        text,
        rate: options?.rate ?? 0.85,
        pitch: options?.pitch ?? 0.8,
        lang: options?.lang ?? 'en-US',
      });
    } catch {
      return { started: false, error: 'Could not start Android speech playback.' };
    }
  },

  async stopSpeaking(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.stopSpeaking();
    } catch {
      // Ignore
    }
  },

  async addTtsEndedListener(
    listener: (event: { status: string; utteranceId?: string }) => void
  ): Promise<PluginListenerHandle | null> {
    if (!isNativeAndroid()) return null;
    try {
      return await DaymarkAlarm.addListener('ttsEnded', listener);
    } catch {
      return null;
    }
  },

  async exitApp(): Promise<void> {
    if (!isNativeAndroid()) return;
    try {
      await DaymarkAlarm.exitApp();
    } catch {
      // Ignore
    }
  },
};
