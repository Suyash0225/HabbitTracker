import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  BatteryCharging,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  Moon,
  Smartphone,
  Sun,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { androidAlarms, AndroidAlarmPermissionStatus } from '../native/androidAlarms';
import { AppPreferences, ToneId } from '../types';
import { TONE_OPTIONS } from '../utils/audio';
import { PWAInstallButton } from './PWAInstallButton';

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
  const [showApkGuide, setShowApkGuide] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshPermissions = async () => {
    const status = await androidAlarms.checkPermissions();
    setPermStatus(status);
  };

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
      setImportError(ok ? null : 'Could not read backup file. Make sure it is a Daymark JSON export.');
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
    >
      <div className="w-full max-w-md h-full overflow-y-auto bg-[#FFFFFF] dark:bg-[#1C1B19] border-l border-[#E7E3DC] dark:border-[#2E2C28] px-5 sm:px-6 pt-safe-sheet pb-safe-sheet shadow-2xl space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E7E3DC] dark:border-[#2E2C28]">
          <h2
            id="settings-drawer-title"
            className="text-lg font-bold font-display text-[#1C1917] dark:text-[#F4F1EC]"
          >
            Alarms, Display & Android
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

        {/* Appearance: Light / Dark Mode */}
        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">Appearance</h3>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F2EFE9] dark:bg-[#252320]">
            <button
              type="button"
              onClick={() => onUpdatePreferences({ theme: 'light' })}
              className={`min-h-[48px] rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                preferences.theme === 'light'
                  ? 'bg-[#FFFFFF] text-[#1C1917] shadow-xs'
                  : 'text-[#6B655E] dark:text-[#A39D93]'
              }`}
            >
              <Sun className="w-4 h-4" />
              <span>Warm Daylight</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdatePreferences({ theme: 'dark' })}
              className={`min-h-[48px] rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                preferences.theme === 'dark'
                  ? 'bg-[#1C1B19] text-[#F4F1EC] shadow-xs'
                  : 'text-[#6B655E] dark:text-[#A39D93]'
              }`}
            >
              <Moon className="w-4 h-4" />
              <span>Dark Mode</span>
            </button>
          </div>
        </section>

        {/* Native Android & Browser Alarm Permissions */}
        <section className="pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-3.5">
          <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            Android Alarm & Notification Permissions
          </h3>

          {/* Notification Permission Card */}
          <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-2.5">
            <div className="flex items-start gap-2.5">
              {permStatus.notifications === 'granted' ? (
                <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
              )}
              <div className="text-xs leading-relaxed">
                <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                  {permStatus.notifications === 'granted'
                    ? 'Notifications allowed'
                    : permStatus.notifications === 'denied'
                      ? 'Notifications are blocked'
                      : permStatus.notifications === 'unsupported'
                        ? 'System notifications unavailable in this browser'
                        : 'Notification permission required'}
                </p>
                <p className="mt-1 text-[#6B655E] dark:text-[#A39D93]">
                  {isNative
                    ? 'Required on Android 13+ so wake-up alarms, reminders, and countdown completion alerts can display on the lock screen.'
                    : 'Running in browser preview. When installed as the Android APK, Daymark uses native AlarmManager exact alarms for locked-screen wake-ups.'}
                </p>
              </div>
            </div>

            {permStatus.notifications === 'prompt' && (
              <button
                type="button"
                onClick={() => void handleRequestNotifications()}
                className="w-full min-h-[42px] rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                <span>Allow Notifications</span>
              </button>
            )}
          </div>

          {/* Native Android Exact Alarm & Battery Checks */}
          {isNative && (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {permStatus.exactAlarms ? (
                    <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                  ) : (
                    <Clock className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs">
                    <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                      Exact Alarms ({permStatus.exactAlarms ? 'Allowed' : 'Permission needed'})
                    </p>
                    <p className="text-[#6B655E] dark:text-[#A39D93]">
                      Fires wake-up alarms & countdown alerts on time while locked.
                    </p>
                  </div>
                </div>
                {!permStatus.exactAlarms && (
                  <button
                    type="button"
                    onClick={() => void androidAlarms.openExactAlarmSettings()}
                    className="min-h-[38px] px-3 rounded-lg bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Allow
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-3.5 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {permStatus.batteryOptimizationIgnored ? (
                    <CheckCircle2 className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683] shrink-0 mt-0.5" />
                  ) : (
                    <BatteryCharging className="w-4 h-4 text-[#B45309] dark:text-[#F59E0B] shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs">
                    <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                      Battery ({permStatus.batteryOptimizationIgnored ? 'Unrestricted' : 'Optimized'})
                    </p>
                    <p className="text-[#6B655E] dark:text-[#A39D93]">
                      Set to Unrestricted so Android Doze does not delay morning alarms.
                    </p>
                  </div>
                </div>
                {!permStatus.batteryOptimizationIgnored && (
                  <button
                    type="button"
                    onClick={() => void androidAlarms.openBatteryOptimizationSettings()}
                    className="min-h-[38px] px-3 rounded-lg border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Configure
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Default Tone & Vibration */}
          <div>
            <label className="block text-xs text-[#6B655E] dark:text-[#A39D93] mb-1.5">
              Default alert tone
            </label>
            <select
              value={preferences.defaultToneId}
              onChange={(e) => onUpdatePreferences({ defaultToneId: e.target.value as ToneId })}
              className="w-full min-h-[44px] rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] px-3 text-sm text-[#1C1917] dark:text-[#F4F1EC]"
            >
              {TONE_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.description}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-[#1C1917] dark:text-[#F4F1EC]">Vibrate on alarm</span>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.vibrationEnabled}
              onClick={() =>
                onUpdatePreferences({ vibrationEnabled: !preferences.vibrationEnabled })
              }
              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer ${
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
              className="min-h-[48px] px-3 rounded-xl bg-[#1E5B45] text-white dark:bg-[#4CA683] dark:text-[#0E1A15] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <AlarmClock className="w-4 h-4" />
              <span>Test Alarm</span>
            </button>
            <button
              type="button"
              onClick={() => onTestAlarm(preferences.defaultToneId, false)}
              className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-semibold text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>Test Chime</span>
            </button>
          </div>
        </section>

        {/* Android APK Project & PWA Install */}
        <section className="pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#1E5B45] dark:text-[#4CA683]" />
            <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
              Android APK & Offline Install
            </h3>
          </div>

          {!isNative && <PWAInstallButton />}

          <p className="text-xs leading-relaxed text-[#6B655E] dark:text-[#A39D93]">
            The native Android project with <code className="font-mono">AlarmManager</code>, lock-screen <code className="font-mono">AlarmActivity</code>, and reboot rescheduling is included in <code className="font-mono">/android</code>.
          </p>

          <button
            type="button"
            onClick={() => setShowApkGuide((v) => !v)}
            className="w-full min-h-[42px] px-3.5 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] cursor-pointer"
          >
            {showApkGuide ? 'Hide APK Build Steps' : 'Build Debug APK Steps'}
          </button>

          {showApkGuide && (
            <div className="rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] bg-[#FAF8F5] dark:bg-[#121110] p-4 space-y-2.5 text-xs text-[#6B655E] dark:text-[#A39D93]">
              <p className="font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
                Compile the installable debug APK locally (JDK 17+ & Android SDK):
              </p>
              <pre className="p-2.5 rounded-lg bg-[#FFFFFF] dark:bg-[#1C1B19] border border-[#E7E3DC] dark:border-[#2E2C28] font-mono text-[11px] overflow-x-auto text-[#1C1917] dark:text-[#F4F1EC]">
{`npm install
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug`}
              </pre>
              <p>
                Output APK: <code className="font-mono">android/app/build/outputs/apk/debug/app-debug.apk</code>. Full steps and lock-screen device checklist are in <code className="font-mono">ANDROID_SETUP.md</code>.
              </p>
            </div>
          )}
        </section>

        {/* Local Data Backup & Restore */}
        <section className="pt-5 border-t border-[#E7E3DC] dark:border-[#2E2C28] space-y-3">
          <h3 className="text-sm font-semibold text-[#1C1917] dark:text-[#F4F1EC]">
            On-Device Backup
          </h3>
          <p className="text-xs text-[#6B655E] dark:text-[#A39D93]">
            All goals, timers, and progress logs stay strictly on your phone. Export a JSON copy anytime.
          </p>
          {importError && (
            <p className="text-xs text-red-700 dark:text-red-400">{importError}</p>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[48px] px-3 rounded-xl border border-[#E7E3DC] dark:border-[#2E2C28] text-xs font-medium text-[#1C1917] dark:text-[#F4F1EC] hover:bg-[#F2EFE9] dark:hover:bg-[#252320] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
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
  );
};
