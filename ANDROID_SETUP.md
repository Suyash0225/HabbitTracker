# Daymark — Native Android APK & Lock-Screen Alarm Guide

Daymark is packaged as a complete **Capacitor + Native Android** project (`/android`) that reuses all three offline Daymark screens (**Today**, **Goals**, **Progress**) and connects them to native Android `AlarmManager` scheduling so wake-up alarms and timer countdown alerts sound reliably even while the phone screen is locked.

All goals, daily logs, study topics, active timers, and alarm schedules are stored strictly offline on the device.

---

## Native Android Architecture Included in `/android`

- **`DaymarkAlarmPlugin.java`**: Custom Capacitor bridge exposing exact-alarm scheduling, countdown completion alerts, permission checks (`POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, battery optimization status), and native **Test Alarm** playback.
- **`AlarmScheduler.java`**:
  - Schedules **Wake-up Alarms** using `AlarmManager.setAlarmClock(...)` (Android's highest-priority Doze-exempt clock alarm API).
  - Schedules **Ordinary Reminders** and **Countdown Timer Alerts** using `AlarmManager.setExactAndAllowWhileIdle(...)`.
  - Persists active alarm definitions in Android `SharedPreferences` (`daymark_native_alarms`).
- **`AlarmReceiver.java`**: Receives exact alarm broadcasts, wakes the screen, starts `AlarmSoundService` for wake-up/countdown audio, posts high-priority lock-screen notifications (`FullScreenIntent`), and automatically reschedules recurring daily/weekday alarms for the next due day.
- **`AlarmSoundService.java`**: Foreground media-playback service that plays the Android system alarm ringtone (`RingtoneManager.TYPE_ALARM`) on the `AudioAttributes.USAGE_ALARM` stream with vibration until dismissed or snoozed.
- **`AlarmActivity.java`**: Native full-screen lock-screen wake-up UI (`setShowWhenLocked(true)`, `setTurnScreenOn(true)`) with **Dismiss Alarm** and **Snooze 5 min** buttons.
- **`BootReceiver.java`**: Listens for `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, and `ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` to automatically restore all scheduled alarms after a phone reboot.

---

## How to Build the Installable Debug APK

Because this cloud workspace runs a Node.js environment without a JDK or Android SDK, the binary `.apk` cannot be compiled here. Build the debug APK locally on any machine with **Node.js 20+**, **JDK 17+**, and **Android Studio / Android SDK 34+**:

### Option A: One-Command CLI Build
```bash
npm install
npm run android:apk
```
*(Runs `npm run build`, `npx cap sync android`, and `cd android && ./gradlew assembleDebug`.)*

The installable debug APK will be written to:
```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### Option B: Open in Android Studio
1. Run `npm install && npm run cap:sync`.
2. Open the `/android` folder in **Android Studio**.
3. Wait for Gradle Sync to finish.
4. Click **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or click **Run ▶** to install directly on a connected Android phone via USB debugging).

### Option C: Build in the Cloud with GitHub Actions (No Android Studio Needed)
1. Push this project to a GitHub repository (`main` or `master` branch).
2. Open the **Actions** tab on GitHub — the **Build Android APK** workflow (`.github/workflows/build-android-apk.yml`) runs automatically on push (or click **Run workflow** manually).
3. Once it finishes, open the completed run and download the **`daymark-debug-apk`** artifact containing `app-debug.apk`.

### Install via ADB
```bash
adb install android/app/build/outputs/apk/debug/app-debug.apk
```

---

## What Still Needs Real-Device Verification (Pending)

1. **APK Compilation**: Compiling `android/app/build/outputs/apk/debug/app-debug.apk` on a machine with JDK 17+ and Android SDK installed.
2. **Android Permissions on Physical Device**:
   - Grant **Notifications** (`POST_NOTIFICATIONS` on Android 13+).
   - Allow **Alarms & reminders** (`SCHEDULE_EXACT_ALARM`) via Daymark's in-app Settings → Allow button.
   - Set **Battery usage → Unrestricted** on OEM devices (Samsung One UI, Xiaomi MIUI, OnePlus OxygenOS, Pixel) so Doze/battery savers do not suppress background alarms.
3. **Locked-Screen Wake-Up Alarm & Countdown Test**:
   - Tap **Test Alarm** in Settings to verify `USAGE_ALARM` ringtone and vibration volume.
   - Schedule a wake-up alarm 2 minutes ahead, lock the phone screen, and verify `AlarmActivity` wakes the screen and sounds the alarm.
   - Start a 1-minute Countdown timer on a duration task, lock the screen, and verify the native countdown alert fires at `00:00` and restores accurate elapsed time when reopening Daymark.
4. **Reboot Persistence Test**: Reboot the phone and verify `BootReceiver` restores upcoming goal alarms.
