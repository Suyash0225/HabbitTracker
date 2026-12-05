package app.daymark.tracker;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

public class AlarmReceiver extends BroadcastReceiver {
    public static final String EXTRA_ALARM_ID = "alarm_id";
    public static final String EXTRA_GOAL_ID = "goal_id";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_IS_WAKEUP = "is_wakeup";
    public static final String EXTRA_IS_COUNTDOWN = "is_countdown";
    public static final String EXTRA_IS_SNOOZE = "is_snooze";
    public static final String EXTRA_IS_GOAL_REMINDER = "is_goal_reminder";
    public static final String EXTRA_TONE_ID = "tone_id";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock wakeLock = null;
        if (pm != null) {
            try {
                wakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "Daymark:AlarmReceiverWakeLock"
                );
                wakeLock.acquire(15_000L);
            } catch (Exception ignored) {
                wakeLock = null;
            }
        }

        try {
            AlarmSoundService.ensureChannels(context);

            int alarmId = intent.getIntExtra(EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
            String goalId = intent.getStringExtra(EXTRA_GOAL_ID);
            String title = intent.getStringExtra(EXTRA_TITLE);
            String body = intent.getStringExtra(EXTRA_BODY);
            boolean isWakeUp = intent.getBooleanExtra(EXTRA_IS_WAKEUP, false);
            boolean isCountdown = intent.getBooleanExtra(EXTRA_IS_COUNTDOWN, false);
            boolean isSnooze = intent.getBooleanExtra(EXTRA_IS_SNOOZE, false);
            boolean isBackgroundNudge =
                goalId != null && (goalId.startsWith("focus::") || goalId.startsWith("detox::"));
            boolean isGoalReminder = intent.getBooleanExtra(
                EXTRA_IS_GOAL_REMINDER,
                !isWakeUp && !isCountdown && !isBackgroundNudge
            );
            String toneId = intent.getStringExtra(EXTRA_TONE_ID);

            if (title == null) title = "Daymark Reminder";
            if (body == null) body = "Time for your scheduled task.";

            // CRITICAL: Re-arm tomorrow's recurring occurrence FIRST so a service error never breaks daily alarms
            boolean isTestAlarm =
                alarmId == AlarmScheduler.TEST_REQUEST_CODE ||
                alarmId == AlarmScheduler.TEST_DELAYED_REQUEST_CODE;
            if (!isCountdown && !isSnooze && !isTestAlarm) {
                try {
                    AlarmScheduler.rescheduleNextOccurrence(context, alarmId);
                } catch (Throwable ignored) {}
            }

            // Ring loudly via AlarmSoundService for wake-up alarms, countdown timers, AND scheduled goal reminders
            if (isWakeUp || isCountdown || isGoalReminder) {
                Intent serviceIntent = new Intent(context, AlarmSoundService.class);
                serviceIntent.setAction(AlarmSoundService.ACTION_START_ALARM);
                serviceIntent.putExtra(EXTRA_ALARM_ID, alarmId);
                serviceIntent.putExtra(EXTRA_GOAL_ID, goalId != null ? goalId : "");
                serviceIntent.putExtra(EXTRA_TITLE, title);
                serviceIntent.putExtra(EXTRA_BODY, body);
                serviceIntent.putExtra(EXTRA_IS_WAKEUP, isWakeUp);
                serviceIntent.putExtra(EXTRA_IS_COUNTDOWN, isCountdown);
                serviceIntent.putExtra(EXTRA_IS_GOAL_REMINDER, isGoalReminder);
                serviceIntent.putExtra(EXTRA_TONE_ID, toneId != null ? toneId : "classic-alarm");

                try {
                    ContextCompat.startForegroundService(context, serviceIntent);
                } catch (Throwable fgsError) {
                    // OEM ROM blocked FGS start — immediately show fallback high-priority alarm notification with sound
                    postFallbackAlarmNotification(
                        context,
                        alarmId,
                        goalId != null ? goalId : "",
                        title,
                        body,
                        isWakeUp,
                        isCountdown,
                        toneId != null ? toneId : "classic-alarm"
                    );
                }
            } else {
                postReminderNotification(context, alarmId, title, body);
            }
        } finally {
            if (wakeLock != null && wakeLock.isHeld()) {
                try {
                    wakeLock.release();
                } catch (Exception ignored) {}
            }
        }
    }

    private void postReminderNotification(Context context, int id, String title, String body) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            context,
            id,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            AlarmSoundService.CHANNEL_REMINDER
        )
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pi);

        try {
            nm.notify(id, builder.build());
        } catch (SecurityException ignored) {}
    }

    private void postFallbackAlarmNotification(
        Context context,
        int id,
        String goalId,
        String title,
        String body,
        boolean isWakeUp,
        boolean isCountdown,
        String toneId
    ) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Intent openIntent = isWakeUp
            ? new Intent(context, AlarmActivity.class)
            : new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(EXTRA_ALARM_ID, id);
        openIntent.putExtra(EXTRA_GOAL_ID, goalId);
        openIntent.putExtra(EXTRA_TITLE, title);
        openIntent.putExtra(EXTRA_BODY, body);
        openIntent.putExtra(EXTRA_IS_WAKEUP, isWakeUp);
        openIntent.putExtra(EXTRA_IS_COUNTDOWN, isCountdown);
        openIntent.putExtra(EXTRA_TONE_ID, toneId);

        PendingIntent pi = PendingIntent.getActivity(context, id, openIntent, piFlags);
        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (soundUri == null) {
            soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
            AlarmSoundService.CHANNEL_REMINDER
        )
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(soundUri)
            .setVibrate(new long[] { 0, 500, 300, 500, 300, 500 })
            .setAutoCancel(true)
            .setContentIntent(pi);

        if (isWakeUp) {
            builder.setFullScreenIntent(pi, true);
        }

        try {
            nm.notify(id, builder.build());
        } catch (SecurityException ignored) {}

        // Also play an audible alarm chime directly if possible
        try {
            if (soundUri != null) {
                android.media.Ringtone rt = RingtoneManager.getRingtone(context.getApplicationContext(), soundUri);
                if (rt != null) {
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
                        rt.setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                        );
                    }
                    rt.play();
                }
            }
        } catch (Throwable ignored) {}
    }
}
