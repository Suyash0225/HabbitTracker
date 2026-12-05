import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  BatteryCharging,
  Bell,
  Calculator,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Grid3X3,
  Mic,
  Moon,
  Music,
  Play,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Timer,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { androidAlarms, AndroidAlarmPermissionStatus } from '../native/androidAlarms';
import { AppPreferences, Goal, ToneId, WakeUpChallengeMode } from '../types';
import { audioEngine, TONE_OPTIONS } from '../utils/audio';
import { M3_SPRING_SHEET, M3_SPRING_SNAPPY } from '../utils/motion';
import { DEFAULT_WAKEUP_MANTRA } from '../utils/wakeupChallenge';
import { BestFocusTimesPanel } from './BestFocusTimesPanel';

interface SettingsDrawerProps {
  goals: Goal[];
  preferences: AppPreferences;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onPickSystemRingtone: () => Promise<boolean>;
  onPickCustomSound: (file?: File) => Promise<boolean>;
  onRemoveCustomSound: () => Promise<void>;
  onPreviewCustomSound: () => Promise<boolean>;
  onStopCustomPreview: () => void;
  onTestAlarm: (toneId: ToneId, isWakeUpAlarm: boolean) => void;
  onScheduleTestAlarm10s: () => Promise<void>;
  onTestFocusNotification: (slotId?: string) => Promise<void> | void;
  onExportBackup: () => string;
  onImportBackup: (raw: string) => boolean;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  goals,
  preferences,
  onUpdatePreferences,
  onPickSystemRingtone,
  onPickCustomSound,
  onRemoveCustomSound,
  onPreviewCustomSound,
  onStopCustomPreview,
  onTestAlarm,
  onScheduleTestAlarm10s,
  onTestFocusNotification,
  onExportBackup,
  onImportBackup,
  onClose,
}) => {
  const [permStatus, setPermStatus] = useState<AndroidAlarmPermissionStatus>({
    platform: androidAlarms.isNativeAndroid() ? 'android' : 'web',
    notifications: 'prompt',
    microphone: 'prompt',
    exactAlarms: false,
    batteryOptimizationIgnored: false,
    fullScreenIntent: true,
  });
  const [importError, setImportError] = useState<string | null>(null);
  const [customAudioError, setCustomAudioError] = useState<string | null>(null);
  const [isPickingAudio, setIsPickingAudio] = useState(false);
  const [isPreviewingCustom, setIsPreviewingCustom] = useState(false);
  const [testCountdownSec, setTestCountdownSec] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const customAudioInputRef = useRef<HTMLInputElement | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const testCountdownRef = useRef<number | null>(null);

  const refreshPermissions = async () => {
    const status = await androidAlarms.checkPermissions();
    setPermStatus(status);
  };

  // Prevent background page scroll (avoids double scrollbar behind drawer)
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
      if (testCountdownRef.current !== null) {
        window.clearInterval(testCountdownRef.current);
      }
      onStopCustomPreview();
    };
  }, [onStopCustomPreview]);

  useEffect(() => {
    void refreshPermissions();
    const onFocus = () => void refreshPermissions();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const handleRequestNotifications = async () => {
    await androidAlarms.requestNotificationPermission();
    await refreshPermissions();
  };

  const handleRequestMicrophone = async () => {
    await androidAlarms.requestMicrophonePermission();
    await refreshPermissions();
  };

  const stopPreviewUi = () => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    onStopCustomPreview();
    setIsPreviewingCustom(false);
  };

  const handleSelectTone = (toneId: ToneId) => {
    stopPreviewUi();
    onUpdatePreferences({ defaultToneId: toneId });
    audioEngine.unlock();
    if (toneId === 'custom') {
      void handleToggleCustomPreview();
    } else {
      audioEngine.playToneOnce(toneId, false);
    }
  };

  const handleTriggerPickSystemRingtone = async () => {
    setCustomAudioError(null);
    stopPreviewUi();
    if (!androidAlarms.isNativeAndroid()) return;
    setIsPickingAudio(true);
    try {
      await onPickSystemRingtone();
    } finally {
      setIsPickingAudio(false);
    }
  };

  const handleTriggerPickAudio = async () => {
    setCustomAudioError(null);
    stopPreviewUi();
    if (androidAlarms.isNativeAndroid()) {
      setIsPickingAudio(true);
      try {
        await onPickCustomSound();
      } finally {
        setIsPickingAudio(false);
      }
    } else {
      customAudioInputRef.current?.click();
    }
  };

  const handleScheduleTest10s = async () => {
    if (testCountdownRef.current !== null) {
      window.clearInterval(testCountdownRef.current);
      testCountdownRef.current = null;
    }
    await onScheduleTestAlarm10s();
    setTestCountdownSec(10);
    testCountdownRef.current = window.setInterval(() => {
      setTestCountdownSec((prev) => {
        if (prev === null || prev <= 1) {
          if (testCountdownRef.current !== null) {
            window.clearInterval(testCountdownRef.current);
            testCountdownRef.current = null;
          }
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleWebAudioFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) {
      setCustomAudioError('Please choose an audio file smaller than 30 MB.');
      return;
    }
    setCustomAudioError(null);
    setIsPickingAudio(true);
    try {
      await onPickCustomSound(file);
    } finally {
      setIsPickingAudio(false);
    }
  };

  const handleToggleCustomPreview = async () => {
    if (isPreviewingCustom) {
      stopPreviewUi();
      return;
    }
    const ok = await onPreviewCustomSound();
    if (!ok) {
      setCustomAudioError('Could not play this audio file. Try picking another MP3/WAV file.');
      return;
    }
    setCustomAudioError(null);
    setIsPreviewingCustom(true);
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      setIsPreviewingCustom(false);
    }, 5000);
  };

  const handleRemoveCustom = async () => {
    stopPreviewUi();
    setCustomAudioError(null);
    await onRemoveCustomSound();
  };

  const handleDownloadBackup = () => {
    const json = onExportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daymark-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ok = onImportBackup(String(reader.result ?? ''));
      setImportError(
        ok ? null : 'Could not read backup file. Make sure it is a Daymark JSON export.'
      );
    };
    reader.readAsText(file);
  };

  const isNative = permStatus.platform === 'android';

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-drawer-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={M3_SPRING_SHEET}
        className="w-full max-w-md h-full flex flex-col bg-[#FFFFFF] dark:bg-[#1C1B19] sm:border-l border-[#E7E3DC] dark:border-[#2E2C28] shadow-2xl overflow-hidden"
      >
        {/* Fixed Top Header (respects Android status bar safe area and never scrolls away) */}
        <div className="shrink-0 pt-safe-top border-b border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19]">
          <div className="px-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-3">
            <h2
              id="settings-drawer-title"
              className="text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]"
            >
              Settings
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] min-w-[48px] -mr-2 flex items-center justify-center rounded-xl text-[#6B655E] dark:text-[#A39D93] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer shrink-0"
              aria-label="Close settings"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Single Vertically Scrolling Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5 pb-safe-sheet space-y-6">
          {/* Appearance: Light / Dark Mode */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B655E] dark:text-[#A39D93]">
              Appearance
            </h3>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320]">
              <button
                type="button"
                onClick={() => onUpdatePreferences({ theme: 'light' })}
                className={`relative min-h-[48px] px-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  preferences.theme === 'light'
                    ? 'text-[#1C1917] font-semibold'
                    : 'text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                {preferences.theme === 'light' && (
                  <motion.span
                    layoutId="settings-theme-pill"
                    transition={M3_SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#FFFFFF] shadow-xs"
                  />
                )}
                <Sun className="relative z-10 w-4 h-4 shrink-0" />
                <span className="relative z-10 truncate">Warm Daylight</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdatePreferences({ theme: 'dark' })}
                className={`relative min-h-[48px] px-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  preferences.theme === 'dark'
                    ? 'text-[#F4F1EC] font-semibold'
                    : 'text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                {preferences.theme === 'dark' && (
                  <motion.span
                    layoutId="settings-theme-pill"
                    transition={M3_SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[#1C1B19] shadow-xs"
                  />
                )}
                <Moon className="relative z-10 w-4 h-4 shrink-0" />
                <span className="relative z-10 truncate">Dark Mode</span>
              </button>
            </div>
          </section>

          {/* Alarms & Notifications */}
          <section className="pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B655E] dark:text-[#A39D93]">
              Alarms & Notifications
            </h3>

            {/* Notification Permission Status */}
            <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-3">
              <div className="flex items-start gap-2.5">
                {permStatus.notifications === 'granted' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 text-xs leading-relaxed">
                  <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                    {permStatus.notifications === 'granted'
                      ? 'Notifications allowed'
                      : permStatus.notifications === 'denied'
                        ? 'Notifications are off'
                        : permStatus.notifications === 'unsupported'
                          ? 'Notifications unavailable'
                          : 'Allow notifications'}
                  </p>
                  <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
                    {permStatus.notifications === 'granted'
                      ? 'Wake-up alarms, reminders, and countdown alerts can notify you on time.'
                      : permStatus.notifications === 'denied'
                        ? 'Enable notifications in your device settings so alarms and reminders can alert you.'
                        : 'Required so wake-up alarms, reminders, and finished timers can alert you even while locked.'}
                  </p>
                </div>
              </div>

              {permStatus.notifications === 'prompt' && (
                <button
                  type="button"
                  onClick={() => void handleRequestNotifications()}
                  className="w-full min-h-[48px] rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Bell className="w-4 h-4 shrink-0" />
                  <span>Allow Notifications</span>
                </button>
              )}
            </div>

            {/* Native Android Exact Alarm & Battery Checks */}
            {isNative && (
              <div className="space-y-2.5">
                <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {permStatus.exactAlarms ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                        Exact Alarms ({permStatus.exactAlarms ? 'Allowed' : 'Needed'})
                      </p>
                      <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
                        Fires wake-up alarms & countdown alerts on time while locked.
                      </p>
                    </div>
                  </div>
                  {!permStatus.exactAlarms && (
                    <button
                      type="button"
                      onClick={() => void androidAlarms.openExactAlarmSettings()}
                      className="min-h-[48px] px-3.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Allow
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {permStatus.fullScreenIntent ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                    ) : (
                      <Smartphone className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                        Lock-Screen Alarms ({permStatus.fullScreenIntent ? 'Allowed' : 'Needed'})
                      </p>
                      <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
                        Lets alarms wake your screen &amp; ring over the lock screen on Android 14+.
                      </p>
                    </div>
                  </div>
                  {!permStatus.fullScreenIntent && (
                    <button
                      type="button"
                      onClick={() => void androidAlarms.openFullScreenIntentSettings()}
                      className="min-h-[48px] px-3.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Allow
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {permStatus.batteryOptimizationIgnored ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                    ) : (
                      <BatteryCharging className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                        Battery ({permStatus.batteryOptimizationIgnored ? 'Unrestricted' : 'Optimized'})
                      </p>
                      <p className="mt-0.5 text-[#6B655E] dark:text-[#A39D93]">
                        Set to Unrestricted so Doze does not miss or delay morning alarms.
                      </p>
                    </div>
                  </div>
                  {!permStatus.batteryOptimizationIgnored && (
                    <button
                      type="button"
                      onClick={() => void androidAlarms.openBatteryOptimizationSettings()}
                      className="min-h-[48px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Allow
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* User-Defined Best Focus Times for Daily Habit Push Notifications */}
            <div className="pt-1">
              <BestFocusTimesPanel
                goals={goals}
                focusNotificationsEnabled={preferences.focusNotificationsEnabled}
                focusTimes={preferences.focusTimes}
                onToggleEnabled={(enabled) =>
                  onUpdatePreferences({ focusNotificationsEnabled: enabled })
                }
                onUpdateFocusTimes={(focusTimes) => onUpdatePreferences({ focusTimes })}
                onTestFocusNotification={onTestFocusNotification}
                externalNotifStatus={permStatus.notifications}
                onRequestNotifications={handleRequestNotifications}
              />
            </div>

            {/* Anti-Sleep Wake-Up Challenge Selector */}
            <div className="space-y-3 pt-1">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                  Wake-up Challenge (Anti-Sleep)
                </p>
                <p className="text-[11px] leading-relaxed text-[#6B655E] dark:text-[#A39D93]">
                  Alarm keeps ringing with no snooze until you complete your chosen challenge.
                </p>
              </div>

              <div className="space-y-2" role="radiogroup" aria-label="Wake-up alarm challenge mode">
                {(
                  [
                    {
                      id: 'mantra' as WakeUpChallengeMode,
                      title: 'Speak Mantra / Manifestation',
                      desc: 'Say your affirmation out loud until your words match',
                      Icon: Sparkles,
                    },
                    {
                      id: 'math' as WakeUpChallengeMode,
                      title: 'Math Puzzle (3 Questions)',
                      desc: 'Solve 3 quick arithmetic sums to silence the alarm',
                      Icon: Calculator,
                    },
                    {
                      id: 'tap-game' as WakeUpChallengeMode,
                      title: '1–6 Tap Sequence Game',
                      desc: 'Tap shuffled numbers 1 to 6 in order for 2 rounds',
                      Icon: Grid3X3,
                    },
                    {
                      id: 'none' as WakeUpChallengeMode,
                      title: 'Standard 1-Tap Dismiss',
                      desc: 'Regular dismiss & 5-minute snooze buttons',
                      Icon: ShieldCheck,
                    },
                  ] as const
                ).map(({ id, title, desc, Icon }) => {
                  const selected = preferences.wakeUpChallengeMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdatePreferences({ wakeUpChallengeMode: id })}
                      className={`w-full min-h-[54px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/8 dark:bg-[#4CA683]/15'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            selected
                              ? 'text-[#1E5B45] dark:text-[#4CA683]'
                              : 'text-[#6B655E] dark:text-[#A39D93]'
                          }`}
                        />
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-semibold leading-snug ${
                              selected
                                ? 'text-[#1E5B45] dark:text-[#4CA683]'
                                : 'text-[#1C1917] dark:text-[#F4F1EC]'
                            }`}
                          >
                            {title}
                          </p>
                          <p className="text-xs text-[#6B655E] dark:text-[#A39D93] leading-snug">
                            {desc}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                          selected
                            ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45] dark:bg-[#4CA683] text-white dark:text-[#0E1A15]'
                            : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-transparent'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Mantra / Manifestation Editor */}
              {preferences.wakeUpChallengeMode === 'mantra' && (
                <div className="rounded-2xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="settings-wakeup-mantra"
                        className="block text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC]"
                      >
                        Your Morning Mantra / Manifestation
                      </label>
                      <span className="text-[11px] font-mono text-[#6B655E] dark:text-[#A39D93]">
                        {preferences.wakeUpMantra.trim()
                          ? preferences.wakeUpMantra.trim().split(/\s+/).length
                          : 0}{' '}
                        words
                      </span>
                    </div>
                    <textarea
                      id="settings-wakeup-mantra"
                      rows={4}
                      maxLength={4000}
                      value={preferences.wakeUpMantra}
                      onChange={(e) => onUpdatePreferences({ wakeUpMantra: e.target.value })}
                      onBlur={() => {
                        if (!preferences.wakeUpMantra.trim()) {
                          onUpdatePreferences({ wakeUpMantra: DEFAULT_WAKEUP_MANTRA });
                        }
                      }}
                      placeholder="Write a short mantra or a long multi-line manifestation (English, Hinglish, or Hindi) — it auto-scrolls like a teleprompter as you speak..."
                      className="w-full px-3 py-2.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-sm leading-relaxed text-[#1C1917] dark:text-[#F4F1EC] placeholder:text-[#6B655E] focus:outline-none focus:border-[#1E5B45] dark:focus:border-[#4CA683] resize-y max-h-56 overflow-y-auto"
                    />
                    <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                      Supports long manifestations — auto-scrolls down smoothly while you read aloud.
                    </p>
                  </div>

                  {isNative && (
                    <div className="pt-2 border-t border-[#E7E3DC] dark:border-[#2E2C28] flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2 min-w-0 text-xs">
                        {permStatus.microphone === 'granted' ? (
                          <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                        ) : (
                          <Mic className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                            Microphone ({permStatus.microphone === 'granted' ? 'Allowed' : 'Needed'})
                          </p>
                          <p className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                            Required so the lock-screen alarm can hear your spoken mantra.
                          </p>
                        </div>
                      </div>
                      {permStatus.microphone !== 'granted' && (
                        <button
                          type="button"
                          onClick={() => void handleRequestMicrophone()}
                          className="min-h-[44px] px-3 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Allow Mic
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Default Alert Tone — Custom Phone Tune + Built-in Tactile List */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                  Alarm sound &amp; phone tune
                </p>
                <span className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                  Tap to preview
                </span>
              </div>

              {/* Hidden audio file picker for Web / PWA */}
              <input
                ref={customAudioInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac"
                onChange={(e) => void handleWebAudioFilePicked(e)}
                className="sr-only"
                aria-label="Pick custom alarm audio file"
              />

              {/* Custom Phone Tune Card */}
              <div
                className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
                  preferences.defaultToneId === 'custom' && preferences.customToneName
                    ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/8 dark:bg-[#4CA683]/15'
                    : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110]'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (preferences.customToneName) {
                        handleSelectTone('custom');
                      } else {
                        void handleTriggerPickAudio();
                      }
                    }}
                    className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer"
                  >
                    <Music
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        preferences.defaultToneId === 'custom' && preferences.customToneName
                          ? 'text-[#1E5B45] dark:text-[#4CA683]'
                          : 'text-[#6B655E] dark:text-[#A39D93]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold leading-snug ${
                          preferences.defaultToneId === 'custom' && preferences.customToneName
                            ? 'text-[#1E5B45] dark:text-[#4CA683]'
                            : 'text-[#1C1917] dark:text-[#F4F1EC]'
                        }`}
                      >
                        My Phone Tune
                      </p>
                      <p className="text-xs text-[#6B655E] dark:text-[#A39D93] truncate">
                        {preferences.customToneName
                          ? preferences.customToneName
                          : 'Pick any song, bhajan, or ringtone from your phone'}
                      </p>
                    </div>
                  </button>

                  {preferences.customToneName ? (
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                        preferences.defaultToneId === 'custom'
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45] dark:bg-[#4CA683] text-white dark:text-[#0E1A15]'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-transparent'
                      }`}
                    >
                      {preferences.defaultToneId === 'custom' && (
                        <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                      )}
                    </span>
                  ) : null}
                </div>

                {customAudioError && (
                  <p className="text-xs text-red-700 dark:text-red-400">{customAudioError}</p>
                )}

                {preferences.customToneName ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleCustomPreview()}
                        className="flex-1 min-h-[42px] px-2.5 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {isPreviewingCustom ? (
                          <>
                            <Square className="w-3.5 h-3.5 shrink-0" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5 shrink-0" />
                            <span>Preview</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRemoveCustom()}
                        className="min-h-[42px] min-w-[42px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#6B655E] dark:text-[#A39D93] hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center cursor-pointer"
                        aria-label="Remove custom tune"
                        title="Remove custom tune"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className={isNative ? 'grid grid-cols-2 gap-2' : ''}>
                      {isNative && (
                        <button
                          type="button"
                          disabled={isPickingAudio}
                          onClick={() => void handleTriggerPickSystemRingtone()}
                          className="min-h-[40px] px-2.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                        >
                          Phone Ringtone
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isPickingAudio}
                        onClick={() => void handleTriggerPickAudio()}
                        className="w-full min-h-[40px] px-2.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
                      >
                        {isPickingAudio ? 'Opening...' : 'Pick MP3 / Song'}
                      </button>
                    </div>
                  </div>
                ) : isNative ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isPickingAudio}
                      onClick={() => void handleTriggerPickSystemRingtone()}
                      className="min-h-[44px] px-2.5 rounded-xl border border-[#1E5B45]/40 dark:border-[#4CA683]/50 bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1E5B45] dark:text-[#4CA683] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/15 transition-colors cursor-pointer"
                    >
                      <Bell className="w-3.5 h-3.5 shrink-0" />
                      <span>Phone Ringtone</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPickingAudio}
                      onClick={() => void handleTriggerPickAudio()}
                      className="min-h-[44px] px-2.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1C1917] dark:text-[#F4F1EC] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#F2EFE9] dark:hover:bg-[#252320] transition-colors cursor-pointer"
                    >
                      <Music className="w-3.5 h-3.5 shrink-0" />
                      <span>Pick MP3 / Song</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isPickingAudio}
                    onClick={() => void handleTriggerPickAudio()}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#1E5B45]/40 dark:border-[#4CA683]/50 bg-[#FFFFFF] dark:bg-[#1C1B19] text-[#1E5B45] dark:text-[#4CA683] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#1E5B45]/8 dark:hover:bg-[#4CA683]/15 transition-colors cursor-pointer"
                  >
                    <Music className="w-4 h-4 shrink-0" />
                    <span>{isPickingAudio ? 'Opening phone files...' : 'Pick Tune from Phone'}</span>
                  </button>
                )}
              </div>

              <div className="space-y-2" role="radiogroup" aria-label="Default alert tone">
                {TONE_OPTIONS.map((tone) => {
                  const selected = preferences.defaultToneId === tone.id;
                  return (
                    <button
                      key={tone.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleSelectTone(tone.id)}
                      className={`w-full min-h-[52px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45]/8 dark:bg-[#4CA683]/15'
                          : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] hover:bg-[#F2EFE9] dark:hover:bg-[#252320]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold leading-snug ${
                            selected
                              ? 'text-[#1E5B45] dark:text-[#4CA683]'
                              : 'text-[#1C1917] dark:text-[#F4F1EC]'
                          }`}
                        >
                          {tone.name}
                        </p>
                        <p className="text-xs text-[#6B655E] dark:text-[#A39D93] leading-snug">
                          {tone.description}
                        </p>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                          selected
                            ? 'border-[#1E5B45] dark:border-[#4CA683] bg-[#1E5B45] dark:bg-[#4CA683] text-white dark:text-[#0E1A15]'
                            : 'border-[#E7E3DC] dark:border-[#2E2C28] bg-transparent'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vibrate Toggle */}
            <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3.5 py-2 flex items-center justify-between gap-3 min-h-[52px]">
              <span className="text-sm font-medium text-[#1C1917] dark:text-[#F4F1EC]">
                Vibrate on alarm
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.vibrationEnabled}
                onClick={() =>
                  onUpdatePreferences({ vibrationEnabled: !preferences.vibrationEnabled })
                }
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                  preferences.vibrationEnabled
                    ? 'bg-[#1E5B45] dark:bg-[#4CA683]'
                    : 'bg-[#E7E3DC] dark:bg-[#2E2C28]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-[#121110] transition-transform ${
                    preferences.vibrationEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Test Alarm Buttons */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onTestAlarm(preferences.defaultToneId, true)}
                  className="min-h-[48px] px-3 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
                >
                  <AlarmClock className="w-4 h-4 shrink-0" />
                  <span>Test Alarm Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTestAlarm(preferences.defaultToneId, false)}
                  className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Volume2 className="w-4 h-4 shrink-0" />
                  <span>Test Reminder</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleScheduleTest10s()}
                className="w-full min-h-[46px] px-3 rounded-xl border border-[#1E5B45]/40 dark:border-[#4CA683]/50 bg-[#1E5B45]/6 dark:bg-[#4CA683]/12 text-[#1E5B45] dark:text-[#4CA683] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#1E5B45]/12 dark:hover:bg-[#4CA683]/20 transition-colors cursor-pointer"
              >
                <Timer className="w-4 h-4 shrink-0" />
                <span>
                  {testCountdownSec !== null
                    ? `Ringing in ${testCountdownSec}s — Lock your phone now!`
                    : 'Test Real Alarm in 10s (Lock Screen)'}
                </span>
              </button>
            </div>
          </section>

          {/* Local Data Backup & Restore */}
          <section className="pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B655E] dark:text-[#A39D93]">
              On-Device Backup
            </h3>
            <p className="text-xs leading-relaxed text-[#6B655E] dark:text-[#A39D93]">
              All goals, timers, notes, and progress stay strictly on your device. Export a JSON backup anytime.
            </p>
            {importError && (
              <p className="text-xs text-red-700 dark:text-red-400">{importError}</p>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>Restore JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleFileImport}
                className="sr-only"
              />
            </div>
          </section>
        </div>
      </motion.div>
    </motion.div>
  );
};
