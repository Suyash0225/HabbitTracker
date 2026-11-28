package app.daymark.tracker;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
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
    public static final String EXTRA_TONE_ID = "tone_id";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock wakeLock = null;
        if (pm != null) {
            wakeLock = pm.newWakeLock(
                PowerManager.PARTIAL_WAKE_LOCK,
                "Daymark:AlarmReceiverWakeLock"
            );
            wakeLock.acquire(10_000L);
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
            String toneId = intent.getStringExtra(EXTRA_TONE_ID);

            if (title == null) title = "Daymark Reminder";
            if (body == null) body = "Time for your scheduled task.";

            if (isWakeUp || isCountdown) {
                Intent serviceIntent = new Intent(context, AlarmSoundService.class);
                serviceIntent.setAction(AlarmSoundService.ACTION_START_ALARM);
                serviceIntent.putExtra(EXTRA_ALARM_ID, alarmId);
                serviceIntent.putExtra(EXTRA_GOAL_ID, goalId != null ? goalId : "");
                serviceIntent.putExtra(EXTRA_TITLE, title);
                serviceIntent.putExtra(EXTRA_BODY, body);
                serviceIntent.putExtra(EXTRA_IS_WAKEUP, isWakeUp);
                serviceIntent.putExtra(EXTRA_IS_COUNTDOWN, isCountdown);
                serviceIntent.putExtra(EXTRA_TONE_ID, toneId != null ? toneId : "classic-alarm");
                ContextCompat.startForegroundService(context, serviceIntent);
            } else {
                postReminderNotification(context, alarmId, title, body);
            }

            // Re-arm next recurring day automatically for scheduled goal reminders
            if (!isCountdown && !isSnooze && alarmId != AlarmScheduler.TEST_REQUEST_CODE) {
                AlarmScheduler.rescheduleNextOccurrence(context, alarmId);
            }
        } finally {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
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

        nm.notify(id, builder.build());
    }
}
