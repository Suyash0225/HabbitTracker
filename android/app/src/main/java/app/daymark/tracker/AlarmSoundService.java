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
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.io.File;
import java.io.FileInputStream;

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
    public static final String KEY_CUSTOM_SOUND_URI = "custom_alarm_sound_uri";
    public static final String KEY_CUSTOM_SOUND_NAME = "custom_alarm_sound_name";
    public static final String KEY_USE_CUSTOM_SOUND = "use_custom_alarm_sound";
    public static final String CUSTOM_SOUND_FILENAME = "daymark_custom_alarm_audio";
    public static final String DEFAULT_MANTRA = "I am awake, focused, and ready to win today";

    private static final int FOREGROUND_NOTIF_ID = 9001;
    private static final long MAX_WAKEUP_RING_MS = 15 * 60 * 1000L; // 15-minute persistent wake-up timeout
    private static final long MAX_COUNTDOWN_RING_MS = 35_000L;
    private static final long MAX_REMINDER_RING_MS = 25_000L;

    private MediaPlayer mediaPlayer;
    private Ringtone fallbackRingtone;
    private ToneGenerator fallbackToneGen;
    private boolean toneLoopActive = false;
    private Vibrator vibrator;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock alarmWakeLock;

    private boolean isAlarmActive = false;
    private boolean currentIsWakeUp = true;
    private boolean currentIsCountdown = false;
    private boolean currentIsGoalReminder = false;
    private String currentToneId = "classic-alarm";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoStopRunnable = this::stopPlaybackAndSelf;
    private final Runnable resumeAudioRunnable = () -> {
        if (isAlarmActive) {
            startAudioAndVibration(currentIsWakeUp, currentIsCountdown, currentIsGoalReminder, currentToneId);
        }
    };
    private final Runnable fallbackTonePulseRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isAlarmActive || !toneLoopActive) return;
            try {
                if (fallbackToneGen == null) {
                    fallbackToneGen = new ToneGenerator(AudioManager.STREAM_ALARM, 100);
                }
                fallbackToneGen.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 650);
            } catch (Exception ignored) {}
            handler.postDelayed(this, 1200L);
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
        wakeup.setDescription("Full-screen wake-up alarms and goal rings that sound on the alarm stream.");
        wakeup.setSound(null, null); // Sound is played directly on USAGE_ALARM by AlarmSoundService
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
        countdown.setBypassDnd(true);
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
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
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
                boolean playing =
                    (mediaPlayer != null && mediaPlayer.isPlaying()) ||
                    (fallbackRingtone != null && fallbackRingtone.isPlaying()) ||
                    toneLoopActive;
                if (!playing) {
                    startAudioAndVibration(currentIsWakeUp, currentIsCountdown, currentIsGoalReminder, currentToneId);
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
        boolean isGoalReminder = intent.getBooleanExtra(AlarmReceiver.EXTRA_IS_GOAL_REMINDER, false);
        String toneId = intent.getStringExtra(AlarmReceiver.EXTRA_TONE_ID);

        if (title == null) {
            title = isCountdown ? "Timer finished" : isWakeUp ? "Daymark Wake-up Alarm" : "Daymark Reminder";
        }
        if (body == null) {
            body = isCountdown
                ? "Target duration reached."
                : isWakeUp
                    ? "Complete your wake-up challenge to stop."
                    : "Time for your scheduled goal.";
        }
        if (toneId == null) toneId = "classic-alarm";

        isAlarmActive = true;
        currentIsWakeUp = isWakeUp;
        currentIsCountdown = isCountdown;
        currentIsGoalReminder = isGoalReminder;
        currentToneId = toneId;
        handler.removeCallbacks(resumeAudioRunnable);

        long ringDurationMs = isWakeUp
            ? MAX_WAKEUP_RING_MS
            : isCountdown
                ? MAX_COUNTDOWN_RING_MS
                : MAX_REMINDER_RING_MS;

        acquireAlarmWakeLock(ringDurationMs + 30_000L);

        Intent fullScreenIntent = buildAlarmScreenIntent(
            alarmId,
            goalId != null ? goalId : "",
            title,
            body,
            isWakeUp,
            isCountdown,
            toneId
        );

        Notification notification = buildForegroundNotification(
            alarmId,
            goalId != null ? goalId : "",
            title,
            body,
            isWakeUp,
            isCountdown,
            isGoalReminder,
            toneId,
            fullScreenIntent
        );

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    FOREGROUND_NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(FOREGROUND_NOTIF_ID, notification);
            }
        } catch (Throwable ignored) {
            // Still proceed to ring audio even if FGS type enforcement fails on an OEM ROM
        }

        // Start audio & vibration immediately on USAGE_ALARM
        startAudioAndVibration(isWakeUp, isCountdown, isGoalReminder, toneId);

        // For wake-up alarms, also actively launch AlarmActivity so the lock screen wakes immediately
        if (isWakeUp) {
            try {
                startActivity(fullScreenIntent);
            } catch (Throwable ignored) {
                // Full-screen intent on the notification remains active as backup
            }
        }

        handler.removeCallbacks(autoStopRunnable);
        handler.postDelayed(autoStopRunnable, ringDurationMs);

        return START_NOT_STICKY;
    }

    private Intent buildAlarmScreenIntent(
        int alarmId,
        String goalId,
        String title,
        String body,
        boolean isWakeUp,
        boolean isCountdown,
        String toneId
    ) {
        Intent intent = new Intent(this, AlarmActivity.class);
        intent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_CLEAR_TOP |
            Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        intent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId);
        intent.putExtra(AlarmReceiver.EXTRA_GOAL_ID, goalId);
        intent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
        intent.putExtra(AlarmReceiver.EXTRA_BODY, body);
        intent.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, isWakeUp);
        intent.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, isCountdown);
        intent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
        return intent;
    }

    private Notification buildForegroundNotification(
        int alarmId,
        String goalId,
        String title,
        String body,
        boolean isWakeUp,
        boolean isCountdown,
        boolean isGoalReminder,
        String toneId,
        Intent fullScreenIntent
    ) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        PendingIntent fullScreenPending = PendingIntent.getActivity(this, alarmId, fullScreenIntent, piFlags);

        Intent openMainIntent = new Intent(this, MainActivity.class);
        openMainIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openMainPending = PendingIntent.getActivity(this, alarmId + 10, openMainIntent, piFlags);

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String challengeMode = prefs.getString(KEY_CHALLENGE_MODE, "mantra");
        boolean requireChallenge = isWakeUp && !isCountdown && !"none".equals(challengeMode);

        String channelId = isCountdown ? CHANNEL_COUNTDOWN : CHANNEL_WAKEUP;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(title)
            .setContentText(requireChallenge ? "Complete your wake-up challenge to stop" : body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(isWakeUp || isCountdown ? fullScreenPending : openMainPending);

        if (requireChallenge) {
            builder.addAction(0, "Open Wake-Up Challenge", fullScreenPending);
            builder.setFullScreenIntent(fullScreenPending, true);
        } else {
            Intent dismissIntent = new Intent(this, AlarmSoundService.class);
            dismissIntent.setAction(ACTION_STOP_ALARM);
            PendingIntent dismissPending = PendingIntent.getService(this, alarmId + 1, dismissIntent, piFlags);
            builder.addAction(0, isGoalReminder && !isWakeUp ? "Stop Ring" : "Dismiss", dismissPending);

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

    private void ensureAudibleAlarmVolume() {
        if (audioManager == null) return;
        try {
            int maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_ALARM);
            int curVol = audioManager.getStreamVolume(AudioManager.STREAM_ALARM);
            if (maxVol > 0 && curVol < Math.max(1, maxVol / 4)) {
                int targetVol = Math.max(1, (int) Math.round(maxVol * 0.72));
                audioManager.setStreamVolume(AudioManager.STREAM_ALARM, targetVol, 0);
            }
        } catch (Throwable ignored) {
            // Some DND policies prevent programmatic volume change; continue playing regardless
        }
    }

    private void requestAlarmAudioFocus(AudioAttributes attrs) {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .setWillPauseWhenDucked(false)
                    .build();
                audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                //noinspection deprecation
                audioManager.requestAudioFocus(
                    null,
                    AudioManager.STREAM_ALARM,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE
                );
            }
        } catch (Throwable ignored) {}
    }

    private void abandonAlarmAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            }
        } catch (Throwable ignored) {}
    }

    private void startAudioAndVibration(
        boolean isWakeUp,
        boolean isCountdown,
        boolean isGoalReminder,
        String toneId
    ) {
        stopAudioOnly();

        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        ensureAudibleAlarmVolume();
        requestAlarmAudioFocus(attrs);

        boolean shouldLoop = isWakeUp || isCountdown || isGoalReminder;
        boolean started = false;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean useCustom = prefs.getBoolean(KEY_USE_CUSTOM_SOUND, false);
        String customPath = prefs.getString(KEY_CUSTOM_SOUND_PATH, null);
        String customUriStr = prefs.getString(KEY_CUSTOM_SOUND_URI, null);

        // Tier 1: User's picked custom audio file or phone ringtone (applies to ALL alarms & reminders when active)
        if (useCustom || "custom".equals(toneId)) {
            if (customPath != null && !customPath.isEmpty()) {
                started = tryStartMediaPlayerFromFile(customPath, attrs, shouldLoop);
            }
            if (!started && customUriStr != null && !customUriStr.isEmpty()) {
                try {
                    Uri parsed = Uri.parse(customUriStr);
                    started = tryStartMediaPlayerFromUri(parsed, attrs, shouldLoop);
                    if (!started) {
                        started = tryStartSystemRingtone(parsed, attrs, shouldLoop);
                    }
                } catch (Throwable ignored) {}
            }
        }

        // Tier 2 & 3: System Alarm / Ringtone / Notification sound on USAGE_ALARM
        if (!started) {
            started = startSystemFallbackAudio(attrs, shouldLoop);
        }

        // Tier 4: Guaranteed ToneGenerator alarm pulse loop so the alarm is NEVER silent
        if (!started) {
            startFallbackTonePulse();
        }

        // Vibration pattern
        startVibration(isWakeUp || isGoalReminder);
    }

    private boolean tryStartMediaPlayerFromFile(String filePath, AudioAttributes attrs, boolean shouldLoop) {
        File customFile = new File(filePath);
        if (!customFile.exists() || customFile.length() <= 0) return false;
        FileInputStream fis = null;
        try {
            fis = new FileInputStream(customFile);
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(fis.getFD());
            mp.setLooping(shouldLoop);
            mp.setVolume(1.0f, 1.0f);
            mp.setOnErrorListener((player, what, extra) -> {
                handleMediaPlayerRuntimeError(attrs, shouldLoop);
                return true;
            });
            mp.prepare();
            mp.start();
            mediaPlayer = mp;
            return true;
        } catch (Throwable ignored) {
            releaseMediaPlayerOnly();
            return false;
        } finally {
            if (fis != null) {
                try {
                    fis.close();
                } catch (Exception ignored) {}
            }
        }
    }

    private boolean tryStartMediaPlayerFromUri(Uri uri, AudioAttributes attrs, boolean shouldLoop) {
        if (uri == null) return false;
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(this, uri);
            mp.setLooping(shouldLoop);
            mp.setVolume(1.0f, 1.0f);
            mp.setOnErrorListener((player, what, extra) -> {
                handleMediaPlayerRuntimeError(attrs, shouldLoop);
                return true;
            });
            mp.prepare();
            mp.start();
            mediaPlayer = mp;
            return true;
        } catch (Throwable ignored) {
            releaseMediaPlayerOnly();
            return false;
        }
    }

    private boolean tryStartSystemRingtone(Uri uri, AudioAttributes attrs, boolean shouldLoop) {
        if (uri == null) return false;
        try {
            Ringtone rt = RingtoneManager.getRingtone(this, uri);
            if (rt == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                rt.setAudioAttributes(attrs);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                rt.setLooping(shouldLoop);
            }
            rt.play();
            fallbackRingtone = rt;
            return true;
        } catch (Throwable ignored) {
            releaseRingtoneOnly();
            return false;
        }
    }

    private boolean startSystemFallbackAudio(AudioAttributes attrs, boolean shouldLoop) {
        Uri[] candidates = new Uri[] {
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        };
        for (Uri uri : candidates) {
            if (uri == null) continue;
            if (tryStartMediaPlayerFromUri(uri, attrs, shouldLoop)) return true;
        }
        for (Uri uri : candidates) {
            if (uri == null) continue;
            if (tryStartSystemRingtone(uri, attrs, shouldLoop)) return true;
        }
        return false;
    }

    private void handleMediaPlayerRuntimeError(AudioAttributes attrs, boolean shouldLoop) {
        releaseMediaPlayerOnly();
        if (!isAlarmActive) return;
        if (!startSystemFallbackAudio(attrs, shouldLoop)) {
            startFallbackTonePulse();
        }
    }

    private void startFallbackTonePulse() {
        toneLoopActive = true;
        handler.removeCallbacks(fallbackTonePulseRunnable);
        handler.post(fallbackTonePulseRunnable);
    }

    private void startVibration(boolean repeat) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = vm != null ? vm.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = repeat
                    ? new long[] { 0, 500, 350, 500, 800 }
                    : new long[] { 0, 280, 180, 280 };
                int repeatIdx = repeat ? 0 : -1;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, repeatIdx));
                } else {
                    //noinspection deprecation
                    vibrator.vibrate(pattern, repeatIdx);
                }
            }
        } catch (Throwable ignored) {}
    }

    private void releaseMediaPlayerOnly() {
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) mediaPlayer.stop();
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
    }

    private void releaseRingtoneOnly() {
        if (fallbackRingtone != null) {
            try {
                if (fallbackRingtone.isPlaying()) fallbackRingtone.stop();
            } catch (Exception ignored) {}
            fallbackRingtone = null;
        }
    }

    private void stopAudioOnly() {
        toneLoopActive = false;
        handler.removeCallbacks(fallbackTonePulseRunnable);
        releaseMediaPlayerOnly();
        releaseRingtoneOnly();
        if (fallbackToneGen != null) {
            try {
                fallbackToneGen.stopTone();
                fallbackToneGen.release();
            } catch (Exception ignored) {}
            fallbackToneGen = null;
        }
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (Exception ignored) {}
        }
        abandonAlarmAudioFocus();
    }

    private void acquireAlarmWakeLock(long timeoutMs) {
        releaseAlarmWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                alarmWakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "Daymark:AlarmSoundWakeLock"
                );
                alarmWakeLock.setReferenceCounted(false);
                alarmWakeLock.acquire(timeoutMs);
            }
        } catch (Throwable ignored) {
            alarmWakeLock = null;
        }
    }

    private void releaseAlarmWakeLock() {
        if (alarmWakeLock != null) {
            try {
                if (alarmWakeLock.isHeld()) alarmWakeLock.release();
            } catch (Exception ignored) {}
            alarmWakeLock = null;
        }
    }

    private void stopPlaybackAndSelf() {
        isAlarmActive = false;
        handler.removeCallbacks(autoStopRunnable);
        handler.removeCallbacks(resumeAudioRunnable);
        stopAudioOnly();
        releaseAlarmWakeLock();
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
        releaseAlarmWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
