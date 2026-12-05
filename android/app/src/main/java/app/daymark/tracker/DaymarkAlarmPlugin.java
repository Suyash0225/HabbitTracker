package app.daymark.tracker;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;

@CapacitorPlugin(
    name = "DaymarkAlarm",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        ),
        @Permission(
            alias = "microphone",
            strings = { Manifest.permission.RECORD_AUDIO }
        )
    }
)
public class DaymarkAlarmPlugin extends Plugin {
    private static final long MAX_CUSTOM_AUDIO_BYTES = 30L * 1024L * 1024L;
    private MediaPlayer previewPlayer;
    private Ringtone previewRingtone;
    private final Handler previewHandler = new Handler(Looper.getMainLooper());
    private final Runnable stopPreviewRunnable = this::stopPreviewInternal;
    private TextToSpeech textToSpeech;
    private boolean ttsReady = false;
    private boolean ttsInitializing = false;
    private String pendingTtsText;
    private float pendingTtsRate = 0.85f;
    private float pendingTtsPitch = 0.8f;
    private String pendingTtsLang = "en-US";
    private PluginCall pendingTtsCall;

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();

        String notifState;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PermissionState st = getPermissionState("notifications");
            if (st == PermissionState.GRANTED) {
                notifState = "granted";
            } else if (st == PermissionState.DENIED) {
                notifState = "denied";
            } else {
                notifState = "prompt";
            }
        } else {
            notifState = NotificationManagerCompat.from(ctx).areNotificationsEnabled() ? "granted" : "denied";
        }

        boolean exactAlarms = AlarmScheduler.canScheduleExactAlarms(ctx);
        boolean batteryIgnored = false;
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        if (pm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            batteryIgnored = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        boolean fullScreenIntent = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                fullScreenIntent = nm.canUseFullScreenIntent();
            }
        }

        PermissionState micPerm = getPermissionState("microphone");
        String micState;
        if (micPerm == PermissionState.GRANTED) {
            micState = "granted";
        } else if (micPerm == PermissionState.DENIED) {
            micState = "denied";
        } else {
            micState = "prompt";
        }

        ret.put("notifications", notifState);
        ret.put("microphone", micState);
        ret.put("exactAlarms", exactAlarms);
        ret.put("batteryOptimizationIgnored", batteryIgnored);
        ret.put("fullScreenIntent", fullScreenIntent);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") == PermissionState.GRANTED) {
                JSObject ret = new JSObject();
                ret.put("granted", true);
                call.resolve(ret);
                return;
            }
            requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
        } else {
            JSObject ret = new JSObject();
            ret.put("granted", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
            call.resolve(ret);
        }
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("microphone", call, "microphonePermsCallback");
    }

    @PermissionCallback
    private void microphonePermsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            } catch (Exception ignored) {
                openAppSettingsInternal();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                call.resolve();
                return;
            } catch (Exception ignored) {}
        }
        openAppSettingsInternal();
        call.resolve();
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                // Direct 1-tap system dialog to exempt Daymark from Doze/battery restrictions
                Intent direct = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                direct.setData(Uri.parse("package:" + getContext().getPackageName()));
                direct.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(direct);
                call.resolve();
                return;
            } catch (Exception ignored) {}

            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
            } catch (Exception ignored) {
                openAppSettingsInternal();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        openAppSettingsInternal();
        call.resolve();
    }

    private void openAppSettingsInternal() {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void syncGoalAlarms(PluginCall call) {
        JSArray alarms = call.getArray("alarms", new JSArray());
        JSONArray jsonArray = alarms != null ? alarms : new JSONArray();
        int count = AlarmScheduler.syncGoalAlarms(getContext(), jsonArray);
        JSObject ret = new JSObject();
        ret.put("scheduledCount", count);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleCountdownAlert(PluginCall call) {
        String goalId = call.getString("goalId", "");
        String title = call.getString("title", "Timer finished");
        Long triggerAt = call.getLong("triggerAtEpochMs");
        String toneId = call.getString("toneId", "soft-pulse");

        if (triggerAt == null || triggerAt <= System.currentTimeMillis()) {
            call.resolve();
            return;
        }
        AlarmScheduler.scheduleCountdownAlert(getContext(), goalId, title, triggerAt, toneId);
        call.resolve();
    }

    @PluginMethod
    public void cancelCountdownAlert(PluginCall call) {
        AlarmScheduler.cancelCountdownAlert(getContext());
        call.resolve();
    }

    @PluginMethod
    public void scheduleTestAlarmInSeconds(PluginCall call) {
        Integer secObj = call.getInt("seconds", 10);
        int seconds = secObj != null ? secObj : 10;
        String title = call.getString("title", "Daymark 10s Test Alarm");
        String toneId = call.getString("toneId", "classic-alarm");
        boolean isWakeUp = Boolean.TRUE.equals(call.getBoolean("isWakeUpAlarm", true));
        String mode = call.getString("challengeMode");
        String mantraText = call.getString("mantraText");

        Context ctx = getContext();
        saveChallengePrefsIfProvided(ctx, mode, mantraText);
        AlarmSoundService.ensureChannels(ctx);
        AlarmScheduler.scheduleTestAlarmInSeconds(ctx, seconds, title, toneId, isWakeUp);

        JSObject ret = new JSObject();
        ret.put("scheduled", true);
        ret.put("seconds", Math.max(3, Math.min(seconds, 120)));
        call.resolve(ret);
    }

    @PluginMethod
    public void triggerTestAlarm(PluginCall call) {
        String title = call.getString("title", "Wake-up Alarm Test");
        String toneId = call.getString("toneId", "classic-alarm");
        boolean isWakeUp = Boolean.TRUE.equals(call.getBoolean("isWakeUpAlarm", true));
        String mode = call.getString("challengeMode");
        String mantraText = call.getString("mantraText");

        Context ctx = getContext();
        saveChallengePrefsIfProvided(ctx, mode, mantraText);
        AlarmSoundService.ensureChannels(ctx);

        Intent serviceIntent = new Intent(ctx, AlarmSoundService.class);
        serviceIntent.setAction(AlarmSoundService.ACTION_START_ALARM);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_TITLE, title);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_BODY, "Complete your wake-up challenge to stop.");
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, isWakeUp);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, false);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_IS_GOAL_REMINDER, !isWakeUp);
        serviceIntent.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
        ContextCompat.startForegroundService(ctx, serviceIntent);

        if (isWakeUp) {
            Intent alarmUi = new Intent(ctx, AlarmActivity.class);
            alarmUi.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            alarmUi.putExtra(AlarmReceiver.EXTRA_ALARM_ID, AlarmScheduler.TEST_REQUEST_CODE);
            alarmUi.putExtra(AlarmReceiver.EXTRA_TITLE, title);
            alarmUi.putExtra(AlarmReceiver.EXTRA_BODY, "Complete your wake-up challenge to stop.");
            alarmUi.putExtra(AlarmReceiver.EXTRA_IS_WAKEUP, true);
            alarmUi.putExtra(AlarmReceiver.EXTRA_IS_COUNTDOWN, false);
            alarmUi.putExtra(AlarmReceiver.EXTRA_TONE_ID, toneId);
            ctx.startActivity(alarmUi);
        }
        call.resolve();
    }

    private void saveChallengePrefsIfProvided(Context ctx, String mode, String mantraText) {
        if (mode != null && ("mantra".equals(mode) || "math".equals(mode) || "tap-game".equals(mode) || "none".equals(mode))) {
            SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit().putString(AlarmSoundService.KEY_CHALLENGE_MODE, mode);
            if (mantraText != null && !mantraText.trim().isEmpty()) {
                editor.putString(AlarmSoundService.KEY_CHALLENGE_MANTRA, mantraText.trim());
            }
            editor.commit();
        }
    }

    @PluginMethod
    public void saveWakeUpChallengeConfig(PluginCall call) {
        String mode = call.getString("mode", "mantra");
        String mantraText = call.getString("mantraText", AlarmSoundService.DEFAULT_MANTRA);
        if (mode == null || (!"mantra".equals(mode) && !"math".equals(mode) && !"tap-game".equals(mode) && !"none".equals(mode))) {
            mode = "mantra";
        }
        if (mantraText == null || mantraText.trim().isEmpty()) {
            mantraText = AlarmSoundService.DEFAULT_MANTRA;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(AlarmSoundService.KEY_CHALLENGE_MODE, mode)
            .putString(AlarmSoundService.KEY_CHALLENGE_MANTRA, mantraText.trim())
            .commit();
        call.resolve();
    }

    @PluginMethod
    public void temporarilyMuteNativeAlarm(PluginCall call) {
        Long durationMs = call.getLong("durationMs", 8500L);
        Context ctx = getContext();
        Intent mute = new Intent(ctx, AlarmSoundService.class);
        mute.setAction(AlarmSoundService.ACTION_TEMP_MUTE);
        mute.putExtra(AlarmSoundService.EXTRA_MUTE_DURATION_MS, durationMs != null ? durationMs : 8500L);
        ctx.startService(mute);
        call.resolve();
    }

    @PluginMethod
    public void resumeNativeAlarmAudio(PluginCall call) {
        Context ctx = getContext();
        Intent resume = new Intent(ctx, AlarmSoundService.class);
        resume.setAction(AlarmSoundService.ACTION_RESUME_AUDIO);
        ctx.startService(resume);
        call.resolve();
    }

    @PluginMethod
    public void dismissActiveNativeAlarm(PluginCall call) {
        Context ctx = getContext();
        Intent stop = new Intent(ctx, AlarmSoundService.class);
        stop.setAction(AlarmSoundService.ACTION_STOP_ALARM);
        ctx.startService(stop);
        call.resolve();
    }

    @PluginMethod
    public void pickSystemRingtone(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        String existingUriStr = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_URI, null);

        Intent intent = new Intent(RingtoneManager.ACTION_RINGTONE_PICKER);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALL);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, "Choose Phone Ringtone or Alarm Tone");
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true);
        intent.putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false);
        Uri defaultUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (defaultUri != null) {
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_DEFAULT_URI, defaultUri);
        }
        if (existingUriStr != null && !existingUriStr.isEmpty()) {
            try {
                intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, Uri.parse(existingUriStr));
            } catch (Exception ignored) {}
        } else if (defaultUri != null) {
            intent.putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, defaultUri);
        }
        startActivityForResult(call, intent, "handlePickSystemRingtoneResult");
    }

    @ActivityCallback
    private void handlePickSystemRingtoneResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        Uri pickedUri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pickedUri = result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI, Uri.class);
        } else {
            //noinspection deprecation
            pickedUri = result.getData().getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI);
        }

        if (pickedUri == null) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        String title = "Phone Ringtone";
        try {
            Ringtone rt = RingtoneManager.getRingtone(ctx, pickedUri);
            if (rt != null) {
                String t = rt.getTitle(ctx);
                if (t != null && !t.trim().isEmpty()) {
                    title = t.trim();
                }
            }
        } catch (Exception ignored) {}

        // Remove any previously copied audio file so the chosen phone ringtone URI plays cleanly
        deleteExistingCustomAudioFiles(ctx);

        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .remove(AlarmSoundService.KEY_CUSTOM_SOUND_PATH)
            .putString(AlarmSoundService.KEY_CUSTOM_SOUND_URI, pickedUri.toString())
            .putString(AlarmSoundService.KEY_CUSTOM_SOUND_NAME, title)
            .putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, true)
            .commit();

        ret.put("picked", true);
        ret.put("name", title);
        call.resolve(ret);
    }

    @PluginMethod
    public void pickCustomAlarmSound(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("audio/*");
        intent.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handlePickAudioResult");
    }

    @ActivityCallback
    private void handlePickAudioResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            ret.put("picked", false);
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();
        try {
            ctx.getContentResolver().takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (Exception ignored) {}

        String displayName = queryDisplayName(ctx, uri);
        String ext = resolveAudioExtension(ctx, uri, displayName);
        deleteExistingCustomAudioFiles(ctx);
        File outFile = new File(ctx.getFilesDir(), AlarmSoundService.CUSTOM_SOUND_FILENAME + ext);

        boolean copiedOk = false;
        try (InputStream in = ctx.getContentResolver().openInputStream(uri);
             FileOutputStream out = new FileOutputStream(outFile)) {
            if (in != null) {
                byte[] buf = new byte[8192];
                long total = 0;
                int read;
                while ((read = in.read(buf)) != -1) {
                    total += read;
                    if (total > MAX_CUSTOM_AUDIO_BYTES) {
                        break;
                    }
                    out.write(buf, 0, read);
                }
                out.flush();
                copiedOk = total > 0;
            }
        } catch (Exception ignored) {
            copiedOk = false;
        }

        // Verify the audio is actually playable by Android's MediaPlayer
        boolean filePlayable = copiedOk && verifyFilePlayable(outFile);
        boolean uriPlayable = filePlayable || verifyUriPlayable(ctx, uri);

        if (!filePlayable && outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }

        if (!filePlayable && !uriPlayable) {
            ret.put("picked", false);
            ret.put("error", "This audio format could not be played. Try an MP3, M4A, WAV, or OGG file.");
            call.resolve(ret);
            return;
        }

        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit()
            .putString(AlarmSoundService.KEY_CUSTOM_SOUND_URI, uri.toString())
            .putString(AlarmSoundService.KEY_CUSTOM_SOUND_NAME, displayName)
            .putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, true);
        if (filePlayable) {
            ed.putString(AlarmSoundService.KEY_CUSTOM_SOUND_PATH, outFile.getAbsolutePath());
        } else {
            ed.remove(AlarmSoundService.KEY_CUSTOM_SOUND_PATH);
        }
        ed.commit();

        ret.put("picked", true);
        ret.put("name", displayName);
        call.resolve(ret);
    }

    private boolean verifyFilePlayable(File file) {
        if (file == null || !file.exists() || file.length() <= 0) return false;
        MediaPlayer test = null;
        FileInputStream fis = null;
        try {
            fis = new FileInputStream(file);
            test = new MediaPlayer();
            test.setDataSource(fis.getFD());
            test.prepare();
            return true;
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (test != null) {
                try { test.release(); } catch (Exception ignored) {}
            }
            if (fis != null) {
                try { fis.close(); } catch (Exception ignored) {}
            }
        }
    }

    private boolean verifyUriPlayable(Context ctx, Uri uri) {
        if (uri == null) return false;
        MediaPlayer test = null;
        try {
            test = new MediaPlayer();
            test.setDataSource(ctx, uri);
            test.prepare();
            return true;
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (test != null) {
                try { test.release(); } catch (Exception ignored) {}
            }
        }
    }

    private String resolveAudioExtension(Context ctx, Uri uri, String displayName) {
        if (displayName != null) {
            int dot = displayName.lastIndexOf('.');
            if (dot > 0 && dot < displayName.length() - 1) {
                String candidate = displayName.substring(dot).toLowerCase(Locale.US).replaceAll("[^a-z0-9.]", "");
                if (candidate.length() >= 3 && candidate.length() <= 6) {
                    return candidate;
                }
            }
        }
        try {
            String mime = ctx.getContentResolver().getType(uri);
            if (mime != null) {
                String ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
                if (ext != null && !ext.isEmpty()) {
                    return "." + ext.toLowerCase(Locale.US);
                }
            }
        } catch (Exception ignored) {}
        return ".mp3";
    }

    private void deleteExistingCustomAudioFiles(Context ctx) {
        try {
            File dir = ctx.getFilesDir();
            if (dir == null) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            for (File f : files) {
                if (f != null && f.getName().startsWith(AlarmSoundService.CUSTOM_SOUND_FILENAME)) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void getCustomAlarmSoundInfo(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        String path = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_PATH, null);
        String uriStr = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_URI, null);
        String name = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_NAME, null);
        boolean enabled = prefs.getBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, false);
        boolean hasFile = path != null && new File(path).exists() && new File(path).length() > 0;
        boolean hasUri = uriStr != null && !uriStr.trim().isEmpty();
        boolean hasCustom = hasFile || hasUri;

        JSObject ret = new JSObject();
        ret.put("hasCustom", hasCustom);
        ret.put("name", hasCustom && name != null ? name : "");
        ret.put("enabled", hasCustom && enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void setUseCustomAlarmSound(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        SharedPreferences prefs = getContext().getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, enabled).commit();
        call.resolve();
    }

    @PluginMethod
    public void previewCustomAlarmSound(PluginCall call) {
        stopPreviewInternal();
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        String path = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_PATH, null);
        String uriStr = prefs.getString(AlarmSoundService.KEY_CUSTOM_SOUND_URI, null);

        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        boolean playing = false;

        // 1. Try internal copied file via FileDescriptor
        if (path != null && new File(path).exists() && new File(path).length() > 0) {
            FileInputStream fis = null;
            try {
                fis = new FileInputStream(new File(path));
                previewPlayer = new MediaPlayer();
                previewPlayer.setAudioAttributes(attrs);
                previewPlayer.setDataSource(fis.getFD());
                previewPlayer.setOnCompletionListener(mp -> stopPreviewInternal());
                previewPlayer.prepare();
                previewPlayer.start();
                playing = true;
            } catch (Throwable ignored) {
                stopPreviewInternal();
            } finally {
                if (fis != null) {
                    try { fis.close(); } catch (Exception ignored) {}
                }
            }
        }

        // 2. Try saved system ringtone / persisted document URI
        if (!playing && uriStr != null && !uriStr.trim().isEmpty()) {
            Uri uri = Uri.parse(uriStr);
            try {
                previewPlayer = new MediaPlayer();
                previewPlayer.setAudioAttributes(attrs);
                previewPlayer.setDataSource(ctx, uri);
                previewPlayer.setOnCompletionListener(mp -> stopPreviewInternal());
                previewPlayer.prepare();
                previewPlayer.start();
                playing = true;
            } catch (Throwable ignored) {
                stopPreviewInternal();
            }

            if (!playing) {
                try {
                    Ringtone rt = RingtoneManager.getRingtone(ctx, uri);
                    if (rt != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            rt.setAudioAttributes(attrs);
                        }
                        rt.play();
                        previewRingtone = rt;
                        playing = true;
                    }
                } catch (Throwable ignored) {
                    stopPreviewInternal();
                }
            }
        }

        if (playing) {
            previewHandler.postDelayed(stopPreviewRunnable, 5000L);
        }

        JSObject ret = new JSObject();
        ret.put("playing", playing);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopCustomPreview(PluginCall call) {
        stopPreviewInternal();
        call.resolve();
    }

    @PluginMethod
    public void clearCustomAlarmSound(PluginCall call) {
        stopPreviewInternal();
        Context ctx = getContext();
        deleteExistingCustomAudioFiles(ctx);
        SharedPreferences prefs = ctx.getSharedPreferences(AlarmSoundService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .remove(AlarmSoundService.KEY_CUSTOM_SOUND_PATH)
            .remove(AlarmSoundService.KEY_CUSTOM_SOUND_URI)
            .remove(AlarmSoundService.KEY_CUSTOM_SOUND_NAME)
            .putBoolean(AlarmSoundService.KEY_USE_CUSTOM_SOUND, false)
            .commit();
        call.resolve();
    }

    private void stopPreviewInternal() {
        previewHandler.removeCallbacks(stopPreviewRunnable);
        if (previewPlayer != null) {
            try {
                if (previewPlayer.isPlaying()) previewPlayer.stop();
                previewPlayer.release();
            } catch (Exception ignored) {}
            previewPlayer = null;
        }
        if (previewRingtone != null) {
            try {
                if (previewRingtone.isPlaying()) previewRingtone.stop();
            } catch (Exception ignored) {}
            previewRingtone = null;
        }
    }

    private String queryDisplayName(Context ctx, Uri uri) {
        String fallback = "Custom Alarm Tune";
        try (Cursor cursor = ctx.getContentResolver().query(uri, null, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String name = cursor.getString(idx);
                    if (name != null && !name.trim().isEmpty()) {
                        return name.trim();
                    }
                }
            }
        } catch (Exception ignored) {}
        return fallback;
    }

    private volatile String activeUtteranceId;

    @PluginMethod
    public void speakText(PluginCall call) {
        String rawText = call.getString("text", "");
        String text = rawText != null ? rawText.trim() : "";
        if (text.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            call.resolve(ret);
            return;
        }

        Float rateObj = call.getFloat("rate", 0.85f);
        Float pitchObj = call.getFloat("pitch", 0.8f);
        float rate = rateObj != null ? rateObj : 0.85f;
        float pitch = pitchObj != null ? pitchObj : 0.8f;
        String lang = call.getString("lang", "en-US");

        previewHandler.post(() -> {
            if (textToSpeech != null && ttsReady) {
                boolean started = speakWithInitializedTts(text, rate, pitch, lang);
                JSObject ret = new JSObject();
                ret.put("started", started);
                call.resolve(ret);
                return;
            }

            if (pendingTtsCall != null) {
                JSObject prev = new JSObject();
                prev.put("started", false);
                pendingTtsCall.resolve(prev);
            }
            pendingTtsText = text;
            pendingTtsRate = rate;
            pendingTtsPitch = pitch;
            pendingTtsLang = lang != null ? lang : "en-US";
            pendingTtsCall = call;

            if (!ttsInitializing) {
                ttsInitializing = true;
                textToSpeech = new TextToSpeech(getContext().getApplicationContext(), status -> {
                    previewHandler.post(() -> {
                        ttsInitializing = false;
                        if (status == TextToSpeech.SUCCESS && textToSpeech != null) {
                            ttsReady = true;
                            configureTtsEngine(textToSpeech);
                            if (pendingTtsText != null) {
                                String queuedText = pendingTtsText;
                                float queuedRate = pendingTtsRate;
                                float queuedPitch = pendingTtsPitch;
                                String queuedLang = pendingTtsLang;
                                PluginCall queuedCall = pendingTtsCall;
                                pendingTtsText = null;
                                pendingTtsCall = null;

                                boolean started = speakWithInitializedTts(queuedText, queuedRate, queuedPitch, queuedLang);
                                if (queuedCall != null) {
                                    JSObject ret = new JSObject();
                                    ret.put("started", started);
                                    queuedCall.resolve(ret);
                                }
                            }
                        } else {
                            ttsReady = false;
                            if (pendingTtsCall != null) {
                                JSObject ret = new JSObject();
                                ret.put("started", false);
                                ret.put("error", "Android Text-to-Speech engine is unavailable on this device.");
                                pendingTtsCall.resolve(ret);
                                pendingTtsCall = null;
                                pendingTtsText = null;
                            }
                        }
                    });
                });
            }
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        previewHandler.post(() -> {
            pendingTtsText = null;
            activeUtteranceId = null;
            if (pendingTtsCall != null) {
                JSObject prev = new JSObject();
                prev.put("started", false);
                pendingTtsCall.resolve(prev);
                pendingTtsCall = null;
            }
            if (textToSpeech != null) {
                try {
                    textToSpeech.stop();
                } catch (Exception ignored) {}
            }
            call.resolve();
        });
    }

    private void configureTtsEngine(TextToSpeech tts) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            tts.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
        }
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                // Started cleanly
            }

            @Override
            public void onDone(String utteranceId) {
                if (utteranceId != null && !utteranceId.equals(activeUtteranceId)) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("utteranceId", utteranceId);
                payload.put("status", "done");
                notifyListeners("ttsEnded", payload);
            }

            @Override
            public void onError(String utteranceId) {
                if (utteranceId != null && !utteranceId.equals(activeUtteranceId)) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("utteranceId", utteranceId);
                payload.put("status", "error");
                notifyListeners("ttsEnded", payload);
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                if (utteranceId != null && !utteranceId.equals(activeUtteranceId)) {
                    return;
                }
                JSObject payload = new JSObject();
                payload.put("utteranceId", utteranceId);
                payload.put("status", "error");
                payload.put("errorCode", errorCode);
                notifyListeners("ttsEnded", payload);
            }
        });
    }

    private boolean speakWithInitializedTts(String text, float rate, float pitch, String langTag) {
        if (textToSpeech == null || !ttsReady) return false;
        try {
            Locale targetLocale = Locale.forLanguageTag(langTag != null && !langTag.isEmpty() ? langTag : "en-US");
            int langResult = textToSpeech.setLanguage(targetLocale);
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                textToSpeech.setLanguage(Locale.ENGLISH);
            }

            // Prefer a deeper/male English voice when available on device
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Set<Voice> voices = textToSpeech.getVoices();
                if (voices != null) {
                    Voice preferred = null;
                    for (Voice v : voices) {
                        if (v == null || v.getLocale() == null) continue;
                        if (!"en".equalsIgnoreCase(v.getLocale().getLanguage())) continue;
                        String name = v.getName() != null ? v.getName().toLowerCase(Locale.US) : "";
                        if (!v.isNetworkConnectionRequired() && (name.contains("male") || name.contains("iom") || name.contains("iob") || name.contains("tpd"))) {
                            preferred = v;
                            break;
                        }
                    }
                    if (preferred != null) {
                        textToSpeech.setVoice(preferred);
                    }
                }
            }

            float safeRate = Math.max(0.5f, Math.min(2.0f, rate));
            float safePitch = Math.max(0.5f, Math.min(2.0f, pitch));
            textToSpeech.setSpeechRate(safeRate);
            textToSpeech.setPitch(safePitch);

            String utteranceId = "daymark-tts-" + UUID.randomUUID();
            activeUtteranceId = utteranceId;
            int res = textToSpeech.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            return res == TextToSpeech.SUCCESS;
        } catch (Exception e) {
            return false;
        }
    }

    private void shutdownTtsInternal() {
        pendingTtsText = null;
        pendingTtsCall = null;
        ttsReady = false;
        ttsInitializing = false;
        if (textToSpeech != null) {
            try {
                textToSpeech.stop();
                textToSpeech.shutdown();
            } catch (Exception ignored) {}
            textToSpeech = null;
        }
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        call.resolve();
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(activity::finishAffinity);
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopPreviewInternal();
        shutdownTtsInternal();
        super.handleOnDestroy();
    }
}
