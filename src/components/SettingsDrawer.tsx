import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  BatteryCharging,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Moon,
  Sun,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { androidAlarms, AndroidAlarmPermissionStatus } from '../native/androidAlarms';
import { AppPreferences, ToneId } from '../types';
import { audioEngine, TONE_OPTIONS } from '../utils/audio';

interface SettingsDrawerProps {
  preferences: AppPreferences;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onTestAlarm: (toneId: ToneId, isWakeUpAlarm: boolean) => void;
  onExportBackup: () => string;
  onImportBackup: (raw: string) => boolean;
  onClose: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  preferences,
  onUpdatePreferences,
  onTestAlarm,
  onExportBackup,
  onImportBackup,
  onClose,
}) => {
  const [permStatus, setPermStatus] = useState<AndroidAlarmPermissionStatus>({
    platform: androidAlarms.isNativeAndroid() ? 'android' : 'web',
    notifications: 'prompt',
    exactAlarms: false,
    batteryOptimizationIgnored: false,
  });
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    };
  }, []);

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

  const handleSelectTone = (toneId: ToneId) => {
    onUpdatePreferences({ defaultToneId: toneId });
    audioEngine.unlock();
    audioEngine.playToneOnce(toneId, false);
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
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md h-full flex flex-col bg-[#FFFFFF] dark:bg-[#1C1B19] sm:border-l border-[#E7E3DC] dark:border-[#2E2C28] shadow-2xl overflow-hidden">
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
                className={`min-h-[48px] px-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  preferences.theme === 'light'
                    ? 'bg-[#FFFFFF] text-[#1C1917] shadow-xs'
                    : 'text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                <Sun className="w-4 h-4 shrink-0" />
                <span className="truncate">Warm Daylight</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdatePreferences({ theme: 'dark' })}
                className={`min-h-[48px] px-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  preferences.theme === 'dark'
                    ? 'bg-[#1C1B19] text-[#F4F1EC] shadow-xs'
                    : 'text-[#6B655E] dark:text-[#A39D93]'
                }`}
              >
                <Moon className="w-4 h-4 shrink-0" />
                <span className="truncate">Dark Mode</span>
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
                        Set to Unrestricted so Doze does not delay morning alarms.
                      </p>
                    </div>
                  </div>
                  {!permStatus.batteryOptimizationIgnored && (
                    <button
                      type="button"
                      onClick={() => void androidAlarms.openBatteryOptimizationSettings()}
                      className="min-h-[48px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Configure
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Default Alert Tone — Tactile In-Sheet List (no overflowing native select popup) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#6B655E] dark:text-[#A39D93]">
                  Default alert tone
                </p>
                <span className="text-[11px] text-[#6B655E] dark:text-[#A39D93]">
                  Tap to preview
                </span>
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
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onTestAlarm(preferences.defaultToneId, true)}
                className="min-h-[48px] px-3 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#164635] dark:hover:bg-[#5BB894] transition-colors cursor-pointer"
              >
                <AlarmClock className="w-4 h-4 shrink-0" />
                <span>Test Alarm</span>
              </button>
              <button
                type="button"
                onClick={() => onTestAlarm(preferences.defaultToneId, false)}
                className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Volume2 className="w-4 h-4 shrink-0" />
                <span>Test Chime</span>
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
      </div>
    </div>
  );
};
