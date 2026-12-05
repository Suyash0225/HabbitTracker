package app.daymark.tracker;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class AlarmScheduler {
    private static final String PREFS_NAME = "daymark_native_alarms";
    private static final String KEY_GOAL_ALARMS = "goal_alarms_json";
    private static final String KEY_COUNTDOWN_ALARM = "countdown_alarm_json";

    public static final int COUNTDOWN_REQUEST_CODE = 777001;
    public static final int TEST_REQUEST_CODE = 777002;
    public static final int TEST_DELAYED_REQUEST_CODE = 777003;
    public static final int SNOOZE_OFFSET = 1000000;

    private AlarmScheduler() {}

    public static boolean canScheduleExactAlarms(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return am.canScheduleExactAlarms();
        }
        return true;
    }

    public static int syncGoalAlarms(Context context, JSONArray newAlarms) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        // Cancel previously registered goal alarms
        String prevRaw = prefs.getString(KEY_GOAL_ALARMS, "[]");
        try {
            JSONArray prevArr = new JSONArray(prevRaw);
            for (int i = 0; i < prevArr.length(); i++) {
                JSONObject item = prevArr.optJSONObject(i);
                if (item != null) {
                    cancelAlarmById(context, item.optInt("id", -1));
                }
            }
        } catch (JSONException ignored) {
            // Proceed with fresh sync
        }

        int scheduled = 0;
        long now = System.currentTimeMillis();
        for (int i = 0; i < newAlarms.length(); i++) {
            JSONObject alarm = newAlarms.optJSONObject(i);
            if (alarm == null) continue;
            long triggerAt = alarm.optLong("triggerAtEpochMs", 0L);
            if (triggerAt <= now + 500) {
                triggerAt = computeNextTriggerEpochMs(alarm, now);
                if (triggerAt <= 0L) continue;
                try {
                    alarm.put("triggerAtEpochMs", triggerAt);
                } catch (JSONException ignored) {}
            }
            scheduleSingleAlarm(
                context,
                alarm.optInt("id"),
                alarm.optString("goalId", ""),
                alarm.optString("title", "Daymark Reminder"),
                alarm.optString("body", "Time for your scheduled goal"),
                triggerAt,
                alarm.optBoolean("isWakeUpAlarm", false),
                false,
                false,
                alarm.optString("toneId", "sunrise")
            );
            scheduled++;
        }

        // Persist synchronously so alarms survive immediate app swipe-away
        prefs.edit().putString(KEY_GOAL_ALARMS, newAlarms.toString()).commit();
        return scheduled;
    }

    public static void scheduleCountdownAlert(
        Context context,
        String goalId,
        String title,
        long triggerAtEpochMs,
        String toneId
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONObject obj = new JSONObject();
        try {
            obj.put("goalId", goalId);
            obj.put("title", title);
            obj.put("triggerAtEpochMs", triggerAtEpochMs);
            obj.put("toneId", toneId);
        } catch (JSONException ignored) {}
        prefs.edit().putString(KEY_COUNTDOWN_ALARM, obj.toString()).commit();

        scheduleSingleAlarm(
            context,
            COUNTDOWN_REQUEST_CODE,
            goalId,
            title,
            "Target duration reached. Open Daymark to finish and save.",
            triggerAtEpochMs,
            false,
            true,
            false,
            toneId
        );
    }

    public static void cancelCountdownAlert(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_COUNTDOWN_ALARM).apply();
        cancelAlarmById(context, COUNTDOWN_REQUEST_CODE);
    }

    public static void scheduleTestAlarmInSeconds(
        Context context,
        int seconds,
        String title,
        String toneId,
        boolean isWakeUpAlarm
    ) {
        int clampedSeconds = Math.max(3, Math.min(seconds, 120));
        long triggerAt = System.currentTimeMillis() + (clampedSeconds * 1000L);
        cancelAlarmById(context, TEST_DELAYED_REQUEST_CODE);
        scheduleSingleAlarm(
            context,
            TEST_DELAYED_REQUEST_CODE,
            "test::delayed",
            title != null && !title.trim().isEmpty() ? title : "Daymark 10s Test Alarm",
            isWakeUpAlarm
                ? "Scheduled background alarm test — lock screen verified!"
                : "Scheduled background reminder test",
            triggerAt,
            isWakeUpAlarm,
            false,
            false,
            toneId != null ? toneId : "classic-alarm"
        );
    }

    public static void scheduleSnooze(
        Context context,
        int baseId,
        String goalId,
        String title,
        String toneId,
        int snoozeMinutes
    ) {
        long triggerAt = System.currentTimeMillis() + (snoozeMinutes * 60_000L);
        int snoozeId = baseId >= SNOOZE_OFFSET ? baseId : baseId + SNOOZE_OFFSET;
        scheduleSingleAlarm(
            context,
            snoozeId,
            goalId,
            title,
            "Snoozed wake-up alarm (" + snoozeMinutes + " min)",
            triggerAt,
            true,
            false,
            true,
            toneId
        );
    }

    public static void rescheduleNextOccurrence(Context context, int alarmId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_GOAL_ALARMS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            // Advance 61s past current time so we always pick the next scheduled day/slot
            long now = System.currentTimeMillis() + 61_000L;
            boolean modified = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject alarm = arr.optJSONObject(i);
                if (alarm != null && alarm.optInt("id", -1) == alarmId) {
                    long nextTrigger = computeNextTriggerEpochMs(alarm, now);
                    if (nextTrigger > 0L) {
                        alarm.put("triggerAtEpochMs", nextTrigger);
                        modified = true;
                        scheduleSingleAlarm(
                            context,
                            alarmId,
                            alarm.optString("goalId", ""),
                            alarm.optString("title", "Daymark Reminder"),
                            alarm.optString("body", "Time for your scheduled goal"),
                            nextTrigger,
                            alarm.optBoolean("isWakeUpAlarm", false),
                            false,
                            false,
                            alarm.optString("toneId", "sunrise")
                        );
                    }
                    break;
                }
            }
            if (modified) {
                prefs.edit().putString(KEY_GOAL_ALARMS, arr.toString()).commit();
            }
        } catch (JSONException ignored) {}
    }

    public static void rescheduleAllFromStorage(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_GOAL_ALARMS, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            syncGoalAlarms(context, arr);
        } catch (JSONException ignored) {}

        String cdRaw = prefs.getString(KEY_COUNTDOWN_ALARM, null);
        if (cdRaw != null) {
            try {
                JSONObject cd = new JSONObject(cdRaw);
                long triggerAt = cd.optLong("triggerAtEpochMs", 0L);
                if (triggerAt > System.currentTimeMillis() + 500) {
                    scheduleCountdownAlert(
                        context,
                        cd.optString("goalId", ""),
                        cd.optString("title", "Timer finished"),
                        triggerAt,
                        cd.optString("toneId", "soft-pulse")
                    );
                } else {
                    prefs.edit().remove(KEY_COUNTDOWN_ALARM).apply();
                }
            } catch (JSONException ignored) {}
        }
    }

    private static void scheduleSingleAlarm(
        Context context,
        int requestCode,
        String goalId,
        String title,
        String body,
        long triggerAtEpochMs,
        boolean isWakeUpAlarm,
        boolean isCountdown,
        boolean isSnooze,
        String toneId
    ) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        boolean isBackgroundNudge =
            goalId != null && (goalId.startsWith("focus::") || goalId.startsWith("detox::"));
        boolean isGoalReminder = !isWakeUpAlarm && !isCountdown && !isBackgroundNudge;

        Intent intent = new Intent(context, AlarmReceiver.class);
        intent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, requestCode);
        intent.putExtra(AlarmReceiver.EXTRA_GOAL_ID, goalId != null ? goalId : "");
        intent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
        intent.putExtra(AlarmReceiver.EXTRA_BODY, body);
        intent.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, isWakeUpAlarm);
        intent.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, isCountdown);
        intent.putExtra(AlarmReceiver.EXTRA_IS_SNOOZE, isSnooze);
        intent.putExtra(AlarmReceiver.EXTRA_IS_GOAL_REMINDER, isGoalReminder);
        intent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pendingIntent = PendingIntent.getBroadcast(context, requestCode, intent, flags);

        // Use setAlarmClock for ALL wake-up alarms, goal reminders, countdowns, and snoozes.
        // setAlarmClock wakes the device out of deep Doze and grants background foreground-service exemption.
        boolean useAlarmClock = isWakeUpAlarm || isGoalReminder || isCountdown || isSnooze;

        try {
            if (useAlarmClock && canScheduleExactAlarms(context)) {
                Intent showIntent = new Intent(context, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent showPending = PendingIntent.getActivity(context, requestCode, showIntent, flags);
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAtEpochMs, showPending);
                am.setAlarmClock(info, pendingIntent);
            } else if (canScheduleExactAlarms(context)) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtEpochMs, pendingIntent);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtEpochMs, pendingIntent);
            }
        } catch (SecurityException e) {
            try {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtEpochMs, pendingIntent);
            } catch (Exception ignored) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtEpochMs, pendingIntent);
            }
        }
    }

    private static void cancelAlarmById(Context context, int requestCode) {
        if (requestCode < 0) return;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Intent intent = new Intent(context, AlarmReceiver.class);
        int flags = PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent existing = PendingIntent.getBroadcast(context, requestCode, intent, flags);
        if (existing != null) {
            am.cancel(existing);
            existing.cancel();
        }
    }

    private static long computeNextTriggerEpochMs(JSONObject alarm, long afterMs) {
        String scheduleType = alarm.optString("scheduleType", "one-time");
        if ("one-time".equals(scheduleType)) {
            long stored = alarm.optLong("triggerAtEpochMs", 0L);
            return stored > afterMs ? stored : 0L;
        }

        String timeHHMM = alarm.optString("timeHHMM", "");
        if (!timeHHMM.contains(":")) return 0L;
        String[] parts = timeHHMM.split(":");
        int hours;
        int minutes;
        try {
            hours = Integer.parseInt(parts[0].trim());
            minutes = Integer.parseInt(parts[1].trim());
        } catch (NumberFormatException e) {
            return 0L;
        }

        JSONArray weekdaysArr = alarm.optJSONArray("weekdays");
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(afterMs);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        for (int offset = 0; offset < 14; offset++) {
            Calendar candidate = (Calendar) cal.clone();
            candidate.add(Calendar.DAY_OF_YEAR, offset);
            candidate.set(Calendar.HOUR_OF_DAY, hours);
            candidate.set(Calendar.MINUTE, minutes);
            if (candidate.getTimeInMillis() <= afterMs) continue;

            if ("daily".equals(scheduleType)) {
                return candidate.getTimeInMillis();
            }

            if ("weekdays".equals(scheduleType) && weekdaysArr != null) {
                int jsDay = candidate.get(Calendar.DAY_OF_WEEK) - 1; // Sun=0 .. Sat=6
                for (int j = 0; j < weekdaysArr.length(); j++) {
                    if (weekdaysArr.optInt(j, -1) == jsDay) {
                        return candidate.getTimeInMillis();
                    }
                }
            }
        }
        return 0L;
    }
}
