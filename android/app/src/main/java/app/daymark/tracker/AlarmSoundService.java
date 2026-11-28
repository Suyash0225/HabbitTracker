package app.daymark.tracker;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.io.File;

public class AlarmSoundService extends Service {
    public static final String CHANNEL_WAKEUP = "daymark_wakeup_alarm";
    public static final String CHANNEL_COUNTDOWN = "daymark_countdown_alert";
    public static final String CHANNEL_REMINDER = "daymark_task_reminder";

    public static final String ACTION_START_ALARM = "app.daymark.tracker.ACTION_START_ALARM";
    public static final String ACTION_STOP_ALARM = "app.daymark.tracker.ACTION_STOP_ALARM";
    public static final String ACTION_SNOOZE_ALARM = "app.daymark.tracker.ACTION_SNOOZE_ALARM";
    public static final String ACTION_TEMP_MUTE = "app.daymark.tracker.ACTION_TEMP_MUTE";
    public static final String ACTION_RESUME_AUDIO = "app.daymark.tracker.ACTION_RESUME_AUDIO";
    public static final String EXTRA_MUTE_DURATION_MS = "mute_duration_ms";

    public static final String PREFS_NAME = "daymark_native_alarms";
    public static final String KEY_CHALLENGE_MODE = "wakeup_challenge_mode";
    public static final String KEY_CHALLENGE_MANTRA = "wakeup_challenge_mantra";
    public static final String KEY_CUSTOM_SOUND_PATH = "custom_alarm_sound_path";
    public static final String KEY_CUSTOM_SOUND_NAME = "custom_alarm_sound_name";
    public static final String KEY_USE_CUSTOM_SOUND = "use_custom_alarm_sound";
    public static final String CUSTOM_SOUND_FILENAME = "daymark_custom_alarm_audio";
    public static final String DEFAULT_MANTRA = "I am awake, focused, and ready to win today";

    private static final int FOREGROUND_NOTIF_ID = 9001;
    private static final long MAX_RING_MS = 15 * 60 * 1000L; // 15-minute persistent wake-up timeout

    private MediaPlayer mediaPlayer;
    private Vibrator vibrator;
    private boolean isAlarmActive = false;
    private boolean currentIsWakeUp = true;
    private boolean currentIsCountdown = false;
    private String currentToneId = "classic-alarm";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoStopRunnable = this::stopPlaybackAndSelf;
    private final Runnable resumeAudioRunnable = () -> {
        if (isAlarmActive) {
            startAudioAndVibration(currentIsWakeUp, currentIsCountdown, currentToneId);
        }
    };

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel wakeup = new NotificationChannel(
            CHANNEL_WAKEUP,
            "Wake-up Alarms",
            NotificationManager.IMPORTANCE_HIGH
        );
        wakeup.setDescription("Full-screen wake-up alarms that sound on the alarm stream.");
        wakeup.setSound(null, null); // Sound is played on USAGE_ALARM by AlarmSoundService
        wakeup.enableVibration(true);
        wakeup.setBypassDnd(true);
        wakeup.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(wakeup);

        NotificationChannel countdown = new NotificationChannel(
            CHANNEL_COUNTDOWN,
            "Countdown Timer Alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        countdown.setDescription("Alerts when a task countdown timer finishes while locked.");
        countdown.setSound(null, null);
        countdown.enableVibration(true);
        countdown.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(countdown);

        NotificationChannel reminder = new NotificationChannel(
            CHANNEL_REMINDER,
            "Task Reminders",
            NotificationManager.IMPORTANCE_HIGH
        );
        reminder.setDescription("Scheduled goal and habit reminders.");
        reminder.enableVibration(true);
        reminder.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(reminder);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopPlaybackAndSelf();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_STOP_ALARM.equals(action)) {
            stopPlaybackAndSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_TEMP_MUTE.equals(action)) {
            if (isAlarmActive) {
                long durationMs = intent.getLongExtra(EXTRA_MUTE_DURATION_MS, 10000L);
                long clamped = Math.max(2000L, Math.min(durationMs, 90000L));
                stopAudioOnly();
                handler.removeCallbacks(resumeAudioRunnable);
                handler.postDelayed(resumeAudioRunnable, clamped);
            }
            return START_NOT_STICKY;
        }

        if (ACTION_RESUME_AUDIO.equals(action)) {
            if (isAlarmActive) {
                handler.removeCallbacks(resumeAudioRunnable);
                if (mediaPlayer == null || !mediaPlayer.isPlaying()) {
                    startAudioAndVibration(currentIsWakeUp, currentIsCountdown, currentToneId);
                }
            }
            return START_NOT_STICKY;
        }

        if (ACTION_SNOOZE_ALARM.equals(action)) {
            int alarmId = intent.getIntExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
            String goalId = intent.getStringExtra(AlarmReceiver.EXTRA_GOAL_ID);
            String title = intent.getStringExtra(AlarmReceiver.EXTRA_TITLE);
            String toneId = intent.getStringExtra(AlarmReceiver.EXTRA_TONE_ID);
            AlarmScheduler.scheduleSnooze(
                this,
                alarmId,
                goalId != null ? goalId : "",
                title != null ? title : "Daymark Alarm",
                toneId != null ? toneId : "classic-alarm",
                5
            );
            stopPlaybackAndSelf();
            return START_NOT_STICKY;
        }

        int alarmId = intent.getIntExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
        String goalId = intent.getStringExtra(AlarmReceiver.EXTRA_GOAL_ID);
        String title = intent.getStringExtra(AlarmReceiver.EXTRA_TITLE);
        String body = intent.getStringExtra(AlarmReceiver.EXTRA_BODY);
        boolean isWakeUp = intent.getBooleanExtra(AlarmReceiver.EXTRA_IS_WAKEUP, true);
        boolean isCountdown = intent.getBooleanExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, false);
        String toneId = intent.getStringExtra(AlarmReceiver.EXTRA_TONE_ID);

        if (title == null) title = isCountdown ? "Timer finished" : "Daymark Wake-up Alarm";
        if (body == null) body = isCountdown ? "Target duration reached." : "Complete your wake-up challenge to stop.";
        if (toneId == null) toneId = "classic-alarm";

        isAlarmActive = true;
        currentIsWakeUp = isWakeUp;
        currentIsCountdown = isCountdown;
        currentToneId = toneId;
        handler.removeCallbacks(resumeAudioRunnable);

        Notification notification = buildForegroundNotification(
            alarmId,
            goalId != null ? goalId : "",
            title,
            body,
            isWakeUp,
            isCountdown,
            toneId
        );

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                FOREGROUND_NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(FOREGROUND_NOTIF_ID, notification);
        }

        startAudioAndVibration(isWakeUp, isCountdown, toneId);
        handler.removeCallbacks(autoStopRunnable);
        handler.postDelayed(autoStopRunnable, isCountdown ? 35_000L : MAX_RING_MS);

        return START_NOT_STICKY;
    }

    private Notification buildForegroundNotification(
        int alarmId,
        String goalId,
        String title,
        String body,
        boolean isWakeUp,
        boolean isCountdown,
        String toneId
    ) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent fullScreenIntent = new Intent(this, AlarmActivity.class);
        fullScreenIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_GOAL_ID, goalId);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_BODY, body);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, isWakeUp);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, isCountdown);
        fullScreenIntent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);

        PendingIntent fullScreenPending = PendingIntent.getActivity(this, alarmId, fullScreenIntent, piFlags);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String challengeMode = prefs.getString(KEY_CHALLENGE_MODE, "mantra");
        boolean requireChallenge = isWakeUp && !isCountdown && !"none".equals(challengeMode);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            this,
            isCountdown ? CHANNEL_COUNTDOWN : CHANNEL_WAKEUP
        )
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(requireChallenge ? "Complete your wake-up challenge to stop" : body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(fullScreenPending);

        if (requireChallenge) {
            builder.addAction(0, "Open Wake-Up Challenge", fullScreenPending);
            builder.setFullScreenIntent(fullScreenPending, true);
        } else {
            Intent dismissIntent = new Intent(this, AlarmSoundService.class);
            dismissIntent.setAction(ACTION_STOP_ALARM);
            PendingIntent dismissPending = PendingIntent.getService(this, alarmId + 1, dismissIntent, piFlags);
            builder.addAction(0, "Dismiss", dismissPending);

            if (isWakeUp) {
                Intent snoozeIntent = new Intent(this, AlarmSoundService.class);
                snoozeIntent.setAction(ACTION_SNOOZE_ALARM);
                snoozeIntent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId);
                snoozeIntent.putExtra(AlarmReceiver.EXTRA_GOAL_ID, goalId);
                snoozeIntent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
                snoozeIntent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
                PendingIntent snoozePending = PendingIntent.getService(this, alarmId + 2, snoozeIntent, piFlags);
                builder.addAction(0, "Snooze 5m", snoozePending);
                builder.setFullScreenIntent(fullScreenPending, true);
            } else if (isCountdown) {
                builder.setFullScreenIntent(fullScreenPending, true);
            }
        }

        return builder.build();
    }

    private void startAudioAndVibration(boolean isWakeUp, boolean isCountdown, String toneId) {
        stopAudioOnly();

        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        boolean startedCustom = false;
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean useCustom = prefs.getBoolean(KEY_USE_CUSTOM_SOUND, false);
        String customPath = prefs.getString(KEY_CUSTOM_SOUND_PATH, null);

        if (((useCustom && isWakeUp) || "custom".equals(toneId)) && customPath != null) {
            File customFile = new File(customPath);
            if (customFile.exists() && customFile.length() > 0) {
                try {
                    mediaPlayer = new MediaPlayer();
                    mediaPlayer.setDataSource(customFile.getAbsolutePath());
                    mediaPlayer.setAudioAttributes(attrs);
                    mediaPlayer.setLooping(isWakeUp || isCountdown);
                    mediaPlayer.prepare();
                    mediaPlayer.start();
                    startedCustom = true;
                } catch (Exception ignored) {
                    stopAudioOnly();
                    startedCustom = false;
                }
            }
        }

        if (!startedCustom) {
            Uri uri = RingtoneManager.getDefaultUri(
                isWakeUp ? RingtoneManager.TYPE_ALARM : RingtoneManager.TYPE_NOTIFICATION
            );
            if (uri == null) {
                uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            }
            if (uri == null) {
                uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }

            if (uri != null) {
                try {
                    mediaPlayer = new MediaPlayer();
                    mediaPlayer.setDataSource(this, uri);
                    mediaPlayer.setAudioAttributes(attrs);
                    mediaPlayer.setLooping(isWakeUp || isCountdown);
                    mediaPlayer.prepare();
                    mediaPlayer.start();
                } catch (Exception ignored) {
                    stopAudioOnly();
                }
            }
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = isWakeUp
                    ? new long[] { 0, 500, 350, 500, 800 }
                    : new long[] { 0, 280, 180, 280 };
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, isWakeUp ? 0 : -1));
                } else {
                    vibrator.vibrate(pattern, isWakeUp ? 0 : -1);
                }
            }
        } catch (Exception ignored) {}
    }

    private void stopAudioOnly() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {}
        }
    }

    private void stopPlaybackAndSelf() {
        isAlarmActive = false;
        handler.removeCallbacks(autoStopRunnable);
        handler.removeCallbacks(resumeAudioRunnable);
        stopAudioOnly();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        isAlarmActive = false;
        handler.removeCallbacks(autoStopRunnable);
        handler.removeCallbacks(resumeAudioRunnable);
        stopAudioOnly();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
